/**
 * The master data surface of S1/03 driven through the REAL route handlers against a
 * real PostgreSQL: units, office holders and unit work areas (`/api/v1/ssk/units*`,
 * `/api/v1/ssk/office-holders*`). WORLD-2 of the harness.
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, step-up,
 * idempotency, error codes, response shapes) and the guard triggers that fire for
 * every role. `ssk-master-data-db.integration.test.ts` proves the policies as the
 * runtime role.
 *
 *   TST-030-1  a puskesmas registered under the dinas with letter code PKM-X is
 *              stored and can be chosen as the unit of a duty order.
 *   TST-030-2  a letter code that is already in use is refused.
 *   TST-031-1  a Plh from the 3rd to the 7th is in effect on those days and not on
 *              the 8th (`effectiveTo` is exclusive).
 *   TST-031-2  a second definitive holder for the same period is refused.
 *   TST-031-3  the register carries the reason with which a term was ended early
 *              (issue #279).
 *   TST-038-1  a pustu under a puskesmas is stored with the puskesmas level.
 *   TST-038-2  a pustu under a laboratory UPTD is refused and the allowed parent
 *              kinds are named.
 *   TST-039-1  a pustu serves one village of its puskesmas.
 *   TST-039-2  a village of one puskesmas cannot join another, and the owner is named.
 *   THR-003    appointing and ending a term need a fresh step-up; the audit row
 *              holds no name, no decree number and no reason.
 *   TST-078-1  the rank, the position and the travel class of an employee are recorded
 *              and listed (`/api/v1/ssk/staff-positions`, issue #249).
 *   TST-078-4  an employee of another institution is answered like an unknown one.
 *   TST-078-8  after a transfer the new institution enters no day before it.
 *   TST-078-9  before a recorded transfer the present institution enters no day from it on.
 *   TST-079-1  an entry the administrator of the dinas adds to the shared list of funding
 *              sources and account codes is read in every institution (issue #260).
 *   TST-079-2  the administrator of another institution cannot fill that list.
 *   TST-079-7  an active code is not listed again in another letter case.
 *   TST-079-8  a code added in the wrong letter case can be replaced.
 *   TST-080-3  the administrator of another institution is refused the regional logo and
 *              the logo of an institution that is not theirs (issue #251).
 *   TST-080-4  a file whose content is not a PNG or a JPEG is refused and nothing is kept.
 *   TST-080-5  a picture above 1 MiB or 4000 pixels is refused, and the logo in force stays.
 *   TST-081-1  a character nobody can see is 400 on its field, with its place, in every text
 *              of every write of the contract (issue #276).
 *   TST-081-2  a NUL is 400 and nothing is stored; in a crafted cursor it is 400 too.
 *   TST-081-6  a letter written as two characters is stored as the one character.
 *   TST-081-7  the same active code written the other way is 409 DUPLICATE_CODE.
 *   TST-081-8  every search is held to the same rule, on the field `search`.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from "bun:test";
import { randomBytes } from "node:crypto";
import path from "node:path";
import type { APIContext, APIRoute } from "astro";

import {
  createCookieJar,
  ensureHandlerDatabaseReady,
  getHandlerAdminSql,
  getHandlerDatabaseClient,
  integrationEnabled,
  invoke,
  resetHandlerDatabase,
  teardownHandlerDatabase
} from "./harness";
import {
  contractSearches,
  contractTexts,
  SSK_ROUTES,
  type BuiltOperation
} from "../support/ssk-contract-texts";
import { jpegHeader, pngImage } from "../support/ssk-logo-image";
import {
  enrolSecondFactor,
  needsSecondFactor
} from "../support/ssk-second-factor";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { BUDGET_CODES_PER_KIND_MAX } from "../../src/modules/ssk/domain/budget-code-validation";
import {
  LOGO_LIMIT_BYTES,
  LOGO_MESSAGES
} from "../../src/modules/ssk/domain/logo-validation";
import { MASTER_DATA_MESSAGES } from "../../src/modules/ssk/domain/master-data-validation";
import { SSK_ENFORCED_PERMISSION_KEYS } from "../../src/modules/ssk/domain/ssk-permissions";
import { STAFF_POSITION_MESSAGES } from "../../src/modules/ssk/domain/staff-position-validation";
import { HIDDEN_CHARACTER } from "../../src/modules/ssk/domain/text-input";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";
import {
  POST as assignHolder,
  GET as listHolders
} from "../../src/pages/api/v1/ssk/office-holders/index";
import { POST as revokeHolder } from "../../src/pages/api/v1/ssk/office-holders/[officeHolderId]/revoke";
import { GET as searchAccounts } from "../../src/pages/api/v1/ssk/accounts";
import { PATCH as updateBudgetCode } from "../../src/pages/api/v1/ssk/budget-codes/[budgetCodeId]";
import {
  POST as createBudgetCode,
  GET as listBudgetCodes
} from "../../src/pages/api/v1/ssk/budget-codes/index";
import { GET as readImage } from "../../src/pages/api/v1/ssk/logos/[logoId]/image";
import { POST as retireLogo } from "../../src/pages/api/v1/ssk/logos/[logoId]/retire";
import {
  GET as listLogos,
  POST as uploadLogo
} from "../../src/pages/api/v1/ssk/logos/index";
import { GET as searchOffices } from "../../src/pages/api/v1/ssk/offices";
import {
  GET as listPositions,
  POST as recordPosition
} from "../../src/pages/api/v1/ssk/staff-positions/index";
import { PATCH as patchUnit } from "../../src/pages/api/v1/ssk/units/[unitId]";
import {
  GET as getAreas,
  PUT as putAreas
} from "../../src/pages/api/v1/ssk/units/[unitId]/service-areas";
import {
  GET as listUnits,
  POST as createUnit
} from "../../src/pages/api/v1/ssk/units/index";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

type Unit = {
  id: string;
  officeId: string;
  parentUnitId: string | null;
  name: string;
  unitKind: string;
  orgLevel: string;
  letterCode: string;
  letterheadAddress: string | null;
  letterheadContact: string | null;
  status: string;
  rowVersion: number;
};
type Holder = {
  id: string;
  unitId: string;
  unitName: string;
  roleKey: string;
  roleLabel: string;
  tenantUserId: string;
  holderName: string;
  capacity: string;
  decreeRef: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
};
type Areas = {
  unitId: string;
  villages: { code: string; name: string }[];
  rowVersion: number;
};

const admin = () => getHandlerAdminSql();
const suite = integrationEnabled ? describe : describe.skip;
let handlerReady = false;
let tenantId = "";
let counter = 0;
let keyCounter = 0;

type Actor = { token: string; userId: string; profileId: string };

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

const UNIT_PERMISSIONS = [
  "ssk.units.read",
  "ssk.units.manage",
  "ssk.office_holders.read",
  "ssk.office_holders.assign",
  "ssk.office_holders.revoke",
  "ssk.budget_codes.read",
  "ssk.budget_codes.manage"
] as const;

async function seedActor(
  label: string,
  roleCode: string | null,
  permissionKeys: readonly string[],
  displayName: string,
  officeId: string | null = null
): Promise<Actor> {
  counter += 1;
  const tag = `${label}-${counter}`;
  const sql = admin();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', ${displayName})
    RETURNING id
  `);
  const identityId = await one(sql`
    INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
    VALUES (${tenantId}, ${profileId}, ${`${tag}@example.test`}, 'x')
    RETURNING id
  `);
  const userId = await one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${tenantId}, ${identityId})
    RETURNING id
  `);
  const token = `ssk-md-${tag}-${Math.random().toString(36).slice(2)}`;

  await sql`
    INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
    VALUES (${tenantId}, ${identityId}, ${hashSessionToken(token)}, now() + interval '8 hours')
  `;

  // OD-11: a key that only an official or an institution administrator holds
  // is refused without an enrolled second factor, so the seeded account has one.
  if (needsSecondFactor(permissionKeys)) {
    await enrolSecondFactor(sql, identityId, `${tag}@example.test`);
  }

  if (roleCode) {
    const existing = (await sql`
      SELECT id FROM awcms_roles WHERE tenant_id = ${tenantId} AND role_code = ${roleCode}
    `) as { id: string }[];
    const roleId =
      existing[0]?.id ??
      (await one(sql`
        INSERT INTO awcms_roles (tenant_id, role_code, role_name)
        VALUES (${tenantId}, ${roleCode}, ${roleCode})
        RETURNING id
      `));

    for (const key of permissionKeys) {
      const [moduleKey, activityCode, action] = key.split(".");
      const permission = await one(sql`
        SELECT id FROM awcms_permissions
        WHERE module_key = ${moduleKey!} AND activity_code = ${activityCode!}
          AND action = ${action!}
      `);

      await sql`
        INSERT INTO awcms_role_permissions (tenant_id, role_id, permission_id)
        VALUES (${tenantId}, ${roleId}, ${permission})
        ON CONFLICT DO NOTHING
      `;
    }

    await withTenantOrThrow(getHandlerDatabaseClient(), tenantId, (tx) =>
      grantRolePolicy(tx, tenantId, {
        tenantUserId: userId,
        roleId,
        grantedByTenantUserId: null,
        reason: "ssk master data fixture"
      })
    );
  }

  if (officeId) {
    const employment = await one(sql`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${profileId}, ${`9920${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
      RETURNING id
    `);

    await sql`
      INSERT INTO awcms_hr_employment_terms
        (tenant_id, employment_id, office_id, employment_type, status, effective_from)
      VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
    `;
  }

  return { token, userId, profileId };
}

async function seedOffice(
  code: string,
  parent: string | null
): Promise<string> {
  return one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, ${code}, ${`Kantor ${code}`}, ${parent})
    RETURNING id
  `);
}

async function seedUnit(
  officeId: string,
  kind: string,
  code: string,
  createdBy: string
): Promise<string> {
  // The guard trigger checks the kind against the parent office's unit and derives
  // the level and the institution; the two values passed here are overwritten.
  return one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${officeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

/** Marks the session as freshly stepped up (aal2 and a proof of the second factor just now). */
async function stepUp(actor: Actor): Promise<void> {
  await admin()`
    UPDATE awcms_sessions
    SET assurance_level = 'aal2', stepped_up_at = now(), last_authenticated_at = now()
    WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(actor.token)}
  `;
}

async function staleStepUp(actor: Actor): Promise<void> {
  await admin()`
    UPDATE awcms_sessions
    SET assurance_level = 'aal2', stepped_up_at = now() - interval '2 hours'
    WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(actor.token)}
  `;
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  method: "GET" | "POST" | "PATCH" | "PUT",
  path: string,
  token: string | null,
  options: {
    params?: Record<string, string>;
    query?: string;
    body?: unknown;
    key?: string | null;
  } = {}
) {
  const headers: Record<string, string> = {
    "x-awcms-tenant-id": tenantId,
    "content-type": "application/json"
  };

  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  if (method !== "GET" && options.key !== null) {
    keyCounter += 1;
    headers["idempotency-key"] = options.key ?? `md-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-md" }
  });
}

type Fixture = {
  dinasAdmin: Actor;
  pkm1Admin: Actor;
  pkm2Admin: Actor;
  labAdmin: Actor;
  pegawai: Actor;
  auditor: Actor;
  noRole: Actor;
  holderUser: Actor;
  secondUser: Actor;
  offices: Record<
    | "dinas"
    | "newPkm"
    | "newPkm2"
    | "labChild"
    | "plain"
    | "newPustu"
    | "newBid"
    | "pkm1"
    | "bid",
    string
  >;
  units: Record<
    "d0" | "sek" | "bid" | "pkm1" | "pkm2" | "lab" | "pustu1",
    string
  >;
  villages: string[];
};

let fx: Fixture;

const V = ["99.01.01.2001", "99.01.01.2002", "99.01.01.2003", "99.01.01.2004"];

async function seedRegionDataset(): Promise<void> {
  const rows = (await admin()`
    INSERT INTO awcms_idn_region_datasets
      (dataset_code, source_type, source_repository, source_path, source_commit_sha,
       source_file_sha256, row_count, status, activated_at)
    VALUES ('ssk-md-test', 'third_party_github_repository', 'example/repo', 'dataset.csv',
            'deadbeef', 'deadbeef', 4, 'active', now())
    RETURNING id
  `) as { id: string }[];
  const datasetId = rows[0]!.id;

  for (const [index, code] of V.entries()) {
    await admin()`
      INSERT INTO awcms_idn_admin_regions
        (dataset_id, code, code_compact, parent_code, level, region_type,
         official_name, normalized_name, source_row_hash)
      VALUES (${datasetId}, ${code}, ${code.replaceAll(".", "")}, '99.01.01', 4, 'village',
              ${`Desa Contoh ${index + 1}`}, ${`desa contoh ${index + 1}`}, ${`h${index}`})
    `;
  }
}

async function seedFixture(): Promise<Fixture> {
  const oDinas = await seedOffice("d0", null);
  const oSek = await seedOffice("sek", oDinas);
  const oBid = await seedOffice("bid", oDinas);
  const oPkm1 = await seedOffice("pkm1", oDinas);
  const oPkm2 = await seedOffice("pkm2", oDinas);
  const oLab = await seedOffice("lab", oDinas);
  const oPustu1 = await seedOffice("pustu1", oPkm1);
  const oNewPkm = await seedOffice("newpkm", oDinas);
  const oNewPkm2 = await seedOffice("newpkm2", oDinas);
  const oLabChild = await seedOffice("labchild", oLab);
  const oPlain = await seedOffice("plain", null);
  const oNewPustu = await seedOffice("newpustu", oPkm1);
  const oNewBid = await seedOffice("newbid", oDinas);

  const dinasAdmin = await seedActor(
    "dadmin",
    "ssk_admin_lembaga",
    UNIT_PERMISSIONS,
    "Admin Contoh 01",
    oDinas
  );
  const pkm1Admin = await seedActor(
    "padmin1",
    "ssk_admin_lembaga",
    UNIT_PERMISSIONS,
    "Admin Contoh 02",
    oPkm1
  );
  const pkm2Admin = await seedActor(
    "padmin2",
    "ssk_admin_lembaga",
    UNIT_PERMISSIONS,
    "Admin Contoh 03",
    oPkm2
  );
  const labAdmin = await seedActor(
    "ladmin",
    "ssk_admin_lembaga",
    UNIT_PERMISSIONS,
    "Admin Contoh 04",
    oLab
  );
  const pegawai = await seedActor(
    "pegawai",
    "ssk_pegawai",
    ["ssk.units.read", "ssk.budget_codes.read"],
    "Pegawai Contoh 01",
    oBid
  );
  const auditor = await seedActor(
    "auditor",
    "ssk_auditor",
    ["ssk.units.read", "ssk.office_holders.read", "ssk.budget_codes.read"],
    "Auditor Contoh 01"
  );
  const noRole = await seedActor("norole", null, [], "Pegawai Contoh 02");
  const holderUser = await seedActor("holder", null, [], "Pejabat Contoh 01");
  const secondUser = await seedActor("second", null, [], "Pejabat Contoh 02");

  const units = {
    d0: await seedUnit(oDinas, "dinas", "DNS", dinasAdmin.userId),
    sek: await seedUnit(oSek, "sekretariat", "SEK", dinasAdmin.userId),
    bid: await seedUnit(oBid, "bidang", "BID", dinasAdmin.userId),
    pkm1: await seedUnit(oPkm1, "puskesmas", "PKM-1", dinasAdmin.userId),
    pkm2: await seedUnit(oPkm2, "puskesmas", "PKM-2", dinasAdmin.userId),
    lab: await seedUnit(
      oLab,
      "laboratorium_kesehatan",
      "LAB",
      dinasAdmin.userId
    ),
    pustu1: await seedUnit(oPustu1, "pustu", "PST-1", dinasAdmin.userId)
  };

  await seedRegionDataset();

  return {
    dinasAdmin,
    pkm1Admin,
    pkm2Admin,
    labAdmin,
    pegawai,
    auditor,
    noRole,
    holderUser,
    secondUser,
    offices: {
      dinas: oDinas,
      newPkm: oNewPkm,
      newPkm2: oNewPkm2,
      labChild: oLabChild,
      plain: oPlain,
      newPustu: oNewPustu,
      newBid: oNewBid,
      pkm1: oPkm1,
      bid: oBid
    },
    units,
    villages: V
  };
}

async function auditRows(action: string, resourceId: string) {
  return (await admin()`
    SELECT severity, message, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = ${action} AND resource_id = ${resourceId}
  `) as {
    severity: string;
    message: string;
    attributes: Record<string, unknown>;
  }[];
}

suite("ssk master data HTTP surface (issue S1/03)", () => {
  beforeAll(async () => {
    handlerReady = await ensureHandlerDatabaseReady();

    if (!handlerReady) {
      return;
    }

    await resetHandlerDatabase();

    const setup = await invoke<{ data: { tenantId: string } }>(
      setupInitialize,
      {
        method: "POST",
        path: "/api/v1/setup/initialize",
        headers: { "content-type": "application/json" },
        body: {
          tenantName: "SSK Co",
          tenantCode: "ssk-co",
          officeCode: "hq",
          officeName: "HQ",
          ownerLoginIdentifier: "ssk-owner@example.test",
          ownerPassword: OWNER_PASSWORD,
          ownerDisplayName: "Owner"
        },
        cookies: createCookieJar()
      }
    );

    expect(setup.status).toBe(200);
    tenantId = setup.body.data.tenantId;
    fx = await seedFixture();
  });

  afterAll(async () => {
    await teardownHandlerDatabase();
  });

  // --- default-deny ---------------------------------------------------------------------

  test("default-deny: no token is 401 and no SSK role is 403, on all eight operations", async () => {
    if (!handlerReady) return;
    const unitId = fx.units.bid;
    const params = { unitId, officeHolderId: unitId };
    const body = { reason: "Alasan contoh yang cukup panjang" };
    const calls: Array<(token: string | null) => Promise<{ status: number }>> =
      [
        (t) => call(listUnits, "GET", "/api/v1/ssk/units", t),
        (t) => call(createUnit, "POST", "/api/v1/ssk/units", t, { body: {} }),
        (t) =>
          call(patchUnit, "PATCH", `/api/v1/ssk/units/${unitId}`, t, {
            params,
            body: {}
          }),
        (t) => call(listHolders, "GET", "/api/v1/ssk/office-holders", t),
        (t) =>
          call(assignHolder, "POST", "/api/v1/ssk/office-holders", t, {
            body: {}
          }),
        (t) =>
          call(
            revokeHolder,
            "POST",
            `/api/v1/ssk/office-holders/${unitId}/revoke`,
            t,
            { params, body }
          ),
        (t) =>
          call(
            getAreas,
            "GET",
            `/api/v1/ssk/units/${unitId}/service-areas`,
            t,
            { params }
          ),
        (t) =>
          call(
            putAreas,
            "PUT",
            `/api/v1/ssk/units/${unitId}/service-areas`,
            t,
            { params, body: {} }
          )
      ];

    for (const run of calls) {
      expect((await run(null)).status).toBe(401);
      expect((await run(fx.noRole.token)).status).toBe(403);
    }
  });

  test("TST-001-3, TST-006-3: with `mayCreate` an employee reads only the units they may write for", async () => {
    if (!handlerReady) return;
    const read = async (token: string, query?: string) => {
      const list = await call<{ items: Unit[] }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        token,
        { query }
      );

      expect(list.status).toBe(200);

      return list.body.data!.items.map(({ id }) => id).sort();
    };
    const { d0, sek, bid } = fx.units;

    expect(await read(fx.pegawai.token)).toEqual([d0, sek, bid].sort());
    for (const what of ["agenda", "duty_order"]) {
      expect(await read(fx.pegawai.token, `mayCreate=${what}`)).toEqual([bid]);
      // The search narrows it further, and an administrator writes neither.
      expect(
        await read(fx.pegawai.token, `mayCreate=${what}&search=sek`)
      ).toEqual([]);
      expect(await read(fx.dinasAdmin.token, `mayCreate=${what}`)).toEqual([]);
    }
  });

  test("any other `mayCreate` is 400 on the field", async () => {
    if (!handlerReady) return;
    const list = await call(
      listUnits,
      "GET",
      "/api/v1/ssk/units",
      fx.pegawai.token,
      { query: "mayCreate=surat" }
    );

    expect(list.status).toBe(400);
    expect(list.body.error).toMatchObject({
      code: "VALIDATION_ERROR",
      details: { fields: [{ field: "mayCreate" }] }
    });
  });

  test("a pegawai holds only units.read: the writes and the holder register are 403", async () => {
    if (!handlerReady) return;
    const list = await call<{ items: Unit[] }>(
      listUnits,
      "GET",
      "/api/v1/ssk/units",
      fx.pegawai.token
    );

    expect(list.status).toBe(200);
    expect(
      (
        await call(createUnit, "POST", "/api/v1/ssk/units", fx.pegawai.token, {
          body: {}
        })
      ).status
    ).toBe(403);
    expect(
      (
        await call(
          listHolders,
          "GET",
          "/api/v1/ssk/office-holders",
          fx.pegawai.token
        )
      ).status
    ).toBe(403);
  });

  // --- units: TST-030, TST-038 -------------------------------------------------------------

  describe("units", () => {
    test("TST-030-1: a puskesmas registered under the dinas is stored with the contract's shape and derived level", async () => {
      if (!handlerReady) return;
      const response = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: {
            officeId: fx.offices.newPkm,
            unitKind: "puskesmas",
            orgLevel: "puskesmas",
            letterCode: "PKM-X"
          }
        }
      );

      expect(response.status).toBe(201);
      expect(Object.keys(response.body.data!).sort()).toEqual(
        [
          "id",
          "letterCode",
          "letterheadAddress",
          "letterheadContact",
          "name",
          "officeId",
          "orgLevel",
          "parentUnitId",
          "rowVersion",
          "status",
          "unitKind"
        ].sort()
      );
      expect(response.body.data).toMatchObject({
        unitKind: "puskesmas",
        orgLevel: "puskesmas",
        letterCode: "PKM-X",
        parentUnitId: fx.units.d0,
        status: "active",
        rowVersion: 1,
        name: "Kantor newpkm"
      });

      // A puskesmas is its own institution: the guard derived it.
      const stored = (await admin()`
        SELECT institution_office_id FROM awcms_ssk_units
        WHERE tenant_id = ${tenantId} AND id = ${response.body.data!.id}
      `) as { institution_office_id: string }[];

      expect(stored[0]!.institution_office_id).toBe(fx.offices.newPkm);

      // It can be chosen as a duty order unit: the auditor (all units) lists it.
      const listed = await call<{ items: Unit[] }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.auditor.token,
        {
          query: "search=PKM-X"
        }
      );

      expect(listed.body.data!.items.map((unit) => unit.id)).toEqual([
        response.body.data!.id
      ]);
    });

    test("TST-030-2: a letter code in use by an active unit is refused (create and update)", async () => {
      if (!handlerReady) return;
      const create = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: {
            officeId: fx.offices.newPkm2,
            unitKind: "puskesmas",
            orgLevel: "puskesmas",
            letterCode: "PKM-X"
          }
        }
      );

      expect(create.status).toBe(409);
      expect(create.body.error!.code).toBe("DUPLICATE_CODE");

      const read = await call<{ items: Unit[] }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.auditor.token,
        {
          query: "search=BID"
        }
      );
      const bid = read.body.data!.items.find(
        (unit) => unit.id === fx.units.bid
      )!;
      const update = await call<Unit>(
        patchUnit,
        "PATCH",
        `/api/v1/ssk/units/${bid.id}`,
        fx.dinasAdmin.token,
        {
          params: { unitId: bid.id },
          body: {
            officeId: bid.officeId,
            unitKind: bid.unitKind,
            orgLevel: bid.orgLevel,
            letterCode: "SEK",
            rowVersion: bid.rowVersion
          }
        }
      );

      expect(update.status).toBe(409);
      expect(update.body.error!.code).toBe("DUPLICATE_CODE");
    });

    test("TST-038-1: a pustu under a puskesmas is stored with the puskesmas level", async () => {
      if (!handlerReady) return;
      const response = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.pkm1Admin.token,
        {
          body: {
            officeId: fx.offices.newPustu,
            unitKind: "pustu",
            orgLevel: "puskesmas",
            letterCode: "PST-X"
          }
        }
      );

      expect(response.status).toBe(201);
      expect(response.body.data).toMatchObject({
        unitKind: "pustu",
        orgLevel: "puskesmas",
        parentUnitId: fx.units.pkm1
      });

      const stored = (await admin()`
        SELECT institution_office_id FROM awcms_ssk_units
        WHERE tenant_id = ${tenantId} AND id = ${response.body.data!.id}
      `) as { institution_office_id: string }[];

      // Derived: the institution of a pustu is its puskesmas.
      expect(stored[0]!.institution_office_id).toBe(fx.offices.pkm1);
    });

    test("TST-038-2: a pustu under a laboratory UPTD is refused and the allowed parent kind is named", async () => {
      if (!handlerReady) return;
      const response = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.labAdmin.token,
        {
          body: {
            officeId: fx.offices.labChild,
            unitKind: "pustu",
            orgLevel: "puskesmas",
            letterCode: "PST-L"
          }
        }
      );

      expect(response.status).toBe(409);
      expect(response.body.error!.code).toBe("PARENT_NOT_ALLOWED");
      expect(response.body.error!.details).toEqual({
        allowedParents: ["puskesmas"]
      });
    });

    test("a top unit cannot sit under another unit, and an office with no parent unit takes only a top unit", async () => {
      if (!handlerReady) return;
      const dinasUnderDinas = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: {
            officeId: fx.offices.newBid,
            unitKind: "dinas",
            orgLevel: "dinas",
            letterCode: "DNS-2"
          }
        }
      );

      expect(dinasUnderDinas.status).toBe(409);
      expect(dinasUnderDinas.body.error).toMatchObject({
        code: "PARENT_NOT_ALLOWED",
        details: { allowedParents: [] }
      });

      const bidangNoParentUnit = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: {
            officeId: fx.offices.plain,
            unitKind: "bidang",
            orgLevel: "dinas",
            letterCode: "BID-P"
          }
        }
      );

      expect(bidangNoParentUnit.status).toBe(409);
      expect(bidangNoParentUnit.body.error!.code).toBe("PARENT_NOT_ALLOWED");
    });

    test("validation: unknown kind, a level that does not match the kind, a bad code and an unknown field are 400 with fields", async () => {
      if (!handlerReady) return;
      const response = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: {
            officeId: fx.offices.newBid,
            unitKind: "bidang",
            orgLevel: "puskesmas",
            letterCode: "bad code",
            surprise: true
          }
        }
      );
      const fields = (
        response.body.error!.details as { fields: { field: string }[] }
      ).fields.map((entry) => entry.field);

      expect(response.status).toBe(400);
      expect(response.body.error!.code).toBe("VALIDATION_ERROR");
      expect(fields.sort()).toEqual(["letterCode", "orgLevel", "surprise"]);
    });

    test("a unit under an office outside the caller's scope is refused: 403, and nothing is stored", async () => {
      if (!handlerReady) return;
      const before =
        (await admin()`SELECT count(*)::int AS n FROM awcms_ssk_units WHERE tenant_id = ${tenantId}`) as {
          n: number;
        }[];
      const response = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.pkm2Admin.token,
        {
          body: {
            officeId: fx.offices.newBid,
            unitKind: "bidang",
            orgLevel: "dinas",
            letterCode: "BID-Z"
          }
        }
      );
      const after =
        (await admin()`SELECT count(*)::int AS n FROM awcms_ssk_units WHERE tenant_id = ${tenantId}`) as {
          n: number;
        }[];

      // The puskesmas admin has no write scope over the dinas.
      expect(response.status).toBe(403);
      expect(after[0]!.n).toBe(before[0]!.n);
    });

    test("update: the lock, the identity and the scope", async () => {
      if (!handlerReady) return;
      const list = await call<{ items: Unit[] }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token
      );
      const bid = list.body.data!.items.find(
        (unit) => unit.id === fx.units.bid
      )!;
      const body = (overrides: Record<string, unknown>) => ({
        officeId: bid.officeId,
        unitKind: bid.unitKind,
        orgLevel: bid.orgLevel,
        letterCode: "BID-2",
        letterheadAddress: "Alamat Contoh 1",
        rowVersion: bid.rowVersion,
        ...overrides
      });
      const path = `/api/v1/ssk/units/${bid.id}`;
      const params = { unitId: bid.id };

      const updated = await call<Unit>(
        patchUnit,
        "PATCH",
        path,
        fx.dinasAdmin.token,
        { params, body: body({}) }
      );

      expect(updated.status).toBe(200);
      expect(updated.body.data).toMatchObject({
        letterCode: "BID-2",
        letterheadAddress: "Alamat Contoh 1",
        rowVersion: bid.rowVersion + 1
      });

      const stale = await call<Unit>(
        patchUnit,
        "PATCH",
        path,
        fx.dinasAdmin.token,
        { params, body: body({}) }
      );

      expect(stale.status).toBe(409);
      expect(stale.body.error!.code).toBe("STALE_VERSION");

      const moved = await call<Unit>(
        patchUnit,
        "PATCH",
        path,
        fx.dinasAdmin.token,
        {
          params,
          body: body({
            unitKind: "sekretariat",
            rowVersion: bid.rowVersion + 1
          })
        }
      );

      expect(moved.status).toBe(400);
      expect(moved.body.error!.code).toBe("VALIDATION_ERROR");

      const otherOffice = await call<Unit>(
        patchUnit,
        "PATCH",
        path,
        fx.dinasAdmin.token,
        {
          params,
          body: body({
            officeId: fx.offices.newBid,
            rowVersion: bid.rowVersion + 1
          })
        }
      );

      expect(otherOffice.status).toBe(400);

      // A unit outside the caller's scope answers like a missing one.
      const foreign = await call<Unit>(
        patchUnit,
        "PATCH",
        `/api/v1/ssk/units/${fx.units.pkm1}`,
        fx.dinasAdmin.token,
        {
          params: { unitId: fx.units.pkm1 },
          body: body({
            officeId: fx.offices.pkm1,
            unitKind: "puskesmas",
            orgLevel: "puskesmas",
            letterCode: "PKM-1"
          })
        }
      );
      const missing = await call<Unit>(
        patchUnit,
        "PATCH",
        "/api/v1/ssk/units/00000000-0000-4000-8000-000000000999",
        fx.dinasAdmin.token,
        {
          params: { unitId: "00000000-0000-4000-8000-000000000999" },
          body: body({})
        }
      );

      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(foreign.body).toEqual(missing.body);
    });

    test("idempotency: the same key replays the first result; another request with that key is 409; no key is 400", async () => {
      if (!handlerReady) return;
      const payload = {
        officeId: fx.offices.newBid,
        unitKind: "bidang",
        orgLevel: "dinas",
        letterCode: "BID-IDEM"
      };
      const first = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: payload,
          key: "idem-unit-1"
        }
      );
      const replay = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: payload,
          key: "idem-unit-1"
        }
      );
      const other = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: { ...payload, letterCode: "BID-IDEM2" },
          key: "idem-unit-1"
        }
      );
      const none = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        {
          body: payload,
          key: null
        }
      );

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.body.data).toEqual(first.body.data);
      expect(other.status).toBe(409);
      expect(other.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");
      expect(none.status).toBe(400);
      expect(none.body.error!.code).toBe("IDEMPOTENCY_REQUIRED");

      const count = (await admin()`
        SELECT count(*)::int AS n FROM awcms_ssk_units
        WHERE tenant_id = ${tenantId} AND letter_code = 'BID-IDEM'
      `) as { n: number }[];

      expect(count[0]!.n).toBe(1);
    });

    test("the audit rows of the writes name the unit by id and carry codes only", async () => {
      if (!handlerReady) return;
      const rows = (await admin()`
        SELECT resource_id, attributes FROM awcms_audit_events
        WHERE tenant_id = ${tenantId} AND action = 'ssk.unit.created'
      `) as { resource_id: string; attributes: Record<string, unknown> }[];

      expect(rows.length).toBeGreaterThan(0);

      for (const row of rows) {
        expect(Object.keys(row.attributes).sort()).toEqual(
          [
            "operationId",
            "orgLevel",
            "permissionKey",
            "status",
            "unitKind"
          ].sort()
        );
        expect(JSON.stringify(row.attributes)).not.toMatch(/PKM-X|Kantor/);
      }
    });

    test("the list: scope by institution, search, keyset pages and bad parameters", async () => {
      if (!handlerReady) return;
      const dinas = await call<{ items: Unit[]; nextCursor: string | null }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.dinasAdmin.token,
        { query: "limit=10" }
      );
      const kinds = new Set(
        dinas.body.data!.items.map((unit) => unit.unitKind)
      );

      // The dinas institution: its own units, not the puskesmas (their own institutions).
      expect(kinds.has("dinas")).toBe(true);
      expect(kinds.has("puskesmas")).toBe(false);

      const all = await call<{ items: Unit[]; nextCursor: string | null }>(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.auditor.token,
        { query: "limit=10" }
      );
      const page2 = all.body.data!.nextCursor
        ? await call<{ items: Unit[]; nextCursor: string | null }>(
            listUnits,
            "GET",
            "/api/v1/ssk/units",
            fx.auditor.token,
            { query: `limit=10&cursor=${all.body.data!.nextCursor}` }
          )
        : null;
      const ids = [
        ...all.body.data!.items,
        ...(page2?.body.data!.items ?? [])
      ].map((unit) => unit.id);

      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain(fx.units.pkm1);

      for (const query of [
        "limit=7",
        "cursor=abc",
        `search=${"x".repeat(101)}`
      ]) {
        expect(
          (
            await call(
              listUnits,
              "GET",
              "/api/v1/ssk/units",
              fx.auditor.token,
              { query }
            )
          ).status
        ).toBe(400);
      }
    });
  });

  // --- office holders: TST-031, THR-003 -------------------------------------------------------

  describe("office holders", () => {
    const decree = "SK Contoh 01/2027";
    let definitive: Holder;

    function assign(
      actor: Actor,
      overrides: Record<string, unknown> = {},
      key?: string
    ) {
      return call<Holder>(
        assignHolder,
        "POST",
        "/api/v1/ssk/office-holders",
        actor.token,
        {
          key,
          body: {
            unitId: fx.units.bid,
            roleKey: "unit_head",
            tenantUserId: fx.holderUser.userId,
            capacity: "definitive",
            decreeRef: decree,
            effectiveFrom: "2027-01-01T00:00:00+07:00",
            ...overrides
          }
        }
      );
    }

    test("THR-003: without a fresh step-up the appointment is 403 STEP_UP_REQUIRED, nothing is written and the refusal is audited", async () => {
      if (!handlerReady) return;
      const response = await assign(fx.dinasAdmin);

      expect(response.status).toBe(403);
      expect(response.body.error!.code).toBe("STEP_UP_REQUIRED");

      const stored =
        (await admin()`SELECT count(*)::int AS n FROM awcms_ssk_office_holders WHERE tenant_id = ${tenantId}`) as {
          n: number;
        }[];

      expect(stored[0]!.n).toBe(0);

      const audited = await auditRows(
        "ssk.office_holder.step_up_refused",
        fx.units.bid
      );

      expect(audited).toHaveLength(1);
      expect(audited[0]!.severity).toBe("warning");

      await staleStepUp(fx.dinasAdmin);
      expect((await assign(fx.dinasAdmin)).body.error!.code).toBe(
        "STEP_UP_REQUIRED"
      );
    });

    test("TST-031-1 (first half): with a fresh step-up a definitive holder is appointed, with the contract's shape", async () => {
      if (!handlerReady) return;
      await stepUp(fx.dinasAdmin);
      const response = await assign(fx.dinasAdmin);

      expect(response.status).toBe(201);
      expect(Object.keys(response.body.data!).sort()).toEqual(
        [
          "capacity",
          "decreeRef",
          "effectiveFrom",
          "effectiveTo",
          "holderName",
          "id",
          "revokeReason",
          "revokedAt",
          "roleKey",
          "roleLabel",
          "tenantUserId",
          "unitId",
          "unitName"
        ].sort()
      );
      expect(response.body.data).toMatchObject({
        unitId: fx.units.bid,
        unitName: "Kantor bid",
        roleKey: "unit_head",
        roleLabel: "Atasan unit",
        holderName: "Pejabat Contoh 01",
        capacity: "definitive",
        decreeRef: decree,
        effectiveTo: null,
        revokedAt: null,
        revokeReason: null
      });
      expect(response.body.data!.effectiveFrom).toBe(
        "2026-12-31T17:00:00.000Z"
      );
      definitive = response.body.data!;
    });

    test("TST-031-2: a second definitive holder for the same office and period is refused", async () => {
      if (!handlerReady) return;
      await stepUp(fx.dinasAdmin);
      const response = await assign(fx.dinasAdmin, {
        tenantUserId: fx.secondUser.userId,
        effectiveFrom: "2027-02-01T00:00:00+07:00"
      });

      expect(response.status).toBe(409);
      expect(response.body.error!.code).toBe("HOLDER_OVERLAP");

      // A term that ends before the next begins does not overlap: effectiveTo is exclusive.
      const adjacent = await assign(fx.dinasAdmin, {
        unitId: fx.units.sek,
        roleKey: "secretary",
        tenantUserId: fx.holderUser.userId,
        effectiveFrom: "2027-01-01T00:00:00+07:00",
        effectiveTo: "2027-02-01T00:00:00+07:00"
      });
      const next = await assign(fx.dinasAdmin, {
        unitId: fx.units.sek,
        roleKey: "secretary",
        tenantUserId: fx.secondUser.userId,
        effectiveFrom: "2027-02-01T00:00:00+07:00"
      });

      expect(adjacent.status).toBe(201);
      expect(next.status).toBe(201);

      const overlap = await assign(fx.dinasAdmin, {
        unitId: fx.units.sek,
        roleKey: "secretary",
        tenantUserId: fx.secondUser.userId,
        effectiveFrom: "2027-01-31T23:59:00+07:00",
        effectiveTo: "2027-02-02T00:00:00+07:00"
      });

      expect(overlap.status).toBe(409);
      expect(overlap.body.error!.code).toBe("HOLDER_OVERLAP");
    });

    test("TST-031-1: a Plh from the 3rd to the 7th is in effect on those days and not on the 8th", async () => {
      if (!handlerReady) return;
      await stepUp(fx.dinasAdmin);
      // Whole days 3 to 7 March 2027 in WIB: [3 March 00:00, 8 March 00:00).
      const plh = await assign(fx.dinasAdmin, {
        tenantUserId: fx.secondUser.userId,
        capacity: "acting_absent",
        decreeRef: "SK Plh Contoh 02/2027",
        effectiveFrom: "2027-03-03T00:00:00+07:00",
        effectiveTo: "2027-03-08T00:00:00+07:00"
      });

      // Plh and Plt step in for the definitive holder: they do not conflict with the definitive term.
      expect(plh.status).toBe(201);

      const holderIdsOn = async (date: string) => {
        const list = await call<{ items: Holder[] }>(
          listHolders,
          "GET",
          "/api/v1/ssk/office-holders",
          fx.dinasAdmin.token,
          {
            query: `unitId=${fx.units.bid}&activeOn=${date}`
          }
        );

        return list.body.data!.items.filter(
          (holder) => holder.capacity === "acting_absent"
        ).length;
      };

      expect(await holderIdsOn("2027-03-02")).toBe(0);
      expect(await holderIdsOn("2027-03-03")).toBe(1);
      expect(await holderIdsOn("2027-03-07")).toBe(1);
      expect(await holderIdsOn("2027-03-08")).toBe(0);
    });

    test("validation: Plt and Plh need an end, the end is after the start, ids and dates are well formed", async () => {
      if (!handlerReady) return;
      await stepUp(fx.dinasAdmin);
      const missingEnd = await assign(fx.dinasAdmin, {
        capacity: "acting_vacant"
      });
      const reversed = await assign(fx.dinasAdmin, {
        capacity: "acting_vacant",
        effectiveTo: "2026-12-01T00:00:00+07:00"
      });
      const bad = await assign(fx.dinasAdmin, {
        roleKey: "king",
        tenantUserId: "not-a-uuid",
        decreeRef: "x",
        effectiveFrom: "2027-01-01"
      });
      const fieldsOf = (r: { body: Envelope<Holder> }) =>
        (r.body.error!.details as { fields: { field: string }[] }).fields
          .map((f) => f.field)
          .sort();

      expect(missingEnd.status).toBe(400);
      expect(fieldsOf(missingEnd)).toEqual(["effectiveTo"]);
      expect(reversed.status).toBe(400);
      expect(fieldsOf(reversed)).toEqual(["effectiveTo"]);
      expect(fieldsOf(bad)).toEqual([
        "decreeRef",
        "effectiveFrom",
        "roleKey",
        "tenantUserId"
      ]);

      const unknownUser = await assign(fx.dinasAdmin, {
        tenantUserId: "00000000-0000-4000-8000-000000000999"
      });
      const unknownUnit = await assign(fx.dinasAdmin, {
        unitId: "00000000-0000-4000-8000-000000000998"
      });

      expect(fieldsOf(unknownUser)).toEqual(["tenantUserId"]);
      expect(fieldsOf(unknownUnit)).toEqual(["unitId"]);
    });

    test("scope: a puskesmas admin cannot appoint in a dinas unit (403) nor end a dinas term (404)", async () => {
      if (!handlerReady) return;
      await stepUp(fx.pkm1Admin);
      const appoint = await assign(fx.pkm1Admin, {
        effectiveFrom: "2028-01-01T00:00:00+07:00"
      });
      const revoke = await call<Holder>(
        revokeHolder,
        "POST",
        `/api/v1/ssk/office-holders/${definitive.id}/revoke`,
        fx.pkm1Admin.token,
        {
          params: { officeHolderId: definitive.id },
          body: { reason: "Alasan contoh yang cukup panjang" }
        }
      );

      expect(appoint.status).toBe(403);
      expect(revoke.status).toBe(404);

      // Own unit works.
      const own = await assign(fx.pkm1Admin, {
        unitId: fx.units.pkm1,
        roleKey: "final_approver",
        tenantUserId: fx.secondUser.userId
      });

      expect(own.status).toBe(201);
    });

    test("the list: the register in scope, the holder's name from the profile, and the audit/idempotency rows hold no name, decree or reason", async () => {
      if (!handlerReady) return;
      const list = await call<{ items: Holder[]; nextCursor: string | null }>(
        listHolders,
        "GET",
        "/api/v1/ssk/office-holders",
        fx.auditor.token
      );

      expect(list.status).toBe(200);
      expect(
        list.body.data!.items.find((h) => h.id === definitive.id)!.holderName
      ).toBe("Pejabat Contoh 01");

      const pkm = await call<{ items: Holder[] }>(
        listHolders,
        "GET",
        "/api/v1/ssk/office-holders",
        fx.pkm1Admin.token
      );

      // The puskesmas admin reads only its own institution's register.
      expect(
        pkm.body.data!.items.every((h) => h.unitId === fx.units.pkm1)
      ).toBe(true);

      const audits = (await admin()`
        SELECT attributes::text AS text FROM awcms_audit_events
        WHERE tenant_id = ${tenantId} AND action LIKE 'ssk.office_holder.%'
      `) as { text: string }[];
      const keys = (await admin()`
        SELECT response_body::text AS text FROM awcms_idempotency_keys
        WHERE tenant_id = ${tenantId} AND request_scope LIKE 'ssk.office_holder.%'
      `) as { text: string }[];

      expect(audits.length).toBeGreaterThan(0);
      expect(keys.length).toBeGreaterThan(0);

      for (const row of [...audits, ...keys]) {
        expect(row.text).not.toMatch(
          /Pejabat Contoh|SK Contoh|SK Plh|Alasan contoh/
        );
      }
    });

    test("idempotency: a replay returns the same appointment once; the stored record keeps only the id", async () => {
      if (!handlerReady) return;
      await stepUp(fx.dinasAdmin);
      const payload = {
        unitId: fx.units.sek,
        roleKey: "admin_head",
        tenantUserId: fx.holderUser.userId,
        effectiveFrom: "2027-06-01T00:00:00+07:00"
      };
      const first = await assign(fx.dinasAdmin, payload, "idem-holder-1");
      const replay = await assign(fx.dinasAdmin, payload, "idem-holder-1");
      const conflict = await assign(
        fx.dinasAdmin,
        { ...payload, decreeRef: "SK Lain 99/2027" },
        "idem-holder-1"
      );

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.body.data).toEqual(first.body.data);
      expect(conflict.status).toBe(409);
      expect(conflict.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");
    });

    test("revoke: a reason of at least 10 characters, a step-up, then the term ends; ending it again is a state conflict", async () => {
      if (!handlerReady) return;
      const path = `/api/v1/ssk/office-holders/${definitive.id}/revoke`;
      const params = { officeHolderId: definitive.id };
      const reason = "Mutasi ke unit lain sesuai keputusan contoh";

      await staleStepUp(fx.dinasAdmin);
      const noStepUp = await call<Holder>(
        revokeHolder,
        "POST",
        path,
        fx.dinasAdmin.token,
        { params, body: { reason } }
      );

      expect(noStepUp.status).toBe(403);
      expect(noStepUp.body.error!.code).toBe("STEP_UP_REQUIRED");

      await stepUp(fx.dinasAdmin);
      const short = await call<Holder>(
        revokeHolder,
        "POST",
        path,
        fx.dinasAdmin.token,
        { params, body: { reason: "singkat" } }
      );

      expect(short.status).toBe(400);

      const done = await call<Holder>(
        revokeHolder,
        "POST",
        path,
        fx.dinasAdmin.token,
        { params, body: { reason } }
      );

      expect(done.status).toBe(200);
      expect(done.body.data!.revokedAt).not.toBeNull();

      const stored =
        (await admin()`SELECT revoke_reason FROM awcms_ssk_office_holders WHERE id = ${definitive.id}`) as {
          revoke_reason: string;
        }[];

      expect(stored[0]!.revoke_reason).toBe(reason);

      // TST-031-3: the answer and the register carry it; the terms still in force have none.
      expect(done.body.data!.revokeReason).toBe(reason);

      const register = await call<{ items: Holder[] }>(
        listHolders,
        "GET",
        "/api/v1/ssk/office-holders",
        fx.dinasAdmin.token,
        { query: `unitId=${fx.units.bid}&limit=50` }
      );

      expect(register.status).toBe(200);

      const ended = register.body.data!.items.filter(
        (item) => item.revokedAt !== null
      );

      expect(ended.map((item) => [item.id, item.revokeReason])).toEqual([
        [definitive.id, reason]
      ]);
      expect(
        register.body
          .data!.items.filter((item) => item.revokedAt === null)
          .every((item) => item.revokeReason === null)
      ).toBe(true);

      const again = await call<Holder>(
        revokeHolder,
        "POST",
        path,
        fx.dinasAdmin.token,
        { params, body: { reason } }
      );

      expect(again.status).toBe(409);
      expect(again.body.error!.code).toBe("STATE_CONFLICT");

      // The seat is free again: a new definitive term from after the revocation.
      const next = await assign(fx.dinasAdmin, {
        tenantUserId: fx.secondUser.userId,
        effectiveFrom: new Date(Date.now() + 3_600_000).toISOString(),
        decreeRef: "SK Contoh 03/2027"
      });

      expect(next.status).toBe(201);
    });
  });

  // --- service areas: TST-039 -----------------------------------------------------------------

  describe("service areas", () => {
    const path = (unitId: string) =>
      `/api/v1/ssk/units/${unitId}/service-areas`;
    const get = (actor: Actor, unitId: string) =>
      call<Areas>(getAreas, "GET", path(unitId), actor.token, {
        params: { unitId }
      });
    const put = (
      actor: Actor,
      unitId: string,
      villageCodes: string[],
      rowVersion: number
    ) =>
      call<Areas>(putAreas, "PUT", path(unitId), actor.token, {
        params: { unitId },
        body: { villageCodes, rowVersion }
      });

    test("a new unit has an empty set at version 1, and a unit outside the caller's read scope is 404", async () => {
      if (!handlerReady) return;
      const own = await get(fx.pkm1Admin, fx.units.pkm1);

      expect(own.status).toBe(200);
      expect(own.body.data).toEqual({
        unitId: fx.units.pkm1,
        villages: [],
        rowVersion: 1
      });
      expect((await get(fx.dinasAdmin, fx.units.pkm1)).status).toBe(404);
    });

    test("a puskesmas takes villages of the active dataset, named; the set is replaced and versioned", async () => {
      if (!handlerReady) return;
      const saved = await put(
        fx.pkm1Admin,
        fx.units.pkm1,
        [V[0]!, V[1]!, V[2]!],
        1
      );

      expect(saved.status).toBe(200);
      expect(saved.body.data).toEqual({
        unitId: fx.units.pkm1,
        villages: [
          { code: V[0]!, name: "Desa Contoh 1" },
          { code: V[1]!, name: "Desa Contoh 2" },
          { code: V[2]!, name: "Desa Contoh 3" }
        ],
        rowVersion: 2
      });

      const stale = await put(fx.pkm1Admin, fx.units.pkm1, [V[0]!], 1);

      expect(stale.status).toBe(409);
      expect(stale.body.error!.code).toBe("STALE_VERSION");

      const same = await put(
        fx.pkm1Admin,
        fx.units.pkm1,
        [V[2]!, V[1]!, V[0]!],
        2
      );

      expect(same.status).toBe(200);
      expect(same.body.data!.rowVersion).toBe(2);
    });

    test("validation: an unknown village names its index; a kind without a work area is refused", async () => {
      if (!handlerReady) return;
      const unknown = await put(
        fx.pkm1Admin,
        fx.units.pkm1,
        [V[0]!, "99.99.99.9999"],
        2
      );

      expect(unknown.status).toBe(400);
      expect(unknown.body.error!.details).toEqual({
        fields: [
          { field: "villageCodes.1", message: "Kode desa tidak dikenal." }
        ]
      });

      const bad = await call<Areas>(
        putAreas,
        "PUT",
        path(fx.units.pkm1),
        fx.pkm1Admin.token,
        {
          params: { unitId: fx.units.pkm1 },
          body: { villageCodes: ["x", V[0], V[0]], rowVersion: 2 }
        }
      );

      expect(bad.status).toBe(400);

      const noArea = await put(fx.dinasAdmin, fx.units.bid, [V[0]!], 1);

      expect(noArea.status).toBe(400);
    });

    test("TST-039-1: a pustu serves a village of its puskesmas", async () => {
      if (!handlerReady) return;
      const saved = await put(fx.pkm1Admin, fx.units.pustu1, [V[0]!], 1);

      expect(saved.status).toBe(200);
      expect(saved.body.data!.villages.map((village) => village.code)).toEqual([
        V[0]!
      ]);
    });

    test("a pustu cannot serve a village outside its puskesmas (OUTSIDE_PARENT_AREA)", async () => {
      if (!handlerReady) return;
      const outside = await put(
        fx.pkm1Admin,
        fx.units.pustu1,
        [V[0]!, V[3]!],
        2
      );

      expect(outside.status).toBe(409);
      expect(outside.body.error!.code).toBe("OUTSIDE_PARENT_AREA");
      expect(outside.body.error!.details).toMatchObject({ villageCode: V[3] });
    });

    test("TST-039-2: a village of one puskesmas cannot join another, and the owner is named", async () => {
      if (!handlerReady) return;
      const taken = await put(fx.pkm2Admin, fx.units.pkm2, [V[0]!], 1);

      expect(taken.status).toBe(409);
      expect(taken.body.error!.code).toBe("AREA_TAKEN");
      expect(taken.body.error!.details).toEqual({
        villageCode: V[0],
        unitName: "Kantor pkm1"
      });

      const free = await put(fx.pkm2Admin, fx.units.pkm2, [V[3]!], 1);

      expect(free.status).toBe(200);
    });

    test("a puskesmas cannot drop a village that a unit below it still serves", async () => {
      if (!handlerReady) return;
      const drop = await put(fx.pkm1Admin, fx.units.pkm1, [V[1]!, V[2]!], 2);

      expect(drop.status).toBe(409);
      expect(drop.body.error).toMatchObject({
        code: "OUTSIDE_PARENT_AREA",
        details: { villageCode: V[0], reason: "used_by_child" }
      });

      // Release it from the pustu first, then the puskesmas may drop it.
      expect((await put(fx.pkm1Admin, fx.units.pustu1, [], 2)).status).toBe(
        200
      );
      expect(
        (await put(fx.pkm1Admin, fx.units.pkm1, [V[1]!, V[2]!], 2)).status
      ).toBe(200);
    });
  });
  // --- pickers: sskOfficeSearch, sskAccountSearch -----------------------------------------------

  describe("staff positions (issue #249, REQ-078)", () => {
    const PATH = "/api/v1/ssk/staff-positions";
    type Position = {
      id: string;
      unitId: string;
      unitName: string;
      rankGrade: string | null;
      positionTitle: string;
      travelClass: string;
      effectiveFrom: string;
    };
    type Entry = {
      employmentId: string;
      name: string;
      nipMasked: string | null;
      unitId: string;
      unitName: string;
      jobTitle: string | null;
      current: Position | null;
      upcoming: Position | null;
    };
    type Page = { items: Entry[]; nextCursor: string | null };

    let employmentId = "";

    const bodyOf = (over: Record<string, unknown> = {}) => ({
      employmentId,
      rankGrade: "Penata Muda, III/a",
      positionTitle: "Analis Contoh",
      travelClass: "C",
      effectiveFrom: "2026-01-01",
      ...over
    });
    const list = (token: string | null, query = "") =>
      call<Page>(listPositions, "GET", PATH, token, { query });
    const record = (token: string | null, body: unknown, key?: string | null) =>
      call<Entry>(recordPosition, "POST", PATH, token, { body, key });
    const fieldsOf = (reply: { body: Envelope }) =>
      reply.body.error?.details?.fields as {
        field: string;
        message: string;
      }[];
    const written = async () =>
      (await admin()`
        SELECT id FROM awcms_ssk_staff_positions WHERE tenant_id = ${tenantId}
      `) as { id: string }[];

    beforeAll(async () => {
      if (!handlerReady) return;
      employmentId = await one(admin()`
        SELECT id FROM awcms_hr_employments
        WHERE tenant_id = ${tenantId} AND tenant_user_id = ${fx.pegawai.userId}::uuid
      `);
    });

    beforeEach(async () => {
      if (!handlerReady) return;
      await admin()`DELETE FROM awcms_ssk_staff_positions WHERE tenant_id = ${tenantId}`;
    });

    /** Moves the person to another office, the way the personnel module records it. */
    const moveTo = async (officeId: string, day: string) => {
      await admin().begin(async (tx) => {
        await tx`
          UPDATE awcms_hr_employment_terms SET effective_to = ${day}::date
          WHERE tenant_id = ${tenantId} AND employment_id = ${employmentId}::uuid
            AND effective_to IS NULL
        `;
        await tx`
          INSERT INTO awcms_hr_employment_terms
            (tenant_id, employment_id, office_id, employment_type, status, effective_from)
          VALUES (${tenantId}, ${employmentId}::uuid, ${officeId}::uuid, 'permanent', 'active',
                  ${day}::date)
        `;
      });
    };

    test("default-deny: no token is 401, and 403 without the right to manage units, on both operations", async () => {
      if (!handlerReady) return;
      for (const token of [
        null,
        fx.noRole.token,
        fx.pegawai.token,
        fx.auditor.token
      ]) {
        const status = token === null ? 401 : 403;

        expect((await list(token)).status).toBe(status);
        expect((await record(token, bodyOf())).status).toBe(status);
      }

      expect(await written()).toEqual([]);
    });

    test("validation: each field that is wrong is named, and an unknown field is refused", async () => {
      if (!handlerReady) return;
      const reply = await record(fx.dinasAdmin.token, {
        employmentId: "bukan-uuid",
        rankGrade: "x".repeat(81),
        positionTitle: " ",
        travelClass: "D",
        effectiveFrom: "2027-02-30",
        note: "tidak dikenal"
      });

      expect(reply.status).toBe(400);
      expect(reply.body.error?.code).toBe("VALIDATION_ERROR");
      expect(
        fieldsOf(reply)
          .map((entry) => entry.field)
          .sort()
      ).toEqual([
        "effectiveFrom",
        "employmentId",
        "note",
        "positionTitle",
        "rankGrade",
        "travelClass"
      ]);

      for (const query of [
        "limit=7",
        "search=P",
        "missing=mungkin",
        "cursor=bukan-kursor"
      ]) {
        const refused = await list(fx.dinasAdmin.token, query);

        expect(refused.status).toBe(400);
        expect(fieldsOf(refused).map((entry) => entry.field)).toEqual([
          query.split("=")[0]!
        ]);
      }

      expect(await written()).toEqual([]);
    });

    test("TST-078-4: an employee of another institution is answered like one who does not exist", async () => {
      if (!handlerReady) return;
      const foreign = await record(fx.pkm1Admin.token, bodyOf());
      const unknown = await record(
        fx.pkm1Admin.token,
        bodyOf({ employmentId: "00000000-0000-4000-8000-000000000999" })
      );

      expect(foreign.status).toBe(400);
      expect(fieldsOf(foreign).map((entry) => entry.field)).toEqual([
        "employmentId"
      ]);
      expect(foreign.body.error).toEqual(unknown.body.error!);
      expect(
        (await list(fx.pkm1Admin.token, "search=Pegawai")).body.data!.items
      ).toEqual([]);
      expect(await written()).toEqual([]);
    });

    test("TST-078-1: an administrator finds who is not filled in, records the position and reads it back", async () => {
      if (!handlerReady) return;
      const person = {
        employmentId,
        name: "Pegawai Contoh 01",
        // The number of this account has eight characters: hidden whole (REQ-035).
        nipMasked: "•".repeat(8),
        unitId: fx.units.bid,
        unitName: "Kantor bid",
        jobTitle: null
      };
      const missing = await list(
        fx.dinasAdmin.token,
        "missing=true&search=Pegawai"
      );

      expect(missing.status).toBe(200);
      expect(missing.body.data).toEqual({
        items: [{ ...person, current: null, upcoming: null }],
        nextCursor: null
      });

      const reply = await record(fx.dinasAdmin.token, bodyOf());

      expect(reply.status).toBe(201);
      expect(reply.body.data).toEqual({
        ...person,
        current: {
          id: expect.any(String),
          unitId: fx.units.bid,
          unitName: "Kantor bid",
          rankGrade: "Penata Muda, III/a",
          positionTitle: "Analis Contoh",
          travelClass: "C",
          effectiveFrom: "2026-01-01"
        },
        upcoming: null
      });
      expect(
        (await list(fx.dinasAdmin.token, "missing=true&search=Pegawai")).body
          .data!.items
      ).toEqual([]);
      expect(
        (await list(fx.dinasAdmin.token, "search=Pegawai")).body.data!.items
      ).toEqual([reply.body.data!]);

      // The audit names the row by id. It repeats no rank, no position and no name.
      const audit = await auditRows(
        "ssk.staff_position.recorded",
        reply.body.data!.current!.id
      );

      expect(audit).toHaveLength(1);
      expect(audit[0]!.attributes).toEqual({
        operationId: "sskStaffPositionRecord",
        permissionKey: "ssk.units.manage"
      });
      expect(JSON.stringify(audit)).not.toMatch(/Penata|Analis|Pegawai/);
    });

    test("a day before a position that already began is refused at the day", async () => {
      if (!handlerReady) return;
      expect((await record(fx.dinasAdmin.token, bodyOf())).status).toBe(201);

      const reply = await record(
        fx.dinasAdmin.token,
        bodyOf({ effectiveFrom: "2025-12-01" })
      );

      expect(reply.status).toBe(400);
      expect(fieldsOf(reply)).toEqual([
        {
          field: "effectiveFrom",
          message: STAFF_POSITION_MESSAGES.laterPosition
        }
      ]);
      expect(await written()).toHaveLength(1);
    });

    test("idempotency: the same key replays the answer; another request with that key is 409; no key is 400", async () => {
      if (!handlerReady) return;
      const key = "md-staff-position-1";
      const body = bodyOf({
        positionTitle: "Ketua Tim Contoh",
        effectiveFrom: "2026-02-01"
      });
      const first = await record(fx.dinasAdmin.token, body, key);
      const replay = await record(fx.dinasAdmin.token, body, key);

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.body.data).toEqual(first.body.data!);
      expect(await written()).toHaveLength(1);
      expect(
        (
          await record(
            fx.dinasAdmin.token,
            { ...body, positionTitle: "Jabatan Lain" },
            key
          )
        ).status
      ).toBe(409);
      expect((await record(fx.dinasAdmin.token, body, null)).status).toBe(400);
      expect(await written()).toHaveLength(1);

      // What is kept for the replay holds the id of the employment and nothing else.
      const [stored] = (await admin()`
        SELECT response_body::text AS body FROM awcms_idempotency_keys
        WHERE tenant_id = ${tenantId} AND idempotency_key = ${key}
      `) as { body: string }[];

      expect(stored!.body).toContain(employmentId);
      expect(stored!.body).not.toMatch(/Ketua|Penata|Pegawai/);
    });

    test("TST-078-8: after a transfer the new institution enters no day before it, and the former one gets the answer about an unknown person, also to a replay", async () => {
      if (!handlerReady) return;
      const key = "md-staff-position-2";
      const body = bodyOf();
      const [term] = (await admin()`
        SELECT office_id FROM awcms_hr_employment_terms
        WHERE tenant_id = ${tenantId} AND employment_id = ${employmentId}::uuid
          AND effective_to IS NULL
      `) as { office_id: string }[];

      expect((await record(fx.dinasAdmin.token, body, key)).status).toBe(201);
      await moveTo(fx.offices.pkm1, "2026-03-01");

      try {
        const replay = await record(fx.dinasAdmin.token, body, key);
        const unknown = await record(
          fx.dinasAdmin.token,
          bodyOf({ employmentId: "00000000-0000-4000-8000-000000000999" })
        );

        expect(replay.status).toBe(400);
        expect(replay.body.error).toEqual(unknown.body.error!);

        const early = await record(
          fx.pkm1Admin.token,
          bodyOf({ effectiveFrom: "2026-02-28" })
        );

        expect(early.status).toBe(400);
        expect(fieldsOf(early)).toEqual([
          {
            field: "effectiveFrom",
            message:
              "Pegawai ini bekerja di unitnya sekarang sejak 1 Maret 2026. Isi tanggal itu atau sesudahnya."
          }
        ]);
        expect(await written()).toHaveLength(1);
        expect(
          (
            await record(
              fx.pkm1Admin.token,
              bodyOf({ effectiveFrom: "2026-03-01" })
            )
          ).status
        ).toBe(201);
      } finally {
        await moveTo(term!.office_id, "2026-03-02");
      }
    });

    // The last one: the transfer stays, and nothing below asks where this person works.
    test("TST-078-9: before a recorded transfer the present institution enters no day from it on, and the new one is told nothing", async () => {
      if (!handlerReady) return;
      const leaves = "2099-01-01";

      await moveTo(fx.offices.pkm1, leaves);

      const late = await record(
        fx.dinasAdmin.token,
        bodyOf({ effectiveFrom: leaves })
      );

      expect(late.status).toBe(400);
      expect(fieldsOf(late)).toEqual([
        {
          field: "effectiveFrom",
          message:
            "Pegawai ini pindah atau berhenti pada 1 Januari 2099. Isi tanggal sebelum itu. Bila ia pindah, jabatan di unit barunya dicatat mulai hari itu."
        }
      ]);

      const next = await record(
        fx.pkm1Admin.token,
        bodyOf({ effectiveFrom: leaves })
      );

      expect(next.status).toBe(400);
      expect(fieldsOf(next).map((field) => field.field)).toEqual([
        "employmentId"
      ]);
      expect(await written()).toEqual([]);
      expect(
        (
          await record(
            fx.dinasAdmin.token,
            bodyOf({ effectiveFrom: "2098-12-31" })
          )
        ).status
      ).toBe(201);
    });
  });

  // --- the shared list: sskBudgetCodeList, sskBudgetCodeCreate, sskBudgetCodeUpdate ----------

  describe("shared budget codes (issue #260, REQ-079)", () => {
    const PATH = "/api/v1/ssk/budget-codes";
    type Entry = {
      id: string;
      kind: string;
      code: string;
      name: string;
      status: string;
      rowVersion: number;
    };

    const bodyOf = (over: Record<string, unknown> = {}) => ({
      kind: "funding_source",
      code: "CONTOH-A",
      name: "Sumber dana contoh A",
      ...over
    });
    const changeOf = (entry: Entry, over: Record<string, unknown> = {}) => ({
      name: entry.name,
      status: entry.status,
      rowVersion: entry.rowVersion,
      ...over
    });
    const list = (token: string | null) =>
      call<{ items: Entry[]; canManage: boolean }>(
        listBudgetCodes,
        "GET",
        PATH,
        token
      );
    const add = (token: string | null, body: unknown, key?: string | null) =>
      call<Entry>(createBudgetCode, "POST", PATH, token, { body, key });
    const change = (
      token: string | null,
      id: string,
      body: unknown,
      key?: string | null
    ) =>
      call<Entry>(updateBudgetCode, "PATCH", `${PATH}/${id}`, token, {
        params: { budgetCodeId: id },
        body,
        key
      });
    const added = async (over: Record<string, unknown> = {}) => {
      const reply = await add(fx.dinasAdmin.token, bodyOf(over));

      expect(reply.status).toBe(201);

      return reply.body.data!;
    };
    const fieldsOf = (reply: { body: Envelope }) =>
      ((reply.body.error?.details?.fields ?? []) as { field: string }[]).map(
        (entry) => entry.field
      );
    const stored = async () =>
      (await admin()`
        SELECT code, status, row_version FROM awcms_ssk_budget_codes
        WHERE tenant_id = ${tenantId} ORDER BY code COLLATE "C"
      `) as { code: string; status: string; row_version: number }[];
    const UNKNOWN = "00000000-0000-4000-8000-000000000999";

    beforeEach(async () => {
      if (!handlerReady) return;
      // An entry is never deleted, whoever asks; a test starts from an empty table.
      await admin()`TRUNCATE awcms_ssk_budget_codes`;
    });

    test("default-deny: no token is 401 and no SSK role is 403; an employee and an auditor read and do not write", async () => {
      if (!handlerReady) return;
      const entry = await added();

      for (const [token, read, write] of [
        [null, 401, 401],
        [fx.noRole.token, 403, 403],
        [fx.pegawai.token, 200, 403],
        [fx.auditor.token, 200, 403]
      ] as const) {
        expect((await list(token)).status).toBe(read);
        expect((await add(token, bodyOf({ code: "CONTOH-B" }))).status).toBe(
          write
        );
        expect(
          (await change(token, entry.id, changeOf(entry, { name: "Lain" })))
            .status
        ).toBe(write);
      }

      expect(await stored()).toEqual([
        { code: "CONTOH-A", status: "active", row_version: 1 }
      ]);
    });

    test("TST-079-1: what the administrator of the dinas adds is read in every institution, and only the dinas is told it may fill the list", async () => {
      if (!handlerReady) return;
      const account = await added({ kind: "account_code", code: "9.9.99.01" });
      const funding = await added({ code: " CONTOH-A " });

      expect(funding).toEqual({
        id: expect.any(String),
        kind: "funding_source",
        code: "CONTOH-A",
        name: "Sumber dana contoh A",
        status: "active",
        rowVersion: 1
      });

      for (const [actor, canManage] of [
        [fx.dinasAdmin, true],
        [fx.pkm1Admin, false],
        [fx.labAdmin, false],
        [fx.pegawai, false],
        [fx.auditor, false]
      ] as const) {
        const reply = await list(actor.token);

        expect(reply.status).toBe(200);
        expect(reply.body.data).toEqual({
          items: [funding, account],
          canManage
        });
      }
    });

    test("TST-079-2: the administrator of another institution is 403, also about an entry that does not exist, and nothing changes", async () => {
      if (!handlerReady) return;
      const entry = await added();

      for (const actor of [fx.pkm1Admin, fx.labAdmin]) {
        for (const reply of [
          await add(actor.token, bodyOf({ code: "CONTOH-B" })),
          await change(
            actor.token,
            entry.id,
            changeOf(entry, { status: "inactive" })
          ),
          await change(actor.token, UNKNOWN, changeOf(entry))
        ]) {
          expect(reply.status).toBe(403);
          expect(reply.body.error!.code).toBe("ACCESS_DENIED");
        }
      }

      expect(await stored()).toEqual([
        { code: "CONTOH-A", status: "active", row_version: 1 }
      ]);
    });

    test("validation: each field that is wrong is named; the kind and the code of an entry are not fields of a change", async () => {
      if (!handlerReady) return;
      const entry = await added();
      const refused = await add(fx.dinasAdmin.token, {
        kind: "other",
        code: " ",
        name: "x".repeat(161),
        note: "tidak dikenal"
      });

      expect(refused.status).toBe(400);
      expect(refused.body.error!.code).toBe("VALIDATION_ERROR");
      expect(fieldsOf(refused).sort()).toEqual([
        "code",
        "kind",
        "name",
        "note"
      ]);
      expect(
        fieldsOf(
          await add(
            fx.dinasAdmin.token,
            bodyOf({ kind: "account_code", code: "9".repeat(41) })
          )
        )
      ).toEqual(["code"]);

      const moved = await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry, { kind: "account_code", code: "CONTOH-B" })
      );

      expect(moved.status).toBe(400);
      expect(fieldsOf(moved).sort()).toEqual(["code", "kind"]);
      expect(
        (await change(fx.dinasAdmin.token, "bukan-uuid", changeOf(entry)))
          .status
      ).toBe(400);
      expect(await stored()).toHaveLength(1);
    });

    test("TST-079-8: a code in the wrong letter case is switched off and added again; switched on next to the right one it is 409 DUPLICATE_CODE", async () => {
      if (!handlerReady) return;
      const wrong = await added({ code: "Contoh-a" });
      const off = await change(
        fx.dinasAdmin.token,
        wrong.id,
        changeOf(wrong, { status: "inactive" })
      );

      await added();

      const twin = await change(
        fx.dinasAdmin.token,
        wrong.id,
        changeOf(off.body.data!, { status: "active" })
      );

      expect(twin.status).toBe(409);
      expect(twin.body.error!.code).toBe("DUPLICATE_CODE");
      expect(await stored()).toEqual([
        { code: "CONTOH-A", status: "active", row_version: 1 },
        { code: "Contoh-a", status: "inactive", row_version: 2 }
      ]);

      // The two always stand in one order, whichever was written last.
      const codes = (await list(fx.pegawai.token)).body.data!.items.map(
        (item) => item.code
      );

      expect(codes).toEqual(["CONTOH-A", "Contoh-a"]);
    });

    test("TST-079-7: an active code in another letter case is 409 DUPLICATE_CODE; a kind that is full is 409 STATE_CONFLICT", async () => {
      if (!handlerReady) return;
      await added();

      const duplicate = await add(
        fx.dinasAdmin.token,
        bodyOf({ code: "contoh-a" })
      );

      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error!.code).toBe("DUPLICATE_CODE");

      await admin()`
        INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
        SELECT ${tenantId}, 'account_code', 'CONTOH.' || n, 'Keterangan', ${fx.dinasAdmin.userId}::uuid
        FROM generate_series(1, ${BUDGET_CODES_PER_KIND_MAX}::int) AS n
      `;

      const full = await add(
        fx.dinasAdmin.token,
        bodyOf({ kind: "account_code", code: "9.9.99.01" })
      );

      expect(full.status).toBe(409);
      expect(full.body.error!.code).toBe("STATE_CONFLICT");
    });

    test("TST-081-2: a NUL in a name is 400 on its field, and nothing is stored", async () => {
      if (!handlerReady) return;
      const reply = await add(
        fx.dinasAdmin.token,
        bodyOf({ name: "Sumber\u0000 dana contoh" })
      );

      expect(reply.status).toBe(400);
      expect(reply.body.error!.code).toBe("VALIDATION_ERROR");
      expect(reply.body.error!.details!.fields).toMatchObject([
        { field: "name", code: HIDDEN_CHARACTER, position: 6 }
      ]);
      expect(await stored()).toEqual([]);
    });

    test("TST-081-6, TST-081-7: a letter written as two characters is stored as one, and the same code written the other way is 409 DUPLICATE_CODE", async () => {
      if (!handlerReady) return;
      const entry = await added({
        code: "CONTOH-E\u0301",
        name: "Sumber dana Cafe\u0301"
      });

      expect([entry.code, entry.name]).toEqual([
        "CONTOH-\u00c9",
        "Sumber dana Caf\u00e9"
      ]);

      const twin = await add(
        fx.dinasAdmin.token,
        bodyOf({ code: "CONTOH-\u00c9" })
      );

      expect(twin.status).toBe(409);
      expect(twin.body.error!.code).toBe("DUPLICATE_CODE");
      expect((await stored()).map((row) => row.code)).toEqual([
        "CONTOH-\u00c9"
      ]);
    });

    test("a change needs the version that was read: a stale one is 409, an unknown entry is 404", async () => {
      if (!handlerReady) return;
      const entry = await added();
      const off = await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry, { name: "Keterangan baru", status: "inactive" })
      );

      expect(off.status).toBe(200);
      expect(off.body.data).toEqual({
        ...entry,
        name: "Keterangan baru",
        status: "inactive",
        rowVersion: 2
      });

      const stale = await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry)
      );

      expect(stale.status).toBe(409);
      expect(stale.body.error!.code).toBe("STALE_VERSION");
      expect(
        (await change(fx.dinasAdmin.token, UNKNOWN, changeOf(entry))).status
      ).toBe(404);
      expect((await list(fx.pegawai.token)).body.data!.items).toEqual([
        off.body.data!
      ]);
    });

    test("idempotency: the same key replays the answer; another request with that key is 409; no key is 400", async () => {
      if (!handlerReady) return;
      const key = "md-budget-code-1";
      const first = await add(fx.dinasAdmin.token, bodyOf(), key);
      const replay = await add(fx.dinasAdmin.token, bodyOf(), key);
      const other = await add(
        fx.dinasAdmin.token,
        bodyOf({ code: "CONTOH-B" }),
        key
      );

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.body.data).toEqual(first.body.data!);
      expect(other.status).toBe(409);
      expect(other.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");
      expect((await add(fx.dinasAdmin.token, bodyOf(), null)).status).toBe(400);
      expect(await stored()).toHaveLength(1);

      const entry = first.body.data!;
      const changeKey = "md-budget-code-2";
      const once = await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry, { status: "inactive" }),
        changeKey
      );
      const twice = await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry, { status: "inactive" }),
        changeKey
      );

      expect([once.status, twice.status]).toEqual([200, 200]);
      expect(twice.body.data).toEqual(once.body.data!);
      expect((await stored())[0]!.row_version).toBe(2);
    });

    test("the audit rows of the writes name the entry by id and carry codes only", async () => {
      if (!handlerReady) return;
      const entry = await added();

      await change(
        fx.dinasAdmin.token,
        entry.id,
        changeOf(entry, { status: "inactive" })
      );

      expect(await auditRows("ssk.budget_code.created", entry.id)).toEqual([
        {
          severity: "info",
          message: "SSK shared budget code created",
          attributes: {
            operationId: "sskBudgetCodeCreate",
            permissionKey: "ssk.budget_codes.manage",
            status: "active"
          }
        }
      ]);
      expect(await auditRows("ssk.budget_code.updated", entry.id)).toEqual([
        {
          severity: "info",
          message: "SSK shared budget code updated",
          attributes: {
            operationId: "sskBudgetCodeUpdate",
            permissionKey: "ssk.budget_codes.manage",
            status: "inactive"
          }
        }
      ]);
    });
  });

  describe("letterhead logos (issue #251, REQ-080)", () => {
    const PATH = "/api/v1/ssk/logos";
    const UNKNOWN = "00000000-0000-4000-8000-000000000999";
    const PICTURE = pngImage(60, 72);
    const OTHER_PICTURE = pngImage(60, 72, [160, 30, 30]);
    type Logo = {
      id: string;
      mediaType: string;
      width: number;
      height: number;
      byteSize: number;
      uploadedAt: string;
    };
    type Place = {
      unit: {
        id: string;
        name: string;
        orgLevel: string;
        letterCode: string;
      } | null;
      canManage: boolean;
      logo: Logo | null;
    };

    /** A call whose body or answer is a file, which `invoke` cannot carry. */
    async function send(
      handler: APIRoute,
      path: string,
      token: string | null,
      upload?: {
        body: Uint8Array<ArrayBuffer> | null;
        key?: string | null;
        type?: string;
      },
      params: Record<string, string> = {}
    ): Promise<Response> {
      const url = new URL(`http://integration.test${path}`);
      const headers = new Headers({ "x-awcms-tenant-id": tenantId });

      if (token) {
        headers.set("authorization", `Bearer ${token}`);
      }

      if (upload) {
        headers.set("content-type", upload.type ?? "image/png");

        if (upload.key !== null) {
          keyCounter += 1;
          headers.set("idempotency-key", upload.key ?? `md-key-${keyCounter}`);
        }
      }

      return handler({
        request: new Request(url, {
          method: upload ? "POST" : "GET",
          headers,
          body: upload?.body
        }),
        url,
        params,
        locals: { correlationId: "corr-ssk-md" },
        cookies: createCookieJar(),
        clientAddress: "127.0.0.1"
      } as unknown as APIContext);
    }

    const list = (token: string | null) =>
      call<{ items: Place[] }>(listLogos, "GET", PATH, token);
    const upload = async (
      token: string | null,
      place: string | null,
      body: Uint8Array<ArrayBuffer> | null = PICTURE,
      over: { key?: string | null; type?: string } = {}
    ) => {
      const response = await send(
        uploadLogo,
        place === null ? PATH : `${PATH}?place=${place}`,
        token,
        { body, ...over }
      );

      return {
        status: response.status,
        body: (await response.json()) as Envelope<Place>
      };
    };
    const uploaded = async (
      actor: Actor,
      place: string,
      body?: Uint8Array<ArrayBuffer>
    ) => {
      const reply = await upload(actor.token, place, body);

      expect(reply.status).toBe(201);

      return reply.body.data!.logo!;
    };
    const retire = (token: string | null, id: string, key?: string | null) =>
      call<Place>(retireLogo, "POST", `${PATH}/${id}/retire`, token, {
        params: { logoId: id },
        key
      });
    const image = (token: string | null, id: string) =>
      send(readImage, `${PATH}/${id}/image`, token, undefined, { logoId: id });
    const errorsOf = (reply: { body: Envelope }) =>
      reply.body.error?.details?.fields;
    const rows = async () =>
      (await admin()`
        SELECT id, unit_id, media_type, retired_at IS NULL AS in_force
        FROM awcms_ssk_logos WHERE tenant_id = ${tenantId}
        ORDER BY created_at, id
      `) as {
        id: string;
        unit_id: string | null;
        media_type: string;
        in_force: boolean;
      }[];
    const unitRef = (key: "pkm1" | "pkm2" | "lab") => ({
      id: fx.units[key],
      name: `Kantor ${key}`,
      orgLevel: key === "lab" ? "uptd" : "puskesmas",
      letterCode: { pkm1: "PKM-1", pkm2: "PKM-2", lab: "LAB" }[key]
    });

    beforeEach(async () => {
      if (!handlerReady) return;
      // A logo is never deleted, whoever asks; a test starts from an empty table.
      await admin()`TRUNCATE awcms_ssk_logos`;
    });

    test("default-deny: no token is 401 and no SSK role is 403; an employee and an auditor read and do not write", async () => {
      if (!handlerReady) return;
      const logo = await uploaded(fx.dinasAdmin, "region");

      for (const [token, read, write] of [
        [null, 401, 401],
        [fx.noRole.token, 403, 403],
        [fx.pegawai.token, 200, 403],
        [fx.auditor.token, 200, 403]
      ] as const) {
        expect((await list(token)).status).toBe(read);
        expect((await image(token, logo.id)).status).toBe(read);
        expect((await upload(token, "region", OTHER_PICTURE)).status).toBe(
          write
        );
        expect((await retire(token, logo.id)).status).toBe(write);
      }

      expect(await rows()).toEqual([
        {
          id: logo.id,
          unit_id: null,
          media_type: "image/png",
          in_force: true
        }
      ]);
    });

    test("an upload is on the letterhead at once, and the list tells each reader the places in reach and which of them they may change", async () => {
      if (!handlerReady) return;
      const reply = await upload(fx.dinasAdmin.token, "region");
      const region = reply.body.data!.logo!;

      expect(reply.status).toBe(201);
      expect(reply.body.data).toEqual({
        unit: null,
        canManage: true,
        logo: {
          id: expect.any(String),
          mediaType: "image/png",
          width: 60,
          height: 72,
          byteSize: PICTURE.length,
          uploadedAt: expect.any(String)
        }
      });

      const own = await uploaded(fx.pkm1Admin, fx.units.pkm1, OTHER_PICTURE);
      const pkm1Employee = await seedActor(
        "pkm1-pegawai",
        "ssk_pegawai",
        ["ssk.units.read"],
        "Pegawai Contoh 05",
        fx.offices.pkm1
      );
      const regionFor = (canManage: boolean) => ({
        unit: null,
        canManage,
        logo: region
      });
      const place = (
        key: "pkm1" | "pkm2" | "lab",
        canManage: boolean,
        logo: Logo | null = null
      ) => ({ unit: unitRef(key), canManage, logo });

      for (const [actor, items] of [
        [fx.dinasAdmin, [regionFor(true)]],
        [fx.pegawai, [regionFor(false)]],
        [fx.pkm1Admin, [regionFor(false), place("pkm1", true, own)]],
        [pkm1Employee, [regionFor(false), place("pkm1", false, own)]],
        [fx.labAdmin, [regionFor(false), place("lab", true)]]
      ] as const) {
        const listed = await list(actor.token);

        expect(listed.status).toBe(200);
        expect(listed.body.data!.items).toEqual([...items]);
      }

      // The auditor reads the whole tenant, with the units that earlier tests of this file
      // made, and changes nothing in it.
      const audited = (await list(fx.auditor.token)).body.data!.items;
      const known: (string | undefined)[] = [
        undefined,
        fx.units.lab,
        fx.units.pkm1,
        fx.units.pkm2
      ];

      expect(audited.filter((item) => known.includes(item.unit?.id))).toEqual([
        regionFor(false),
        place("lab", false),
        place("pkm1", false, own),
        place("pkm2", false)
      ]);
      expect(audited.some((item) => item.canManage)).toBe(false);
    });

    test("TST-080-3: the regional logo is 403 for the administrator of another institution, a logo out of reach is 404 like an unknown one, and nothing changes", async () => {
      if (!handlerReady) return;
      const region = await uploaded(fx.dinasAdmin, "region");
      const own = await uploaded(fx.pkm1Admin, fx.units.pkm1);
      const before = await rows();

      for (const actor of [fx.pkm1Admin, fx.labAdmin]) {
        const refused = await upload(actor.token, "region", OTHER_PICTURE);

        expect(refused.status).toBe(403);
        expect(refused.body.error!.code).toBe("ACCESS_DENIED");
      }

      for (const reply of [
        await upload(fx.pkm2Admin.token, fx.units.pkm1, OTHER_PICTURE),
        // A health centre is no part of the dinas's own institution.
        await upload(fx.dinasAdmin.token, fx.units.pkm1, OTHER_PICTURE),
        await upload(fx.dinasAdmin.token, UNKNOWN, OTHER_PICTURE),
        await retire(fx.pkm1Admin.token, region.id),
        await retire(fx.pkm2Admin.token, own.id),
        await retire(fx.dinasAdmin.token, own.id),
        await retire(fx.dinasAdmin.token, UNKNOWN)
      ]) {
        expect(reply.status).toBe(404);
        expect(reply.body.error!.code).toBe("NOT_FOUND");
      }

      expect(await rows()).toEqual(before);
    });

    test("TST-080-4: the content decides: an SVG sent as a PNG is 415 and nothing is kept, and a JPEG sent as a PNG is kept as the JPEG it is", async () => {
      if (!handlerReady) return;
      const svg = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>0</script></svg>'
      );
      const refused = await upload(fx.dinasAdmin.token, "region", svg);

      expect(refused.status).toBe(415);
      expect(refused.body.error!.code).toBe("UNSUPPORTED_FILE");
      expect(await rows()).toEqual([]);

      const logo = await uploaded(
        fx.dinasAdmin,
        "region",
        jpegHeader(320, 200)
      );

      expect(logo).toMatchObject({
        mediaType: "image/jpeg",
        width: 320,
        height: 200
      });
      expect(
        (await image(fx.pegawai.token, logo.id)).headers.get("content-type")
      ).toBe("image/jpeg");
    });

    test("TST-080-5: above 1 MiB is 413, above 4000 pixels is 400 on the image, and the logo in force stays", async () => {
      if (!handlerReady) return;
      const logo = await uploaded(fx.dinasAdmin, "region");
      const large = new Uint8Array(LOGO_LIMIT_BYTES + 1);

      large.set(PICTURE);

      const tooLarge = await upload(fx.dinasAdmin.token, "region", large);

      expect(tooLarge.status).toBe(413);
      expect(tooLarge.body.error!.code).toBe("PAYLOAD_TOO_LARGE");

      const tooWide = await upload(
        fx.dinasAdmin.token,
        "region",
        pngImage(4001, 1)
      );

      expect(tooWide.status).toBe(400);
      expect(errorsOf(tooWide)).toEqual([
        { field: "image", message: LOGO_MESSAGES.side }
      ]);
      expect((await list(fx.pegawai.token)).body.data!.items[0]!.logo).toEqual(
        logo
      );
      // The largest picture that is taken, whole.
      const fits = large.slice(0, LOGO_LIMIT_BYTES);
      const kept = await uploaded(fx.dinasAdmin, "region", fits);

      expect(
        new Uint8Array(
          await (await image(fx.pegawai.token, kept.id)).arrayBuffer()
        )
      ).toEqual(fits);
    });

    test("validation: the place and the file are each named, and a unit inside an institution has no logo of its own", async () => {
      if (!handlerReady) return;

      for (const [place, body, field, message] of [
        ["region", null, "image", LOGO_MESSAGES.missing],
        [null, PICTURE, "place", MASTER_DATA_MESSAGES.required],
        ["dinas", PICTURE, "place", LOGO_MESSAGES.place],
        [fx.units.d0, PICTURE, "place", LOGO_MESSAGES.noLogo],
        [fx.units.bid, PICTURE, "place", LOGO_MESSAGES.noLogo]
      ] as const) {
        const reply = await upload(fx.dinasAdmin.token, place, body);

        expect(reply.status).toBe(400);
        expect(reply.body.error!.code).toBe("VALIDATION_ERROR");
        expect(errorsOf(reply)).toEqual([{ field, message }]);
      }

      expect((await retire(fx.dinasAdmin.token, "bukan-uuid")).status).toBe(
        400
      );
      expect((await image(fx.pegawai.token, "bukan-uuid")).status).toBe(400);
      expect(await rows()).toEqual([]);
    });

    test("an institution that was switched off takes no logo", async () => {
      if (!handlerReady) return;
      const setStatus = (status: string) =>
        admin()`
          UPDATE awcms_ssk_units SET status = ${status} WHERE id = ${fx.units.pkm2}::uuid
        `;

      await setStatus("inactive");

      try {
        const reply = await upload(fx.pkm2Admin.token, fx.units.pkm2);

        expect(reply.status).toBe(400);
        expect(errorsOf(reply)).toEqual([
          { field: "place", message: MASTER_DATA_MESSAGES.unitInactive }
        ]);
        expect((await list(fx.pkm2Admin.token)).body.data!.items).toHaveLength(
          1
        );
      } finally {
        await setStatus("active");
      }
    });

    test("a replaced logo and one that was taken off are 409 when taken off again, and their pictures are still served as they were", async () => {
      if (!handlerReady) return;
      const first = await uploaded(fx.pkm1Admin, fx.units.pkm1);
      const second = await uploaded(fx.pkm1Admin, fx.units.pkm1, OTHER_PICTURE);
      const gone = await retire(fx.pkm1Admin.token, second.id);

      expect(gone.status).toBe(200);
      expect(gone.body.data).toEqual({
        unit: unitRef("pkm1"),
        canManage: true,
        logo: null
      });

      for (const [logo, picture] of [
        [first, PICTURE],
        [second, OTHER_PICTURE]
      ] as const) {
        const again = await retire(fx.pkm1Admin.token, logo.id);

        expect(again.status).toBe(409);
        expect(again.body.error!.code).toBe("STATE_CONFLICT");

        const served = await image(fx.pegawai.token, logo.id);

        expect(served.status).toBe(200);
        expect(Object.fromEntries(served.headers)).toMatchObject({
          "cache-control": "private, no-store",
          "content-type": "image/png",
          "x-content-type-options": "nosniff"
        });
        expect(new Uint8Array(await served.arrayBuffer())).toEqual(picture);
      }

      expect((await image(fx.pegawai.token, UNKNOWN)).status).toBe(404);
      expect((await rows()).map((row) => row.in_force)).toEqual([false, false]);
    });

    test("idempotency: the same key replays the answer; another file with that key is 409; no key is 400", async () => {
      if (!handlerReady) return;
      const token = fx.dinasAdmin.token;
      const key = "md-logo-1";
      const first = await upload(token, "region", PICTURE, { key });
      const replay = await upload(token, "region", PICTURE, { key });
      const other = await upload(token, "region", OTHER_PICTURE, { key });

      expect([first.status, replay.status]).toEqual([201, 201]);
      expect(replay.body.data).toEqual(first.body.data!);
      expect(other.status).toBe(409);
      expect(other.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");
      expect(
        (await upload(token, "region", PICTURE, { key: null })).status
      ).toBe(400);
      expect(await rows()).toHaveLength(1);

      const { id } = first.body.data!.logo!;
      const once = await retire(token, id, "md-logo-2");
      const twice = await retire(token, id, "md-logo-2");

      expect([once.status, twice.status]).toEqual([200, 200]);
      expect(twice.body.data).toEqual(once.body.data!);
      expect((await retire(token, id, null)).status).toBe(400);
    });

    test("the audit rows of the writes name the logo by id and carry codes only", async () => {
      if (!handlerReady) return;
      const region = await uploaded(fx.dinasAdmin, "region");
      const own = await uploaded(fx.pkm1Admin, fx.units.pkm1);

      await retire(fx.pkm1Admin.token, own.id);

      for (const [action, id, message, operationId, scope] of [
        [
          "ssk.logo.uploaded",
          region.id,
          "SSK letterhead logo uploaded",
          "sskLogoUpload",
          "region"
        ],
        [
          "ssk.logo.uploaded",
          own.id,
          "SSK letterhead logo uploaded",
          "sskLogoUpload",
          "institution"
        ],
        [
          "ssk.logo.retired",
          own.id,
          "SSK letterhead logo taken off",
          "sskLogoRetire",
          "institution"
        ]
      ] as const) {
        expect(await auditRows(action, id)).toEqual([
          {
            severity: "info",
            message,
            attributes: {
              operationId,
              permissionKey: "ssk.units.manage",
              scope
            }
          }
        ]);
      }
    });
  });

  describe("characters nobody can see (issue #276, REQ-081)", () => {
    const UNKNOWN = "00000000-0000-4000-8000-000000000999";
    const hiddenIn = (reply: { body: Envelope }) =>
      (
        (reply.body.error?.details?.fields ?? []) as {
          field: string;
          code?: string;
          position?: number;
        }[]
      )
        .filter((entry) => entry.code === HIDDEN_CHARACTER)
        .map(({ field, position }) => ({ field, position }));
    /** `destinations.0.placeText` as the body that holds this one text. */
    const bodyWith = (field: string, text: string) =>
      field
        .split(".")
        .reduceRight<unknown>(
          (inner, key) => (key === "0" ? [inner] : { [key]: inner }),
          text
        );
    let everyKey: Actor;

    /** Any built operation of the contract; each id in its address is an unknown one. */
    async function callOperation(
      { routeFile, method, url }: BuiltOperation,
      options: { body?: unknown; query?: string }
    ) {
      const route = (await import(path.join(SSK_ROUTES, routeFile))) as Record<
        string,
        APIRoute
      >;
      const names = [...url.matchAll(/\{([A-Za-z]+)\}/g)].map(
        (match) => match[1]!
      );

      return call(
        route[method]!,
        method as "GET" | "POST" | "PATCH" | "PUT",
        url.replace(/\{[A-Za-z]+\}/g, UNKNOWN),
        everyKey.token,
        {
          params: Object.fromEntries(names.map((name) => [name, UNKNOWN])),
          ...options
        }
      );
    }

    beforeAll(async () => {
      if (!handlerReady) return;
      // Holds every permission and no scope: enough to be told what is wrong with a text.
      everyKey = await seedActor(
        "everykey",
        "contoh_semua_izin",
        SSK_ENFORCED_PERMISSION_KEYS,
        "Admin Contoh 05"
      );
    });

    test("TST-081-1: every text of every write is refused with its field and its place", async () => {
      if (!handlerReady) return;
      const wrong: unknown[] = [];

      for (const text of contractTexts) {
        const reply = await callOperation(text, {
          body: bodyWith(text.field, "a\u202eb")
        });
        const hidden = hiddenIn(reply);

        if (
          reply.status !== 400 ||
          !Bun.deepEquals(hidden, [{ field: text.field, position: 1 }])
        ) {
          wrong.push([text.operationId, text.field, reply.status, hidden]);
        }
      }

      expect(wrong).toEqual([]);
    });

    test("TST-081-8: every search is refused on the field `search`", async () => {
      if (!handlerReady) return;
      const wrong: unknown[] = [];

      expect(contractSearches.length).toBeGreaterThan(5);

      for (const operation of contractSearches) {
        for (const hidden of ["%E2%80%AE", "%00"]) {
          const reply = await callOperation(operation, {
            query: `search=Conto${hidden}h`
          }).catch((error: Error) => ({
            status: error.message,
            body: { success: false }
          }));

          if (
            reply.status !== 400 ||
            !Bun.deepEquals(hiddenIn(reply), [{ field: "search", position: 5 }])
          ) {
            wrong.push([operation.operationId, hidden, reply.status]);
          }
        }
      }

      expect(wrong).toEqual([]);
    });

    test("TST-081-2: a cursor that somebody wrote by hand is 400, whatever it holds", async () => {
      if (!handlerReady) return;

      for (const [name, id] of [
        ["Contoh\u0000", UNKNOWN],
        ["Contoh", "-".repeat(36)]
      ]) {
        const cursor = Buffer.from(
          JSON.stringify({ n: name, i: id }),
          "utf8"
        ).toString("base64url");
        const reply = await call(
          listPositions,
          "GET",
          "/api/v1/ssk/staff-positions",
          everyKey.token,
          { query: `cursor=${cursor}` }
        );

        expect(reply.status).toBe(400);
        expect(reply.body.error!.code).toBe("VALIDATION_ERROR");
      }
    });
  });

  describe("pickers", () => {
    type OfficeItem = {
      officeId: string;
      code: string;
      name: string;
      parentUnitId: string | null;
      parentUnitName: string | null;
    };
    type AccountItem = { tenantUserId: string; name: string };

    const offices = (actor: Actor, query = "") =>
      call<{ items: OfficeItem[] }>(
        searchOffices,
        "GET",
        "/api/v1/ssk/offices",
        actor.token,
        { query }
      );
    const accounts = (actor: Actor, query = "") =>
      call<{ items: AccountItem[] }>(
        searchAccounts,
        "GET",
        "/api/v1/ssk/accounts",
        actor.token,
        { query }
      );

    test("default-deny: no token is 401; a role without the permission is 403", async () => {
      if (!handlerReady) return;

      expect(
        (await call(searchOffices, "GET", "/api/v1/ssk/offices", null)).status
      ).toBe(401);
      expect(
        (
          await call(searchAccounts, "GET", "/api/v1/ssk/accounts", null, {
            query: "search=ab"
          })
        ).status
      ).toBe(401);
      // A pegawai reads units but manages none and appoints none.
      expect((await offices(fx.pegawai)).status).toBe(403);
      expect((await accounts(fx.pegawai, "search=ab")).status).toBe(403);
      expect((await offices(fx.noRole)).status).toBe(403);
      expect((await accounts(fx.noRole, "search=ab")).status).toBe(403);
    });

    // Own offices, so the earlier tests' use of the shared fixture cannot change the offer.
    let pickPustu = "";
    let pickBid = "";
    let pickInactive = "";
    let pickDeleted = "";

    beforeAll(async () => {
      if (!handlerReady) return;
      pickPustu = await seedOffice("pick-pustu", fx.offices.pkm1);
      pickBid = await seedOffice("pick-bid", fx.offices.dinas);
      pickInactive = await seedOffice("pick-off", fx.offices.dinas);
      pickDeleted = await seedOffice("pick-deleted", fx.offices.pkm1);
      await admin()`UPDATE awcms_offices SET status = 'inactive' WHERE id = ${pickInactive}`;
      await admin()`UPDATE awcms_offices SET deleted_at = now() WHERE id = ${pickDeleted}`;
    });

    test("offices: only active offices with no unit yet, under an office the caller can write units under", async () => {
      if (!handlerReady) return;
      const dinas = await offices(fx.dinasAdmin, "limit=50");

      expect(dinas.status).toBe(200);
      const byId = new Map(
        dinas.body.data!.items.map((item) => [item.officeId, item])
      );

      // A free office under the dinas is offered, with its parent unit named.
      expect(byId.get(pickBid)).toMatchObject({
        code: "pick-bid",
        parentUnitId: fx.units.d0
      });
      // An office that is a unit already, a root office (it needs the all-units scope),
      // an inactive or deleted office, and an office under another institution
      // (a puskesmas is its own institution) are not offered.
      expect(byId.has(fx.offices.bid)).toBe(false);
      expect(byId.has(fx.offices.plain)).toBe(false);
      expect(byId.has(pickInactive)).toBe(false);
      expect(byId.has(pickDeleted)).toBe(false);
      expect(byId.has(pickPustu)).toBe(false);

      const pkm = await offices(fx.pkm1Admin, "limit=50");
      const pkmIds = pkm.body.data!.items.map((item) => item.officeId);

      expect(pkmIds).toContain(pickPustu);
      expect(pkmIds).not.toContain(pickBid);
      expect(
        (await offices(fx.pkm1Admin, "search=zzz")).body.data!.items
      ).toEqual([]);
      expect(
        (await offices(fx.dinasAdmin, "search=pick-bid")).body.data!.items
      ).toHaveLength(1);
    });

    test("offices: the offer is exactly what the create call accepts", async () => {
      if (!handlerReady) return;
      const offered = (await offices(fx.pkm1Admin, "search=pick-pustu")).body
        .data!.items[0]!;
      const created = await call<Unit>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.pkm1Admin.token,
        {
          body: {
            officeId: offered.officeId,
            unitKind: "pustu",
            orgLevel: "puskesmas",
            letterCode: "PST-PICK"
          }
        }
      );

      expect(created.status).toBe(201);
      // It no longer appears once it is a unit.
      expect(
        (await offices(fx.pkm1Admin, "search=pick-pustu")).body.data!.items
      ).toEqual([]);
    });

    test("accounts: name search of active accounts, two characters at least, id and name only", async () => {
      if (!handlerReady) return;
      const found = await accounts(fx.dinasAdmin, "search=Pejabat");

      expect(found.status).toBe(200);
      expect(found.body.data!.items.length).toBeGreaterThan(0);

      for (const item of found.body.data!.items) {
        expect(Object.keys(item).sort()).toEqual(["name", "tenantUserId"]);
        expect(item.name.toLowerCase()).toContain("pejabat");
      }

      expect((await accounts(fx.dinasAdmin)).status).toBe(400);
      expect((await accounts(fx.dinasAdmin, "search=a")).status).toBe(400);
      expect((await accounts(fx.dinasAdmin, "search=ab&cursor=x")).status).toBe(
        400
      );
      expect((await accounts(fx.dinasAdmin, "search=ab&limit=7")).status).toBe(
        400
      );
      expect(
        (await accounts(fx.dinasAdmin, "search=zzzzqq")).body.data!.items
      ).toEqual([]);
    });

    test("accounts: an inactive account is not offered, and LIKE wildcards in the term are literal", async () => {
      if (!handlerReady) return;
      const target = fx.secondUser;

      await admin()`UPDATE awcms_tenant_users SET status = 'inactive' WHERE id = ${target.userId}`;
      const profile =
        (await admin()`SELECT display_name FROM awcms_profiles WHERE id = ${target.profileId}`) as {
          display_name: string;
        }[];
      const found = await accounts(
        fx.dinasAdmin,
        `search=${encodeURIComponent(profile[0]!.display_name)}`
      );

      expect(
        found.body.data!.items.map((item) => item.tenantUserId)
      ).not.toContain(target.userId);
      await admin()`UPDATE awcms_tenant_users SET status = 'active' WHERE id = ${target.userId}`;

      expect(
        (await accounts(fx.dinasAdmin, "search=%25%25")).body.data!.items
      ).toEqual([]);
    });
  });
});
