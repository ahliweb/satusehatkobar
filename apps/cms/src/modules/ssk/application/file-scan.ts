/**
 * Scanning the uploaded files of one tenant (S1/21; REQ-027, THR-011, ADR-SSK-0008,
 * ALG-002). Runs in the background job `ssk:files:scan` as the role `awcms_worker`,
 * which holds no acting user: it is the one seat the database lets write a scan result
 * (`sql/9024`, `sql/9025`).
 *
 * One file, in this order, and every step can only keep a file out of service:
 *
 *   1. read the bytes from the private store; an object that is gone, or whose SHA-256
 *      no longer matches the one on record, is `rejected`; a store that cannot be
 *      reached stops the run and changes nothing;
 *   2. the type is judged again from the content, then the structural pre-check
 *      (`inspectPdf`) refuses scripts, launch actions, embedded files and encryption;
 *   3. only then the scanner is asked. `clean` is the only verdict that opens the file;
 *      `infected` rejects it; `unavailable`, and anything the adapter throws, leaves it
 *      `pending`: held, never served, asked again on the next run.
 *
 * The scanner is called OUTSIDE any database transaction (no call to the outside inside
 * one). The result is then written in a short transaction of its own that re-reads the
 * file under a lock: a file that is no longer pending, was superseded, or belongs to a
 * document that is no longer live is skipped. A clean file supersedes the older live
 * files of its document and moves the document from `issued` to `signed`, in the same
 * transaction, so the status and the file never disagree.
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
  /** Left pending because the scanner could not answer. */
  held: number;
  /** Documents moved from `issued` to `signed`. */
  signed: number;
  /** Skipped because the file or its document changed while it was being examined. */
  skipped: number;
  /** The run stopped early because the store could not be read. */
  storeUnavailable: boolean;
};

export const emptyScanCounts = (): ScanCounts => ({
  examined: 0,
  clean: 0,
  rejected: 0,
  held: 0,
  signed: 0,
  skipped: 0,
  storeUnavailable: false
});

type Candidate = {
  id: string;
  storage_key: string;
  file_sha256: string;
};

type Decision =
  | { result: "clean"; reason: null }
  | { result: "rejected"; reason: string }
  | { result: "held"; reason: string };

/** Examines the bytes of one candidate; no database access. */
export async function examine(
  bytes: Uint8Array | null,
  recordedSha256: string,
  scanner: SskFileScanner
): Promise<Decision> {
  if (bytes === null) {
    return { result: "rejected", reason: "object_missing" };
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
        return { result: "held", reason: codeOf(answer.reason, "unavailable") };
    }
  } catch {
    // A scanner that throws did not say clean.
    return { result: "held", reason: "scanner_error" };
  }
}

/** A reason is stored as a short code; anything else becomes the fallback. */
function codeOf(value: string, fallback: string): string {
  return /^[a-z][a-z0-9_]{0,63}$/.test(value) ? value : fallback;
}

export async function scanPendingFilesForTenant(
  sql: Bun.SQL,
  tenantId: string,
  deps: { store: SskFileStore; scanner: SskFileScanner; batchLimit?: number }
): Promise<ScanCounts> {
  const counts = emptyScanCounts();
  const candidates = await withTenantOrThrow(
    sql,
    tenantId,
    async (tx) =>
      (await tx`
        SELECT f.id, f.storage_key, f.file_sha256
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        WHERE f.tenant_id = ${tenantId}
          AND f.scan_status = 'pending' AND f.superseded_at IS NULL
          AND d.status IN ('issued', 'signed')
        ORDER BY f.created_at, f.id
        LIMIT ${deps.batchLimit ?? 50}
      `) as Candidate[],
    { workClass: "background_sync" }
  );

  for (const candidate of candidates) {
    let bytes: Uint8Array | null;

    try {
      bytes = await deps.store.get(
        candidate.storage_key,
        MAX_SIGNED_FILE_BYTES
      );
    } catch (error) {
      if (error instanceof SskFileStoreError) {
        counts.storeUnavailable = true;
        log(
          "warning",
          "SSK file scan stopped: the private store cannot be read.",
          {
            tenantId,
            scanner: deps.scanner.name
          }
        );
        break;
      }

      throw error;
    }

    counts.examined += 1;

    const decision = await examine(bytes, candidate.file_sha256, deps.scanner);

    if (decision.result === "held") {
      counts.held += 1;
      continue;
    }

    const applied = await applyDecision(sql, tenantId, candidate.id, decision);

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

  if (counts.held > 0) {
    log(
      "warning",
      "SSK files are held in quarantine: the scanner could not give a verdict.",
      { tenantId, held: counts.held, scanner: deps.scanner.name }
    );
  }

  return counts;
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
      const rows = (await tx`
        SELECT f.document_id, d.status AS document_status
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        WHERE f.tenant_id = ${tenantId} AND f.id = ${fileId}::uuid
          AND f.scan_status = 'pending' AND f.superseded_at IS NULL
        FOR UPDATE OF f, d
      `) as { document_id: string; document_status: string }[];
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

        return "signed" as const;
      }

      return "recorded" as const;
    },
    { workClass: "background_sync" }
  );
}
