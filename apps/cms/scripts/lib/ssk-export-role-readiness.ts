/**
 * `security:readiness` for `awcms_ssk_export`, the role of the exit export of Satu Sehat
 * Kobar (`sql/9027`, ADR-SSK-0016). Besides the application it is the only role that reads
 * the costs and the full employee numbers of a tenant, so what it holds is compared
 * exactly, in both directions, with `src/modules/ssk/domain/database-grants.ts`.
 *
 * A file of its own, so that `security-readiness.ts` (upstream's) only lists the two checks.
 */
import { getDatabaseClient } from "../../src/lib/database/client";
import {
  SSK_EXPORT_ROLE_INSERT_COLUMNS,
  SSK_EXPORT_ROLE_NAME,
  SSK_EXPORT_ROLE_READ_COLUMNS,
  type ColumnGrants
} from "../../src/modules/ssk/domain/database-grants";
import type { SecurityCheckResult } from "../security-readiness";

const ROLE = SSK_EXPORT_ROLE_NAME;

/**
 * The one policy that names the role, as PostgreSQL prints it, without casts and spaces
 * and in lower case. Changing the policy means changing this text in the same change.
 */
const AUDIT_POLICY = {
  table: "awcms_audit_events",
  name: "awcms_audit_events_ssk_export_insert",
  check:
    "((module_key='ssk')and(resource_type='ssk_export')and(actor_tenant_idisnull)and(delegated_grant_idisnull)and(((action='ssk.export.failed')and(actor_tenant_user_idisnull))or((action=any(array['ssk.export.started','ssk.export.finished','ssk.export.failed']))and(exists(select1fromawcms_tenant_usersuwhere((u.tenant_id=awcms_audit_events.tenant_id)and(u.id=awcms_audit_events.actor_tenant_user_id)and(u.status='active')and(u.principal_kind='user')))))))"
} as const;

/** The scope policies of the costs. They bind the application and the worker, not the export role. */
const COST_POLICIES = new Set([
  "awcms_ssk_duty_order_cost_lines_scope",
  "awcms_ssk_duty_order_round_parts_scope_read"
]);

const normalizeExpression = (expression: string | null): string | null =>
  expression === null
    ? null
    : expression
        .replace(/::text/g, "")
        .replace(/\s+/g, "")
        .toLowerCase();

const columnKeys = (privilege: string, grants: ColumnGrants): string[] =>
  Object.entries(grants).flatMap(([table, columns]) =>
    columns.map((column) => `${privilege} ${table}.${column}`)
  );

async function attributeProblems(sql: Bun.SQL): Promise<string[] | null> {
  const rows = (await sql`
    SELECT rolsuper AS "SUPERUSER", rolbypassrls AS "BYPASSRLS",
           rolcreatedb AS "CREATEDB", rolcreaterole AS "CREATEROLE",
           rolreplication AS "REPLICATION", rolinherit AS "INHERIT"
    FROM pg_roles WHERE rolname = ${ROLE}
  `) as Record<string, boolean>[];

  if (!rows[0]) return null;

  return Object.entries(rows[0])
    .filter(([, held]) => held)
    .map(([attribute]) => `${ROLE} is ${attribute}`);
}

/** Memberships both ways, ownership, and what a SECURITY DEFINER function would lend it. */
async function reachProblems(sql: Bun.SQL): Promise<string[]> {
  const rows = (await sql`
    SELECT 'is a member of ' || pg_get_userbyid(roleid) AS what
      FROM pg_auth_members WHERE member = to_regrole(${ROLE})::oid
    UNION ALL
    SELECT 'has the member ' || pg_get_userbyid(member)
      FROM pg_auth_members WHERE roleid = to_regrole(${ROLE})::oid
    UNION ALL
    SELECT 'owns relation ' || relname FROM pg_class
      WHERE relowner = to_regrole(${ROLE})::oid
    UNION ALL
    SELECT 'owns function ' || proname FROM pg_proc
      WHERE proowner = to_regrole(${ROLE})::oid
    UNION ALL
    SELECT 'owns schema ' || nspname FROM pg_namespace
      WHERE nspowner = to_regrole(${ROLE})::oid
    UNION ALL
    SELECT 'can execute the SECURITY DEFINER function ' || oid::regprocedure::text
      FROM pg_proc
      WHERE prosecdef AND has_function_privilege(${ROLE}, oid, 'EXECUTE')
    ORDER BY 1
  `) as { what: string }[];

  return rows.map((row) => `${ROLE} ${row.what}`);
}

/** Every privilege on every relation outside the system schemas, however it is reached. */
async function privilegeProblems(sql: Bun.SQL): Promise<string[]> {
  const tableWide = (await sql`
    SELECT p.privilege || ' on ' || c.relname AS what
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'),
                       ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) AS p (privilege)
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg\\_toast%'
      AND has_table_privilege(${ROLE}, c.oid, p.privilege)
    ORDER BY 1
  `) as { what: string }[];
  const heldRows = (await sql`
    SELECT p.privilege || ' ' || c.relname || '.' || a.attname AS what
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) AS p (privilege)
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg\\_toast%'
      AND a.attnum > 0 AND NOT a.attisdropped
      AND has_column_privilege(${ROLE}, c.oid, a.attnum, p.privilege)
    ORDER BY 1
  `) as { what: string }[];
  // CREATE on the schema and the database is judged for every role by
  // `findRestrictedCreatePrivileges`. These are the two it needs, and the kind it does not.
  // CASE, because the function raises for anything but a sequence, and only CASE fixes the
  // order in which PostgreSQL asks two conditions.
  const around = (await sql`
    SELECT 'cannot use the schema public' AS what
      WHERE NOT has_schema_privilege(${ROLE}, 'public', 'USAGE')
    UNION ALL
    SELECT 'cannot connect to this database'
      WHERE NOT has_database_privilege(${ROLE}, current_database(), 'CONNECT')
    UNION ALL
    SELECT 'over-granted: a privilege on the sequence ' || c.relname
      FROM pg_class c
      WHERE CASE WHEN c.relkind = 'S'
        THEN has_sequence_privilege(${ROLE}, c.oid, 'USAGE, SELECT, UPDATE') END
    ORDER BY 1
  `) as { what: string }[];
  const held = new Set(heldRows.map((row) => row.what));
  const reviewed = new Set([
    ...columnKeys("SELECT", SSK_EXPORT_ROLE_READ_COLUMNS),
    ...columnKeys("INSERT", SSK_EXPORT_ROLE_INSERT_COLUMNS)
  ]);
  const extra = [...held].filter((key) => !reviewed.has(key));
  const missing = [...reviewed].filter((key) => !held.has(key));

  return [
    ...around.map((row) => `${ROLE} ${row.what}`),
    ...tableWide.map((row) => `${ROLE} holds the table-wide ${row.what}`),
    ...(extra.length > 0 ? [`${ROLE} over-granted: ${extra.join(", ")}`] : []),
    ...(missing.length > 0
      ? [`${ROLE} under-granted: ${missing.join(", ")}`]
      : [])
  ];
}

async function policyProblems(sql: Bun.SQL): Promise<string[]> {
  const rows = (await sql`
    SELECT c.relname AS table_name, p.polname AS name, p.polcmd::text AS cmd,
           p.polpermissive AS permissive,
           array_to_string(ARRAY(
             SELECT CASE WHEN r = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(r)::text END
             FROM unnest(p.polroles) AS r ORDER BY 1
           ), ', ') AS roles,
           pg_get_expr(p.polqual, p.polrelid) AS using_expr,
           pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    WHERE to_regrole(${ROLE})::oid = ANY (p.polroles)
       OR c.relname = ANY (${sql.array(Object.keys(SSK_EXPORT_ROLE_READ_COLUMNS), "text")})
    ORDER BY 1, 2
  `) as {
    table_name: string;
    name: string;
    cmd: string;
    permissive: boolean;
    roles: string;
    using_expr: string | null;
    check_expr: string | null;
  }[];
  const problems: string[] = [];
  const audit = rows.find(
    (row) =>
      row.table_name === AUDIT_POLICY.table && row.name === AUDIT_POLICY.name
  );

  if (
    !audit ||
    audit.permissive ||
    audit.cmd !== "a" ||
    audit.roles !== ROLE ||
    audit.using_expr !== null ||
    normalizeExpression(audit.check_expr) !== AUDIT_POLICY.check
  ) {
    problems.push(
      `the policy ${AUDIT_POLICY.name} on ${AUDIT_POLICY.table} is ${audit ? "not the reviewed one" : "missing"}`
    );
  }

  for (const row of rows) {
    const bindsRole = row.roles.split(", ").some((name) => name === ROLE);

    if (bindsRole && row !== audit) {
      problems.push(
        `the policy ${row.name} on ${row.table_name} names ${ROLE} and is not reviewed`
      );
    }

    // A scope policy asks for an acting user. If it bound this role, the export would
    // leave rows out and report no error.
    if (
      !row.permissive &&
      (row.cmd === "r" || row.cmd === "*") &&
      row.table_name in SSK_EXPORT_ROLE_READ_COLUMNS &&
      row.roles === "PUBLIC"
    ) {
      problems.push(
        `the restrictive policy ${row.name} on ${row.table_name} names no role: the export would leave rows out without an error`
      );
    }

    if (
      COST_POLICIES.has(row.name) &&
      row.roles !== "awcms_app, awcms_worker"
    ) {
      problems.push(
        `the policy ${row.name} must name awcms_app and awcms_worker, and names ${row.roles}`
      );
    }
  }

  for (const name of COST_POLICIES) {
    if (!rows.some((row) => row.name === name)) {
      problems.push(`the policy ${name} is missing`);
    }
  }

  return problems;
}

async function check(
  name: string,
  severity: SecurityCheckResult["severity"],
  run: (sql: Bun.SQL) => Promise<{ problems: string[]; pass: string }>
): Promise<SecurityCheckResult> {
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is not set.");
    }

    const { problems, pass } = await run(getDatabaseClient());

    return problems.length === 0
      ? { name, severity, status: "pass", evidence: pass }
      : { name, severity, status: "fail", evidence: problems.join("; ") };
  } catch (error) {
    return {
      name,
      severity,
      status: "fail",
      evidence: `Could not verify ${ROLE}: ${error instanceof Error ? error.message : "unknown error"}`
    };
  }
}

/** The role holds exactly what the exit export needs, and reaches nothing by another way. */
export function checkSskExportRole(): Promise<SecurityCheckResult> {
  return check(
    "SSK exit export role holds exactly its reviewed columns",
    "critical",
    async (sql) => {
      const attributes = await attributeProblems(sql);

      if (attributes === null) {
        return {
          problems: [`${ROLE} does not exist: sql/9027 has not been applied`],
          pass: ""
        };
      }

      return {
        problems: [
          ...attributes,
          ...(await reachProblems(sql)),
          ...(await privilegeProblems(sql)),
          ...(await policyProblems(sql))
        ],
        pass: `${ROLE} reads the reviewed columns of ${Object.keys(SSK_EXPORT_ROLE_READ_COLUMNS).length} tables, inserts only its own audit rows, owns nothing, is in no role membership and is not held back by a scope policy.`
      };
    }
  );
}

/** The login exists only while an export runs (`docs/ssk/penerapan.md` section 14). Never blocking. */
export function checkSskExportRoleHasNoLogin(): Promise<SecurityCheckResult> {
  return check(
    "SSK exit export role has no login between exports",
    "warning",
    async (sql) => {
      const [state] = (await sql`
        SELECT coalesce((SELECT rolcanlogin FROM pg_roles WHERE rolname = ${ROLE}), false) AS login,
               (SELECT count(*)::int FROM pg_stat_activity WHERE usename = ${ROLE}) AS sessions
      `) as { login: boolean; sessions: number }[];
      const problems: string[] = [];

      if (state!.login) {
        problems.push(
          `${ROLE} can log in, and whoever holds that login reads the costs and employee numbers of every tenant. When no export is running, take it back: ALTER ROLE ${ROLE} NOLOGIN PASSWORD NULL.`
        );
      }

      if (state!.sessions > 0) {
        problems.push(
          `${ROLE} has ${state!.sessions} open session(s), and NOLOGIN ends none of them. When no export is running: SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = '${ROLE}'.`
        );
      }

      return {
        problems,
        pass: `${ROLE} cannot log in and has no open session.`
      };
    }
  );
}
