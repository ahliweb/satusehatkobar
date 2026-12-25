/**
 * The exit export of one tenant (EXIT-001, `docs/ssk/blueprint.md` section 8; issue
 * S1/24). It writes the records a district health office would need to carry on without
 * this application into one folder:
 *
 *   tables/<table>.csv                 one CSV per table (UTF-8, header row, CRLF)
 *   snapshots/<kind>/<row id>.json     one JSON file per frozen snapshot
 *   logos/<row id>.png or .jpg         the logos of the letterhead, as they were uploaded
 *   files/<document id>/<file id>.pdf  the signed originals, byte for byte
 *   manifest.json                      what was written: rows, bytes, SHA-256, what was left out
 *   SHA256SUMS                         `sha256sum -c` compatible, covers every file above
 *
 * It runs as a database role of its own, `awcms_ssk_export` (ADR-SSK-0016, `sql/9027`), so
 * what it may read is decided by the database: the tenant isolation policy plus the
 * column-level grants of that role. The folder carries the costs and the full employee
 * numbers, the written exception of REQ-034 and REQ-035, and is confidential as a whole.
 * What stays out is in `EXIT_NOT_EXPORTED`, and the manifest repeats it.
 *
 * The operator who runs it is named and must be an active user of the tenant, or nothing is
 * read. That is a declaration checked against the tenant, not a login: what guards the data
 * is the connection string of the role.
 *
 * Reads happen in one `REPEATABLE READ`, read-only transaction, so the tables agree with
 * each other. It hands over some hundred rows at a time and the pictures of the logos one by
 * one, and each batch is written before the next is read. What an export keeps in memory for
 * long is a line per file, for the manifest, and not what the files hold.
 *
 * The folder is written under a `.partial` name, checked by the same verification the
 * operator can run offline (`application/exit-export-verify.ts`), and renamed to its final
 * name only when the copy is sound; a failure removes it, and says so when it cannot. Nothing
 * is ever written over an existing folder. Every export is audited: one row when it starts
 * and one when it ends (`ssk.export.*`), with the operator's id, codes and counts only
 * (REQ-036).
 */
import { createHash, randomUUID } from "node:crypto";
import {
  appendFile,
  lstat,
  mkdir,
  rename,
  rm,
  writeFile
} from "node:fs/promises";
import path from "node:path";

import { fetchActiveTenants } from "../../../lib/jobs/batching";
import { withTenantOrThrow } from "../../../lib/database/tenant-context";
import type { CanonicalValue } from "../domain/duty-order-snapshot";
import {
  checksumList,
  CSV_NEUTRALISATION_NOTE,
  csvDocument,
  csvRows,
  EXIT_FORMAT,
  EXIT_FORMAT_VERSION,
  EXIT_SCOPE_CODE,
  isUuid,
  picturePath,
  sha256OfBytes,
  sha256OfText,
  snapshotText,
  type ExitManifest,
  type ManifestFile,
  type ManifestSnapshot,
  type ManifestTable
} from "../domain/exit-export";
import {
  EXIT_NOT_EXPORTED,
  EXIT_TABLES,
  exitReadableColumns,
  type ExitTable
} from "../domain/exit-tables";
import { MAX_SIGNED_FILE_BYTES } from "../domain/signed-file";
import { recordExportAudit } from "./ssk-audit-log";
import { SskFileStoreError, type SskFileStore } from "./file-store";
import { verifyExportDirectory } from "./exit-export-verify";

export type ExitExportFailureCode =
  | "tenant_not_active"
  | "operator_not_valid"
  | "output_exists"
  | "output_invalid"
  | "store_unavailable"
  | "verification_failed"
  | "interrupted"
  | "folder_left"
  | "not_audited";

export class ExitExportError extends Error {
  constructor(
    readonly code: ExitExportFailureCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = "ExitExportError";
  }
}

export type ExitExportInput = {
  store: SskFileStore;
  /** The tenant user who runs the export. Named in the audit; must be active and of this tenant (REQ-036). */
  operatorId: string;
  /** The folder to create. It must not exist, and its parent must. */
  outDir: string;
  /** Aborted when the operator stops the run. The export then removes what it wrote. */
  signal?: AbortSignal;
  exportId?: string;
  now?: () => Date;
};

export type ExitExportResult = {
  exportId: string;
  /**
   * `partial` when a clean original could not be written, a scan still waits for the scanner,
   * or a letter or a round differs from the fingerprint the database recorded for it.
   */
  status: "complete" | "partial";
  outDir: string;
  manifestSha256: string;
  counts: {
    tables: number;
    rows: number;
    snapshots: number;
    snapshotsMismatched: number;
    files: number;
    filesWritten: number;
    filesWithheldNotClean: number;
    filesMissing: number;
    filesMismatched: number;
    pendingLive: number;
  };
};

type RowText = Record<string, string | null>;

/** So many rows are in memory at a time. A round with its costs is a few kilobytes. */
const BATCH_ROWS = 500;

const IDENTIFIER = /^[a-z][a-z0-9_]*$/;

for (const entry of EXIT_TABLES) {
  for (const name of [entry.table, ...exitReadableColumns(entry)]) {
    if (!IDENTIFIER.test(name)) {
      throw new Error(`ssk exit export: "${name}" is not a plain identifier`);
    }
  }
}

function stopIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new ExitExportError(
      "interrupted",
      "The export was stopped before it finished; nothing of it was kept."
    );
  }
}

/** The rows of one table, a batch at a time. Its picture is left to {@link readPicture}. */
async function* readRows(
  tx: Bun.TransactionSQL,
  tenantId: string,
  table: ExitTable
): AsyncGenerator<RowText[]> {
  const select = exitReadableColumns(table)
    .filter((column) => column !== table.picture?.column)
    .map((column) => `"${column}"::text AS "${column}"`)
    .join(", ");
  const cursor = `export_${table.table}`;

  // The table, the columns and the order are constants of `domain/exit-tables.ts`
  // checked against a plain identifier pattern above; only the tenant is a value.
  await tx.unsafe(
    `DECLARE ${cursor} NO SCROLL CURSOR FOR SELECT ${select} FROM ${table.table} WHERE tenant_id = $1::uuid ORDER BY ${table.orderBy}`,
    [tenantId]
  );

  for (;;) {
    const rows = (await tx.unsafe(
      `FETCH ${BATCH_ROWS} FROM ${cursor}`
    )) as RowText[];

    if (rows.length === 0) {
      break;
    }

    yield rows;
  }

  await tx.unsafe(`CLOSE ${cursor}`);
}

/** One picture, as base64 on the way here whatever `bytea_output` says. */
async function readPicture(
  tx: Bun.TransactionSQL,
  tenantId: string,
  table: string,
  column: string,
  rowId: string
): Promise<Uint8Array> {
  // The names are the constants checked above.
  const [row] = (await tx.unsafe(
    `SELECT encode("${column}", 'base64') AS "${column}" FROM ${table} WHERE tenant_id = $1::uuid AND id = $2::uuid`,
    [tenantId, rowId]
  )) as RowText[];

  return Buffer.from(row![column]!, "base64");
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);

    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }

    throw error;
  }
}

/** An active user of the tenant itself, not a delegated one: the rule the audit policy of `sql/9027` holds too. */
async function isActiveOperator(
  sql: Bun.SQL,
  tenantId: string,
  operatorId: string
): Promise<boolean> {
  if (!isUuid(operatorId)) {
    return false;
  }

  return withTenantOrThrow(
    sql,
    tenantId,
    async (tx) => {
      const rows = (await tx`
        SELECT id FROM awcms_tenant_users
        WHERE tenant_id = ${tenantId}::uuid AND id = ${operatorId}::uuid
          AND status = 'active' AND principal_kind = 'user'
      `) as { id: string }[];

      return rows.length === 1;
    },
    { workClass: "maintenance" }
  );
}

async function writeAudit(
  sql: Bun.SQL,
  tenantId: string,
  operatorId: string | null,
  event: Parameters<typeof recordExportAudit>[2]
): Promise<void> {
  await withTenantOrThrow(
    sql,
    tenantId,
    async (tx) =>
      recordExportAudit(
        tx,
        { tenantId, operatorId, correlationId: event.exportId },
        event
      ),
    { workClass: "maintenance" }
  );
}

/** Whether the audit has the row; an error from here must not hide the one that ended the export. */
async function auditFailure(
  sql: Bun.SQL,
  tenantId: string,
  operatorId: string,
  event: Parameters<typeof recordExportAudit>[2]
): Promise<boolean> {
  // The second attempt names nobody: the database refuses an operator who was deactivated
  // while the export ran, and the failure must still leave a row.
  for (const actor of [operatorId, null]) {
    try {
      await writeAudit(sql, tenantId, actor, event);

      return true;
    } catch {
      // tx-swallow-ok: pooled client, not a transaction; the write above ran in its own.
    }
  }

  return false;
}

/** Writes a file below `root`, creating the folders it needs; the file is private to its owner. */
async function writeBelow(
  root: string,
  relative: string,
  content: string | Uint8Array
): Promise<{ bytes: number; sha256: string }> {
  const target = path.join(root, relative);

  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await writeFile(target, content, { mode: 0o600, flag: "wx" });

  return typeof content === "string"
    ? {
        bytes: Buffer.byteLength(content, "utf8"),
        sha256: sha256OfText(content)
      }
    : { bytes: content.length, sha256: sha256OfBytes(content) };
}

/** The folder an export writes until its copy is sound and gets the name `outDir`. */
export function unfinishedFolder(outDir: string): string {
  return `${path.resolve(outDir)}.partial`;
}

/** A text file below `root` that grows piece by piece; its size and SHA-256 come at the end. */
async function growBelow(root: string, relative: string, first: string) {
  const sha256 = createHash("sha256");
  let { bytes } = await writeBelow(root, relative, first);

  sha256.update(first, "utf8");

  return {
    async add(text: string): Promise<void> {
      await appendFile(path.join(root, relative), text);
      sha256.update(text, "utf8");
      bytes += Buffer.byteLength(text, "utf8");
    },
    end: () => ({ bytes, sha256: sha256.digest("hex") })
  };
}

/**
 * Writes everything into `staging`: the tables with what belongs to their rows, the originals,
 * the manifest and the checksum list. The lists behind the manifest are as long as the folder
 * has files. They end with this function, before the check makes its own.
 */
async function writeFolder(
  sql: Bun.SQL,
  tenantId: string,
  input: ExitExportInput & { exportId: string; staging: string }
): Promise<{
  manifestSha256: string;
  counts: Omit<ExitExportResult["counts"], "snapshotsMismatched">;
}> {
  const { exportId, staging } = input;
  const tables: ManifestTable[] = [];
  const snapshots: ManifestSnapshot[] = [];
  const files: ManifestFile[] = [];
  const written: { path: string; sha256: string }[] = [];
  // The scan leaves the file of a revoked letter pending for good. It is withheld like
  // any other that is not clean, but nobody waits for it (REQ-027).
  const revoked = new Set<string>();
  const originals: RowText[] = [];

  const track = async (
    relative: string,
    content: string | Uint8Array
  ): Promise<{ bytes: number; sha256: string }> => {
    stopIfAborted(input.signal);

    const result = await writeBelow(staging, relative, content);

    written.push({ path: relative, sha256: result.sha256 });

    return result;
  };

  const writeTable = async (
    tx: Bun.TransactionSQL,
    table: ExitTable
  ): Promise<void> => {
    const relative = `tables/${table.table}.csv`;
    const csv = await growBelow(
      staging,
      relative,
      csvDocument(table.columns, [])
    );
    let count = 0;

    for await (const rows of readRows(tx, tenantId, table)) {
      stopIfAborted(input.signal);
      count += rows.length;
      await csv.add(
        csvRows(
          rows.map((row) => table.columns.map((column) => row[column] ?? null))
        )
      );

      for (const row of rows) {
        if (table.picture) {
          const { column, directory } = table.picture;

          await track(
            picturePath(directory, row.id!, row.media_type!),
            await readPicture(tx, tenantId, table.table, column, row.id!)
          );
        }

        for (const json of table.json ?? []) {
          const raw = row[json.column] ?? null;

          if (raw === null) {
            continue;
          }

          const id = row.id;

          if (!id || !isUuid(id)) {
            throw new Error("ssk exit export: a row has no id");
          }

          const file = `snapshots/${json.directory}/${id}.json`;
          const stored = await track(
            file,
            snapshotText(JSON.parse(raw) as CanonicalValue)
          );

          snapshots.push({
            table: table.table,
            column: json.column,
            rowId: id,
            path: file,
            bytes: stored.bytes,
            sha256: stored.sha256,
            // Of a letter and of a round; the other snapshots have no fingerprint.
            recordedContentSha256: row.content_sha256 ?? null
          });
        }

        if (table.table === "awcms_ssk_documents") {
          if (row.status === "revoked") {
            revoked.add(row.id!);
          }
        } else if (table.table === "awcms_ssk_document_files") {
          originals.push(row);
        }
      }
    }

    const result = csv.end();

    written.push({ path: relative, sha256: result.sha256 });
    tables.push({
      table: table.table,
      file: relative,
      columns: [...table.columns],
      rows: count,
      bytes: result.bytes,
      sha256: result.sha256,
      jsonColumns: (table.json ?? []).map((json) => ({
        column: json.column,
        directory: `snapshots/${json.directory}`
      })),
      picture: table.picture
    });
  };

  await withTenantOrThrow(
    sql,
    tenantId,
    async (tx) => {
      await tx.unsafe(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
      );
      await tx.unsafe("SET LOCAL TIME ZONE 'UTC'");

      for (const table of EXIT_TABLES) {
        stopIfAborted(input.signal);
        await writeTable(tx, table);
      }
    },
    { workClass: "maintenance" }
  );

  let missing = 0;
  let mismatched = 0;
  let pendingLive = 0;
  let notClean = 0;

  for (const row of originals) {
    const fileId = row.id!;
    const documentId = row.document_id!;
    const scanStatus = row.scan_status!;
    const recordedSha256 = row.file_sha256!;
    const superseded = row.superseded_at !== null;
    const entry: ManifestFile = {
      fileId,
      documentId,
      scanStatus,
      superseded,
      recordedSha256,
      byteSize: Number(row.byte_size),
      path: null,
      withheld: null
    };

    if (scanStatus !== "clean") {
      // A file that is not clean has not been checked: its bytes are never handed on.
      entry.withheld = "not_clean";
      notClean += 1;
      pendingLive +=
        scanStatus === "pending" && !superseded && !revoked.has(documentId)
          ? 1
          : 0;
      files.push(entry);
      continue;
    }

    stopIfAborted(input.signal);

    let bytes: Uint8Array | null;

    try {
      bytes = await input.store.get(row.storage_key!, MAX_SIGNED_FILE_BYTES);
    } catch (error) {
      if (error instanceof SskFileStoreError) {
        throw new ExitExportError(
          "store_unavailable",
          "The private file store could not be read."
        );
      }

      throw error;
    }

    if (bytes === null) {
      entry.withheld = "object_missing";
      missing += 1;
    } else if (sha256OfBytes(bytes) !== recordedSha256) {
      entry.withheld = "fingerprint_mismatch";
      mismatched += 1;
    } else {
      entry.path = `files/${documentId}/${fileId}.pdf`;
      await track(entry.path, bytes);
    }

    files.push(entry);
  }

  const rowsTotal = tables.reduce((sum, table) => sum + table.rows, 0);
  const filesWritten = files.filter((file) => file.path !== null).length;
  const manifest: ExitManifest = {
    format: EXIT_FORMAT,
    formatVersion: EXIT_FORMAT_VERSION,
    exportId,
    tenantId,
    exportedAt: (input.now?.() ?? new Date()).toISOString(),
    scope: EXIT_SCOPE_CODE,
    csv: {
      encoding: "UTF-8",
      lineEnding: "CRLF",
      nullCell: "empty",
      emptyTextCell: '""',
      formulaNeutralisation: CSV_NEUTRALISATION_NOTE
    },
    tables,
    snapshots,
    files,
    notExported: Object.entries(EXIT_NOT_EXPORTED).map(([table, reason]) => ({
      table,
      reason
    })),
    totals: {
      rows: rowsTotal,
      snapshots: snapshots.length,
      files: files.length,
      filesWritten
    }
  };
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestResult = await writeBelow(
    staging,
    "manifest.json",
    manifestText
  );

  written.push({ path: "manifest.json", sha256: manifestResult.sha256 });
  await writeBelow(staging, "SHA256SUMS", checksumList(written));

  return {
    manifestSha256: manifestResult.sha256,
    counts: {
      tables: tables.length,
      rows: rowsTotal,
      snapshots: snapshots.length,
      files: files.length,
      filesWritten,
      filesWithheldNotClean: notClean,
      filesMissing: missing,
      filesMismatched: mismatched,
      pendingLive
    }
  };
}

export async function exportTenant(
  sql: Bun.SQL,
  tenantId: string,
  input: ExitExportInput
): Promise<ExitExportResult> {
  if (!isUuid(tenantId)) {
    throw new ExitExportError(
      "tenant_not_active",
      "The tenant id is not a UUID."
    );
  }

  const exportId = input.exportId ?? randomUUID();
  const outDir = path.resolve(input.outDir);
  const staging = unfinishedFolder(outDir);

  if (await pathExists(outDir)) {
    throw new ExitExportError(
      "output_exists",
      "The output folder already exists; an export never writes over anything."
    );
  }

  if (await pathExists(staging)) {
    throw new ExitExportError(
      "output_exists",
      "A leftover `.partial` folder of an earlier export sits next to the output; remove it yourself after looking at it."
    );
  }

  const parent = await lstat(path.dirname(outDir)).catch(() => null);

  if (!parent || !parent.isDirectory()) {
    throw new ExitExportError(
      "output_invalid",
      "The parent of the output folder does not exist."
    );
  }

  const active = await fetchActiveTenants(sql);

  if (!active.some((tenant) => tenant.id === tenantId)) {
    throw new ExitExportError(
      "tenant_not_active",
      "The tenant is not active; nothing was read."
    );
  }

  const { operatorId } = input;

  if (!(await isActiveOperator(sql, tenantId, operatorId))) {
    await writeAudit(sql, tenantId, null, {
      action: "exportFailed",
      exportId,
      attributes: { operationId: "sskExport", reason: "operator_not_valid" }
    });

    throw new ExitExportError(
      "operator_not_valid",
      "The operator is not an active user of this tenant; nothing was read."
    );
  }

  await writeAudit(sql, tenantId, operatorId, {
    action: "exportStarted",
    exportId,
    attributes: {
      operationId: "sskExport",
      scope: EXIT_SCOPE_CODE,
      count: EXIT_TABLES.length
    }
  });

  let stagingCreated = false;

  try {
    await mkdir(staging, { mode: 0o700 });
    stagingCreated = true;

    const { manifestSha256, counts } = await writeFolder(sql, tenantId, {
      ...input,
      exportId,
      staging
    });

    const { issues } = await verifyExportDirectory(staging, () =>
      stopIfAborted(input.signal)
    );

    stopIfAborted(input.signal);

    const damaged = issues.filter((issue) => !issue.contentMismatch).length;

    if (damaged > 0) {
      throw new ExitExportError(
        "verification_failed",
        `The folder written does not verify (${damaged} issue(s)); it was removed.`
      );
    }

    const snapshotsMismatched = issues.length;
    const notAsRecorded =
      counts.filesMissing +
      counts.filesMismatched +
      counts.pendingLive +
      snapshotsMismatched;
    const status = notAsRecorded > 0 ? "partial" : "complete";

    // Before the rename: the database refuses this row when the operator is no longer valid,
    // and a folder with the costs in it must not exist without the row that says so.
    await writeAudit(sql, tenantId, operatorId, {
      action: "exportFinished",
      exportId,
      attributes: {
        operationId: "sskExport",
        scope: EXIT_SCOPE_CODE,
        status,
        count: counts.tables
      }
    });

    await rename(staging, outDir);
    stagingCreated = false;

    return {
      exportId,
      status,
      outDir,
      manifestSha256,
      counts: { ...counts, snapshotsMismatched }
    };
  } catch (error) {
    // Our own half-written folder, created by this run a moment ago: confidential data must
    // not be left behind by a failure. A volume that no longer takes writes keeps it.
    const removed =
      !stagingCreated ||
      (await rm(staging, { recursive: true, force: true }).then(
        () => true,
        () => false
      ));

    const audited = await auditFailure(sql, tenantId, operatorId, {
      action: "exportFailed",
      exportId,
      attributes: {
        operationId: "sskExport",
        reason: error instanceof ExitExportError ? error.code : "export_failed",
        ...(removed ? {} : { status: "folder_left" })
      }
    });

    if (removed && audited) {
      throw error;
    }

    // What is left to the operator counts for more than what went wrong first.
    throw new ExitExportError(
      removed ? "not_audited" : "folder_left",
      [
        removed
          ? "The export did not finish; nothing of it was kept."
          : `The export did not finish and its folder could not be removed: ${staging}. It is confidential: remove it yourself.`,
        ...(audited ? [] : ["The audit could not record it."])
      ].join(" "),
      { cause: error }
    );
  }
}
