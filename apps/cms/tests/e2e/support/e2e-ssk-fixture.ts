/**
 * Seeds the tenant of the e2e run with what the Satu Sehat Kobar units screen
 * needs, straight into the database (issue S1/04).
 *
 * ## Why this is seeded rather than driven through the app
 *
 * The screen under test (`/admin/ssk-units`) is the subject; its preconditions are
 * not. A district health office, its offices, the registered units, an
 * administrator and the villages of a region dataset have no other way in than
 * the tables, because the units screen only registers units on offices that
 * already exist and nothing in the platform seeds `awcms_idn_admin_regions` for a
 * test. The shape follows `tests/integration/ssk-master-data-api.integration.test.ts`
 * (which seeds the same world for the route handlers).
 *
 * ## Every name carries the run id
 *
 * The seed is additive and the spec may run twice against one database (the
 * suite is never reset between runs), so each office code, letter code, display
 * name and village code carries a short run id. Nothing here is a person: the
 * names are synthetic ("Admin Contoh E2E K3F2A") and the employee numbers start
 * with `99`.
 *
 * ## The administrator has a session of its own
 *
 * The shared owner session is not used: the owner holds the platform's
 * permissions but no `ssk_*` role, and the SSK scope comes from the role code
 * and the employment (`modules/ssk/domain/scope.ts`). An administrator is the
 * `ssk_admin_lembaga` role with the five `ssk.units.*` and `ssk.office_holders.*`
 * permissions, the six approval flow and letter template ones (S1/07) and the two
 * of the shared budget codes (issue #260),
 * employed at the top office of one institution (the dinas, a health
 * center, the laboratory). The session row is
 * written directly (a login would pay an argon2id verification for nothing), and
 * its step-up stamp is set by `stepUp` and `staleStepUp` because a real second
 * factor cannot be enrolled from a test.
 *
 * ## An account that needs a second factor is seeded with one
 *
 * A permission that only an official or an institution administrator holds is
 * refused without an enrolled second factor (OD-11). Such an actor gets a
 * principal and one active factor row (`tests/support/ssk-second-factor.ts`); the
 * row holds a placeholder secret, which is why step-up stays a stamp on the
 * session.
 */
import { hashSessionToken } from "../../../src/lib/auth/session-token";
import {
  enrolSecondFactor,
  needsSecondFactor
} from "../../support/ssk-second-factor";

export const ADMIN_PERMISSIONS = [
  "ssk.units.read",
  "ssk.units.manage",
  "ssk.office_holders.read",
  "ssk.office_holders.assign",
  "ssk.office_holders.revoke",
  "ssk.approval_policies.read",
  "ssk.approval_policies.configure",
  "ssk.approval_policies.publish",
  "ssk.document_templates.read",
  "ssk.document_templates.configure",
  "ssk.document_templates.publish",
  "ssk.budget_codes.read",
  "ssk.budget_codes.manage"
] as const;

/** A role code (`ssk_pegawai`) with the permission keys the role holds in the e2e tenant. */
export type SskRoleGrant = { roleCode: string; keys: readonly string[] };

export type SskActor = {
  token: string;
  tenantUserId: string;
  displayName: string;
};

export type SskWorld = {
  run: string;
  tenantId: string;
  databaseUrl: string;
  /**
   * The institution administrators. `lembaga` scope is one institution: the dinas,
   * or one health center or technical unit (`docs/ssk/spec/access.yaml`), so the
   * dinas administrator registers the health centers and sets the dinas's own
   * holders, and each health center or laboratory has an administrator of its own.
   */
  admin: SskActor;
  /**
   * A second administrator of the dinas. A flow or template version is drafted by
   * one administrator and published by another (SOD-05 and SOD-06), so the
   * approval screens need two people of the same scope.
   */
  adminB: SskActor;
  adminPkm1: SskActor;
  adminPkm2: SskActor;
  adminLab: SskActor;
  /** Holds `ssk.units.read` only. */
  reader: SskActor;
  /** Holds no `ssk.*` permission at all. */
  outsider: SskActor;
  /** The person who is appointed in the scenarios. */
  holder: SskActor;
  offices: {
    dinas: string;
    bidang: string;
    pkm1: string;
    pkm2: string;
    lab: string;
    /** Candidates: active offices that are not units yet. */
    newPkm: string;
    newPkm2: string;
    newPustu: string;
    labChild: string;
  };
  names: Record<
    | "dinas"
    | "bidang"
    | "pkm1"
    | "pkm2"
    | "lab"
    | "newPkm"
    | "newPkm2"
    | "newPustu"
    | "labChild",
    string
  >;
  codes: { prefix: string };
  units: {
    dinas: string;
    bidang: string;
    pkm1: string;
    pkm2: string;
    lab: string;
  };
  villages: [string, string, string, string];
  sql: Bun.SQL;
  /**
   * Seeds one more person with the roles given (S1/10: the agenda scenarios need an
   * employee, an officer, and an officer who is also an employee). The session is
   * written the same way as the others'.
   */
  addActor(input: {
    label: string;
    displayName: string;
    roles: readonly SskRoleGrant[];
    officeId: string | null;
    /**
     * `false` leaves an account whose keys need a second factor without one, for
     * the scenarios that prove the refusal (REQ-077). Left out, such an account
     * is seeded with a factor.
     */
    secondFactor?: false;
  }): Promise<SskActor>;
};

function runId(): string {
  // Two specs seed a world when the write wave starts, and their workers can read
  // the same millisecond; the random tail keeps their office codes apart.
  const tail = Math.floor(Math.random() * 1296)
    .toString(36)
    .padStart(2, "0");

  return (Date.now().toString(36).slice(-5) + tail).toUpperCase();
}

async function id(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

export async function seedSskWorld(
  databaseUrl: string,
  tenantId: string
): Promise<SskWorld> {
  const run = runId();
  const sql = new Bun.SQL(databaseUrl, { max: 2 });
  let counter = 0;

  const office = (suffix: string, name: string, parent: string | null) =>
    id(sql`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
      VALUES (${tenantId}, ${`E2E-SSK-${run}-${suffix}`}, ${`${name} ${run}`}, ${parent})
      RETURNING id
    `);

  const dinas = await office("D0", "Dinas Kesehatan Contoh", null);
  const bidang = await office("BID", "Bidang Contoh A", dinas);
  const pkm1 = await office("PKM1", "Puskesmas Contoh 1", dinas);
  const pkm2 = await office("PKM2", "Puskesmas Contoh 2", dinas);
  const lab = await office("LAB", "UPTD Laboratorium Kesehatan Contoh", dinas);
  const newPkm = await office("NEWPKM", "Puskesmas Contoh Baru", dinas);
  const newPkm2 = await office("NEWPKM2", "Puskesmas Contoh Kedua", dinas);
  const newPustu = await office("NEWPUSTU", "Pustu Desa Contoh", pkm1);
  const labChild = await office("LABCHILD", "Pustu Bawah Lab Contoh", lab);

  async function actor(
    label: string,
    displayName: string,
    roleCode: string | null,
    permissionKeys: readonly string[],
    employmentOffice: string | null,
    moreRoles: readonly SskRoleGrant[] = [],
    secondFactor = true
  ): Promise<SskActor> {
    counter += 1;
    const tag = `${label}-${run}-${counter}`.toLowerCase();
    const profile = await id(sql`
      INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
      VALUES (${tenantId}, 'person', ${displayName})
      RETURNING id
    `);
    const identity = await id(sql`
      INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
      VALUES (${tenantId}, ${profile}, ${`${tag}@example.test`}, 'x')
      RETURNING id
    `);
    const tenantUserId = await id(sql`
      INSERT INTO awcms_tenant_users (tenant_id, identity_id)
      VALUES (${tenantId}, ${identity})
      RETURNING id
    `);
    const token = `ssk-e2e-${tag}-${crypto.randomUUID()}`;

    await sql`
      INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
      VALUES (${tenantId}, ${identity}, ${hashSessionToken(token)}, now() + interval '8 hours')
    `;

    const grants: SskRoleGrant[] = [
      ...(roleCode ? [{ roleCode, keys: permissionKeys }] : []),
      ...moreRoles
    ];

    // OD-11: a key that only an official or an institution administrator holds
    // is refused without an enrolled second factor, so the seeded account has one.
    if (
      secondFactor &&
      needsSecondFactor(grants.flatMap((grant) => grant.keys))
    ) {
      await enrolSecondFactor(sql, identity, `${tag}@example.test`);
    }

    for (const grant of grants) {
      const existing = (await sql`
        SELECT id FROM awcms_roles WHERE tenant_id = ${tenantId} AND role_code = ${grant.roleCode}
      `) as { id: string }[];
      const roleId =
        existing[0]?.id ??
        (await id(sql`
          INSERT INTO awcms_roles (tenant_id, role_code, role_name)
          VALUES (${tenantId}, ${grant.roleCode}, ${grant.roleCode})
          RETURNING id
        `));

      for (const key of grant.keys) {
        const [moduleKey, activityCode, action] = key.split(".");

        await sql`
          INSERT INTO awcms_role_permissions (tenant_id, role_id, permission_id)
          SELECT ${tenantId}, ${roleId}, id FROM awcms_permissions
          WHERE module_key = ${moduleKey!} AND activity_code = ${activityCode!}
            AND action = ${action!}
          ON CONFLICT DO NOTHING
        `;
      }

      // The grant lands in `awcms_access_policies` exactly as the owner's does
      // (ADR-0078); `e2e-restricted-user.ts` writes the same two rows.
      const policy = await id(sql`
        INSERT INTO awcms_access_policies
          (tenant_id, subject_type, tenant_user_id, role_id, scope_type, scope_id,
           granted_by_tenant_user_id, reason)
        VALUES
          (${tenantId}, 'tenant_user', ${tenantUserId}, ${roleId}, 'tenant', ${tenantId},
           ${tenantUserId}, 'ssk units e2e fixture')
        RETURNING id
      `);

      await sql`
        INSERT INTO awcms_access_policy_events
          (tenant_id, policy_id, event_type, actor_tenant_user_id, reason)
        VALUES (${tenantId}, ${policy}, 'granted', ${tenantUserId}, 'ssk units e2e fixture')
      `;
    }

    if (employmentOffice) {
      const employment = await id(sql`
        INSERT INTO awcms_hr_employments
          (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
        VALUES (${tenantId}, ${profile}, ${`99${Math.floor(Math.random() * 1e8)
          .toString()
          .padStart(8, "0")}${counter}`}, '2026-01-01', ${tenantUserId})
        RETURNING id
      `);

      await sql`
        INSERT INTO awcms_hr_employment_terms
          (tenant_id, employment_id, office_id, employment_type, status, effective_from)
        VALUES (${tenantId}, ${employment}, ${employmentOffice}, 'permanent', 'active', '2026-01-01')
      `;
    }

    return { token, tenantUserId, displayName };
  }

  const admin = await actor(
    "admin",
    `Admin Contoh E2E ${run}`,
    "ssk_admin_lembaga",
    ADMIN_PERMISSIONS,
    dinas
  );
  const adminB = await actor(
    "admin-b",
    `Admin Kedua Contoh E2E ${run}`,
    "ssk_admin_lembaga",
    ADMIN_PERMISSIONS,
    dinas
  );
  const adminPkm1 = await actor(
    "admin-pkm1",
    `Admin Puskesmas Contoh 1 ${run}`,
    "ssk_admin_lembaga",
    ADMIN_PERMISSIONS,
    pkm1
  );
  const adminPkm2 = await actor(
    "admin-pkm2",
    `Admin Puskesmas Contoh 2 ${run}`,
    "ssk_admin_lembaga",
    ADMIN_PERMISSIONS,
    pkm2
  );
  const adminLab = await actor(
    "admin-lab",
    `Admin Laboratorium Contoh ${run}`,
    "ssk_admin_lembaga",
    ADMIN_PERMISSIONS,
    lab
  );
  const reader = await actor(
    "reader",
    `Pegawai Contoh E2E ${run}`,
    "ssk_pegawai",
    ["ssk.units.read"],
    pkm1
  );
  const outsider = await actor(
    "outsider",
    `Tamu Contoh E2E ${run}`,
    null,
    [],
    null
  );
  const holder = await actor(
    "holder",
    `Pejabat Contoh E2E ${run}`,
    null,
    [],
    null
  );

  // The guard trigger derives the level and the institution from the parent
  // office's unit; the values passed here are overwritten.
  const unit = (officeId: string, kind: string, code: string) =>
    id(sql`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${tenantId}, ${officeId}, ${officeId}, ${kind}, 'dinas', ${code}, ${admin.tenantUserId})
      RETURNING id
    `);

  const units = {
    dinas: await unit(dinas, "dinas", `DNS-${run}`),
    bidang: await unit(bidang, "bidang", `BID-${run}`),
    pkm1: await unit(pkm1, "puskesmas", `PKM1-${run}`),
    pkm2: await unit(pkm2, "puskesmas", `PKM2-${run}`),
    lab: await unit(lab, "laboratorium_kesehatan", `LAB-${run}`)
  };

  // Four villages of the active region dataset. The codes carry the run so a
  // second run against the same database does not meet this run's work areas.
  const two = (divisor: number) =>
    String((Math.floor(Date.now() / divisor) % 90) + 10);
  const prefix = `99.${two(1000)}.${two(90_000)}`;
  // The last segment is random as well: two specs seed a world in the same second
  // when the write wave runs them in parallel (S1/07 added the second one), and
  // the same time-derived prefix would then collide on `(dataset_id, code)`.
  const tail = 1000 + Math.floor(Math.random() * 8000);
  const villages = [0, 1, 2, 3].map(
    (n) => `${prefix}.${tail + n}`
  ) as SskWorld["villages"];
  const active = (await sql`
    SELECT id FROM awcms_idn_region_datasets WHERE status = 'active' LIMIT 1
  `) as { id: string }[];
  const datasetId =
    active[0]?.id ??
    (await id(sql`
      INSERT INTO awcms_idn_region_datasets
        (dataset_code, source_type, source_repository, source_path, source_commit_sha,
         source_file_sha256, row_count, status, activated_at)
      VALUES (${`ssk-e2e-${run}`}, 'third_party_github_repository', 'example/repo', 'dataset.csv',
              'deadbeef', 'deadbeef', 4, 'active', now())
      RETURNING id
    `));

  for (const [index, code] of villages.entries()) {
    await sql`
      INSERT INTO awcms_idn_admin_regions
        (dataset_id, code, code_compact, parent_code, level, region_type,
         official_name, normalized_name, source_row_hash)
      VALUES (${datasetId}, ${code}, ${code.replaceAll(".", "")}, ${prefix}, 4, 'village',
              ${`Desa Contoh ${index + 1} ${run}`}, ${`desa contoh ${index + 1} ${run}`},
              ${`e2e-${run}-${index}`})
    `;
  }

  await stepUp({ sql, tenantId }, admin);
  await stepUp({ sql, tenantId }, adminB);

  return {
    run,
    tenantId,
    databaseUrl,
    admin,
    adminB,
    adminPkm1,
    adminPkm2,
    adminLab,
    reader,
    outsider,
    holder,
    offices: {
      dinas,
      bidang,
      pkm1,
      pkm2,
      lab,
      newPkm,
      newPkm2,
      newPustu,
      labChild
    },
    names: {
      dinas: `Dinas Kesehatan Contoh ${run}`,
      bidang: `Bidang Contoh A ${run}`,
      pkm1: `Puskesmas Contoh 1 ${run}`,
      pkm2: `Puskesmas Contoh 2 ${run}`,
      lab: `UPTD Laboratorium Kesehatan Contoh ${run}`,
      newPkm: `Puskesmas Contoh Baru ${run}`,
      newPkm2: `Puskesmas Contoh Kedua ${run}`,
      newPustu: `Pustu Desa Contoh ${run}`,
      labChild: `Pustu Bawah Lab Contoh ${run}`
    },
    codes: { prefix: run },
    units,
    villages,
    sql,
    addActor: (input) =>
      actor(
        input.label,
        input.displayName,
        null,
        [],
        input.officeId,
        input.roles,
        input.secondFactor !== false
      )
  };
}

type Db = { sql: Bun.SQL; tenantId: string };

/** Marks the session as freshly stepped up: `aal2` and a second-factor proof just now. */
export async function stepUp({ sql, tenantId }: Db, actor: SskActor) {
  await sql`
    UPDATE awcms_sessions
    SET assurance_level = 'aal2', stepped_up_at = now(), last_authenticated_at = now()
    WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(actor.token)}
  `;
}

/** The proof has lapsed: the next step-up operation answers `STEP_UP_REQUIRED`. */
export async function staleStepUp({ sql, tenantId }: Db, actor: SskActor) {
  await sql`
    UPDATE awcms_sessions
    SET assurance_level = 'aal2', stepped_up_at = now() - interval '2 hours'
    WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(actor.token)}
  `;
}
