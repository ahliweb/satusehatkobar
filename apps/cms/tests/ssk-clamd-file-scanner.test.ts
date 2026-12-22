/**
 * The ClamAV adapter of the scan (OD-26, ADR-SSK-0008; REQ-027, THR-011) against a fake
 * daemon that speaks the wire format of clamd(8): `z` commands ended by a NUL byte, and
 * `INSTREAM` chunks with a four-byte length. What the tests hold on to is one sentence:
 * a file is clean only when the daemon says exactly that, with signatures young enough.
 *
 * The EICAR test string is put together at run time, so that no virus scanner removes
 * this file.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  createServer,
  type AddressInfo,
  type Server,
  type Socket
} from "node:net";
import { join } from "node:path";

import { validateEnv } from "../scripts/validate-env";
import { MAX_SIGNED_FILE_BYTES } from "../src/modules/ssk/domain/signed-file";
import {
  CLAMD_SCAN_TIMEOUT_MS,
  createClamdFileScanner,
  signatureTimeOf,
  type ClamdSettings
} from "../src/modules/ssk/infrastructure/clamd-file-scanner";
import {
  resolveSskFileScanner,
  unconfiguredFileScanner
} from "../src/modules/ssk/infrastructure/file-scanner-resolver";

const enc = new TextEncoder();
const SOUND = enc.encode("%PDF-1.7\nnothing to see\n%%EOF\n");
const EICAR = enc.encode(
  [
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$",
    "EICAR-STANDARD-ANTIVIRUS-TEST-FILE",
    "!$H+H*"
  ].join("")
);
const DAY_MS = 24 * 60 * 60 * 1000;
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** The answer to `VERSION` of a daemon whose signatures are `days` old, as `ctime` prints it. */
function versionAged(days: number): string {
  const at = new Date(Date.now() - days * DAY_MS);
  const time = at.toISOString().slice(11, 19);

  return `ClamAV 1.5.5/28210/${NAMES[at.getUTCDay()]} ${MONTHS[at.getUTCMonth()]} ${String(at.getUTCDate()).padStart(2)} ${time} ${at.getUTCFullYear()}`;
}

/** A line the daemon ends as it should, no answer at all, or exactly these pieces. */
type Reply = string | "cut" | "silent" | { pieces: string[]; close?: boolean };
type Behavior = {
  version?: Reply;
  ping?: Reply;
  scan?: (file: Uint8Array) => Reply;
};

const servers: Server[] = [];

/** A daemon that answers as told, and keeps the commands and files it was sent. */
async function fakeClamd(behavior: Behavior = {}, port = 0) {
  const commands: string[] = [];
  const files: Uint8Array[] = [];

  const answer = async (socket: Socket, reply: Reply) => {
    if (reply === "cut") {
      socket.destroy();
    } else if (typeof reply === "object") {
      for (const piece of reply.pieces) {
        socket.write(piece);
        await Bun.sleep(20);
      }

      if (reply.close) {
        socket.end();
      }
    } else if (reply !== "silent") {
      socket.end(`${reply}\0`);
    }
  };

  const server = createServer((socket) => {
    let received = Buffer.alloc(0);
    let command: string | null = null;

    socket.on("error", () => undefined);
    socket.on("data", (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);

      if (command === null) {
        const end = received.indexOf(0);

        if (end === -1) return;

        command = received.toString("latin1", 0, end);
        received = received.subarray(end + 1);
        commands.push(command);

        if (command === "zVERSION") {
          answer(socket, behavior.version ?? versionAged(0));
        } else if (command === "zPING") {
          answer(socket, behavior.ping ?? "PONG");
        }
      }

      if (command !== "zINSTREAM") return;

      const file = unframe(received);

      if (file) {
        files.push(file);
        command = "answered";
        answer(socket, (behavior.scan ?? (() => "stream: OK"))(file));
      }
    });
  });

  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(port, "127.0.0.1", resolve)
  );

  return {
    commands,
    files,
    stop: () => new Promise((resolve) => server.close(resolve)),
    settings: {
      host: "127.0.0.1",
      port: (server.address() as AddressInfo).port,
      maxSignatureAgeDays: 7,
      questionTimeoutMs: 500,
      scanTimeoutMs: 500,
      restartTimeoutMs: 0
    } satisfies ClamdSettings
  };
}

/** The file of a complete `INSTREAM`, or `null` while the closing empty chunk is missing. */
function unframe(received: Buffer): Uint8Array | null {
  const parts: Buffer[] = [];
  let at = 0;

  while (received.length >= at + 4) {
    const length = received.readUInt32BE(at);

    if (length === 0) return new Uint8Array(Buffer.concat(parts));
    if (received.length < at + 4 + length) return null;

    parts.push(received.subarray(at + 4, at + 4 + length));
    at += 4 + length;
  }

  return null;
}

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise((resolve) => server.close(resolve)))
  );
});

describe("the ClamAV adapter: what is clean and what is not", () => {
  test("`stream: OK` is clean, and the daemon received the file byte for byte, also at the upload limit", async () => {
    const daemon = await fakeClamd();
    const scanner = createClamdFileScanner({
      ...daemon.settings,
      scanTimeoutMs: 10_000
    });
    const largest = new Uint8Array(MAX_SIGNED_FILE_BYTES).map(
      (_, index) => index % 251
    );

    expect(await scanner.scan(SOUND)).toEqual({ verdict: "clean" });
    expect(await scanner.scan(largest)).toEqual({ verdict: "clean" });
    expect(daemon.files).toHaveLength(2);
    expect(daemon.files[0]).toEqual(SOUND);
    expect(Buffer.compare(daemon.files[1]!, largest)).toBe(0);
    // The age of the signatures is read once per run.
    expect(daemon.commands).toEqual(["zVERSION", "zINSTREAM", "zINSTREAM"]);
  });

  test("the EICAR test file is infected, and the reason names the signature as a code", async () => {
    const daemon = await fakeClamd({
      scan: (file) =>
        Buffer.from(file).includes(Buffer.from(EICAR))
          ? "stream: Win.Test.EICAR_HDB-1 FOUND"
          : "stream: OK"
    });
    const scanner = createClamdFileScanner(daemon.settings);

    expect(await scanner.scan(EICAR)).toEqual({
      verdict: "infected",
      reason: "win_test_eicar_hdb_1"
    });
    expect(await scanner.scan(SOUND)).toEqual({ verdict: "clean" });
  });

  test("a reached limit of the daemon is neither clean nor infected, and concerns this file only", async () => {
    const daemon = await fakeClamd({
      scan: (file) => new TextDecoder().decode(file)
    });
    const scanner = createClamdFileScanner(daemon.settings);

    for (const [answer, reason] of [
      ["stream: Heuristics.Limits.Exceeded FOUND", "scan_limit_exceeded"],
      [
        "stream: Heuristics.Limits.Exceeded.MaxScanTime FOUND",
        "scan_limit_exceeded"
      ],
      ["INSTREAM size limit exceeded. ERROR", "stream_limit_exceeded"]
    ] as const) {
      expect(await scanner.scan(enc.encode(answer))).toEqual({
        verdict: "unavailable",
        reason
      });
    }

    expect(await scanner.scan(enc.encode("stream: OK"))).toEqual({
      verdict: "clean"
    });
  });

  test("an answer that only resembles a clean one is not clean", async () => {
    const daemon = await fakeClamd({
      scan: (file) => new TextDecoder().decode(file)
    });
    const scanner = createClamdFileScanner(daemon.settings);

    for (const answer of [
      " ",
      "OK",
      "stream: ok",
      "stream: OK\n",
      "stream: OK FOUNDATION",
      "1: stream: OK",
      "stream: Can't allocate memory ERROR",
      "UNKNOWN COMMAND",
      "PONG"
    ]) {
      expect(await scanner.scan(enc.encode(answer))).toEqual({
        verdict: "unavailable",
        reason: "unknown_answer"
      });
    }
  });

  test("an answer without an end is given up on before the time limit", async () => {
    const daemon = await fakeClamd({
      scan: () => ({ pieces: ["x".repeat(10_000)] })
    });

    expect(await createClamdFileScanner(daemon.settings).scan(SOUND)).toEqual({
      verdict: "unavailable",
      reason: "unknown_answer"
    });
  });

  test("`stream: OK` counts only once it is complete, whether it comes at once or in pieces", async () => {
    const replies: Reply[] = [
      { pieces: ["stream: OK"], close: true },
      { pieces: ["stream: OK"] },
      { pieces: ["stre", "am: OK", "\0"], close: true }
    ];
    const daemon = await fakeClamd({ scan: () => replies.shift()! });
    const scanner = createClamdFileScanner(daemon.settings);

    expect(await scanner.scan(SOUND)).toEqual({
      verdict: "unavailable",
      reason: "connection_lost"
    });
    expect(await scanner.scan(SOUND)).toEqual({
      verdict: "unavailable",
      reason: "scanner_timeout"
    });
    expect(await scanner.scan(SOUND)).toEqual({ verdict: "clean" });
  });
});

describe("the ClamAV adapter: a dead daemon and a file it cannot judge", () => {
  test("nothing listens: the scanner is down, and later files are not even tried", async () => {
    const daemon = await fakeClamd();
    const port = daemon.settings.port;

    await new Promise((resolve) => servers.pop()!.close(resolve));

    const scanner = createClamdFileScanner(daemon.settings);
    const down = {
      verdict: "unavailable",
      reason: "scanner_not_reachable",
      scannerDown: true
    } as const;

    expect(await scanner.scan(SOUND)).toEqual(down);

    // Something now listens on the port; this run does not ask it any more.
    const later = createServer((socket) => socket.end("PONG\0"));
    let asked = 0;

    later.on("connection", () => (asked += 1));
    servers.push(later);
    await new Promise<void>((resolve) =>
      later.listen(port, "127.0.0.1", resolve)
    );

    expect(await scanner.scan(SOUND)).toEqual(down);
    expect(asked).toBe(0);
  });

  test("no answer in time, but the daemon is alive: this file is held and the next one is judged", async () => {
    const daemon = await fakeClamd({
      scan: (file) => (file.length > 100 ? "silent" : "stream: OK")
    });
    const scanner = createClamdFileScanner(daemon.settings);

    expect(await scanner.scan(new Uint8Array(101))).toEqual({
      verdict: "unavailable",
      reason: "scanner_timeout"
    });
    expect(await scanner.scan(SOUND)).toEqual({ verdict: "clean" });
    expect(daemon.commands).toEqual([
      "zVERSION",
      "zINSTREAM",
      "zPING",
      "zINSTREAM"
    ]);
  });

  test("no answer in time and no sign of life: the scanner is down", async () => {
    for (const ping of ["silent", "cut", "BUSY"] as const) {
      const daemon = await fakeClamd({ ping, scan: () => "silent" });
      const scanner = createClamdFileScanner(daemon.settings);

      expect(await scanner.scan(SOUND)).toEqual({
        verdict: "unavailable",
        reason: "scanner_timeout",
        scannerDown: true
      });
    }
  });

  test("a daemon that went down on a file and came back: that file is held, the next one judged", async () => {
    const first = await fakeClamd({
      ping: "cut",
      scan: () => {
        void first.stop();

        return "cut";
      }
    });
    const scanner = createClamdFileScanner({
      ...first.settings,
      restartTimeoutMs: 10_000
    });
    const held = scanner.scan(EICAR);

    await Bun.sleep(800);

    const second = await fakeClamd({}, first.settings.port);

    expect(await held).toEqual({
      verdict: "unavailable",
      reason: "scanner_restarted"
    });
    expect(await scanner.scan(SOUND)).toEqual({ verdict: "clean" });
    // It may have loaded other signatures, so their age is read again.
    expect(second.commands.slice(-2)).toEqual(["zVERSION", "zINSTREAM"]);
    expect(second.files).toEqual([SOUND]);
  });

  test("a connection cut before the answer is never clean", async () => {
    const daemon = await fakeClamd({ scan: () => "cut" });

    expect(await createClamdFileScanner(daemon.settings).scan(SOUND)).toEqual({
      verdict: "unavailable",
      reason: "connection_lost"
    });
  });
});

describe("the ClamAV adapter: the age of the signatures", () => {
  test("signatures up to the limit may judge; older ones judge nothing", async () => {
    const young = await fakeClamd({ version: versionAged(6.9) });

    expect(await createClamdFileScanner(young.settings).scan(SOUND)).toEqual({
      verdict: "clean"
    });

    const old = await fakeClamd({ version: versionAged(7.1) });
    const scanner = createClamdFileScanner(old.settings);
    const outdated = {
      verdict: "unavailable",
      reason: "signatures_outdated",
      scannerDown: true
    } as const;

    expect(await scanner.scan(SOUND)).toEqual(outdated);
    expect(await scanner.scan(EICAR)).toEqual(outdated);
    // The file was never sent.
    expect(old.commands).toEqual(["zVERSION"]);
  });

  test("an age that cannot be read, or lies in the future, judges nothing", async () => {
    for (const version of [
      "ClamAV 1.5.5",
      "COMMAND UNAVAILABLE",
      "ClamAV 1.5.5/28210/yesterday",
      "ClamAV 1.5.5/28210/Sun Foo 13 07:24:01 2026",
      versionAged(-2)
    ]) {
      const daemon = await fakeClamd({ version });

      expect(await createClamdFileScanner(daemon.settings).scan(SOUND)).toEqual(
        {
          verdict: "unavailable",
          reason: "signatures_age_unknown",
          scannerDown: true
        }
      );
      expect(daemon.files).toHaveLength(0);
    }
  });

  test("the date is read with one and with two digits for the day", () => {
    expect(signatureTimeOf("ClamAV 1.5.5/28210/Sun Dec 13 07:24:01 2026")).toBe(
      Date.UTC(2026, 11, 13, 7, 24, 1)
    );
    expect(signatureTimeOf("ClamAV 1.5.5/28199/Tue Dec  1 07:24:01 2026")).toBe(
      Date.UTC(2026, 11, 1, 7, 24, 1)
    );
  });
});

describe("the scanner of the environment", () => {
  const complete = {
    SSK_CLAMD_HOST: "clamav",
    SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS: "7"
  };

  test("without a host there is no scanner, and every file is held", async () => {
    expect(resolveSskFileScanner({})).toBe(unconfiguredFileScanner);
    expect(resolveSskFileScanner({ SSK_CLAMD_HOST: "  " })).toBe(
      unconfiguredFileScanner
    );
    expect(await unconfiguredFileScanner.scan(SOUND)).toEqual({
      verdict: "unavailable",
      reason: "no_scanner_configured",
      scannerDown: true
    });
  });

  test("a complete configuration uses the daemon", () => {
    expect(resolveSskFileScanner(complete).name).toBe("clamd");
    expect(
      resolveSskFileScanner({ ...complete, SSK_CLAMD_PORT: "3311" }).name
    ).toBe("clamd");
  });

  test("an age limit that is missing or makes no sense holds every file", async () => {
    for (const limit of [undefined, "", "0", "-1", "1.5", "366", "seven"]) {
      const scanner = resolveSskFileScanner({
        ...complete,
        SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS: limit
      });

      expect(await scanner.scan(SOUND)).toEqual({
        verdict: "unavailable",
        reason: "signature_age_limit_missing",
        scannerDown: true
      });
    }
  });

  test("a port that makes no sense holds every file", async () => {
    for (const port of ["0", "65536", "http"]) {
      expect(
        await resolveSskFileScanner({ ...complete, SSK_CLAMD_PORT: port }).scan(
          SOUND
        )
      ).toMatchObject({ reason: "scanner_port_invalid", scannerDown: true });
    }
  });

  test("config:validate reports half a configuration", () => {
    const about = (env: Record<string, string>) =>
      validateEnv(env).filter((problem) =>
        problem.startsWith("SSK_CLAMD_HOST")
      );

    expect(about({ SSK_CLAMD_HOST: "clamav" })).toEqual([
      expect.stringContaining("signature_age_limit_missing")
    ]);
    expect(about({ ...complete, SSK_CLAMD_PORT: "http" })).toEqual([
      expect.stringContaining("scanner_port_invalid")
    ]);
    expect(about(complete)).toEqual([]);
    expect(about({})).toEqual([]);
  });
});

describe("ops/ssk/clamd.conf, the configuration the daemon is deployed with", () => {
  const settings = new Map(
    readFileSync(join(import.meta.dir, "../../../ops/ssk/clamd.conf"), "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.startsWith("#"))
      .map((line) => {
        const [name, ...value] = line.trim().split(/\s+/);

        return [name!, value.join(" ")] as const;
      })
  );

  test("a file that was not examined in full is reported", () => {
    expect(settings.get("AlertExceedsMax")).toBe("yes");
  });

  test("the largest upload fits, and the daemon's time limit ends before ours", () => {
    expect(Number(settings.get("StreamMaxLength"))).toBeGreaterThanOrEqual(
      MAX_SIGNED_FILE_BYTES
    );
    expect(Number(settings.get("MaxScanTime"))).toBeGreaterThan(0);
    expect(Number(settings.get("MaxScanTime"))).toBeLessThan(
      CLAMD_SCAN_TIMEOUT_MS
    );
  });

  test("nobody on the socket can stop the daemon or keep it loading, and its version can be read", () => {
    expect(settings.get("EnableShutdownCommand")).toBe("no");
    expect(settings.get("EnableReloadCommand")).toBe("no");
    expect(settings.get("EnableVersionCommand") ?? "yes").toBe("yes");
    expect(settings.get("TCPSocket")).toBe("3310");
  });
});
