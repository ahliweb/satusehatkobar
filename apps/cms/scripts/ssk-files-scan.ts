/**
 * ssk-files-scan.ts - `bun run ssk:files:scan` (Satu Sehat Kobar, issue S1/21).
 * Internal worker entrypoint, run by an operator or on a schedule the owner sets. Runs
 * as the least-privilege `awcms_worker` role (grants in `sql/9025`), never as a user.
 *
 * For every active tenant it takes the signed scans that are still `pending`, examines
 * them (docs in `src/modules/ssk/application/file-scan.ts`) and writes the result: a
 * clean file moves its document from `issued` to `signed`; a file with a script, an
 * embedded file or a missing object is `rejected`; a file the scanner could not judge
 * stays `pending`, held in quarantine and never served.
 *
 * Fails closed:
 *   - with no private store configured (`SSK_FILE_STORE_DIR`) the run ends `failed`
 *     (it throws before it reads anything) and touches nothing;
 *   - with no scanner (`SSK_CLAMD_*` unset or incomplete, the daemon out of reach, its
 *     signatures too old) the run still rejects files that fail the structural pre-check,
 *     leaves every other file pending, and ends `partial` with the count held and the
 *     reason, so the operator sees that files are waiting and why.
 */
import { getWorkerDatabaseClient } from "../src/lib/database/client";
import { fetchActiveTenants } from "../src/lib/jobs/batching";
import {
  applyJobExitCode,
  formatJobOutcomeLine,
  isJobResultOk,
  parseJobCliArgs,
  printJobTelemetry,
  runJob,
  writeJobTelemetry
} from "../src/lib/jobs/job-runner";
import {
  emptyScanCounts,
  scanPendingFilesForTenant
} from "../src/modules/ssk/application/file-scan";
import { resolveSskFileScanner } from "../src/modules/ssk/infrastructure/file-scanner-resolver";
import { resolveSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

async function main() {
  const sql = getWorkerDatabaseClient();
  const cliOptions = parseJobCliArgs(process.argv.slice(2));

  try {
    const result = await runJob(
      {
        name: "ssk:files:scan",
        description:
          "Scans the pending signed scans of every active tenant; a clean file signs its document, a bad one is rejected, an unjudged one stays held.",
        handler: async (ctx) => {
          const resolution = resolveSskFileStore();

          if (!resolution.configured) {
            // A thrown error is the runner's `failed`: nothing was scanned.
            throw new Error(
              "No private file store is configured (SSK_FILE_STORE_DIR); nothing was scanned."
            );
          }

          const scanner = resolveSskFileScanner();
          const tenants = await fetchActiveTenants(sql);

          if (ctx.dryRun) {
            return {
              status: "success" as const,
              itemCounts: {
                tenantsChecked: tenants.length,
                examined: 0,
                clean: 0,
                rejected: 0,
                held: 0,
                signed: 0,
                skipped: 0
              },
              detail: `dry-run: nothing was scanned (scanner: ${scanner.name}).`
            };
          }

          const total = emptyScanCounts();

          for (const tenant of tenants) {
            if (ctx.signal.aborted) break;

            const counts = await scanPendingFilesForTenant(sql, tenant.id, {
              store: resolution.store,
              scanner,
              signal: ctx.signal
            });

            total.examined += counts.examined;
            total.clean += counts.clean;
            total.rejected += counts.rejected;
            total.held += counts.held;

            for (const [reason, count] of Object.entries(counts.heldReasons)) {
              total.heldReasons[reason] =
                (total.heldReasons[reason] ?? 0) + count;
            }

            total.signed += counts.signed;
            total.skipped += counts.skipped;
            total.storeUnavailable ||= counts.storeUnavailable;
          }

          const trouble = total.storeUnavailable || total.held > 0;
          const reasons = Object.entries(total.heldReasons)
            .map(([reason, count]) => `${reason}: ${count}`)
            .join(", ");

          return {
            status: trouble ? ("partial" as const) : ("success" as const),
            itemCounts: {
              tenantsChecked: tenants.length,
              examined: total.examined,
              clean: total.clean,
              rejected: total.rejected,
              held: total.held,
              signed: total.signed,
              skipped: total.skipped
            },
            detail: total.storeUnavailable
              ? "The private file store could not be read; the run stopped early."
              : total.held > 0
                ? `${total.held} file(s) are held in quarantine: the scanner (${scanner.name}) could not give a verdict (${reasons}).`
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
