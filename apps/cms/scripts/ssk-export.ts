/**
 * ssk-export.ts - `bun run ssk:export -- --tenant-id=<uuid> --operator-id=<uuid> --out=<folder>`
 * (Satu Sehat Kobar, issue S1/24, EXIT-001; ADR-SSK-0016).
 *
 * The exit export of one tenant: a CSV per table, a JSON file per frozen snapshot, the
 * signed originals with their SHA-256, a manifest and a `SHA256SUMS` list, written into
 * a NEW folder (`docs/ssk/blueprint.md` section 8; format and limits in
 * `src/modules/ssk/application/exit-export.ts`). Run by the appointed operator, never on a
 * timer. The folder carries the costs and the full employee numbers: it is confidential.
 *
 * Runs as its own database role, `awcms_ssk_export` (`sql/9027`), connected through
 * `SSK_EXPORT_DATABASE_URL`. The role has no login until the operator gives it one for the
 * run and takes it back right after (`docs/ssk/penerapan.md` section 14). Fails closed:
 *   - without that connection, or next to a shared login, the job refuses to start;
 *   - `--operator-id` is the tenant user who runs the export. It is written to the audit, and
 *     an id that is not an active user of the tenant stops the export before anything is read;
 *   - without `SSK_FILE_STORE_DIR` nothing is read (the signed originals live there);
 *   - an existing output folder is never written over;
 *   - a folder that is not a sound copy is removed, not kept;
 *   - a run that is stopped (SIGINT, SIGTERM) removes its folder too, and says so in the audit.
 *
 * Exit code: 0 complete, non-zero otherwise, as every job of this repository; the telemetry
 * `status` says `partial` (a clean original could not be written, a scan still waits for the
 * scanner, or a letter or a round differs from its recorded fingerprint) or `failed`. 64 is
 * bad usage, 1 also a refused connection.
 *
 * Check a copy later, anywhere, with `bun run ssk:export:verify -- --dir=<folder>`.
 */
import {
  applyJobExitCode,
  formatJobOutcomeLine,
  isJobResultOk,
  parseJobCliArgs,
  type JobHandlerResult,
  printJobTelemetry,
  runJob,
  writeJobTelemetry
} from "../src/lib/jobs/job-runner";
import { logScriptFailure } from "../src/lib/logging/error-log";
import { exportTenant } from "../src/modules/ssk/application/exit-export";
import {
  assertConnectedAsExportRole,
  assertNoSharedLogins,
  openExportDatabaseClient
} from "../src/modules/ssk/infrastructure/export-database-client";
import { resolveSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

/**
 * The 15 minutes of an ordinary job would end the export of a large office every time. An
 * operator watches this one, so the limit is there only for a run that hangs.
 */
const TIMEOUT_MS = 4 * 60 * 60 * 1000;

function option(name: string): string | undefined {
  const prefix = `--${name}=`;

  return process.argv
    .find((arg) => arg.startsWith(prefix))
    ?.slice(prefix.length);
}

async function main() {
  const tenantId = option("tenant-id");
  const operatorId = option("operator-id");
  const outDir = option("out");

  if (!tenantId || !operatorId || !outDir) {
    console.error(
      "usage: bun run ssk:export -- --tenant-id=<uuid> --operator-id=<tenant user uuid> --out=<new folder> [--dry-run] [--json-output=<file>]"
    );
    process.exit(64);
  }

  const cliOptions = parseJobCliArgs(process.argv.slice(2));
  let sql: Bun.SQL | undefined;
  let running: ReturnType<typeof exportTenant> | undefined;

  try {
    try {
      assertNoSharedLogins();
      sql = openExportDatabaseClient();
      await assertConnectedAsExportRole(sql);
    } catch (error) {
      // tx-swallow-ok: pooled client, not a transaction; the run ends here with a failure code.
      logScriptFailure("ssk:export REFUSED", error);
      process.exitCode = 1;

      return;
    }

    const connection = sql;
    const result = await runJob(
      {
        name: "ssk:export",
        description:
          "Writes the exit export of one tenant (CSV per table, JSON per snapshot, signed originals with SHA-256, manifest) into a new folder.",
        timeoutMs: TIMEOUT_MS,
        handler: async (ctx): Promise<JobHandlerResult> => {
          const resolution = resolveSskFileStore();

          if (!resolution.configured) {
            throw new Error(
              "No private file store is configured (SSK_FILE_STORE_DIR); nothing was read."
            );
          }

          if (ctx.dryRun) {
            return {
              status: "success" as const,
              itemCounts: { tablesPlanned: 0 },
              detail: "dry-run: nothing was read and nothing was written."
            };
          }

          running = exportTenant(connection, tenantId, {
            store: resolution.store,
            operatorId,
            outDir,
            signal: ctx.signal
          });

          const exported = await running;

          console.log(
            `ssk:export ${exported.status}: ${exported.counts.rows} row(s) in ${exported.counts.tables} table(s), ${exported.counts.snapshots} snapshot(s), ${exported.counts.filesWritten}/${exported.counts.files} signed original(s).`
          );
          console.log(`export id:        ${exported.exportId}`);
          console.log(`folder:           ${exported.outDir}`);
          console.log(`manifest sha256:  ${exported.manifestSha256}`);
          console.log(
            "Keep the manifest SHA-256 somewhere other than the folder: it is what proves, later, that the manifest was not rewritten together with SHA256SUMS."
          );

          return {
            status:
              exported.status === "complete"
                ? ("success" as const)
                : ("partial" as const),
            itemCounts: {
              tables: exported.counts.tables,
              rows: exported.counts.rows,
              snapshots: exported.counts.snapshots,
              snapshotsMismatched: exported.counts.snapshotsMismatched,
              files: exported.counts.files,
              filesWritten: exported.counts.filesWritten,
              filesWithheldNotClean: exported.counts.filesWithheldNotClean,
              filesMissing: exported.counts.filesMissing,
              filesMismatched: exported.counts.filesMismatched,
              pendingLive: exported.counts.pendingLive
            },
            detail:
              exported.status === "partial"
                ? "Not everything is there as recorded: the manifest names each signed original that was not written and why, and ssk:export:verify names each letter or round that differs from its recorded fingerprint."
                : undefined
          };
        }
      },
      { sql: connection, dryRun: cliOptions.dryRun }
    );

    printJobTelemetry(result);
    await writeJobTelemetry(result, cliOptions.jsonOutputPath);

    if (!isJobResultOk(result)) {
      console.error(formatJobOutcomeLine(result));
    }

    applyJobExitCode(result);
  } finally {
    // A stopped run is reported at once, while the export is still removing its folder and
    // writing its audit row. Both must end before the connection does.
    await running?.catch(() => undefined);
    await sql?.close({ timeout: 1 });
  }
}

if (import.meta.main) {
  await main();
}
