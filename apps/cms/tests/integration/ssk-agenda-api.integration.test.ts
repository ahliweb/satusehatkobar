/**
 * The agenda HTTP surface of S1/09 driven through the REAL route handlers against a
 * real PostgreSQL (`/api/v1/ssk/agendas*`).
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, idempotency,
 * error codes, response shapes, audit). The database layer, as the runtime role, is
 * proven by `ssk-agenda-db.integration.test.ts`.
 *
 *   TST-001-1  a draft written by an employee appears in the list.
 *   TST-001-2  an end before the start is 400 and names the end field.
 *   TST-002-1  an office holder of the unit confirms a proposed agenda; the status
 *              is confirmed and the agenda carries what the "Buat ST" button needs.
 *   TST-002-2  the creator, an office holder, cannot confirm their own agenda: 403
 *              SELF_DECISION, the refusal names another authorised officer and is
 *              audited; a pejabat holding no office is 403 NOT_OFFICE_HOLDER.
 *   TST-002-3  the creator of a returned proposal reads why, when and by whom it came
 *              back, in the list and in the detail (issue #279).
 *   TST-002-4  the reason stays readable for the reviewing officer when the draft is
 *              changed and proposed again; a second return replaces it.
 *   TST-002-5  the acting head of unit A, who works in unit B, finds a proposal waiting
 *              and confirms it, for as long as the term runs (OD-31).
 *   TST-003-1  three agendas of unit A and two of unit B in one month: an employee
 *              of unit A reads three.
 *   TST-003-2  a keyword that matches nothing returns an empty page.
 *   TST-003-4  once the term has ended early, the same agenda is 404 to them.
 *   TST-004-1  a confirmed agenda with no duty order is cancelled with a reason, and
 *              the reason is stored on the history.
 *   TST-004-2  an agenda with an active duty order is 409 AGENDA_HAS_ACTIVE_ORDER and
 *              the answer carries the tracking code.
 *   TST-004-3  the creator of an agenda an officer cancelled reads why, when and by whom.
 *   TST-081-5  a composed emoji in the description is stored as it was written.
 *   TST-082-2  an agenda sent back waits for its creator, since the moment of the return.
 *   TST-082-3  a proposal waits for the office holders of its unit, but not for the one
 *              who wrote it (SOD-07).
 *   TST-082-5  what waits for somebody else is not listed, also for who may read it.
 *   THR-001    an agenda outside the caller's scope is 404, like one that does not exist.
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
import { readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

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
  enrolSecondFactor,
  needsSecondFactor
} from "../support/ssk-second-factor";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { resetRateLimitForTests } from "../../src/lib/security/rate-limit";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import {
  GET as listAgendas,
  POST as createAgenda
} from "../../src/pages/api/v1/ssk/agendas/index";
import {
  GET as getAgenda,
  PATCH as updateAgenda
} from "../../src/pages/api/v1/ssk/agendas/[agendaId]";
import { POST as cancelAgenda } from "../../src/pages/api/v1/ssk/agendas/[agendaId]/cancel";
import { POST as confirmAgenda } from "../../src/pages/api/v1/ssk/agendas/[agendaId]/confirm";
import { POST as proposeAgenda } from "../../src/pages/api/v1/ssk/agendas/[agendaId]/propose";
import { POST as returnAgenda } from "../../src/pages/api/v1/ssk/agendas/[agendaId]/return";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

type AgendaReason = { reason: string; givenBy: string; at: string };
type Agenda = {
  id: string;
  unit: { id: string; name: string; orgLevel: string; letterCode: string };
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  locationText: string;
  regionCode: string | null;
  status: string;
  statusSince: string;
  lastReason: AgendaReason | null;
  activeDutyOrders: number;
  createdByMe: boolean;
  mayDecide: boolean;
  mayCreateDutyOrder: boolean;
  unitActive: boolean;
  rowVersion: number;
};
type Page<T> = { items: T[]; nextCursor: string | null };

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

const PEGAWAI_KEYS = [
  "ssk.agendas.read",
  "ssk.agendas.create",
  "ssk.agendas.update",
  "ssk.agendas.cancel"
] as const;
const PEJABAT_KEYS = [
  "ssk.agendas.read",
  "ssk.agendas.approve",
  "ssk.agendas.cancel"
] as const;
const AUDITOR_KEYS = ["ssk.agendas.read"] as const;

type RoleGrant = { roleCode: string; keys: readonly string[] };

async function seedActor(
  label: string,
  grants: readonly RoleGrant[],
  displayName: string,
  officeId: string | null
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
  const token = `ssk-ag-${tag}-${Math.random().toString(36).slice(2)}`;

  await sql`
    INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
    VALUES (${tenantId}, ${identityId}, ${hashSessionToken(token)}, now() + interval '8 hours')
  `;

  // OD-11: a key that only an official or an institution administrator holds
  // is refused without an enrolled second factor, so the seeded account has one.
  if (needsSecondFactor(grants.flatMap((grant) => grant.keys))) {
    await enrolSecondFactor(sql, identityId, `${tag}@example.test`);
  }

  for (const grant of grants) {
    const existing = (await sql`
      SELECT id FROM awcms_roles WHERE tenant_id = ${tenantId} AND role_code = ${grant.roleCode}
    `) as { id: string }[];
    const roleId =
      existing[0]?.id ??
      (await one(sql`
        INSERT INTO awcms_roles (tenant_id, role_code, role_name)
        VALUES (${tenantId}, ${grant.roleCode}, ${grant.roleCode})
        RETURNING id
      `));

    for (const key of grant.keys) {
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
        reason: "ssk agenda fixture"
      })
    );
  }

  if (officeId) {
    const employment = await one(sql`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${profileId}, ${`9930${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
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
  return one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${officeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

async function seedOfficeHolder(
  unitId: string,
  userId: string,
  by: string,
  roleKey = "unit_head",
  term: { capacity: string; to: string | null } = {
    capacity: "definitive",
    to: null
  }
): Promise<void> {
  await admin()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${tenantId}, ${unitId}, ${roleKey}, ${userId}, ${term.capacity},
            'SK Contoh 01', '2026-01-01T00:00:00Z', ${term.to}::timestamptz, ${by})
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
    headers["idempotency-key"] = options.key ?? `ag-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-agenda" }
  });
}

type Fixture = {
  empA1: Actor;
  empA2: Actor;
  empB1: Actor;
  headA: Actor;
  headSelfA: Actor;
  pejabatNoOffice: Actor;
  headB: Actor;
  auditor: Actor;
  noRole: Actor;
  units: Record<"d0" | "a" | "b", string>;
};

let fx: Fixture;

const CONTRACT = YAML.parse(
  readFileSync(
    path.resolve(import.meta.dir, "../../../../docs/ssk/kontrak/openapi.yaml"),
    "utf8"
  )
) as {
  components: {
    schemas: Record<string, { properties: Record<string, unknown> }>;
  };
};

async function seedFixture(): Promise<Fixture> {
  const d0 = await seedOffice("d0", null);
  const oA = await seedOffice("pkm-a", d0);
  const oB = await seedOffice("rs-b", d0);

  const pegawai: RoleGrant = { roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS };
  const pejabat: RoleGrant = { roleCode: "ssk_pejabat", keys: PEJABAT_KEYS };
  const auditorRole: RoleGrant = {
    roleCode: "ssk_auditor",
    keys: AUDITOR_KEYS
  };

  const empA1 = await seedActor("empa1", [pegawai], "Pegawai Contoh 01", oA);
  const empA2 = await seedActor("empa2", [pegawai], "Pegawai Contoh 02", oA);
  const empB1 = await seedActor("empb1", [pegawai], "Pegawai Contoh 03", oB);
  const headA = await seedActor("heada", [pejabat], "Pejabat Contoh 01", oA);
  const headSelfA = await seedActor(
    "headself",
    [pegawai, pejabat],
    "Pejabat Contoh 02",
    oA
  );
  const pejabatNoOffice = await seedActor(
    "noffice",
    [pejabat],
    "Pejabat Contoh 03",
    oA
  );
  const headB = await seedActor("headb", [pejabat], "Pejabat Contoh 04", oB);
  const auditor = await seedActor(
    "auditor",
    [auditorRole],
    "Auditor Contoh 01",
    d0
  );
  const noRole = await seedActor("norole", [], "Pegawai Contoh 04", null);

  const units = {
    d0: await seedUnit(d0, "dinas", "DNS", auditor.userId),
    a: "",
    b: ""
  };

  units.a = await seedUnit(oA, "puskesmas", "PKM-A", auditor.userId);
  units.b = await seedUnit(oB, "rumah_sakit", "RS-B", auditor.userId);

  await seedOfficeHolder(units.a, headA.userId, auditor.userId);
  await seedOfficeHolder(
    units.a,
    headSelfA.userId,
    auditor.userId,
    "secretary"
  );
  await seedOfficeHolder(units.b, headB.userId, auditor.userId);

  return {
    empA1,
    empA2,
    empB1,
    headA,
    headSelfA,
    pejabatNoOffice,
    headB,
    auditor,
    noRole,
    units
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

const fieldsOf = (body: Envelope): string[] =>
  (
    (body.error?.details?.fields ?? []) as { field: string; message: string }[]
  ).map((entry) => entry.field);

const REASON = "Kegiatan ditunda ke triwulan berikutnya.";

async function officeOf(unitId: string): Promise<string> {
  const rows = (await admin()`
    SELECT office_id FROM awcms_ssk_units WHERE id = ${unitId}::uuid
  `) as { office_id: string }[];

  return rows[0]!.office_id;
}

/** When the history says that the agenda came into its present status. */
async function lastMoveAt(agendaId: string) {
  const rows = (await admin()`
    SELECT max(created_at) AS at FROM awcms_ssk_agenda_events
    WHERE agenda_id = ${agendaId}::uuid
  `) as { at: Date }[];

  return rows[0]!.at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** When the history says that a reason was given, as the contract writes an instant. */
async function reasonGivenAt(agendaId: string, reason: string) {
  const rows = (await admin()`
    SELECT created_at FROM awcms_ssk_agenda_events
    WHERE agenda_id = ${agendaId}::uuid AND reason = ${reason}
  `) as { created_at: Date }[];

  expect(rows).toHaveLength(1);

  return rows[0]!.created_at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

suite("ssk agendas HTTP surface (issue S1/09)", () => {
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

  // The file writes faster than a person: 60 writes a minute would be spent halfway.
  beforeEach(resetRateLimitForTests);

  const body = (over: Record<string, unknown> = {}) => ({
    unitId: fx.units.a,
    title: "Supervisi imunisasi Contoh",
    description: "Pendampingan pencatatan dan rantai dingin vaksin.",
    startsAt: "2027-02-08T01:00:00Z",
    endsAt: "2027-02-08T09:00:00Z",
    locationText: "Puskesmas Contoh 1",
    regionCode: null,
    ...over
  });

  const create = (actor: Actor, payload: unknown, key?: string | null) =>
    call<Agenda>(createAgenda, "POST", "/api/v1/ssk/agendas", actor.token, {
      body: payload,
      key
    });
  const read = (actor: Actor, id: string) =>
    call<Agenda>(getAgenda, "GET", `/api/v1/ssk/agendas/${id}`, actor.token, {
      params: { agendaId: id }
    });
  const list = (actor: Actor, query = "") =>
    call<Page<Agenda>>(listAgendas, "GET", "/api/v1/ssk/agendas", actor.token, {
      query
    });
  const patch = (actor: Actor, id: string, payload: unknown) =>
    call<Agenda>(
      updateAgenda,
      "PATCH",
      `/api/v1/ssk/agendas/${id}`,
      actor.token,
      { params: { agendaId: id }, body: payload }
    );
  const act = (
    handler: Parameters<typeof invoke>[0],
    name: string,
    actor: Actor,
    agenda: Agenda,
    extra: Record<string, unknown> = {},
    key?: string
  ) =>
    call<Agenda>(
      handler,
      "POST",
      `/api/v1/ssk/agendas/${agenda.id}/${name}`,
      actor.token,
      {
        params: { agendaId: agenda.id },
        body: { rowVersion: agenda.rowVersion, ...extra },
        key
      }
    );
  const propose = (actor: Actor, agenda: Agenda) =>
    act(proposeAgenda, "propose", actor, agenda);
  const confirm = (actor: Actor, agenda: Agenda) =>
    act(confirmAgenda, "confirm", actor, agenda);
  const sendBack = (actor: Actor, agenda: Agenda, reason = REASON) =>
    act(returnAgenda, "return", actor, agenda, { reason });
  const cancel = (actor: Actor, agenda: Agenda, reason = REASON) =>
    act(cancelAgenda, "cancel", actor, agenda, { reason });

  async function makeProposed(
    creator: Actor = fx.empA1,
    over: Record<string, unknown> = {}
  ): Promise<Agenda> {
    const created = await create(creator, body(over));
    const proposedRes = await propose(creator, created.body.data!);

    return proposedRes.body.data!;
  }

  // --- default-deny -------------------------------------------------------------------------

  test("default-deny: no token is 401 and no SSK role is 403, on all eight operations", async () => {
    if (!handlerReady) return;
    const id = "00000000-0000-4000-8000-000000000201";
    const calls: Array<(token: string | null) => Promise<{ status: number }>> =
      [
        (t) => call(listAgendas, "GET", "/api/v1/ssk/agendas", t),
        (t) =>
          call(createAgenda, "POST", "/api/v1/ssk/agendas", t, { body: {} }),
        (t) =>
          call(getAgenda, "GET", `/api/v1/ssk/agendas/${id}`, t, {
            params: { agendaId: id }
          }),
        (t) =>
          call(updateAgenda, "PATCH", `/api/v1/ssk/agendas/${id}`, t, {
            params: { agendaId: id },
            body: {}
          }),
        ...(
          [
            [proposeAgenda, "propose"],
            [confirmAgenda, "confirm"],
            [returnAgenda, "return"],
            [cancelAgenda, "cancel"]
          ] as const
        ).map(
          ([handler, name]) =>
            (t: string | null) =>
              call(handler, "POST", `/api/v1/ssk/agendas/${id}/${name}`, t, {
                params: { agendaId: id },
                body: {}
              })
        )
      ];

    for (const run of calls) {
      expect((await run(null)).status).toBe(401);
      expect((await run(fx.noRole.token)).status).toBe(403);
    }
  });

  test("a pegawai neither confirms nor returns, and a pejabat neither writes nor changes a draft", async () => {
    if (!handlerReady) return;
    const agenda = await makeProposed();

    expect((await confirm(fx.empA1, agenda)).status).toBe(403);
    expect((await sendBack(fx.empA1, agenda)).status).toBe(403);
    expect((await create(fx.headA, body())).status).toBe(403);
    expect((await patch(fx.headA, agenda.id, body())).status).toBe(403);
    expect((await propose(fx.headA, agenda)).status).toBe(403);
  });

  // --- REQ-001 ------------------------------------------------------------------------------

  describe("a draft agenda (REQ-001)", () => {
    test("TST-001-1: a draft is 201 with the contract's shape and appears in the list", async () => {
      if (!handlerReady) return;
      const response = await create(
        fx.empA1,
        body({
          title: "Agenda TST-001-1",
          startsAt: "2027-05-03T01:00:00Z",
          endsAt: "2027-05-03T05:00:00Z"
        })
      );

      expect(response.status).toBe(201);
      expect(Object.keys(response.body.data!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Agenda!.properties).sort()
      );
      expect(response.body.data).toMatchObject({
        title: "Agenda TST-001-1",
        status: "draft",
        createdByMe: true,
        activeDutyOrders: 0,
        rowVersion: 1,
        unit: { id: fx.units.a, letterCode: "PKM-A" }
      });

      const page = await list(fx.empA1, "from=2027-05-01&to=2027-05-31");

      expect(page.status).toBe(200);
      expect(page.body.data!.items.map((item) => item.id)).toEqual([
        response.body.data!.id
      ]);

      const audited = await auditRows(
        "ssk.agenda.created",
        response.body.data!.id
      );

      expect(audited).toHaveLength(1);
      // Identifiers and closed codes only: no title, no place, no name.
      expect(Object.keys(audited[0]!.attributes).sort()).toEqual(
        ["operationId", "permissionKey", "status"].sort()
      );
    });

    test("TST-081-5: a composed emoji in the description is stored as it was written", async () => {
      if (!handlerReady) return;
      const description =
        "Kelas ibu hamil \u{1f469}\u200d\u{1f469}\u200d\u{1f467}";
      const created = await create(fx.empA1, body({ description }));

      expect(created.status).toBe(201);
      expect(
        (await read(fx.empA1, created.body.data!.id)).body.data!.description
      ).toBe(description);
    });

    test("TST-001-2: an end before the start is 400 and marks the end field; nothing is written", async () => {
      if (!handlerReady) return;
      const before = await list(fx.empA1, "from=2027-06-01&to=2027-06-30");
      const response = await create(
        fx.empA1,
        body({
          startsAt: "2027-06-08T09:00:00Z",
          endsAt: "2027-06-08T01:00:00Z"
        })
      );

      expect(response.status).toBe(400);
      expect(response.body.error?.code).toBe("VALIDATION_ERROR");
      expect(fieldsOf(response.body)).toEqual(["endsAt"]);

      const after = await list(fx.empA1, "from=2027-06-01&to=2027-06-30");

      expect(after.body.data!.items).toHaveLength(
        before.body.data!.items.length
      );
    });

    test("a bad body is 400 with every wrong field named, and an unknown field is refused", async () => {
      if (!handlerReady) return;
      const response = await create(fx.empA1, {
        unitId: "not-a-uuid",
        title: "ab",
        startsAt: "tomorrow",
        locationText: "",
        surprise: true
      });

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body).sort()).toEqual(
        [
          "endsAt",
          "locationText",
          "startsAt",
          "surprise",
          "title",
          "unitId"
        ].sort()
      );
    });

    test("the Idempotency-Key is required; a replay answers with the first result; a different body under the same key is 409", async () => {
      if (!handlerReady) return;
      const missing = await create(fx.empA1, body(), null);

      expect(missing.status).toBe(400);
      expect(missing.body.error?.code).toBe("IDEMPOTENCY_REQUIRED");

      const payload = body({ title: "Agenda idempoten" });
      const first = await create(fx.empA1, payload, "ag-fixed-key");
      const replay = await create(fx.empA1, payload, "ag-fixed-key");
      const other = await create(
        fx.empA1,
        body({ title: "Agenda lain" }),
        "ag-fixed-key"
      );

      expect(first.status).toBe(201);
      expect(replay.status).toBe(201);
      expect(replay.body.data).toEqual(first.body.data);
      expect(other.status).toBe(409);
      expect(other.body.error?.code).toBe("IDEMPOTENCY_CONFLICT");

      const rows = (await admin()`
        SELECT count(*)::int AS n FROM awcms_ssk_agendas
        WHERE tenant_id = ${tenantId} AND title = 'Agenda idempoten'
      `) as { n: number }[];

      expect(rows[0]!.n).toBe(1);
    });

    test("a move sent twice under one Idempotency-Key answers twice the same, also about its reader", async () => {
      if (!handlerReady) return;
      const twice = async (
        handler: Parameters<typeof invoke>[0],
        name: string,
        actor: Actor,
        agenda: Agenda,
        extra?: Record<string, unknown>
      ) => {
        const send = () =>
          act(handler, name, actor, agenda, extra, `ag-twice-${name}`);
        const first = await send();
        const second = await send();

        expect(first.status).toBe(200);
        expect(second.status).toBe(200);
        expect(second.body.data).toEqual(first.body.data);

        return first.body.data!;
      };
      const reason = { reason: REASON };
      const created = (
        await create(fx.empA1, body({ title: "Agenda dikirim dua kali" }))
      ).body.data!;
      const proposal = await twice(proposeAgenda, "propose", fx.empA1, created);
      const returned = await twice(
        returnAgenda,
        "return",
        fx.headA,
        proposal,
        reason
      );
      const confirmed = await twice(
        confirmAgenda,
        "confirm",
        fx.headA,
        (await propose(fx.empA1, returned)).body.data!
      );
      const cancelled = await twice(
        cancelAgenda,
        "cancel",
        fx.empA1,
        confirmed,
        reason
      );

      expect(cancelled.status).toBe("cancelled");
    });

    test("a unit the caller does not belong to is 403; an unknown unit is 403, not a hint that it exists", async () => {
      if (!handlerReady) return;
      const other = await create(fx.empA1, body({ unitId: fx.units.b }));
      const unknown = await create(
        fx.empA1,
        body({ unitId: "00000000-0000-4000-8000-0000000000ff" })
      );

      expect(other.status).toBe(403);
      expect(other.body.error?.code).toBe("ACCESS_DENIED");
      expect(unknown.status).toBe(403);
    });

    test("the creator changes a draft; a stale version is 409; another employee gets 404; a proposed agenda is 409", async () => {
      if (!handlerReady) return;
      const created = (await create(fx.empA1, body())).body.data!;
      const changed = await patch(
        fx.empA1,
        created.id,
        body({ title: "Judul diubah", rowVersion: 1 })
      );

      expect(changed.status).toBe(200);
      expect(changed.body.data).toMatchObject({
        title: "Judul diubah",
        rowVersion: 2
      });

      const stale = await patch(
        fx.empA1,
        created.id,
        body({ title: "Judul basi", rowVersion: 1 })
      );

      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe("STALE_VERSION");

      const peer = await patch(fx.empA2, created.id, body({ rowVersion: 2 }));

      expect(peer.status).toBe(404);

      const proposedRes = await propose(fx.empA1, changed.body.data!);

      expect(proposedRes.status).toBe(200);

      const late = await patch(
        fx.empA1,
        created.id,
        body({
          title: "Terlambat",
          rowVersion: proposedRes.body.data!.rowVersion
        })
      );

      expect(late.status).toBe(409);
      expect(late.body.error?.code).toBe("STATE_CONFLICT");
    });

    test("moving a draft to a unit outside the creator's reach is 403 and keeps the draft where it was", async () => {
      if (!handlerReady) return;
      const created = (await create(fx.empA1, body())).body.data!;
      const moved = await patch(
        fx.empA1,
        created.id,
        body({ unitId: fx.units.b, rowVersion: 1 })
      );

      expect(moved.status).toBe(403);
      expect((await read(fx.empA1, created.id)).body.data!.unit.id).toBe(
        fx.units.a
      );
    });

    test("a draft moves to another unit that the creator reaches", async () => {
      if (!handlerReady) return;
      const below = await seedUnit(
        await seedOffice("pustu-a", await officeOf(fx.units.a)),
        "pustu",
        "PST-A",
        fx.auditor.userId
      );
      const created = (await create(fx.empA1, body())).body.data!;
      const moved = await patch(
        fx.empA1,
        created.id,
        body({ unitId: below, rowVersion: 1 })
      );

      expect(moved.status).toBe(200);
      expect(moved.body.data!.unit.id).toBe(below);
    });
  });

  // --- REQ-002 ------------------------------------------------------------------------------

  describe("proposing and confirming (REQ-002, SOD-07)", () => {
    test("TST-002-1: an office holder of the unit confirms a proposal; the status is confirmed, and it is audited", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();

      expect(agenda.status).toBe("proposed");

      const response = await confirm(fx.headA, agenda);

      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({
        id: agenda.id,
        status: "confirmed",
        createdByMe: false
      });

      const audited = await auditRows("ssk.agenda.confirmed", agenda.id);

      expect(audited).toHaveLength(1);
      expect(audited[0]!.attributes).toMatchObject({
        operationId: "sskAgendaConfirm",
        status: "confirmed"
      });

      // The creator sees the confirmed agenda and what to do next: no duty order yet.
      const seen = await read(fx.empA1, agenda.id);

      expect(seen.body.data).toMatchObject({
        status: "confirmed",
        createdByMe: true,
        activeDutyOrders: 0
      });
    });

    test("TST-002-2: the creator, an office holder, is 403 SELF_DECISION, told to ask another officer, audited; the status is unchanged", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed(fx.headSelfA);
      const response = await confirm(fx.headSelfA, agenda);

      expect(response.status).toBe(403);
      expect(response.body.error?.code).toBe("SELF_DECISION");
      expect(response.body.error?.message).toMatch(
        /another authorised officer/i
      );

      const audited = await auditRows("ssk.agenda.decision_refused", agenda.id);

      expect(audited).toHaveLength(1);
      expect(audited[0]!.severity).toBe("warning");
      expect(audited[0]!.attributes).toMatchObject({ reason: "self_decision" });
      expect((await read(fx.headSelfA, agenda.id)).body.data!.status).toBe(
        "proposed"
      );

      // Another officer of the unit then confirms it.
      expect((await confirm(fx.headA, agenda)).status).toBe(200);
    });

    test("a pejabat who holds no office in the unit is 403 NOT_OFFICE_HOLDER and audited", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const response = await confirm(fx.pejabatNoOffice, agenda);

      expect(response.status).toBe(403);
      expect(response.body.error?.code).toBe("NOT_OFFICE_HOLDER");
      expect(
        (await auditRows("ssk.agenda.decision_refused", agenda.id))[0]!
          .attributes
      ).toMatchObject({ reason: "not_office_holder" });
    });

    test("an office holder of another unit gets 404: the agenda is outside their scope (THR-001)", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const response = await confirm(fx.headB, agenda);

      expect(response.status).toBe(404);
      expect((await read(fx.headB, agenda.id)).status).toBe(404);
      expect((await read(fx.empB1, agenda.id)).status).toBe(404);
    });

    test("a confirmed or draft agenda cannot be confirmed; a stale version is 409; a bad id is 400", async () => {
      if (!handlerReady) return;
      const created = (await create(fx.empA1, body())).body.data!;
      const premature = await confirm(fx.headA, created);

      expect(premature.status).toBe(409);
      expect(premature.body.error?.code).toBe("STATE_CONFLICT");

      const agenda = await makeProposed();
      const stale = await call<Agenda>(
        confirmAgenda,
        "POST",
        `/api/v1/ssk/agendas/${agenda.id}/confirm`,
        fx.headA.token,
        { params: { agendaId: agenda.id }, body: { rowVersion: 1 } }
      );

      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe("STALE_VERSION");

      const badId = await call(
        confirmAgenda,
        "POST",
        "/api/v1/ssk/agendas/nope/confirm",
        fx.headA.token,
        { params: { agendaId: "nope" }, body: { rowVersion: 1 } }
      );

      expect(badId.status).toBe(400);
    });

    test("an office holder returns a proposal with a reason; without one it is 400; the creator changes it and proposes again", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const short = await sendBack(fx.headA, agenda, "singkat");

      expect(short.status).toBe(400);
      expect(fieldsOf(short.body)).toEqual(["reason"]);

      const returned = await sendBack(
        fx.headA,
        agenda,
        "Mohon lengkapi tempat kegiatan."
      );

      expect(returned.status).toBe(200);
      expect(returned.body.data!.status).toBe("draft");

      const history = (await admin()`
        SELECT reason FROM awcms_ssk_agenda_events
        WHERE agenda_id = ${agenda.id}::uuid AND from_status = 'proposed' AND to_status = 'draft'
      `) as { reason: string }[];

      expect(history.map((row) => row.reason)).toEqual([
        "Mohon lengkapi tempat kegiatan."
      ]);

      const fixed = await patch(
        fx.empA1,
        agenda.id,
        body({
          locationText: "Puskesmas Contoh 2",
          rowVersion: returned.body.data!.rowVersion
        })
      );

      expect(fixed.status).toBe(200);
      expect((await propose(fx.empA1, fixed.body.data!)).status).toBe(200);
    });

    test("TST-002-3: the creator of a returned proposal reads why, when and by whom it came back, in the list and in the detail", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed(fx.empA1, {
        title: "Agenda TST-002-3",
        startsAt: "2027-04-05T01:00:00Z",
        endsAt: "2027-04-05T05:00:00Z"
      });

      // Nobody has given a reason yet, so there is none to read.
      expect(agenda.lastReason).toBeNull();

      const reason = "Mohon lengkapi:\n1. tempat kegiatan\n2. pelaksana";
      const returned = await sendBack(fx.headA, agenda, reason);
      const lastReason = {
        reason,
        givenBy: "officer",
        at: await reasonGivenAt(agenda.id, reason)
      };

      expect(returned.status).toBe(200);
      expect(returned.body.data!.lastReason).toEqual(lastReason);
      expect(Object.keys(returned.body.data!.lastReason!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.AgendaReason!.properties).sort()
      );

      const seen = await read(fx.empA1, agenda.id);

      expect(seen.body.data).toMatchObject({ status: "draft", lastReason });

      const page = await list(fx.empA1, "from=2027-04-05&to=2027-04-05");

      expect(
        page.body.data!.items.map((item) => [
          item.id,
          item.status,
          item.lastReason
        ])
      ).toEqual([[agenda.id, "draft", lastReason]]);
    });

    test("TST-002-4: the reason stays readable for the officer when the draft is changed and proposed again; a second return replaces it", async () => {
      if (!handlerReady) return;
      const first = "Mohon lengkapi tempat kegiatan.";
      const second = "Tanggal bentrok dengan rapat koordinasi.";
      const agenda = await makeProposed();
      const returned = (await sendBack(fx.headA, agenda, first)).body.data!;
      const changed = await patch(
        fx.empA1,
        agenda.id,
        body({
          locationText: "Puskesmas Contoh 2",
          rowVersion: returned.rowVersion
        })
      );
      const again = (await propose(fx.empA1, changed.body.data!)).body.data!;
      const seen = await read(fx.headA, agenda.id);

      expect(seen.body.data).toMatchObject({
        status: "proposed",
        locationText: "Puskesmas Contoh 2",
        lastReason: {
          reason: first,
          givenBy: "officer",
          at: await reasonGivenAt(agenda.id, first)
        }
      });

      const back = await sendBack(fx.headSelfA, again, second);

      expect(back.body.data!.lastReason).toEqual({
        reason: second,
        givenBy: "officer",
        at: await reasonGivenAt(agenda.id, second)
      });
    });
  });

  // --- REQ-003 ------------------------------------------------------------------------------

  describe("the list (REQ-003)", () => {
    test("TST-003-1: three agendas of unit A and two of unit B in one month are read as three by an employee of unit A", async () => {
      if (!handlerReady) return;

      for (const day of [1, 2, 3]) {
        await create(
          fx.empA1,
          body({
            title: `Agenda A hari ${day}`,
            startsAt: `2027-08-0${day}T01:00:00Z`,
            endsAt: `2027-08-0${day}T05:00:00Z`
          })
        );
      }

      for (const day of [4, 5]) {
        await create(
          fx.empB1,
          body({
            unitId: fx.units.b,
            title: `Agenda B hari ${day}`,
            startsAt: `2027-08-0${day}T01:00:00Z`,
            endsAt: `2027-08-0${day}T05:00:00Z`
          })
        );
      }

      const query = "from=2027-08-01&to=2027-08-31";
      const a = await list(fx.empA1, query);
      const b = await list(fx.empB1, query);
      const all = await list(fx.auditor, query);

      expect(a.body.data!.items.map((item) => item.title)).toEqual([
        "Agenda A hari 1",
        "Agenda A hari 2",
        "Agenda A hari 3"
      ]);
      expect(b.body.data!.items).toHaveLength(2);
      expect(all.body.data!.items).toHaveLength(5);
      expect((await list(fx.noRole, query)).status).toBe(403);
    });

    test("TST-003-2: a keyword that matches nothing is an empty page; one that matches finds the agenda; status narrows", async () => {
      if (!handlerReady) return;
      const query = "from=2027-08-01&to=2027-08-31";
      const none = await list(fx.empA1, `${query}&search=tidak-ada-yang-cocok`);

      expect(none.status).toBe(200);
      expect(none.body.data).toEqual({ items: [], nextCursor: null });

      const found = await list(fx.empA1, `${query}&search=hari%202`);

      expect(found.body.data!.items.map((item) => item.title)).toEqual([
        "Agenda A hari 2"
      ]);

      const confirmed = await list(fx.empA1, `${query}&status=confirmed`);

      expect(confirmed.body.data!.items).toEqual([]);
    });

    test("paging follows the start order; a bad limit, status, date or cursor is 400", async () => {
      if (!handlerReady) return;
      const query = "from=2027-08-01&to=2027-08-31&limit=10";
      const first = await list(fx.auditor, `${query}`);

      expect(first.body.data!.items).toHaveLength(5);

      const small = await call<Page<Agenda>>(
        listAgendas,
        "GET",
        "/api/v1/ssk/agendas",
        fx.auditor.token,
        { query: "from=2027-08-01&to=2027-08-31&limit=10" }
      );

      expect(small.body.data!.nextCursor).toBeNull();

      for (const bad of [
        "limit=7",
        "status=unknown",
        "from=01-08-2027",
        "from=2027-08-31&to=2027-08-01",
        "cursor=not-a-cursor"
      ]) {
        const response = await list(fx.auditor, bad);

        expect(response.status).toBe(400);
      }
    });
  });

  // --- REQ-082 ------------------------------------------------------------------------------

  describe("the agendas that wait for the caller (REQ-082)", () => {
    /** The titles of what waits for `actor`, among the agendas of one test. */
    const waiting = async (actor: Actor, titles: string) => {
      const page = await list(
        actor,
        `awaitingMe=true&search=${encodeURIComponent(titles)}`
      );

      expect(page.status).toBe(200);

      return page.body.data!.items.map((item) => item.title);
    };

    test("TST-082-3, TST-082-5: a proposal waits for the office holders of its unit but its creator, and for nobody else", async () => {
      if (!handlerReady) return;
      const byEmployee = await makeProposed(fx.empA1, {
        title: "TST-082-3 dari pegawai"
      });

      await makeProposed(fx.headSelfA, { title: "TST-082-3 dari pejabat" });
      await makeProposed(fx.empB1, {
        title: "TST-082-3 unit B",
        unitId: fx.units.b
      });
      await create(fx.empA1, body({ title: "TST-082-3 masih draf" }));

      // Two officers of unit A; one of them wrote the second proposal (SOD-07).
      expect(await waiting(fx.headA, "TST-082-3")).toEqual([
        "TST-082-3 dari pegawai",
        "TST-082-3 dari pejabat"
      ]);
      expect(await waiting(fx.headSelfA, "TST-082-3")).toEqual([
        "TST-082-3 dari pegawai"
      ]);
      expect(await waiting(fx.headB, "TST-082-3")).toEqual([
        "TST-082-3 unit B"
      ]);

      // They may read the proposals, and cannot act on them.
      for (const reader of [
        fx.empA1,
        fx.empA2,
        fx.pejabatNoOffice,
        fx.auditor
      ]) {
        expect(
          (await list(reader, "search=TST-082-3")).body.data!.items.length
        ).toBeGreaterThan(0);
        expect(await waiting(reader, "TST-082-3")).toEqual([]);
      }

      await confirm(fx.headA, byEmployee);

      expect(await waiting(fx.headA, "TST-082-3")).toEqual([
        "TST-082-3 dari pejabat"
      ]);
    });

    test("TST-002-5, TST-003-4: a proposal waits for the acting head who works in another unit, is confirmed by them, and is 404 once their term has ended early", async () => {
      if (!handlerReady) return;
      const acting = await seedActor(
        "acting",
        [{ roleCode: "ssk_pejabat", keys: PEJABAT_KEYS }],
        "Pejabat Contoh 06",
        await officeOf(fx.units.b)
      );

      await seedOfficeHolder(
        fx.units.a,
        acting.userId,
        fx.auditor.userId,
        "unit_head",
        {
          capacity: "acting_absent",
          to: new Date(Date.now() + 30 * 86_400_000).toISOString()
        }
      );

      const agenda = await makeProposed(fx.empA1, {
        title: "TST-002-5 unit yang dipimpin"
      });

      expect(await waiting(acting, "TST-002-5")).toEqual([agenda.title]);

      const confirmed = await confirm(acting, agenda);

      expect(confirmed.status).toBe(200);
      expect(confirmed.body.data!.status).toBe("confirmed");
      expect(await auditRows("ssk.agenda.confirmed", agenda.id)).toHaveLength(
        1
      );

      await admin()`
        UPDATE awcms_ssk_office_holders
        SET revoked_at = now(), revoke_reason = 'Pejabat definitif kembali bertugas.'
        WHERE tenant_user_id = ${acting.userId}::uuid
      `;

      expect((await read(acting, agenda.id)).status).toBe(404);
      expect((await list(acting, "search=TST-002-5")).body.data!.items).toEqual(
        []
      );
    });

    test("TST-082-5: an office alone is not enough: without the permission to confirm, a proposal does not wait for its holder", async () => {
      if (!handlerReady) return;
      const holder = await seedActor(
        "holdernokey",
        [{ roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS }],
        "Pejabat Contoh 05",
        await officeOf(fx.units.a)
      );

      await seedOfficeHolder(
        fx.units.a,
        holder.userId,
        fx.auditor.userId,
        "finance_verifier"
      );

      const agenda = await makeProposed(fx.empA1, {
        title: "TST-082-5 tanpa izin"
      });

      expect((await confirm(holder, agenda)).status).toBe(403);
      expect(await waiting(holder, "TST-082-5")).toEqual([]);
      expect(await waiting(fx.headA, "TST-082-5")).toEqual([
        "TST-082-5 tanpa izin"
      ]);
    });

    test("TST-082-5: an agenda sent back does not wait for a creator who may no longer change it", async () => {
      if (!handlerReady) return;
      const title = "Pembuat pindah peran";
      const creator = await seedActor(
        "movedon",
        [{ roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS }],
        "Pegawai Contoh 05",
        await officeOf(fx.units.a)
      );

      await sendBack(fx.headA, await makeProposed(creator, { title }));
      expect(await waiting(creator, title)).toEqual([title]);

      // The creator has left the employee role and still reads every agenda.
      await admin()`
        UPDATE awcms_access_policies p SET role_id = r.id
        FROM awcms_roles r
        WHERE r.tenant_id = p.tenant_id AND r.role_code = 'ssk_auditor'
          AND p.tenant_user_id = ${creator.userId}::uuid
      `;
      expect(
        (await list(creator, `search=${encodeURIComponent(title)}`)).body.data!
          .items
      ).toHaveLength(1);
      expect(await waiting(creator, title)).toEqual([]);
    });

    test("TST-082-2: an agenda sent back waits for its creator since that moment, until it is proposed again", async () => {
      if (!handlerReady) return;
      const title = "TST-082-2 dikembalikan";
      const agenda = await makeProposed(fx.empA1, { title });

      expect(agenda.statusSince).toBe(await lastMoveAt(agenda.id));
      expect(await waiting(fx.empA1, title)).toEqual([]);

      const returned = (await sendBack(fx.headA, agenda)).body.data!;
      const page = await list(fx.empA1, "awaitingMe=true&search=TST-082-2");

      expect(returned).toMatchObject({
        status: "draft",
        statusSince: await reasonGivenAt(agenda.id, REASON)
      });
      // The same agenda, told to its creator instead of to the officer who sent it back.
      expect(returned).toMatchObject({
        createdByMe: false,
        mayDecide: true,
        mayCreateDutyOrder: false
      });
      expect(page.body.data!.items).toEqual([
        {
          ...returned,
          createdByMe: true,
          mayDecide: false,
          mayCreateDutyOrder: true
        }
      ]);

      // A colleague reads the same draft, and the officer has done their part.
      expect(await waiting(fx.empA2, title)).toEqual([]);
      expect(await waiting(fx.headA, title)).toEqual([]);

      // Changing the draft does not start the wait again.
      const changed = (
        await patch(
          fx.empA1,
          agenda.id,
          body({
            title,
            locationText: "Puskesmas Contoh 2",
            rowVersion: returned.rowVersion
          })
        )
      ).body.data!;

      expect(changed.statusSince).toBe(returned.statusSince);
      expect(await waiting(fx.empA1, title)).toEqual([title]);

      const again = (await propose(fx.empA1, changed)).body.data!;

      expect(again.statusSince).toBe(await lastMoveAt(agenda.id));
      expect(await waiting(fx.empA1, title)).toEqual([]);
      expect(await waiting(fx.headA, title)).toEqual([title]);
    });

    test("the other filters still apply, `false` asks for everything, and any other value is 400 on the field", async () => {
      if (!handlerReady) return;
      const title = "REQ-082 saringan";

      await makeProposed(fx.empA1, {
        title,
        startsAt: "2027-11-03T01:00:00Z",
        endsAt: "2027-11-03T05:00:00Z"
      });

      const titles = async (query: string) =>
        (await list(fx.headA, query)).body.data!.items.map(
          (item) => item.title
        );
      const period = "from=2027-11-01&to=2027-11-30";

      expect(await titles(`awaitingMe=true&${period}`)).toEqual([title]);
      expect(await titles(`awaitingMe=true&${period}&status=draft`)).toEqual(
        []
      );
      expect(await titles("awaitingMe=true&from=2027-12-01")).toEqual([]);

      await create(
        fx.empA1,
        body({
          title: `${title} draf`,
          startsAt: "2027-11-04T01:00:00Z",
          endsAt: "2027-11-04T05:00:00Z"
        })
      );

      expect(await titles(`awaitingMe=false&${period}`)).toEqual([
        title,
        `${title} draf`
      ]);

      const bad = await list(fx.headA, "awaitingMe=ya");

      expect(bad.status).toBe(400);
      expect(fieldsOf(bad.body)).toEqual(["awaitingMe"]);
    });
  });

  // --- REQ-004 ------------------------------------------------------------------------------

  describe("cancelling (REQ-004)", () => {
    test("TST-004-1: a confirmed agenda with no duty order is cancelled with a reason, which is stored on the history", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const confirmed = (await confirm(fx.headA, agenda)).body.data!;
      const response = await cancel(fx.empA1, confirmed);

      expect(response.status).toBe(200);
      expect(response.body.data!.status).toBe("cancelled");

      const history = (await admin()`
        SELECT reason, created_by FROM awcms_ssk_agenda_events
        WHERE agenda_id = ${agenda.id}::uuid AND to_status = 'cancelled'
      `) as { reason: string; created_by: string }[];

      expect(history).toEqual([
        { reason: REASON, created_by: fx.empA1.userId }
      ]);

      const audited = await auditRows("ssk.agenda.cancelled", agenda.id);

      expect(audited).toHaveLength(1);
      // The reason is free text: the audit row holds a code, never the text.
      expect(JSON.stringify(audited[0]!.attributes)).not.toContain("ditunda");

      const again = await cancel(fx.empA1, response.body.data!);

      expect(again.status).toBe(409);
      expect(again.body.error?.code).toBe("STATE_CONFLICT");
    });

    test("a reason shorter than ten characters is 400 on the reason field", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const response = await cancel(fx.empA1, agenda, "singkat");

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body)).toEqual(["reason"]);
    });

    test("an office holder of the unit may cancel; another employee of the unit gets 404", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();

      expect((await cancel(fx.empA2, agenda)).status).toBe(404);
      expect((await cancel(fx.headA, agenda)).status).toBe(200);
    });

    test("TST-004-3: the creator of an agenda an officer cancelled reads why, when and by whom", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const confirmed = (await confirm(fx.headA, agenda)).body.data!;
      const cancelled = await cancel(fx.headA, confirmed);
      const lastReason = {
        reason: REASON,
        givenBy: "officer",
        at: await reasonGivenAt(agenda.id, REASON)
      };

      expect(cancelled.body.data!.lastReason).toEqual(lastReason);

      const seen = await read(fx.empA1, agenda.id);

      expect(seen.body.data).toMatchObject({ status: "cancelled", lastReason });
    });

    test("a cancellation by the creator says so, and replaces the reason of an earlier return", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const returned = await sendBack(
        fx.headA,
        agenda,
        "Mohon lengkapi tempat kegiatan."
      );
      const cancelled = await cancel(fx.empA1, returned.body.data!);

      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data!.lastReason).toEqual({
        reason: REASON,
        givenBy: "creator",
        at: await reasonGivenAt(agenda.id, REASON)
      });
      // The officer who returned it reads whose reason it is, too.
      expect(
        (await read(fx.headA, agenda.id)).body.data!.lastReason?.givenBy
      ).toBe("creator");
    });

    test("TST-004-2: an agenda with an active duty order is 409 AGENDA_HAS_ACTIVE_ORDER carrying the tracking code", async () => {
      if (!handlerReady) return;
      const agenda = await makeProposed();
      const confirmed = (await confirm(fx.headA, agenda)).body.data!;

      await admin()`
        INSERT INTO awcms_ssk_duty_orders
          (tenant_id, tracking_code, unit_id, agenda_id, title, task_text, starts_on, ends_on,
           status, created_by)
        VALUES (${tenantId}, 'CONTOH-ST-0001', ${fx.units.b}, ${agenda.id}::uuid, 'ST Contoh',
                'Tugas contoh', '2027-02-08', '2027-02-08', 'in_review', ${fx.empB1.userId}),
               (${tenantId}, 'CONTOH-ST-0002', ${fx.units.a}, ${agenda.id}::uuid, 'ST Contoh',
                'Tugas contoh', '2027-02-08', '2027-02-08', 'cancelled', ${fx.empA1.userId})
      `;

      const seen = await read(fx.empA1, agenda.id);

      expect(seen.body.data!.activeDutyOrders).toBe(1);

      const response = await cancel(fx.empA1, confirmed);

      expect(response.status).toBe(409);
      expect(response.body.error?.code).toBe("AGENDA_HAS_ACTIVE_ORDER");
      expect(response.body.error?.details).toEqual({
        trackingCodes: ["CONTOH-ST-0001"]
      });
      expect((await read(fx.empA1, agenda.id)).body.data!.status).toBe(
        "confirmed"
      );

      // Rejected, the letter no longer blocks the agenda.
      await admin()`
        UPDATE awcms_ssk_duty_orders SET status = 'rejected'
        WHERE tenant_id = ${tenantId} AND tracking_code = 'CONTOH-ST-0001'
      `;

      const retry = await cancel(
        fx.empA1,
        (await read(fx.empA1, agenda.id)).body.data!
      );

      expect(retry.status).toBe(200);
    });
  });
});
