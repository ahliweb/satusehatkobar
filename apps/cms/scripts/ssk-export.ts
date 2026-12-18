/**
 * ssk-export.ts - `bun run ssk:export -- --tenant-id=<uuid> --out=<folder>`
 * (Satu Sehat Kobar, issue S1/24, EXIT-001).
 *
 * The exit export of one tenant: a CSV per table, a JSON file per frozen snapshot, the
 * signed originals with their SHA-256, a manifest and a `SHA256SUMS` list, written into
 * a NEW folder (`docs/ssk/blueprint.md` section 8; format and limits in
 * `src/modules/ssk/application/exit-export.ts`). Run by an operator, never on a timer.
 *
 * Runs as the least-privilege `awcms_worker` role (`sql/9026`): it cannot read cost
 * lines, the round parts that hold costs and full employee numbers, or the staff
 * positions, so it cannot export them whatever the arguments. Fails closed:
 *   - without `SSK_FILE_STORE_DIR` nothing is read (the signed originals live there);
 *   - an existing output folder is never written over;
 *   - a folder that does not verify is removed, not kept.
 *
 * Exit code: 0 complete, non-zero otherwise, as every job of this repository; the telemetry
 * `status` says `partial` (a clean original could not be written, or a scan still waits for
 * the scanner) or `failed`. 64 is bad usage.
 *
 * Check a copy later, anywhere, with `bun run ssk:export:verify -- --dir=<folder>`.
 */
import { getWorkerDatabaseClient } from "../src/lib/database/client";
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
import { exportTenant } from "../src/modules/ssk/application/exit-export";
import { resolveSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

function option(name: string): string | undefined {
  const prefix = `--${name}=`;

  return process.argv
    .find((arg) => arg.startsWith(prefix))
    ?.slice(prefix.length);
}

async function main() {
  const tenantId = option("tenant-id");
  const outDir = option("out");

  if (!tenantId || !outDir) {
    console.error(
      "usage: bun run ssk:export -- --tenant-id=<uuid> --out=<new folder> [--dry-run] [--json-output=<file>]"
    );
    process.exit(64);
  }

  const sql = getWorkerDatabaseClient();
  const cliOptions = parseJobCliArgs(process.argv.slice(2));

  try {
    const result = await runJob(
      {
        name: "ssk:export",
        description:
          "Writes the exit export of one tenant (CSV per table, JSON per snapshot, signed originals with SHA-256, manifest) into a new folder.",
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

          const exported = await exportTenant(sql, tenantId, {
            store: resolution.store,
            outDir
          });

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
              maskedValues: exported.counts.maskedValues,
              files: exported.counts.files,
              filesWritten: exported.counts.filesWritten,
              filesWithheldNotClean: exported.counts.filesWithheldNotClean,
              filesMissing: exported.counts.filesMissing,
              filesMismatched: exported.counts.filesMismatched,
              pendingLive: exported.counts.pendingLive
            },
            detail:
              exported.status === "partial"
                ? "Some signed originals were not written (missing, mismatched, or still waiting for the scanner); the manifest lists each with its reason."
                : undefined
          };
        }
      },
      { sql, dryRun: cliOptions.dryRun }
    );

    printJobTelemetry(result);
    await writeJobTelemetry(result, cliOptions.jsonOutputPath);

    if (!isJobResultOk(result)) {
      console.error(formatJobOutcomeLine(result));
    }

    applyJobExitCode(result);
  } finally {
    await sql.close({ timeout: 1 });
  }
}

if (import.meta.main) {
  await main();
}
