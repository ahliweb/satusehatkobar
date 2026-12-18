/**
 * ssk-metrics-check.ts - `bun run ssk:metrics:check` (Satu Sehat Kobar, issue S1/25).
 * Internal worker entrypoint, scheduled by the operator (see `docs/ssk/runbook-operasi.md`).
 * Runs as the least-privilege `awcms_worker` role, never as a user, and writes nothing.
 *
 * For every active tenant it reads the operating signals of `docs/ssk/system-design.md`
 * section 9 (a step open too long, a signed scan waiting for the scanner, an old domain
 * event delivery, refused reads in a burst, a number ledger that disagrees with the
 * letters) and judges them against the limits of `domain/ssk-metrics.ts`. It reports through
 * what the platform already has, with no new service and no new metric name:
 *
 *   - the numbers become `job_run_item_count{jobName="ssk:metrics:check", itemName=...}`
 *     gauges and the outcome `job_run_total{status=...}`, whatever metrics adapter the
 *     deployment registers (the default is a no-op);
 *   - each alert is one structured `warning` log line holding the signal id, the reading
 *     and the limit, and the run ends `partial` with a non-zero exit code, so a cron
 *     wrapper, a log shipper or a synthetic check can raise it.
 *
 * Nothing here sends a message. No alert channel and no recipient exist in the code or
 * the configuration: choosing and connecting one is an operator step.
 *
 * What it reports never holds a name, an employee number or a user id: the numbers are
 * counts and ages, and the one per-user signal is reduced inside the query.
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
  writeJobTelemetry,
  type JobHandlerResult
} from "../src/lib/jobs/job-runner";
import { log } from "../src/lib/logging/logger";
import { collectSskMetrics } from "../src/modules/ssk/application/ssk-metrics";
import {
  SSK_METRIC_KEYS,
  evaluateMetrics,
  mergeMetricSnapshots
} from "../src/modules/ssk/domain/ssk-metrics";

async function main() {
  const sql = getWorkerDatabaseClient();
  const cliOptions = parseJobCliArgs(process.argv.slice(2));

  try {
    const result = await runJob(
      {
        name: "ssk:metrics:check",
        description:
          "Reads the S1 operating signals of every active tenant and ends partial, with one warning per signal, when a limit of the system design is passed.",
        handler: async (ctx): Promise<JobHandlerResult> => {
          const tenants = await fetchActiveTenants(sql);

          if (ctx.dryRun) {
            return {
              status: "success",
              itemCounts: { tenantsChecked: tenants.length, alerts: 0 },
              detail: "dry-run: nothing was read."
            };
          }

          const snapshots = [];

          for (const tenant of tenants) {
            if (ctx.signal.aborted) break;

            snapshots.push(await collectSskMetrics(sql, tenant.id));
          }

          const merged = mergeMetricSnapshots(snapshots);
          const evaluation = evaluateMetrics(merged);

          for (const signal of evaluation.signals.filter((s) => s.alert)) {
            log("warning", "SSK operating signal is past its limit.", {
              signal: signal.id,
              value: signal.value,
              limit: signal.limit,
              unit: signal.unit
            });
          }

          const itemCounts: Record<string, number> = {
            tenantsChecked: snapshots.length,
            alerts: evaluation.alerts.length
          };

          for (const key of SSK_METRIC_KEYS) {
            itemCounts[key] = merged[key];
          }

          return {
            status: evaluation.alerts.length > 0 ? "partial" : "success",
            itemCounts,
            detail:
              evaluation.alerts.length > 0
                ? `Past the limit: ${evaluation.alerts.join(", ")}.`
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
