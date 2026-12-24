/**
 * A world for the approval slices of Satu Sehat Kobar (S1/15 submission, S1/16
 * decisions): a district office with a department, a health centre with a
 * sub-health-centre and an administration unit, a hospital, the officials who hold the
 * approval offices, and the staff who write the orders.
 *
 *   Dinas (d0, institution)        flow dinas: unit_head(own) > secretary(inst) >
 *     Bidang (bidang)                          finance(inst, if cost) > final(inst)
 *     Sekretariat (sek)
 *   Puskesmas (pkm, institution)   flow puskesmas: unit_head(own, if subunit) >
 *     Pustu (pustu)                          admin_head(inst) > finance(inst, if cost)
 *     Tata usaha (tu)                        > final(inst)
 *   Rumah sakit (rs)               no flow published (TST-014-2)
 *
 * Written with the superuser connection, read and written by the tests as the
 * least-privilege runtime role with FORCE RLS in force. Synthetic data only.
 */
import { expect } from "bun:test";

import { getAdminSql, getRuntimeSql } from "./harness";
import { seedBudgetCodes } from "./ssk-budget-code-fixtures";
import { seedPublishedPolicy } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  assignAccount,
  changeTerms,
  createEmployment
} from "../../src/modules/hr-workforce/application/hr-workforce-directory";
import {
  createDutyOrder,
  replaceCosts,
  submitDutyOrder,
  updateDutyOrder
} from "../../src/modules/ssk/application/duty-order-draft";
import {
  decideApprovalStep,
  listApprovalTasks,
  type DecideOutcome
} from "../../src/modules/ssk/application/approval-tasks";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  recordStaffPosition,
  type RecordPositionOutcome
} from "../../src/modules/ssk/application/staff-position-directory";
import {
  validateCostsWrite,
  type CostsWriteInput
} from "../../src/modules/ssk/domain/duty-order-validation";
import type { StaffPositionWriteInput } from "../../src/modules/ssk/domain/staff-position-validation";

export const TENANT = "a1920000-0000-4000-8000-00000000000a";

export class Rollback extends Error {}

/**
 * Ends one request inside a test that rolls everything back: runs the rules that the
 * database keeps for the commit, while the session still acts as the person who wrote,
 * and lets the next request queue its own. Without it the test never reaches those rules
 * and passes for a flow that no commit accepts (issue #299).
 *
 * Call it before the next `enter`: what waits is judged as the person who acts then. The
 * second statement restores what was there, because every deferrable rule in `sql/` starts
 * deferred. A test that commits does not call it, or its COMMIT has nothing left to judge.
 */
export async function endRequest(tx: Bun.SQL): Promise<void> {
  await tx`SET CONSTRAINTS ALL IMMEDIATE`;
  await tx`SET CONSTRAINTS ALL DEFERRED`;
}

export async function rolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>,
  tenantId = TENANT
): Promise<T> {
  let result: T | undefined;

  try {
    await withTenantOrThrow(getRuntimeSql(), tenantId, async (tx) => {
      result = await fn(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }

  return result as T;
}

/** A statement inside a transaction whose refusal must not abort the rest. */
export async function refusedInSavepoint(
  tx: Bun.TransactionSQL,
  statement: (sp: Bun.TransactionSQL) => Promise<unknown>,
  expected: RegExp
): Promise<void> {
  let message = "";

  try {
    await tx.savepoint(async (sp) => {
      await statement(sp);
    });
  } catch (error) {
    const pg = error as { message?: string; errno?: unknown; detail?: unknown };
    message = `${pg.message ?? ""} ${String(pg.errno ?? "")} ${String(pg.detail ?? "")}`;
    resetDatabaseCircuitBreakerForTests();
  }

  expect(message).not.toBe("");
  expect(message).toMatch(expected);
}

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

let counter = 0;

async function seedUser(displayName: string): Promise<string> {
  counter += 1;
  const sql = getAdminSql();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${TENANT}, 'person', ${displayName})
    RETURNING id
  `);
  const identityId = await one(sql`
    INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
    VALUES (${TENANT}, ${profileId}, ${`ap-${counter}@example.test`}, 'x')
    RETURNING id
  `);

  return one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${TENANT}, ${identityId})
    RETURNING id
  `);
}

async function seedOffice(
  code: string,
  parent: string | null
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${TENANT}, ${code}, ${`Kantor ${code}`}, ${parent})
    RETURNING id
  `);
}

async function seedUnit(
  officeId: string,
  institutionOfficeId: string,
  kind: string,
  orgLevel: string,
  code: string,
  createdBy: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${TENANT}, ${officeId}, ${institutionOfficeId}, ${kind}, ${orgLevel}, ${code}, ${createdBy})
    RETURNING id
  `);
}

/** An office of the tenant that is no unit of Satu Sehat Kobar. */
export async function seedPlainOffice(code: string): Promise<void> {
  await seedOffice(code, null);
}

/** Employs the user at the office and gives the user every listed product role. Returns the employment. */
async function seedMember(
  userId: string,
  officeId: string,
  roleCodes: readonly string[],
  employeeNo: string
): Promise<string> {
  const sql = getAdminSql();
  const profile = (await sql`
    SELECT i.profile_id AS id FROM awcms_tenant_users tu
    JOIN awcms_identities i ON i.id = tu.identity_id
    WHERE tu.id = ${userId}
  `) as { id: string }[];
  const employment = await one(sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
    VALUES (${TENANT}, ${profile[0]!.id}, ${employeeNo}, '2026-01-01', ${userId})
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${TENANT}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  for (const roleCode of roleCodes) {
    const existing = (await sql`
      SELECT id FROM awcms_roles WHERE tenant_id = ${TENANT} AND role_code = ${roleCode}
    `) as { id: string }[];
    const roleId =
      existing[0]?.id ??
      (await one(sql`
        INSERT INTO awcms_roles (tenant_id, role_code, role_name)
        VALUES (${TENANT}, ${roleCode}, ${roleCode})
        RETURNING id
      `));

    await sql`
      INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
      VALUES (${TENANT}, ${userId}, ${roleId}, ${TENANT})
    `;
  }

  return employment;
}

/** A person beyond the standard world: an account, an employment at the office, and roles. */
export async function seedPerson(input: {
  name: string;
  officeCode: string;
  roles: readonly string[];
  employeeNo: string;
}): Promise<{ userId: string; employmentId: string }> {
  const officeId = await one(getAdminSql()`
    SELECT id FROM awcms_offices
    WHERE tenant_id = ${TENANT} AND office_code = ${input.officeCode}
  `);
  const userId = await seedUser(input.name);

  return {
    userId,
    employmentId: await seedMember(
      userId,
      officeId,
      input.roles,
      input.employeeNo
    )
  };
}

export async function seedOfficeHolder(
  unitId: string,
  userId: string,
  by: string,
  roleKey: string,
  capacity: "definitive" | "acting_vacant" | "acting_absent" = "definitive",
  window: { from?: string; to?: string | null } = {}
): Promise<string> {
  const to =
    window.to === undefined
      ? capacity === "definitive"
        ? null
        : "2099-01-01T00:00:00Z"
      : window.to;

  return one(getAdminSql()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${TENANT}, ${unitId}, ${roleKey}, ${userId}, ${capacity},
            'SK Contoh 01', ${window.from ?? "2026-01-01T00:00:00Z"}, ${to}, ${by})
    RETURNING id
  `);
}

export type ApprovalWorld = {
  users: Record<
    | "auditor"
    | "creatorBidang"
    | "creatorPustu"
    | "creatorTu"
    | "creatorPkm"
    | "creatorRs"
    | "otherPkm"
    | "creatorBidang2"
    | "headBidang2"
    | "headBidang"
    | "sekretaris"
    | "keuanganDinas"
    | "kadis"
    | "pjPustu"
    | "kepalaTu"
    | "bendaharaPkm"
    | "kapus"
    | "operatorDinas"
    | "execBidang"
    | "execPustu"
    | "execTu"
    | "execPkm"
    | "execRs"
    | "plhBidang"
    | "pltKadis",
    string
  >;
  employments: Record<
    | "execBidang"
    | "execPustu"
    | "execTu"
    | "execPkm"
    | "execRs"
    | "headBidang"
    | "headBidang2",
    string
  >;
  units: Record<
    "d0" | "bidang" | "bidang2" | "sek" | "pkm" | "pustu" | "tu" | "rs",
    string
  >;
  policies: { dinas: string; puskesmas: string };
};

export async function seedApprovalWorld(): Promise<ApprovalWorld> {
  const sql = getAdminSql();

  await sql`
    INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
    VALUES (${TENANT}, 'ssk-ap-a', 'ssk-ap-a Name', 'ssk-ap-a Legal', 'active', 'en', 'light')
    ON CONFLICT (id) DO NOTHING
  `;

  const names: Record<keyof ApprovalWorld["users"], string> = {
    auditor: "Auditor Contoh 01",
    creatorBidang: "Pegawai Contoh 01",
    creatorPustu: "Pegawai Contoh 02",
    creatorTu: "Pegawai Contoh 03",
    creatorPkm: "Pegawai Contoh 04",
    creatorRs: "Pegawai Contoh 05",
    otherPkm: "Pegawai Contoh 06",
    creatorBidang2: "Pegawai Contoh 07",
    headBidang2: "Pejabat Contoh 11",
    headBidang: "Pejabat Contoh 01",
    sekretaris: "Pejabat Contoh 02",
    keuanganDinas: "Pejabat Contoh 03",
    kadis: "Pejabat Contoh 04",
    pjPustu: "Pejabat Contoh 05",
    kepalaTu: "Pejabat Contoh 06",
    bendaharaPkm: "Pejabat Contoh 07",
    kapus: "Pejabat Contoh 08",
    operatorDinas: "Operator Contoh 01",
    execBidang: "Pelaksana Contoh 01",
    execPustu: "Pelaksana Contoh 02",
    execTu: "Pelaksana Contoh 03",
    execPkm: "Pelaksana Contoh 04",
    execRs: "Pelaksana Contoh 05",
    plhBidang: "Pejabat Contoh 09",
    pltKadis: "Pejabat Contoh 10"
  };
  const users = {} as ApprovalWorld["users"];

  for (const key of Object.keys(names) as (keyof typeof names)[]) {
    users[key] = await seedUser(names[key]);
  }

  const offD0 = await seedOffice("d0", null);
  const offBidang = await seedOffice("bidang", offD0);
  const offBidang2 = await seedOffice("bidang2", offD0);
  const offSek = await seedOffice("sek", offD0);
  const offPkm = await seedOffice("pkm", offD0);
  const offPustu = await seedOffice("pustu", offPkm);
  const offTu = await seedOffice("tu", offPkm);
  const offRs = await seedOffice("rs", offD0);

  const by = users.auditor;
  const units = {
    d0: await seedUnit(offD0, offD0, "dinas", "dinas", "DNS", by),
    bidang: await seedUnit(offBidang, offD0, "bidang", "dinas", "BID", by),
    bidang2: await seedUnit(offBidang2, offD0, "bidang", "dinas", "BID2", by),
    sek: await seedUnit(offSek, offD0, "sekretariat", "dinas", "SEK", by),
    pkm: await seedUnit(offPkm, offPkm, "puskesmas", "puskesmas", "PKM", by),
    pustu: await seedUnit(offPustu, offPkm, "pustu", "puskesmas", "PUSTU", by),
    tu: await seedUnit(
      offTu,
      offPkm,
      "tata_usaha_puskesmas",
      "puskesmas",
      "TU",
      by
    ),
    rs: await seedUnit(offRs, offRs, "rumah_sakit", "rumah_sakit", "RS", by)
  };

  const employments = {
    execBidang: await seedMember(
      users.execBidang,
      offBidang,
      [],
      "990000000000000101"
    ),
    execPustu: await seedMember(
      users.execPustu,
      offPustu,
      [],
      "990000000000000102"
    ),
    execTu: await seedMember(users.execTu, offTu, [], "990000000000000103"),
    execRs: await seedMember(users.execRs, offRs, [], "990000000000000105"),
    execPkm: await seedMember(users.execPkm, offPkm, [], "990000000000000104"),
    headBidang: await seedMember(
      users.headBidang,
      offBidang,
      ["ssk_pejabat", "ssk_pegawai"],
      "99700001"
    ),
    headBidang2: await seedMember(
      users.headBidang2,
      offBidang2,
      ["ssk_pejabat", "ssk_pegawai"],
      "99700019"
    )
  };

  await seedMember(
    users.creatorBidang2,
    offBidang2,
    ["ssk_pegawai"],
    "99700020"
  );

  await seedMember(users.creatorBidang, offBidang, ["ssk_pegawai"], "99700002");
  await seedMember(users.creatorPustu, offPustu, ["ssk_pegawai"], "99700003");
  await seedMember(users.creatorTu, offTu, ["ssk_pegawai"], "99700004");
  await seedMember(users.creatorPkm, offPkm, ["ssk_pegawai"], "99700005");
  await seedMember(users.creatorRs, offRs, ["ssk_pegawai"], "99700006");
  await seedMember(users.otherPkm, offPkm, ["ssk_pegawai"], "99700007");
  await seedMember(users.sekretaris, offSek, ["ssk_pejabat"], "99700008");
  await seedMember(
    users.keuanganDinas,
    offSek,
    ["ssk_pejabat", "ssk_keuangan"],
    "99700009"
  );
  await seedMember(users.kadis, offD0, ["ssk_pejabat"], "99700010");
  await seedMember(users.pjPustu, offPustu, ["ssk_pejabat"], "99700011");
  await seedMember(users.kepalaTu, offTu, ["ssk_pejabat"], "99700012");
  await seedMember(
    users.bendaharaPkm,
    offPkm,
    ["ssk_pejabat", "ssk_keuangan"],
    "99700013"
  );
  await seedMember(users.kapus, offPkm, ["ssk_pejabat"], "99700014");
  await seedMember(
    users.operatorDinas,
    offD0,
    ["ssk_operator_surat"],
    "99700015"
  );
  await seedMember(users.auditor, offD0, ["ssk_auditor"], "99700016");
  await seedMember(users.plhBidang, offSek, ["ssk_pejabat"], "99700017");
  await seedMember(users.pltKadis, offSek, ["ssk_pejabat"], "99700018");

  // The holders of the approval offices (organization.yaml, default flows).
  await seedOfficeHolder(units.bidang, users.headBidang, by, "unit_head");
  await seedOfficeHolder(units.bidang2, users.headBidang2, by, "unit_head");
  await seedOfficeHolder(units.d0, users.sekretaris, by, "secretary");
  await seedOfficeHolder(units.d0, users.keuanganDinas, by, "finance_verifier");
  await seedOfficeHolder(units.d0, users.kadis, by, "final_approver");
  await seedOfficeHolder(units.pustu, users.pjPustu, by, "unit_head");
  // One person heads the administration unit and is the administration head of the
  // health centre (TST-040-3).
  await seedOfficeHolder(units.tu, users.kepalaTu, by, "unit_head");
  await seedOfficeHolder(units.pkm, users.kepalaTu, by, "admin_head");
  await seedOfficeHolder(units.pkm, users.bendaharaPkm, by, "finance_verifier");
  await seedOfficeHolder(units.pkm, users.kapus, by, "final_approver");

  // What `costsBody` below charges the costs to.
  await seedBudgetCodes(sql, {
    tenantId: TENANT,
    createdBy: by,
    fundingSources: ["Sumber Contoh"]
  });

  const dinas = await seedPublishedPolicy(sql, {
    tenantId: TENANT,
    drafter: by,
    publisher: users.kadis,
    orgLevel: "dinas",
    effectiveFrom: "2026-01-01",
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      { roleKey: "secretary", unitSource: "institution", condition: "always" },
      {
        roleKey: "finance_verifier",
        unitSource: "institution",
        condition: "has_cost"
      },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
  const puskesmas = await seedPublishedPolicy(sql, {
    tenantId: TENANT,
    drafter: by,
    publisher: users.kapus,
    orgLevel: "puskesmas",
    effectiveFrom: "2026-01-01",
    steps: [
      {
        roleKey: "unit_head",
        unitSource: "own_unit",
        condition: "from_subunit"
      },
      { roleKey: "admin_head", unitSource: "institution", condition: "always" },
      {
        roleKey: "finance_verifier",
        unitSource: "institution",
        condition: "has_cost"
      },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });

  return { users, employments, units, policies: { dinas, puskesmas } };
}

export function enter(
  tx: Bun.TransactionSQL,
  userId: string,
  permissionKey: string
) {
  return enterSskActorContext(tx, {
    tenantId: TENANT,
    tenantUserId: userId,
    permissionKey
  });
}

/** The calendar day `offset` days from today in Asia/Jakarta, by the clock of the database. */
export async function dayAt(tx: Bun.SQL, offset: number): Promise<string> {
  const rows = (await tx`
    SELECT to_char((now() AT TIME ZONE 'Asia/Jakarta')::date + ${offset}::int, 'YYYY-MM-DD') AS day
  `) as { day: string }[];

  return rows[0]!.day;
}

/** Records a position as the institution administrator `by`, from today unless `over` says otherwise. */
export async function recordPosition(
  tx: Bun.TransactionSQL,
  by: string,
  employmentId: string,
  over: Partial<StaffPositionWriteInput> = {}
): Promise<RecordPositionOutcome> {
  const ctx = await enter(tx, by, "ssk.units.manage");

  return recordStaffPosition(tx, ctx, {
    employmentId,
    rankGrade: "Penata (III/c)",
    positionTitle: "Pengelola Program Contoh",
    travelClass: "C",
    effectiveFrom: await dayAt(tx, 0),
    ...over
  });
}

/** Nobody in particular records personnel data here. */
const HR = { actorTenantUserId: null, correlationId: undefined };

/** The employment of an account of the standard world, and the person it belongs to. */
export async function employmentOf(
  tx: Bun.SQL,
  userId: string
): Promise<{ id: string; profileId: string }> {
  const [row] = (await tx`
    SELECT id, profile_id FROM awcms_hr_employments
    WHERE tenant_id = ${TENANT} AND tenant_user_id = ${userId}::uuid
  `) as { id: string; profile_id: string }[];

  return { id: row!.id, profileId: row!.profile_id };
}

/**
 * Employs the person of `profileId` at the office from `day` on, through the personnel
 * module itself. With `userId` the account is linked to the new employment.
 */
export async function hire(
  tx: Bun.TransactionSQL,
  input: {
    profileId: string;
    employeeNo: string;
    officeCode: string;
    day: string;
    userId?: string;
  }
): Promise<string> {
  const officeId = await one(tx`
    SELECT id FROM awcms_offices
    WHERE tenant_id = ${TENANT} AND office_code = ${input.officeCode}
  `);
  const hired = await createEmployment(tx, TENANT, HR, {
    profileId: input.profileId,
    employeeNo: input.employeeNo,
    hiredOn: input.day,
    terms: {
      officeId,
      managerEmploymentId: null,
      jobTitle: "Pengelola Program Contoh",
      employmentType: "permanent",
      status: "active"
    }
  });

  if (hired.outcome !== "ok") {
    throw new Error(`employment refused: ${hired.outcome}`);
  }

  if (input.userId) {
    const linked = await assignAccount(
      tx,
      TENANT,
      hired.employment.id,
      HR,
      input.userId,
      { checkStepUp: async () => "satisfied" }
    );

    if (linked.outcome !== "ok") {
      throw new Error(`account refused: ${linked.outcome}`);
    }
  }

  return hired.employment.id;
}

/**
 * Records new terms from `day` on, through the personnel module itself: it closes the
 * running term at once, also when the day is still to come.
 */
async function recordTerms(
  tx: Bun.TransactionSQL,
  employmentId: string,
  day: string,
  officeId: string,
  status: "active" | "terminated"
): Promise<void> {
  const result = await changeTerms(tx, TENANT, employmentId, HR, {
    effectiveFrom: day,
    terms: {
      officeId,
      managerEmploymentId: null,
      jobTitle: "Pengelola Program Contoh",
      employmentType: "permanent",
      status
    }
  });

  if (result.outcome !== "ok") {
    throw new Error(`terms refused: ${result.outcome}`);
  }
}

/** Moves a person to another office from `day` on. */
export async function transfer(
  tx: Bun.TransactionSQL,
  employmentId: string,
  officeCode: string,
  day: string
): Promise<void> {
  const officeId = await one(tx`
    SELECT id FROM awcms_offices
    WHERE tenant_id = ${TENANT} AND office_code = ${officeCode}
  `);

  await recordTerms(tx, employmentId, day, officeId, "active");
}

/** Ends an employment: `day` is the first day without work. The office stays on the term. */
export async function endEmployment(
  tx: Bun.TransactionSQL,
  employmentId: string,
  day: string
): Promise<void> {
  const officeId = await one(tx`
    SELECT office_id AS id FROM awcms_hr_employment_terms
    WHERE tenant_id = ${TENANT} AND employment_id = ${employmentId}::uuid
      AND effective_to IS NULL
  `);

  await recordTerms(tx, employmentId, day, officeId, "terminated");
}

/** A draft written by `userId` for `unitId`, made from `agendaId` when it is given. */
export async function makeDraft(
  tx: Bun.TransactionSQL,
  userId: string,
  unitId: string,
  title = "Supervisi program Contoh",
  agendaId: string | null = null
) {
  const ctx = await enter(tx, userId, "ssk.duty_orders.create");
  const result = await createDutyOrder(tx, ctx, {
    unitId,
    agendaId,
    title
  });

  if (result.outcome !== "ok") {
    throw new Error(`create refused: ${result.outcome}`);
  }

  return result.dutyOrder;
}

export async function edit(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  fields: Record<string, unknown>
) {
  const ctx = await enter(tx, userId, "ssk.duty_orders.update");

  return updateDutyOrder(tx, ctx, id, {
    rowVersion,
    ...fields
  } as Parameters<typeof updateDutyOrder>[3]);
}

/** Fills a draft until it is complete (without a cost). */
export async function fill(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  executors: string[],
  extra: Record<string, unknown> = {}
) {
  const result = await edit(tx, userId, id, rowVersion, {
    taskText: "Melakukan supervisi dan pendampingan.",
    basisText: "Surat Contoh nomor CONTOH/001.",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: executors.map((employmentId, index) => ({
      employmentId,
      isLead: index === 0
    })),
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-14"
      }
    ],
    ...extra
  });

  if (result.outcome !== "ok") {
    throw new Error(`fill refused: ${JSON.stringify(result)}`);
  }

  return result.dutyOrder;
}

export function costsBody(over: Record<string, unknown> = {}): CostsWriteInput {
  const parsed = validateCostsWrite({
    rowVersion: 1,
    departFrom: "Kantor Contoh",
    transportMode: "Mobil dinas",
    lines: [
      {
        component: "daily_allowance",
        fundingSource: "Sumber Contoh",
        quantity: "3.00",
        unitLabel: "hari",
        unitPrice: "100000.00"
      },
      {
        component: "transport",
        fundingSource: "Sumber Contoh",
        quantity: "1.00",
        unitLabel: "kali",
        unitPrice: "250000.00"
      }
    ],
    ...over
  });

  if (!parsed.valid) {
    throw new Error(JSON.stringify(parsed.errors));
  }

  return parsed.value;
}

export async function writeCosts(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  over: Record<string, unknown> = {}
) {
  const ctx = await enter(tx, userId, "ssk.duty_costs.update");

  return replaceCosts(tx, ctx, id, { ...costsBody(over), rowVersion });
}

export async function submit(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number
) {
  const ctx = await enter(tx, userId, "ssk.duty_submissions.create");

  return submitDutyOrder(tx, ctx, id, rowVersion);
}

/**
 * A complete order of `unitId` written by `userId`, with a cost or without, ready to
 * submit. Returns the order as of its last write. `costsOf` gives other costs than the
 * default ones; it gets the executors of the order, whose ids a cost line may name.
 */
export async function readyOrder(
  tx: Bun.TransactionSQL,
  userId: string,
  unitId: string,
  executors: string[],
  withCost: boolean,
  title = "Supervisi program Contoh",
  costsOf: (
    members: readonly { id: string }[]
  ) => Record<string, unknown> = () => ({})
) {
  const draft = await makeDraft(tx, userId, unitId, title);
  let order = await fill(tx, userId, draft.id, draft.rowVersion, executors);

  if (withCost) {
    const costed = await writeCosts(
      tx,
      userId,
      order.id,
      order.rowVersion,
      costsOf(order.members)
    );

    if (costed.outcome !== "ok") {
      throw new Error(`costs refused: ${JSON.stringify(costed)}`);
    }

    order = { ...order, rowVersion: costed.costs.rowVersion };
  }

  return order;
}

/** The queue of `userId`, as the API reads it. */
export async function queueOf(tx: Bun.TransactionSQL, userId: string) {
  const ctx = await enter(tx, userId, "ssk.duty_decisions.approve");

  return listApprovalTasks(tx, ctx, { limit: 50 });
}

/**
 * `userId` decides the open step of `orderId` that is in their queue. Throws when the
 * step is not in the queue (use `decideTask` to attempt a step that is not).
 */
export async function decideAs(
  tx: Bun.TransactionSQL,
  userId: string,
  orderId: string,
  decision: "approve" | "return" | "reject",
  reason: string | null = null
): Promise<DecideOutcome> {
  const task = (await queueOf(tx, userId)).items.find(
    (item) => item.dutyOrder.id === orderId
  );

  if (!task) {
    throw new Error(`no task of ${orderId} in the queue of ${userId}`);
  }

  return decideTask(tx, userId, task.id, {
    decision,
    reason,
    contentSha256: task.contentSha256
  });
}

export async function decideTask(
  tx: Bun.TransactionSQL,
  userId: string,
  taskId: string,
  input: {
    decision: "approve" | "return" | "reject";
    reason: string | null;
    contentSha256: string;
  },
  permissionKey = "ssk.duty_decisions.approve"
): Promise<DecideOutcome> {
  const ctx = await enter(tx, userId, permissionKey);

  return decideApprovalStep(tx, ctx, taskId, input);
}

/** Approves every step that is left, one official after the other. Returns the last outcome. */
export async function approveAllAs(
  tx: Bun.TransactionSQL,
  orderId: string,
  officials: readonly string[]
): Promise<DecideOutcome> {
  let last: DecideOutcome = { outcome: "not_found" };

  for (const official of officials) {
    last = await decideAs(tx, official, orderId, "approve");

    if (last.outcome !== "ok") {
      throw new Error(`approval refused: ${JSON.stringify(last)}`);
    }
  }

  return last;
}
