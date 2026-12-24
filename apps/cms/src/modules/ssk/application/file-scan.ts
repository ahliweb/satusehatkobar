/**
 * Scanning the uploaded files of one tenant (S1/21; REQ-027, THR-011, ADR-SSK-0008,
 * ALG-002). Runs in the background job `ssk:files:scan` as the role `awcms_worker`,
 * which holds no acting user: it is the one seat the database lets write a scan result
 * (`sql/9024`, `sql/9025`, `sql/9034`).
 *
 * One file, in this order, and every step can only keep a file out of service:
 *
 *   1. read the bytes from the private store. A file whose object is not there is held:
 *      the store may be the wrong one, or not filled yet, and a rejection is final. An
 *      object whose SHA-256 no longer matches the one on record is `rejected`;
 *   2. the type is judged again from the content, then the structural pre-check
 *      (`inspectPdf`) refuses scripts, launch actions, embedded files and encryption;
 *   3. only then the scanner is asked. `clean` is the only verdict that opens the file;
 *      `infected` rejects it; `unavailable`, and anything the adapter throws, leaves it
 *      `pending`: held, never served, asked again on the next run.
 *
 * A run asks about every pending file once, page by page, the newest first. A file nobody
 * can judge stays pending for good, so it must not keep its place in front of the others:
 * neither a page full of such files nor a run cut off by its time limit hides a file that
 * was just uploaded. The run stops early only when the store is out of reach, when the
 * scanner is (the page at hand still gets the pre-check of step 2), or when it is told to.
 *
 * The scanner is called OUTSIDE any database transaction (no call to the outside inside
 * one). The result is then written in a short transaction of its own that re-reads the
 * file under a lock: a file that is no longer pending, was superseded, or belongs to a
 * document that is no longer live is skipped. A clean file supersedes the older live
 * files of its document and moves the document from `issued` to `signed`, and with an ST
 * its duty order, in the same transaction: the file and the two statuses never disagree
 * (`sql/9034` refuses the one without the other).
 */
import { withTenantOrThrow } from "../../../lib/database/tenant-context";
import { log } from "../../../lib/logging/logger";
import { inspectPdf } from "../domain/pdf-inspection";
import {
  judgeSignedFile,
  MAX_SIGNED_FILE_BYTES,
  sha256Hex
} from "../domain/signed-file";
import { SskFileStoreError, type SskFileStore } from "./file-store";
import type { SskFileScanner } from "./file-scanner";

export type ScanCounts = {
  examined: number;
  clean: number;
  rejected: number;
  /** Left pending: the file could not be read, or the scanner could not answer. */
  held: number;
  /** The same files, counted by reason code. */
  heldReasons: Record<string, number>;
  /** Documents moved from `issued` to `signed`. */
  signed: number;
  /** Skipped because the file or its document changed while it was being examined. */
  skipped: number;
  /** Older files were not asked about: the store or the scanner was out of reach. */
  stoppedEarly: boolean;
};

export const emptyScanCounts = (): ScanCounts => ({
  examined: 0,
  clean: 0,
  rejected: 0,
  held: 0,
  heldReasons: {},
  signed: 0,
  skipped: 0,
  stoppedEarly: false
});

/** How many pending files are read from the database at a time. */
const PAGE_SIZE = 50;

/** So many failed reads in a row are the fault of the store, fewer can be that of a file. */
const STORE_FAILURE_LIMIT = 3;

type Candidate = {
  id: string;
  storage_key: string;
  file_sha256: string;
  /** As text: a `Date` would lose the microseconds the next page starts from. */
  created_at: string;
};

type Decision =
  | { result: "clean"; reason: null }
  | { result: "rejected"; reason: string }
  | { result: "held"; reason: string; scannerDown: boolean };

/** Examines the bytes of one candidate; no database access. */
export async function examine(
  bytes: Uint8Array | null,
  recordedSha256: string,
  scanner: SskFileScanner
): Promise<Decision> {
  if (bytes === null) {
    return { result: "held", reason: "object_missing", scannerDown: false };
  }

  if ((await sha256Hex(bytes)) !== recordedSha256) {
    return { result: "rejected", reason: "fingerprint_mismatch" };
  }

  const verdict = judgeSignedFile(bytes);

  if (!verdict.ok) {
    return { result: "rejected", reason: `type_${verdict.reason}` };
  }

  const inspection = inspectPdf(bytes);

  if (!inspection.ok) {
    return { result: "rejected", reason: inspection.reason };
  }

  try {
    const answer = await scanner.scan(bytes);

    switch (answer.verdict) {
      case "clean":
        return { result: "clean", reason: null };
      case "infected":
        return {
          result: "rejected",
          reason: codeOf(answer.reason, "infected")
        };
      default:
        return {
          result: "held",
          reason: codeOf(answer.reason, "unavailable"),
          scannerDown: answer.scannerDown === true
        };
    }
  } catch {
    // A scanner that throws did not say clean.
    return { result: "held", reason: "scanner_error", scannerDown: false };
  }
}

/** A reason is stored as a short code; anything else becomes the fallback. */
function codeOf(value: string, fallback: string): string {
  return /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : fallback;
}

export async function scanPendingFilesForTenant(
  sql: Bun.SQL,
  tenantId: string,
  deps: {
    store: SskFileStore;
    scanner: SskFileScanner;
    pageSize?: number;
    /** Checked before every file; an aborted run keeps what it has written. */
    signal?: AbortSignal;
  }
): Promise<ScanCounts> {
  const counts = emptyScanCounts();
  const pageSize = deps.pageSize ?? PAGE_SIZE;
  let last: Candidate | undefined;
  let goOn = true;
  let scannerDown = false;
  let storeFailures = 0;

  const hold = (candidate: Candidate, reason: string, detail?: string) => {
    counts.held += 1;
    counts.heldReasons[reason] = (counts.heldReasons[reason] ?? 0) + 1;

    // Once the scanner is down only the first file is named: it was being examined when
    // that happened, so it may be the cause.
    if (!scannerDown) {
      log("warning", "SSK file held: it could not be judged.", {
        tenantId,
        fileId: candidate.id,
        reason,
        detail,
        scanner: deps.scanner.name
      });
    }
  };

  while (goOn) {
    const page = await readPendingPage(sql, tenantId, pageSize, last);

    last = page.at(-1);
    goOn = page.length === pageSize;

    for (const candidate of page) {
      if (deps.signal?.aborted) {
        goOn = false;
        break;
      }

      counts.examined += 1;

      let bytes: Uint8Array | null;

      try {
        bytes = await deps.store.get(
          candidate.storage_key,
          MAX_SIGNED_FILE_BYTES
        );
        storeFailures = 0;
      } catch (error) {
        if (!(error instanceof SskFileStoreError)) {
          throw error;
        }

        hold(candidate, "store_unavailable", error.message);
        storeFailures += 1;

        if (storeFailures === STORE_FAILURE_LIMIT) {
          counts.stoppedEarly ||= goOn || candidate !== last;
          goOn = false;
          break;
        }

        continue;
      }

      const decision = await examine(
        bytes,
        candidate.file_sha256,
        deps.scanner
      );

      if (decision.result === "held") {
        hold(candidate, decision.reason);

        if (decision.scannerDown) {
          // The rest of this page still gets the structural pre-check.
          scannerDown = true;
          counts.stoppedEarly ||= goOn;
          goOn = false;
        }

        continue;
      }

      const applied = await applyDecision(
        sql,
        tenantId,
        candidate.id,
        decision
      );

      if (applied === "skipped") {
        counts.skipped += 1;
      } else if (decision.result === "clean") {
        counts.clean += 1;
        counts.signed += applied === "signed" ? 1 : 0;
      } else {
        counts.rejected += 1;
        log("info", "SSK file rejected by the scan.", {
          tenantId,
          fileId: candidate.id,
          reason: decision.reason,
          scanner: deps.scanner.name
        });
      }
    }
  }

  if (counts.held > 0) {
    log("warning", "SSK files are held in quarantine without a verdict.", {
      tenantId,
      held: counts.held,
      reasons: counts.heldReasons,
      stoppedEarly: counts.stoppedEarly,
      scanner: deps.scanner.name
    });
  }

  return counts;
}

/** The pending files after `last` (from the newest when there is none), newest first. */
async function readPendingPage(
  sql: Bun.SQL,
  tenantId: string,
  pageSize: number,
  last: Candidate | undefined
): Promise<Candidate[]> {
  return withTenantOrThrow(
    sql,
    tenantId,
    async (tx) =>
      (await tx`
        SELECT f.id, f.storage_key, f.file_sha256,
               f.created_at::text AS created_at
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        WHERE f.tenant_id = ${tenantId}
          AND f.scan_status = 'pending' AND f.superseded_at IS NULL
          AND d.status IN ('issued', 'signed')
          AND ${
            last
              ? tx`(f.created_at, f.id) < (${last.created_at}::timestamptz, ${last.id}::uuid)`
              : tx`true`
          }
        ORDER BY f.created_at DESC, f.id DESC
        LIMIT ${pageSize}
      `) as Candidate[],
    { workClass: "background_sync" }
  );
}

type Applied = "skipped" | "recorded" | "signed";

async function applyDecision(
  sql: Bun.SQL,
  tenantId: string,
  fileId: string,
  decision: Exclude<Decision, { result: "held" }>
): Promise<Applied> {
  return withTenantOrThrow(
    sql,
    tenantId,
    async (tx) => {
      // The order, then the document, then the file. The issue, the revocation and the
      // upload each lock some of these three, never against this order. The worker locks an
      // `issued` order only (`sql/9034`), which is the only one it writes.
      await tx`
        SELECT o.id
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        JOIN awcms_ssk_duty_orders o
          ON o.tenant_id = d.tenant_id AND o.id = d.duty_order_id
        WHERE f.tenant_id = ${tenantId} AND f.id = ${fileId}::uuid
        FOR UPDATE OF o
      `;

      const rows = (await tx`
        SELECT f.document_id, d.status AS document_status, d.document_type,
               d.duty_order_id
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        WHERE f.tenant_id = ${tenantId} AND f.id = ${fileId}::uuid
          AND f.scan_status = 'pending' AND f.superseded_at IS NULL
        FOR UPDATE OF d, f
      `) as {
        document_id: string;
        document_status: string;
        document_type: string;
        duty_order_id: string;
      }[];
      const row = rows[0];

      if (
        !row ||
        (row.document_status !== "issued" && row.document_status !== "signed")
      ) {
        return "skipped" as const;
      }

      await tx`
        UPDATE awcms_ssk_document_files
        SET scan_status = ${decision.result}, scanned_at = now(),
            scan_reason = ${decision.reason}
        WHERE tenant_id = ${tenantId} AND id = ${fileId}::uuid
      `;

      if (decision.result === "rejected") {
        return "recorded" as const;
      }

      // The replacement is clean: it retires every older live file of the document.
      await tx`
        UPDATE awcms_ssk_document_files
        SET superseded_at = now()
        WHERE tenant_id = ${tenantId} AND document_id = ${row.document_id}::uuid
          AND id <> ${fileId}::uuid AND superseded_at IS NULL
      `;

      if (row.document_status === "issued") {
        await tx`
          UPDATE awcms_ssk_documents SET status = 'signed'
          WHERE tenant_id = ${tenantId} AND id = ${row.document_id}::uuid
            AND status = 'issued'
        `;

        if (row.document_type === "st") {
          await tx`
            UPDATE awcms_ssk_duty_orders SET status = 'signed'
            WHERE tenant_id = ${tenantId} AND id = ${row.duty_order_id}::uuid
              AND status = 'issued'
          `;
        }

        return "signed" as const;
      }

      return "recorded" as const;
    },
    { workClass: "background_sync" }
  );
}
