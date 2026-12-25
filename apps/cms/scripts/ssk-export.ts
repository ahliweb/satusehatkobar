/**
 * ssk-export.ts - `bun run ssk:export -- --tenant-id=<uuid> --operator-id=<uuid> --out=<folder>`
 * (Satu Sehat Kobar, issue S1/24, EXIT-001; ADR-SSK-0016).
 *
 * The exit export of one tenant: a CSV per table, a JSON file per frozen snapshot, the
 * logos of the letterhead, the signed originals with their SHA-256, a manifest and a
 * `SHA256SUMS` list, written into a NEW folder (`docs/ssk/blueprint.md` section 8; format
 * and limits in `src/modules/ssk/application/exit-export.ts`). Run by the appointed
 * operator, never on a timer. The folder carries the costs and the full employee numbers:
 * it is confidential.
 *
 * Runs as its own database role, `awcms_ssk_export` (`sql/9027`), connected through
 * `SSK_EXPORT_DATABASE_URL`. The role has no login until the operator gives it one for the
 * run and takes it back right after (`docs/ssk/penerapan.md` section 14). Fails closed:
 *   - without that connection, or next to a shared login, the job refuses to start;
 *   - `--operator-id` is the tenant user who runs the export. It is written to the audit, and
 *     an id that is not an active user of the tenant stops the export before anything is read;
 *   - without a private store (`SSK_FILE_STORE_*`) nothing is read (the signed originals live
 *     there);
 *   - an existing output folder is never written over;
 *   - a folder that is not a sound copy is removed, not kept;
 *   - a run that is stopped (Ctrl-C, Ctrl-\, a lost terminal, `docker stop`) removes its
 *     folder too, says so in the audit, and lives until both are done, however many signals
 *     follow; no other export starts before that;
 *   - a folder that cannot be removed is named here and marked in the audit, and a failure
 *     that the audit could not record is told here.
 *
 * Exit code: 0 complete, 1 otherwise; the telemetry `status` says `partial` (a clean original
 * could not be written, a scan still waits for the scanner, or a letter or a round differs
 * from its recorded fingerprint), `failed`, `terminated`, `timeout` or `skipped` (another
 * export is still running, and this one wrote nothing). 64 is bad usage, 1 also a refused
 * connection.
 *
 * Check a copy later, anywhere, with `bun run ssk:export:verify -- --dir=<folder>`.
 */
import {
  formatJobOutcomeLine,
  parseJobCliArgs,
  type JobHandlerResult,
  printJobTelemetry,
  runJob,
  writeJobTelemetry
} from "../src/lib/jobs/job-runner";
import { logScriptFailure } from "../src/lib/logging/error-log";
import { safeErrorDetail } from "../src/lib/logging/error-sanitizer";
import {
  exportTenant,
  unfinishedFolder
} from "../src/modules/ssk/application/exit-export";
import {
  assertConnectedAsExportRole,
  assertNoSharedLogins,
  openExportDatabaseClient
} from "../src/modules/ssk/infrastructure/export-database-client";
import { requireSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

/**
 * The 15 minutes of an ordinary job would end the export of a large office every time. An
 * operator watches this one, so the limit is there only for a run that hangs.
 */
const TIMEOUT_MS = 4 * 60 * 60 * 1000;

/**
 * Ctrl-C, `docker stop`, a terminal that was lost, and Ctrl-\. The last one ends a process
 * with a core dump: a server that keeps those would hold the exported rows on its own disk.
 */
const STOP_SIGNALS: NodeJS.Signals[] = [
  "SIGINT",
  "SIGTERM",
  "SIGHUP",
  "SIGQUIT"
];

/**
 * Keeps the process alive through every stop signal until the returned function is called.
 * The job runner aborts the run on the first one and then lets go of them all, while the
 * folder is still being removed. A second one follows easily: the terminal sends a Ctrl-C to
 * the whole group, and `bun run` passes it on to this process once more. The folder is named
 * at once: a database or a store that no longer answers can keep it there for good.
 */
function outliveStopSignals(folder: string): () => void {
  let told = false;
  const tell = () => {
    if (!told) {
      told = true;
      console.error(
        `ssk:export is stopping. Its folder is ${folder}. Wait until this command ends: its last lines say what became of it.`
      );
    }
  };

  for (const name of STOP_SIGNALS) {
    process.on(name, tell);
  }

  return () => {
    for (const name of STOP_SIGNALS) {
      process.off(name, tell);
    }
  };
}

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
        // For as long as a stopped export still has its folder.
        lockReleaseGraceMs: TIMEOUT_MS,
        handler: async (ctx): Promise<JobHandlerResult> => {
          const store = requireSskFileStore();

          if (ctx.dryRun) {
            return {
              status: "success" as const,
              itemCounts: { tablesPlanned: 0 },
              detail: "dry-run: nothing was read and nothing was written."
            };
          }

          const release = outliveStopSignals(unfinishedFolder(outDir));

          running = exportTenant(connection, tenantId, {
            store,
            operatorId,
            outDir,
            signal: ctx.signal
          }).finally(release);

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
      {
        sql: connection,
        dryRun: cliOptions.dryRun,
        terminationSignals: STOP_SIGNALS
      }
    ).catch((error: unknown) => {
      // The runner cannot let go of its lock on a connection that was lost, and throws that
      // instead of its result.
      logScriptFailure("ssk:export", error);

      return null;
    });

    if (result) {
      printJobTelemetry(result);
      await writeJobTelemetry(result, cliOptions.jsonOutputPath);

      // A job on a timer may skip a run, because the next one makes up for it. Nothing makes
      // up for a skipped export, so only a complete one ends with 0.
      if (result.status !== "success") {
        console.error(formatJobOutcomeLine(result));
        process.exitCode = 1;
      }
    }

    // A stopped run is reported at once, while the export is still removing its folder. What
    // became of the folder can only be said after that.
    if (!result || ["terminated", "timeout"].includes(result.status)) {
      await running?.then(
        (exported) =>
          console.error(
            `ssk:export: the export had already ended: its folder is kept, ${exported.outDir}`
          ),
        (error) => console.error(`ssk:export: ${safeErrorDetail(error)}`)
      );
    }
  } finally {
    // The folder and the audit row are settled before the connection closes.
    await running?.catch(() => undefined);
    await sql?.close({ timeout: 1 });
  }
}

if (import.meta.main) {
  await main();
}
