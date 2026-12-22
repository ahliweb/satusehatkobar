/**
 * `security:readiness` for the role of the exit export and for what `awcms_worker` keeps
 * (ADR-SSK-0016, `sql/9027`, `domain/database-grants.ts`). The checks pass on the migrated
 * database, which holds both roles to their lists column by column, and turn red for every
 * way of widening or narrowing them: a check that was never seen failing proves nothing.
 *
 * Like the checks, it reads the database of `DATABASE_URL`, which must be migrated. Every
 * change is a grant, a role attribute or a policy, reverted in a `finally`; no row is
 * written.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  checkSskExportRole,
  checkSskExportRoleHasNoLogin
} from "../../scripts/lib/ssk-export-role-readiness";
import { checkWorkerSetupRoleGrants } from "../../scripts/security-readiness";
import { SSK_EXPORT_ROLE_NAME as ROLE } from "../../src/modules/ssk/domain/database-grants";
import { integrationEnabled } from "./harness";

const suite = integrationEnabled ? describe : describe.skip;

const AUDIT_POLICY = "awcms_audit_events_ssk_export_insert";
const COST_LINES = "awcms_ssk_duty_order_cost_lines";
const ROUND_PARTS = "awcms_ssk_duty_order_round_parts";

/** The `CREATE POLICY` statement of the audit rows, as the migration has it. */
function auditPolicyStatement(): string {
  const text = readFileSync(
    path.join(import.meta.dir, "../../sql/9027_awcms_ssk_export_role.sql"),
    "utf8"
  );
  const from = text.indexOf(`CREATE POLICY ${AUDIT_POLICY}\n`);
  const end = "\n  );";

  return text.slice(from, text.indexOf(end, from) + end.length);
}

suite("the readiness of the export role (ADR-SSK-0016)", () => {
  let admin: Bun.SQL;

  beforeAll(() => {
    admin = new Bun.SQL(process.env.DATABASE_URL!, { max: 1 });
  });

  afterAll(async () => {
    await admin?.close({ timeout: 1 });
  });

  /** Runs `check` while `change` holds; `revert` runs whatever happens. */
  async function whileChanged(
    change: string,
    revert: string[],
    check: typeof checkSskExportRole
  ) {
    try {
      await admin.unsafe(change);

      return await check();
    } finally {
      for (const statement of revert) {
        await admin.unsafe(statement);
      }
    }
  }

  test("both roles hold exactly their lists on the migrated database, and the export role has no login", async () => {
    for (const check of [
      checkSskExportRole,
      checkSskExportRoleHasNoLogin,
      checkWorkerSetupRoleGrants
    ]) {
      const result = await check();

      expect(result.status, result.evidence).toBe("pass");
    }

    expect((await checkSskExportRole()).severity).toBe("critical");
  });

  const auditRevert = [
    `DROP POLICY IF EXISTS ${AUDIT_POLICY} ON awcms_audit_events`,
    auditPolicyStatement()
  ];

  test.each<[string, string, string[], string]>([
    [
      "a whole table",
      `GRANT SELECT ON awcms_ssk_staff_positions TO ${ROLE}`,
      [`REVOKE ALL ON awcms_ssk_staff_positions FROM ${ROLE}`],
      "table-wide SELECT on awcms_ssk_staff_positions"
    ],
    [
      "one column of the closed table",
      `GRANT SELECT (id) ON awcms_ssk_staff_positions TO ${ROLE}`,
      [`REVOKE ALL (id) ON awcms_ssk_staff_positions FROM ${ROLE}`],
      "over-granted: SELECT awcms_ssk_staff_positions.id"
    ],
    [
      "a column of another module, through PUBLIC",
      "GRANT SELECT (id) ON awcms_identities TO PUBLIC",
      ["REVOKE ALL (id) ON awcms_identities FROM PUBLIC"],
      "over-granted: SELECT awcms_identities.id"
    ],
    [
      "writing to a letter",
      `GRANT UPDATE (status) ON awcms_ssk_documents TO ${ROLE}`,
      [`REVOKE UPDATE (status) ON awcms_ssk_documents FROM ${ROLE}`],
      "over-granted: UPDATE awcms_ssk_documents.status"
    ],
    [
      "a lost column",
      `REVOKE SELECT (amount) ON ${COST_LINES} FROM ${ROLE}`,
      [`GRANT SELECT (amount) ON ${COST_LINES} TO ${ROLE}`],
      `under-granted: SELECT ${COST_LINES}.amount`
    ],
    [
      "the rights of another role",
      `GRANT awcms_app TO ${ROLE}`,
      [`REVOKE awcms_app FROM ${ROLE}`],
      "is a member of awcms_app"
    ],
    [
      "another role that may act as it",
      `GRANT ${ROLE} TO awcms_worker`,
      [`REVOKE ${ROLE} FROM awcms_worker`],
      "has the member awcms_worker"
    ],
    [
      "BYPASSRLS",
      `ALTER ROLE ${ROLE} BYPASSRLS`,
      [`ALTER ROLE ${ROLE} NOBYPASSRLS`],
      `${ROLE} is BYPASSRLS`
    ],
    [
      "INHERIT",
      `ALTER ROLE ${ROLE} INHERIT`,
      [`ALTER ROLE ${ROLE} NOINHERIT`],
      `${ROLE} is INHERIT`
    ],
    [
      "a sequence",
      `GRANT USAGE ON SEQUENCE awcms_abac_policy_version_seq TO ${ROLE}`,
      [`REVOKE USAGE ON SEQUENCE awcms_abac_policy_version_seq FROM ${ROLE}`],
      "over-granted: a privilege on the sequence awcms_abac_policy_version_seq"
    ],
    [
      "a schema it cannot use",
      `REVOKE USAGE ON SCHEMA public FROM ${ROLE}, PUBLIC`,
      [`GRANT USAGE ON SCHEMA public TO ${ROLE}, PUBLIC`],
      "cannot use the schema public"
    ],
    [
      "a SECURITY DEFINER function it reaches through PUBLIC",
      "CREATE FUNCTION awcms_zz_ssk_leak() RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS 'SELECT 1'",
      ["DROP FUNCTION IF EXISTS awcms_zz_ssk_leak()"],
      "awcms_zz_ssk_leak"
    ],
    [
      "no policy on its audit rows",
      `DROP POLICY ${AUDIT_POLICY} ON awcms_audit_events`,
      auditRevert,
      `the policy ${AUDIT_POLICY} on awcms_audit_events is missing`
    ],
    [
      "a wider policy on its audit rows",
      `ALTER POLICY ${AUDIT_POLICY} ON awcms_audit_events WITH CHECK (module_key = 'ssk')`,
      auditRevert,
      `the policy ${AUDIT_POLICY} on awcms_audit_events is not the reviewed one`
    ],
    [
      "a scope policy that binds it again, so that the export would leave costs out",
      `ALTER POLICY awcms_ssk_duty_order_cost_lines_scope ON ${COST_LINES} TO PUBLIC`,
      [
        `ALTER POLICY awcms_ssk_duty_order_cost_lines_scope ON ${COST_LINES} TO awcms_app, awcms_worker`
      ],
      "the export would leave rows out without an error"
    ],
    [
      "a policy that would hide the operator from it",
      "CREATE POLICY awcms_zz_ssk_hide ON awcms_tenant_users AS RESTRICTIVE FOR SELECT USING (false)",
      ["DROP POLICY IF EXISTS awcms_zz_ssk_hide ON awcms_tenant_users"],
      "the restrictive policy awcms_zz_ssk_hide on awcms_tenant_users names no role"
    ],
    [
      "a scope policy that lets go of the worker",
      `ALTER POLICY awcms_ssk_duty_order_round_parts_scope_read ON ${ROUND_PARTS} TO awcms_app`,
      [
        `ALTER POLICY awcms_ssk_duty_order_round_parts_scope_read ON ${ROUND_PARTS} TO awcms_app, awcms_worker`
      ],
      "awcms_ssk_duty_order_round_parts_scope_read must name awcms_app and awcms_worker"
    ]
  ])("%s is found", async (_what, change, revert, mention) => {
    const result = await whileChanged(change, revert, checkSskExportRole);

    expect(result.status).toBe("fail");
    expect(result.evidence).toContain(mention);

    const after = await checkSskExportRole();

    expect(after.status, after.evidence).toBe("pass");
  });

  test("a server that closed the schema to PUBLIC leaves the role its own right to use it", async () => {
    const result = await whileChanged(
      "REVOKE USAGE ON SCHEMA public FROM PUBLIC",
      ["GRANT USAGE ON SCHEMA public TO PUBLIC"],
      checkSskExportRole
    );

    expect(result.status, result.evidence).toBe("pass");
  });

  test("a session that outlives its login is a warning until it is ended", async () => {
    const url = new URL(process.env.DATABASE_URL!);

    url.username = ROLE;
    url.password = randomUUID();
    await admin.unsafe(`ALTER ROLE ${ROLE} LOGIN PASSWORD '${url.password}'`);

    const left = new Bun.SQL(url.toString(), { max: 1 });

    try {
      await left`SELECT 1`;
    } finally {
      await admin.unsafe(`ALTER ROLE ${ROLE} NOLOGIN PASSWORD NULL`);
    }

    try {
      const warned = await checkSskExportRoleHasNoLogin();

      expect(warned).toMatchObject({ status: "fail", severity: "warning" });
      expect(warned.evidence).toContain("1 open session(s)");
      expect(warned.evidence).not.toContain("can log in");

      // The statement the operator is told to run, with a wait for the sessions to be gone.
      await admin.unsafe(
        `SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE usename = '${ROLE}'`
      );
      expect((await checkSskExportRoleHasNoLogin()).status).toBe("pass");
    } finally {
      await left.close({ timeout: 1 }).catch(() => undefined);
    }
  });

  test("a login left behind is a warning of its own, not a wider role", async () => {
    const revert = [`ALTER ROLE ${ROLE} NOLOGIN PASSWORD NULL`];
    const login = `ALTER ROLE ${ROLE} LOGIN`;
    const warned = await whileChanged(
      login,
      revert,
      checkSskExportRoleHasNoLogin
    );

    expect(warned).toMatchObject({ status: "fail", severity: "warning" });
    expect((await whileChanged(login, revert, checkSskExportRole)).status).toBe(
      "pass"
    );
    expect((await checkSskExportRoleHasNoLogin()).status).toBe("pass");
  });

  test.each([
    ["the content of a letter", "awcms_ssk_documents", "content_snapshot"],
    ["a cost", COST_LINES, "amount"],
    ["the identities of a round", ROUND_PARTS, "content"]
  ])("the worker given %s is found", async (_what, table, column) => {
    const result = await whileChanged(
      `GRANT SELECT (${column}) ON ${table} TO awcms_worker`,
      [`REVOKE SELECT (${column}) ON ${table} FROM awcms_worker`],
      checkWorkerSetupRoleGrants
    );

    expect(result.status).toBe("fail");
    expect(result.evidence).toContain(`SELECT on ${table}(${column})`);
    expect((await checkWorkerSetupRoleGrants()).status).toBe("pass");
  });
});
