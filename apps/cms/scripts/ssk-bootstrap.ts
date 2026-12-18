/**
 * ssk-bootstrap.ts - `bun run ssk:bootstrap -- --plan=<file|-> [--apply]`
 * (Satu Sehat Kobar, issue S1/26).
 *
 * Creates the first units of a tenant (the dinas, the UPTDs, the puskesmas) and,
 * optionally, gives the first institution administrator the role `ssk_admin_lembaga`.
 * No role holds the all-units scope of `ssk.units.manage`, so these units cannot be made
 * through the API (`docs/ssk/runbook-operasi.md`, section "Bootstrap").
 *
 * An operator command, never a scheduled job. It must run with the OWNER connection of
 * the deployment, which is what the `migrate` service holds:
 *
 *   docker compose ... --profile migrate run --rm -T migrate \
 *     bun scripts/ssk-bootstrap.ts --plan=- --apply < plan.json
 *
 * The plan (see `src/modules/ssk/domain/bootstrap-plan.ts`) is the operator's own file
 * and is never committed. Without `--apply` the run is a dry run: the same statements run
 * and are rolled back, and the report says what an apply would do. A plan with any
 * conflict writes nothing. Re-running an applied plan changes nothing.
 *
 * Exit codes: 0 done (or dry run clean), 1 refused because of a conflict, 64 bad usage or
 * a plan that does not pass the checks, 78 wrong connection or unknown tenant.
 */
import { readFile } from "node:fs/promises";

import { getDatabaseClient } from "../src/lib/database/client";
import {
  BootstrapError,
  runBootstrap
} from "../src/modules/ssk/application/bootstrap";
import { parseBootstrapPlan } from "../src/modules/ssk/domain/bootstrap-plan";

function option(name: string): string | undefined {
  const prefix = `--${name}=`;

  return process.argv
    .find((arg) => arg.startsWith(prefix))
    ?.slice(prefix.length);
}

async function readPlanText(source: string): Promise<string> {
  return source === "-"
    ? await Bun.stdin.text()
    : await readFile(source, "utf8");
}

/** What an operator does about each refusal; fixed text, never the error object. */
const BOOTSTRAP_ERROR_HINTS = {
  wrong_connection:
    "Run this with the owner connection of the deployment (the migrate service): the application and worker roles cannot write the first units.",
  tenant_not_found: "No tenant has that code.",
  tenant_not_active: "The tenant is not active."
} as const;

async function main(): Promise<number> {
  const source = option("plan");
  const apply = process.argv.includes("--apply");

  if (!source) {
    console.error(
      "usage: bun run ssk:bootstrap -- --plan=<file | -> [--apply]   (no --apply: dry run)"
    );

    return 64;
  }

  let raw: unknown;

  try {
    raw = JSON.parse(await readPlanText(source));
  } catch {
    // The plan is read before the database is touched; the cause is not echoed (it may quote the file).
    console.error(
      "ssk:bootstrap: the plan is not readable JSON; nothing was changed."
    );

    return 64;
  }

  const parsed = parseBootstrapPlan(raw);

  if (!parsed.ok) {
    console.error(
      "ssk:bootstrap: the plan does not pass; nothing was changed."
    );

    for (const error of parsed.errors) {
      console.error(`  - ${error}`);
    }

    return 64;
  }

  try {
    const report = await runBootstrap(getDatabaseClient(), parsed.plan, {
      apply
    });

    console.log(
      `ssk:bootstrap ${report.mode === "apply" ? "APPLY" : "DRY-RUN"}: ${
        report.conflicts.length > 0
          ? `REFUSED (${report.conflicts.join(", ")}); nothing was written`
          : report.mode === "apply"
            ? `${report.counts.written} row(s) written`
            : "no conflict; nothing was written"
      }`
    );

    for (const unit of report.units) {
      console.log(
        `  unit ${unit.key}: ${unit.action}${unit.reason ? ` (${unit.reason})` : ""}`
      );
    }

    if (report.admin.requested) {
      console.log(
        `  institution admin: role ${report.admin.roleCreated ? "created" : "present"}, ` +
          `${report.admin.permissionsGranted} permission(s) granted, ` +
          `${report.admin.assigned ? "assigned" : "already assigned"}`
      );

      if (report.admin.employedInUnit === false) {
        console.warn(
          "  warning: that user has no active employment in an SSK unit yet; " +
            "the role reaches nothing until HR places the user in a unit."
        );
      }
    }

    if (report.mode === "dry_run" && report.conflicts.length === 0) {
      console.log("  re-run with --apply to write.");
    }

    return report.conflicts.length > 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof BootstrapError) {
      console.error(`ssk:bootstrap: ${error.code}.`);
      console.error(BOOTSTRAP_ERROR_HINTS[error.code]);

      return 78;
    }

    throw error;
  }
}

if (import.meta.main) {
  const code = await main();

  process.exit(code);
}
