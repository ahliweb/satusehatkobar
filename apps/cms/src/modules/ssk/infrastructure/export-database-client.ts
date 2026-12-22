/**
 * The connection of `bun run ssk:export` ONLY (ADR-SSK-0016): role `awcms_ssk_export`
 * (`sql/9027`), the one role besides the application that reads the costs and the full
 * employee numbers of a tenant.
 *
 * `SSK_EXPORT_DATABASE_URL` has NO fallback: another login would either be refused by the
 * database halfway or, worse, read more than the export may. A missing value refuses.
 *
 * It is its own file so that no other job's import graph reaches the code that reads this
 * secret (`scripts/jobs-env-allowlist.ts`). Two more refusals, as for the other jobs with a
 * role of their own (`src/lib/database/telegram-engagement-dispatch-client.ts`): the job
 * does not start next to a shared login, and it asks the server who it is before it reads.
 */
import {
  assertConnectedAsDedicatedRole,
  buildDedicatedRoleClient
} from "../../../lib/database/client";
import { SSK_EXPORT_ROLE_NAME } from "../domain/database-grants";

/**
 * Spelled by construction: the job tracer reads a quoted literal of the application
 * login's name as "this job needs that connection", and this file only refuses it.
 */
const SHARED_LOGIN_ENV_NAMES = ["", "WORKER_", "SETUP_"].map(
  (prefix) => `${prefix}DATABASE_URL`
);

/** Throws when a shared-role connection string is in the environment. A blank value counts as absent. */
export function assertNoSharedLogins(
  env: Record<string, string | undefined> = process.env
): void {
  const present = SHARED_LOGIN_ENV_NAMES.filter(
    (name) => (env[name] ?? "").trim() !== ""
  );

  if (present.length > 0) {
    throw new Error(
      `ssk:export refuses to run with a shared database login in its environment (${present.join(", ")}): run it on its own, with SSK_EXPORT_DATABASE_URL only.`
    );
  }
}

/** The export's own connection. The caller closes it. */
export function openExportDatabaseClient(): Bun.SQL {
  // Read by its literal name: `scripts/jobs-env-allowlist.ts` finds the reads that way.
  const databaseUrl = process.env.SSK_EXPORT_DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error(
      `SSK_EXPORT_DATABASE_URL is required (role ${SSK_EXPORT_ROLE_NAME}); there is deliberately no fallback to another login.`
    );
  }

  return buildDedicatedRoleClient(databaseUrl);
}

/** Throws unless the server says this connection logged in as the export role, without SUPERUSER or BYPASSRLS. */
export async function assertConnectedAsExportRole(sql: Bun.SQL): Promise<void> {
  await assertConnectedAsDedicatedRole(sql, SSK_EXPORT_ROLE_NAME, "ssk:export");
}
