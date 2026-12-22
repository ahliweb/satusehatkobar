/**
 * `SskFileScanner` over the network socket of a ClamAV daemon (OD-26, ADR-SSK-0008;
 * REQ-027, THR-011). The bytes travel with the command `INSTREAM` of clamd(8); the
 * daemon never reads a file of ours.
 *
 * `clean` has one source: the answer `stream: OK` of a daemon whose signatures are no
 * older than the owner's limit. Everything else keeps the file pending:
 *
 *   - no connection, a time limit, a cut connection, an answer nobody expects;
 *   - a limit of the daemon (`Heuristics.Limits.Exceeded*`, reported because
 *     `ops/ssk/clamd.conf` sets `AlertExceedsMax yes`): a part of the file was not
 *     examined, so it is neither clean nor infected;
 *   - signatures that are too old, or whose age cannot be read.
 *
 * One instance serves one run. It reads the age of the signatures once. A daemon that goes
 * down on a file gets two minutes to come back, because the files after it should not wait for
 * the one that broke it. When it stays away, every later file is told so without asking.
 *
 * The socket has no authentication, so it belongs on a network that only the scan job
 * and the daemon share (`ops/ssk/clamav.override.yaml`).
 */
import { connect } from "node:net";

import type { ScanVerdict, SskFileScanner } from "../application/file-scanner";

export type ClamdSettings = {
  host: string;
  port: number;
  /** The oldest signatures that may call a file clean, in days. */
  maxSignatureAgeDays: number;
  /** For one question without a file, in milliseconds. */
  questionTimeoutMs?: number;
  /** For one file, in milliseconds. */
  scanTimeoutMs?: number;
  /** For a daemon that went down to answer again, in milliseconds. */
  restartTimeoutMs?: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const QUESTION_TIMEOUT_MS = 5_000;

/**
 * Longer than `MaxScanTime` in `ops/ssk/clamd.conf`, so that a slow file ends with the
 * daemon's own answer and not with a cut connection.
 */
export const CLAMD_SCAN_TIMEOUT_MS = 60_000;

/** Docker starts it again; loading the signatures took it 12 seconds, or 42 on a busy machine. */
const RESTART_TIMEOUT_MS = 120_000;
const RESTART_POLL_MS = 500;

/** An answer is one short line; a longer one is not an answer. */
const MAX_ANSWER_BYTES = 4096;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

type Answer = { ok: true; text: string } | { ok: false; reason: string };

/** The length of a chunk as clamd wants it: four bytes, most significant first. */
function chunkLength(length: number): Uint8Array {
  const bytes = new Uint8Array(4);

  new DataView(bytes.buffer).setUint32(0, length);

  return bytes;
}

/** One connection, one command, one answer. It never throws. */
function ask(
  settings: ClamdSettings,
  command: string,
  timeoutMs: number,
  file?: Uint8Array
): Promise<Answer> {
  return new Promise((resolve) => {
    const socket = connect({ host: settings.host, port: settings.port });
    let connected = false;
    let received = Buffer.alloc(0);

    // Only the first call counts: `resolve`, `destroy` and `clearTimeout` ignore the rest.
    const finish = (answer: Answer) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer);
    };
    const timer = setTimeout(
      () => finish({ ok: false, reason: "scanner_timeout" }),
      timeoutMs
    );

    socket.on("connect", () => {
      connected = true;
      socket.write(`z${command}\0`);

      if (file) {
        socket.write(chunkLength(file.length));
        socket.write(file);
        socket.write(chunkLength(0));
      }
    });
    socket.on("data", (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);

      const end = received.indexOf(0);

      if (end !== -1) {
        finish({ ok: true, text: received.toString("latin1", 0, end) });
      } else if (received.length > MAX_ANSWER_BYTES) {
        finish({ ok: false, reason: "unknown_answer" });
      }
    });
    socket.on("error", () =>
      finish({
        ok: false,
        reason: connected ? "connection_lost" : "scanner_not_reachable"
      })
    );
    socket.on("close", () => finish({ ok: false, reason: "connection_lost" }));
  });
}

/**
 * When the signatures were built, from the answer to `VERSION`
 * (`ClamAV 1.5.5/28210/Sun Dec 13 07:24:01 2026`), or `null`. The daemon prints its
 * local time without a zone; read as UTC it is wrong by hours at most, on a limit in days.
 */
export function signatureTimeOf(version: string): number | null {
  const match =
    /^ClamAV [^/]+\/\d+\/[A-Z][a-z]{2} ([A-Z][a-z]{2}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(
      version
    );
  const month = MONTHS.indexOf(match?.[1] ?? "");

  if (!match || month === -1) {
    return null;
  }

  const [day, hour, minute, second, year] = match.slice(2).map(Number) as [
    number,
    number,
    number,
    number,
    number
  ];

  return Date.UTC(year, month, day, hour, minute, second);
}

/** The name of a signature as a code: `Win.Test.EICAR_HDB-1` is `win_test_eicar_hdb_1`. */
function codeOfSignature(name: string): string {
  const code = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 64);

  return code || "infected";
}

function verdictOf(answer: string): ScanVerdict {
  if (answer === "stream: OK") {
    return { verdict: "clean" };
  }

  const found = /^stream: (.+) FOUND$/.exec(answer)?.[1];

  if (found?.startsWith("Heuristics.Limits.Exceeded")) {
    return { verdict: "unavailable", reason: "scan_limit_exceeded" };
  }

  if (found) {
    return { verdict: "infected", reason: codeOfSignature(found) };
  }

  return {
    verdict: "unavailable",
    reason: answer.startsWith("INSTREAM size limit exceeded")
      ? "stream_limit_exceeded"
      : "unknown_answer"
  };
}

export function createClamdFileScanner(
  settings: ClamdSettings
): SskFileScanner {
  const questionTimeoutMs = settings.questionTimeoutMs ?? QUESTION_TIMEOUT_MS;
  const scanTimeoutMs = settings.scanTimeoutMs ?? CLAMD_SCAN_TIMEOUT_MS;
  const restartTimeoutMs = settings.restartTimeoutMs ?? RESTART_TIMEOUT_MS;
  let signaturesChecked = false;
  let downBecause: string | null = null;

  /** Why the signatures may not judge a file, or `null` when they may. */
  async function signatureProblem(): Promise<string | null> {
    const answer = await ask(settings, "VERSION", questionTimeoutMs);

    if (!answer.ok) {
      return answer.reason;
    }

    const builtAt = signatureTimeOf(answer.text);
    const ageDays = builtAt === null ? NaN : (Date.now() - builtAt) / DAY_MS;

    // More than a day in the future: one of the two clocks is wrong, so the age is unknown.
    if (Number.isNaN(ageDays) || ageDays < -1) {
      return "signatures_age_unknown";
    }

    return ageDays > settings.maxSignatureAgeDays
      ? "signatures_outdated"
      : null;
  }

  async function isAlive(): Promise<boolean> {
    const answer = await ask(settings, "PING", questionTimeoutMs);

    return answer.ok && answer.text === "PONG";
  }

  async function comesBack(): Promise<boolean> {
    const until = Date.now() + restartTimeoutMs;

    while (Date.now() < until) {
      await Bun.sleep(RESTART_POLL_MS);

      if (await isAlive()) {
        return true;
      }
    }

    return false;
  }

  function down(reason: string): ScanVerdict {
    downBecause = reason;

    return { verdict: "unavailable", reason, scannerDown: true };
  }

  return {
    name: "clamd",
    async scan(bytes) {
      if (downBecause) {
        return down(downBecause);
      }

      if (!signaturesChecked) {
        const problem = await signatureProblem();

        if (problem) {
          return down(problem);
        }

        signaturesChecked = true;
      }

      const answer = await ask(settings, "INSTREAM", scanTimeoutMs, bytes);

      if (answer.ok) {
        return verdictOf(answer.text);
      }

      // The exchange broke. A daemon that still answers makes it a matter of this file.
      if (await isAlive()) {
        return { verdict: "unavailable", reason: answer.reason };
      }

      if (await comesBack()) {
        signaturesChecked = false;

        return { verdict: "unavailable", reason: "scanner_restarted" };
      }

      return down(answer.reason);
    }
  };
}
