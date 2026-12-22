/**
 * The approval flow and letter template HTTP surface of S1/06 driven through the
 * REAL route handlers against a real PostgreSQL (`/api/v1/ssk/approval-policies*`,
 * `/api/v1/ssk/document-templates*`).
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, step-up,
 * idempotency, error codes, response shapes, audit). The database layer, as the
 * runtime role, is proven by `ssk-approval-template-db.integration.test.ts`.
 *
 *   TST-029-1  a draft template written by one administrator and published by
 *              another is in force from its first day.
 *   TST-029-2  the administrator who drafted a template cannot publish it.
 *   TST-032-1  a published flow is not changed by a later version (the first one
 *              keeps its steps, and the list shows both).
 *   TST-032-2  a published version cannot be published again, and a new version is
 *              drafted instead.
 *   THR-003    publishing needs a fresh step-up; the audit row holds no step, no
 *              text and no name.
 *   THR-013    a template is blocks, never markup.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import {
  GET as listPolicies,
  POST as createPolicy
} from "../../src/pages/api/v1/ssk/approval-policies/index";
import { POST as publishPolicy } from "../../src/pages/api/v1/ssk/approval-policies/[policyId]/publish";
import {
  GET as listTemplates,
  POST as createTemplate
} from "../../src/pages/api/v1/ssk/document-templates/index";
import { POST as publishTemplate } from "../../src/pages/api/v1/ssk/document-templates/[templateId]/publish";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

type Step = {
  stepNo: number;
  roleKey: string;
  unitSource: string;
  condition: string;
  isFinal: boolean;
  maxWaitWorkDays: number | null;
};
type Policy = {
  id: string;
  orgLevel: string;
  version: number;
  status: string;
  effectiveFrom: string | null;
  draftedByMe: boolean;
  steps: Step[];
};
type Template = {
  id: string;
  documentType: string;
  version: number;
  status: string;
  legalBasis: string;
  signerTitle: string | null;
  effectiveFrom: string | null;
  draftedByMe: boolean;
  blocks: { kind: string; text?: string; placeholder?: string }[];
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

const VERSION_PERMISSIONS = [
  "ssk.approval_policies.read",
  "ssk.approval_policies.configure",
  "ssk.approval_policies.publish",
  "ssk.document_templates.read",
  "ssk.document_templates.configure",
  "ssk.document_templates.publish"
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
  dinasA: Actor;
  dinasB: Actor;
  pkmA: Actor;
  pkmB: Actor;
  pegawai: Actor;
  auditor: Actor;
  noRole: Actor;
  units: Record<"d0" | "pkm1", string>;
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

const ADMIN_KEYS = VERSION_PERMISSIONS;

async function seedFixture(): Promise<Fixture> {
  const oDinas = await seedOffice("d0", null);
  const oPkm1 = await seedOffice("pkm1", oDinas);
  const dinasA = await seedActor(
    "dadmin1",
    "ssk_admin_lembaga",
    ADMIN_KEYS,
    "Admin Contoh 01",
    oDinas
  );
  const dinasB = await seedActor(
    "dadmin2",
    "ssk_admin_lembaga",
    ADMIN_KEYS,
    "Admin Contoh 02",
    oDinas
  );
  const pkmA = await seedActor(
    "padmin1",
    "ssk_admin_lembaga",
    ADMIN_KEYS,
    "Admin Contoh 03",
    oPkm1
  );
  const pkmB = await seedActor(
    "padmin2",
    "ssk_admin_lembaga",
    ADMIN_KEYS,
    "Admin Contoh 04",
    oPkm1
  );
  const pegawai = await seedActor(
    "pegawai",
    "ssk_pegawai",
    ["ssk.approval_policies.read"],
    "Pegawai Contoh 01",
    oPkm1
  );
  const auditor = await seedActor(
    "auditor",
    "ssk_auditor",
    ["ssk.approval_policies.read", "ssk.document_templates.read"],
    "Auditor Contoh 01"
  );
  const noRole = await seedActor("norole", null, [], "Pegawai Contoh 02");

  return {
    dinasA,
    dinasB,
    pkmA,
    pkmB,
    pegawai,
    auditor,
    noRole,
    units: {
      d0: await seedUnit(oDinas, "dinas", "DNS", dinasA.userId),
      pkm1: await seedUnit(oPkm1, "puskesmas", "PKM-1", dinasA.userId)
    }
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

const FLOW_STEPS: Step[] = [
  {
    stepNo: 1,
    roleKey: "unit_head",
    unitSource: "own_unit",
    condition: "always",
    isFinal: false,
    maxWaitWorkDays: null
  },
  {
    stepNo: 2,
    roleKey: "final_approver",
    unitSource: "institution",
    condition: "always",
    isFinal: true,
    maxWaitWorkDays: 3
  }
];

const BLOCKS = [
  { kind: "letterhead" },
  { kind: "heading", text: "Surat Tugas" },
  { kind: "field", placeholder: "document.number" },
  { kind: "signature" }
];

const FAR_DAY = "2099-01-01";

const fieldsOf = (body: Envelope): string[] =>
  (
    (body.error?.details?.fields ?? []) as { field: string; message: string }[]
  ).map((entry) => entry.field);

suite(
  "ssk approval flows and letter templates HTTP surface (issue S1/06)",
  () => {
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

    const createPolicyAs = (actor: Actor, body: unknown, key?: string | null) =>
      call<Policy>(
        createPolicy,
        "POST",
        "/api/v1/ssk/approval-policies",
        actor.token,
        {
          body,
          key
        }
      );
    const publishPolicyAs = (actor: Actor, id: string, effectiveFrom: string) =>
      call<Policy>(
        publishPolicy,
        "POST",
        `/api/v1/ssk/approval-policies/${id}/publish`,
        actor.token,
        { params: { policyId: id }, body: { effectiveFrom } }
      );
    const createTemplateAs = (
      actor: Actor,
      body: unknown,
      key?: string | null
    ) =>
      call<Template>(
        createTemplate,
        "POST",
        "/api/v1/ssk/document-templates",
        actor.token,
        { body, key }
      );
    const publishTemplateAs = (
      actor: Actor,
      id: string,
      effectiveFrom: string
    ) =>
      call<Template>(
        publishTemplate,
        "POST",
        `/api/v1/ssk/document-templates/${id}/publish`,
        actor.token,
        { params: { templateId: id }, body: { effectiveFrom } }
      );

    // --- default-deny -----------------------------------------------------------------------

    test("default-deny: no token is 401 and no SSK role is 403, on all six operations", async () => {
      if (!handlerReady) return;
      const id = fx.units.d0;
      const body = { effectiveFrom: FAR_DAY };
      const calls: Array<
        (token: string | null) => Promise<{ status: number }>
      > = [
        (t) => call(listPolicies, "GET", "/api/v1/ssk/approval-policies", t),
        (t) =>
          call(createPolicy, "POST", "/api/v1/ssk/approval-policies", t, {
            body: {}
          }),
        (t) =>
          call(
            publishPolicy,
            "POST",
            `/api/v1/ssk/approval-policies/${id}/publish`,
            t,
            {
              params: { policyId: id },
              body
            }
          ),
        (t) => call(listTemplates, "GET", "/api/v1/ssk/document-templates", t),
        (t) =>
          call(createTemplate, "POST", "/api/v1/ssk/document-templates", t, {
            body: {}
          }),
        (t) =>
          call(
            publishTemplate,
            "POST",
            `/api/v1/ssk/document-templates/${id}/publish`,
            t,
            {
              params: { templateId: id },
              body
            }
          )
      ];

      for (const run of calls) {
        expect((await run(null)).status).toBe(401);
        expect((await run(fx.noRole.token)).status).toBe(403);
      }
    });

    test("a pegawai reads the flows but neither drafts, publishes nor reads templates", async () => {
      if (!handlerReady) return;

      const list = await call<Page<Policy>>(
        listPolicies,
        "GET",
        "/api/v1/ssk/approval-policies",
        fx.pegawai.token
      );

      expect(list.status).toBe(200);
      expect(
        (
          await createPolicyAs(fx.pegawai, {
            orgLevel: "puskesmas",
            steps: FLOW_STEPS
          })
        ).status
      ).toBe(403);
      expect(
        (await publishPolicyAs(fx.pegawai, fx.units.d0, FAR_DAY)).status
      ).toBe(403);
      expect(
        (
          await call(
            listTemplates,
            "GET",
            "/api/v1/ssk/document-templates",
            fx.pegawai.token
          )
        ).status
      ).toBe(403);
    });

    // --- approval flows ---------------------------------------------------------------------

    describe("approval flows (REQ-032)", () => {
      test("a draft is 201 with the contract's shape, version 1, no effective day, and the caller as drafter", async () => {
        if (!handlerReady) return;
        const response = await createPolicyAs(fx.dinasA, {
          orgLevel: "dinas",
          steps: FLOW_STEPS
        });

        expect(response.status).toBe(201);
        expect(Object.keys(response.body.data!).sort()).toEqual(
          Object.keys(CONTRACT.components.schemas.Policy!.properties).sort()
        );
        expect(response.body.data).toMatchObject({
          orgLevel: "dinas",
          version: 1,
          status: "draft",
          effectiveFrom: null,
          draftedByMe: true,
          steps: FLOW_STEPS
        });

        const audited = await auditRows(
          "ssk.approval_policy.created",
          response.body.data!.id
        );

        expect(audited).toHaveLength(1);
        // Identifiers and closed codes only: no step, no role, no text.
        expect(Object.keys(audited[0]!.attributes).sort()).toEqual(
          [
            "operationId",
            "orgLevel",
            "permissionKey",
            "status",
            "version"
          ].sort()
        );
      });

      test("the list shows the draft to the drafter and to another administrator, with draftedByMe for each", async () => {
        if (!handlerReady) return;
        const mine = await call<Page<Policy>>(
          listPolicies,
          "GET",
          "/api/v1/ssk/approval-policies",
          fx.dinasA.token
        );
        const theirs = await call<Page<Policy>>(
          listPolicies,
          "GET",
          "/api/v1/ssk/approval-policies",
          fx.dinasB.token
        );

        expect(mine.body.data!.items[0]!.draftedByMe).toBe(true);
        expect(theirs.body.data!.items[0]!.draftedByMe).toBe(false);
        expect(theirs.body.data!.items[0]!.id).toBe(
          mine.body.data!.items[0]!.id
        );
      });

      test("validation: the field of every refusal is named, and nothing is written", async () => {
        if (!handlerReady) return;
        const before =
          (await admin()`SELECT count(*)::int AS n FROM awcms_ssk_approval_policies`) as {
            n: number;
          }[];
        const cases: Array<[string, unknown, string]> = [
          ["a body that is not an object", [], "body"],
          [
            "an unknown level",
            { orgLevel: "kecamatan", steps: FLOW_STEPS },
            "orgLevel"
          ],
          [
            "an unknown field",
            { orgLevel: "dinas", steps: FLOW_STEPS, extra: 1 },
            "extra"
          ],
          ["no steps", { orgLevel: "dinas", steps: [] }, "steps"],
          [
            "eleven steps",
            {
              orgLevel: "dinas",
              steps: Array.from({ length: 11 }, (_, i) => ({
                ...FLOW_STEPS[0]!,
                stepNo: i + 1
              }))
            },
            "steps"
          ],
          [
            "steps out of order",
            {
              orgLevel: "dinas",
              steps: [
                { ...FLOW_STEPS[0]!, stepNo: 2 },
                { ...FLOW_STEPS[1]!, stepNo: 1 }
              ]
            },
            "steps.0.stepNo"
          ],
          [
            "a role the register cannot store",
            {
              orgLevel: "dinas",
              steps: [{ ...FLOW_STEPS[1]!, roleKey: "commitment_officer" }]
            },
            "steps.0.roleKey"
          ],
          [
            "the last step not final",
            { orgLevel: "dinas", steps: [FLOW_STEPS[0]!] },
            "steps.0.isFinal"
          ],
          [
            "a final step before the last",
            {
              orgLevel: "dinas",
              steps: [
                { ...FLOW_STEPS[0]!, isFinal: true },
                { ...FLOW_STEPS[1]!, isFinal: false, stepNo: 2 }
              ]
            },
            "steps.0.isFinal"
          ],
          [
            "a conditional final step",
            {
              orgLevel: "dinas",
              steps: [{ ...FLOW_STEPS[1]!, stepNo: 1, condition: "has_cost" }]
            },
            "steps.0.isFinal"
          ],
          [
            "a waiting limit below one",
            {
              orgLevel: "dinas",
              steps: [{ ...FLOW_STEPS[1]!, stepNo: 1, maxWaitWorkDays: 0 }]
            },
            "steps.0.maxWaitWorkDays"
          ]
        ];

        for (const [label, body, field] of cases) {
          const response = await createPolicyAs(fx.dinasA, body);

          expect({
            label,
            status: response.status,
            code: response.body.error?.code
          }).toEqual({
            label,
            status: 400,
            code: "VALIDATION_ERROR"
          });
          expect(fieldsOf(response.body)).toContain(field);
        }

        const after =
          (await admin()`SELECT count(*)::int AS n FROM awcms_ssk_approval_policies`) as {
            n: number;
          }[];

        expect(after[0]!.n).toBe(before[0]!.n);
      });

      test("an Idempotency-Key is required; a replay answers with the first result and a changed body is a conflict", async () => {
        if (!handlerReady) return;
        const body = { orgLevel: "dinas", steps: FLOW_STEPS };

        expect((await createPolicyAs(fx.dinasA, body, null)).status).toBe(400);

        const first = await createPolicyAs(fx.dinasA, body, "vt-key-replay");
        const again = await createPolicyAs(fx.dinasA, body, "vt-key-replay");

        expect(first.status).toBe(201);
        expect(again.body.data!.id).toBe(first.body.data!.id);
        expect(
          (
            await createPolicyAs(
              fx.dinasA,
              {
                ...body,
                steps: [FLOW_STEPS[1]!].map((step) => ({ ...step, stepNo: 1 }))
              },
              "vt-key-replay"
            )
          ).body.error?.code
        ).toBe("IDEMPOTENCY_CONFLICT");

        const count = (await admin()`
        SELECT count(*)::int AS n FROM awcms_ssk_approval_policies WHERE id = ${first.body.data!.id}
      `) as { n: number }[];

        expect(count[0]!.n).toBe(1);
      });

      test("scope: a puskesmas administrator drafts only the puskesmas flow, and the list is narrowed to it", async () => {
        if (!handlerReady) return;
        const denied = await createPolicyAs(fx.pkmA, {
          orgLevel: "dinas",
          steps: FLOW_STEPS
        });

        expect(denied.status).toBe(403);
        expect(denied.body.error!.code).toBe("ACCESS_DENIED");

        const own = await createPolicyAs(fx.pkmA, {
          orgLevel: "puskesmas",
          steps: FLOW_STEPS
        });

        expect(own.status).toBe(201);

        const pkmList = await call<Page<Policy>>(
          listPolicies,
          "GET",
          "/api/v1/ssk/approval-policies",
          fx.pkmB.token
        );
        const auditorList = await call<Page<Policy>>(
          listPolicies,
          "GET",
          "/api/v1/ssk/approval-policies",
          fx.auditor.token
        );

        expect(pkmList.body.data!.items.length).toBeGreaterThan(0);
        expect(
          pkmList.body.data!.items.every(
            (item) => item.orgLevel === "puskesmas"
          )
        ).toBe(true);
        expect(
          new Set(auditorList.body.data!.items.map((item) => item.orgLevel))
        ).toEqual(new Set(["dinas", "puskesmas"]));
      });

      test("THR-003: publishing without a fresh step-up is 403 STEP_UP_REQUIRED, nothing changes, and the refusal is audited", async () => {
        if (!handlerReady) return;
        const draft = await createPolicyAs(fx.dinasA, {
          orgLevel: "dinas",
          steps: FLOW_STEPS
        });
        const id = draft.body.data!.id;
        const response = await publishPolicyAs(fx.dinasB, id, FAR_DAY);

        expect(response.status).toBe(403);
        expect(response.body.error!.code).toBe("STEP_UP_REQUIRED");

        const stored =
          (await admin()`SELECT status FROM awcms_ssk_approval_policies WHERE id = ${id}`) as {
            status: string;
          }[];

        expect(stored[0]!.status).toBe("draft");

        const audited = await auditRows(
          "ssk.approval_policy.step_up_refused",
          id
        );

        expect(audited).toHaveLength(1);
        expect(audited[0]!.severity).toBe("warning");

        // A step-up that has gone stale is no step-up.
        await staleStepUp(fx.dinasB);
        expect(
          (await publishPolicyAs(fx.dinasB, id, FAR_DAY)).body.error!.code
        ).toBe("STEP_UP_REQUIRED");
      });

      test("SOD-05, TST-032-1 and TST-032-2: the drafter is refused; another administrator publishes; the published version is never changed and cannot be published again", async () => {
        if (!handlerReady) return;
        const draft = await createPolicyAs(fx.dinasA, {
          orgLevel: "dinas",
          steps: FLOW_STEPS
        });
        const id = draft.body.data!.id;

        await stepUp(fx.dinasA);
        await stepUp(fx.dinasB);

        const own = await publishPolicyAs(fx.dinasA, id, FAR_DAY);

        expect(own.status).toBe(403);
        expect(own.body.error!.code).toBe("SELF_DECISION");

        const published = await publishPolicyAs(fx.dinasB, id, FAR_DAY);

        expect(published.status).toBe(200);
        expect(published.body.data).toMatchObject({
          id,
          status: "published",
          effectiveFrom: FAR_DAY,
          draftedByMe: false,
          steps: FLOW_STEPS
        });

        const audited = await auditRows("ssk.approval_policy.published", id);

        expect(audited).toHaveLength(1);
        expect(audited[0]!.attributes).toMatchObject({ status: "published" });

        // A second publication is a state conflict and changes nothing.
        const again = await publishPolicyAs(fx.dinasB, id, "2099-06-01");

        expect(again.status).toBe(409);
        expect(again.body.error!.code).toBe("STATE_CONFLICT");

        // The next version is a NEW row; the published one keeps its steps and day.
        const next = await createPolicyAs(fx.dinasA, {
          orgLevel: "dinas",
          steps: [{ ...FLOW_STEPS[1]!, stepNo: 1 }]
        });

        expect(next.body.data!.version).toBe(published.body.data!.version + 1);

        const rows = (await admin()`
        SELECT p.status, to_char(p.effective_from, 'YYYY-MM-DD') AS day, count(s.id)::int AS steps
        FROM awcms_ssk_approval_policies p
        LEFT JOIN awcms_ssk_approval_policy_steps s ON s.policy_id = p.id
        WHERE p.id = ${id} GROUP BY p.status, p.effective_from
      `) as { status: string; day: string; steps: number }[];

        expect(rows[0]).toEqual({
          status: "published",
          day: FAR_DAY,
          steps: 2
        });

        // The new version cannot take effect before the one it follows: a 400 on the field.
        const early = await publishPolicyAs(
          fx.dinasB,
          next.body.data!.id,
          "2098-12-31"
        );

        expect(early.status).toBe(400);
        expect(fieldsOf(early.body)).toEqual(["effectiveFrom"]);
        expect(
          (await publishPolicyAs(fx.dinasB, next.body.data!.id, "2099-02-01"))
            .status
        ).toBe(200);
      });

      test("publishing: a day before today is a 400 on effectiveFrom; a malformed id is 400; an unknown or out-of-scope id is 404", async () => {
        if (!handlerReady) return;
        const draft = await createPolicyAs(fx.dinasA, {
          orgLevel: "dinas",
          steps: FLOW_STEPS
        });
        const id = draft.body.data!.id;

        await stepUp(fx.dinasB);
        await stepUp(fx.pkmB);

        const past = await publishPolicyAs(fx.dinasB, id, "2000-01-01");

        expect(past.status).toBe(400);
        expect(fieldsOf(past.body)).toEqual(["effectiveFrom"]);
        expect(
          (await publishPolicyAs(fx.dinasB, "not-a-uuid", FAR_DAY)).status
        ).toBe(400);
        expect(
          (
            await publishPolicyAs(
              fx.dinasB,
              "00000000-0000-4000-8000-000000000000",
              FAR_DAY
            )
          ).status
        ).toBe(404);
        // A puskesmas administrator does not reach the dinas flow: it answers like a missing one.
        expect((await publishPolicyAs(fx.pkmB, id, FAR_DAY)).status).toBe(404);

        const wrongBody = await call(
          publishPolicy,
          "POST",
          `/api/v1/ssk/approval-policies/${id}/publish`,
          fx.dinasB.token,
          {
            params: { policyId: id },
            body: { effectiveFrom: "2099-02-30" }
          }
        );

        expect(wrongBody.status).toBe(400);
      });

      test("a draft whose last step is not the final approver is 409 FINAL_STEP_INVALID", async () => {
        if (!handlerReady) return;
        // The API refuses to draft such a flow, so it is written directly.
        const id = await one(admin()`
        INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
        VALUES (${tenantId}, 'dinas', 99, ${fx.dinasA.userId}) RETURNING id
      `);

        await admin()`
        INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
        VALUES (${tenantId}, ${id}, 1, 'secretary', 'institution', 'always', false)
      `;
        await stepUp(fx.dinasB);

        const response = await publishPolicyAs(fx.dinasB, id, FAR_DAY);

        expect(response.status).toBe(409);
        expect(response.body.error!.code).toBe("FINAL_STEP_INVALID");
      });
    });

    // --- letter templates -------------------------------------------------------------------

    describe("letter templates (REQ-029)", () => {
      const template = {
        documentType: "st",
        legalBasis: "Dasar Hukum Contoh 01",
        blocks: BLOCKS
      };

      test("a draft is 201 with the contract's shape, and the audit row holds no text", async () => {
        if (!handlerReady) return;
        const response = await createTemplateAs(fx.dinasA, template);

        expect(response.status).toBe(201);
        expect(Object.keys(response.body.data!).sort()).toEqual(
          Object.keys(CONTRACT.components.schemas.Template!.properties).sort()
        );
        expect(response.body.data).toMatchObject({
          documentType: "st",
          version: 1,
          status: "draft",
          legalBasis: "Dasar Hukum Contoh 01",
          signerTitle: null,
          effectiveFrom: null,
          draftedByMe: true,
          blocks: BLOCKS
        });

        const audited = await auditRows(
          "ssk.document_template.created",
          response.body.data!.id
        );

        expect(audited).toHaveLength(1);
        expect(Object.keys(audited[0]!.attributes).sort()).toEqual(
          [
            "documentType",
            "operationId",
            "permissionKey",
            "status",
            "version"
          ].sort()
        );
      });

      test("THR-013 and validation: markup, a value outside the list, a signer title on an ST and every other bad shape are 400 on their field", async () => {
        if (!handlerReady) return;
        const cases: Array<[string, unknown, string]> = [
          ["a body that is not an object", "x", "body"],
          [
            "an unknown type",
            { ...template, documentType: "sk" },
            "documentType"
          ],
          ["an unknown field", { ...template, extra: 1 }, "extra"],
          [
            "a short legal basis",
            { ...template, legalBasis: "ab" },
            "legalBasis"
          ],
          [
            "a long legal basis",
            { ...template, legalBasis: "x".repeat(161) },
            "legalBasis"
          ],
          [
            "a signer title on an ST",
            { ...template, signerTitle: "Sebutan Contoh" },
            "signerTitle"
          ],
          [
            "a long signer title",
            { ...template, documentType: "spd", signerTitle: "x".repeat(81) },
            "signerTitle"
          ],
          ["no blocks", { ...template, blocks: [] }, "blocks"],
          [
            "sixty-one blocks",
            {
              ...template,
              blocks: Array.from({ length: 61 }, () => ({ kind: "letterhead" }))
            },
            "blocks"
          ],
          [
            "markup in a text block",
            {
              ...template,
              blocks: [{ kind: "text", text: "<script>x</script>" }]
            },
            "blocks.0.text"
          ],
          [
            "an empty heading",
            { ...template, blocks: [{ kind: "heading", text: "  " }] },
            "blocks.0.text"
          ],
          [
            "a field outside the list",
            {
              ...template,
              blocks: [{ kind: "field", placeholder: "signer.password" }]
            },
            "blocks.0.placeholder"
          ],
          [
            "a field with no value",
            { ...template, blocks: [{ kind: "field" }] },
            "blocks.0.placeholder"
          ],
          [
            "text on a signature",
            { ...template, blocks: [{ kind: "signature", text: "x" }] },
            "blocks.0.text"
          ],
          [
            "a placeholder on a text block",
            {
              ...template,
              blocks: [{ kind: "text", text: "x", placeholder: "unit.name" }]
            },
            "blocks.0.placeholder"
          ],
          [
            "an unknown block kind",
            { ...template, blocks: [{ kind: "script" }] },
            "blocks.0.kind"
          ],
          [
            "an unknown block key",
            { ...template, blocks: [{ kind: "letterhead", html: "x" }] },
            "blocks.0.html"
          ]
        ];

        for (const [label, body, field] of cases) {
          const response = await createTemplateAs(fx.dinasA, body);

          expect({ label, status: response.status }).toEqual({
            label,
            status: 400
          });
          expect(fieldsOf(response.body)).toContain(field);
        }

        const spd = await createTemplateAs(fx.dinasA, {
          documentType: "spd",
          legalBasis: "Dasar Hukum Contoh 02",
          signerTitle: "Sebutan Contoh",
          blocks: BLOCKS
        });

        expect(spd.status).toBe(201);
        expect(spd.body.data!.signerTitle).toBe("Sebutan Contoh");
      });

      test("the template list is the same for every administrator of the tenant, and the auditor reads it", async () => {
        if (!handlerReady) return;
        const dinas = await call<Page<Template>>(
          listTemplates,
          "GET",
          "/api/v1/ssk/document-templates",
          fx.dinasB.token
        );
        const pkm = await call<Page<Template>>(
          listTemplates,
          "GET",
          "/api/v1/ssk/document-templates",
          fx.pkmA.token
        );
        const auditor = await call<Page<Template>>(
          listTemplates,
          "GET",
          "/api/v1/ssk/document-templates",
          fx.auditor.token
        );

        expect(dinas.body.data!.items.map((item) => item.id).sort()).toEqual(
          pkm.body.data!.items.map((item) => item.id).sort()
        );
        expect(auditor.status).toBe(200);
        expect(auditor.body.data!.items.length).toBe(
          dinas.body.data!.items.length
        );
      });

      test("TST-029-1 and TST-029-2: the drafter is refused; another administrator publishes with a step-up; the template is in force from its day and never changes", async () => {
        if (!handlerReady) return;
        const draft = await createTemplateAs(fx.dinasA, {
          documentType: "st",
          legalBasis: "Dasar Hukum Contoh 03",
          blocks: BLOCKS
        });
        const id = draft.body.data!.id;

        // No fresh step-up (an earlier test left this session stepped up): refused,
        // audited, nothing written.
        await staleStepUp(fx.dinasB);
        const noStepUp = await publishTemplateAs(fx.dinasB, id, FAR_DAY);

        expect(noStepUp.status).toBe(403);
        expect(noStepUp.body.error!.code).toBe("STEP_UP_REQUIRED");
        expect(
          await auditRows("ssk.document_template.step_up_refused", id)
        ).toHaveLength(1);

        await stepUp(fx.dinasA);
        await stepUp(fx.dinasB);

        const own = await publishTemplateAs(fx.dinasA, id, FAR_DAY);

        expect(own.status).toBe(403);
        expect(own.body.error!.code).toBe("SELF_DECISION");

        const published = await publishTemplateAs(fx.dinasB, id, FAR_DAY);

        expect(published.status).toBe(200);
        expect(published.body.data).toMatchObject({
          id,
          status: "published",
          effectiveFrom: FAR_DAY,
          draftedByMe: false,
          blocks: BLOCKS
        });
        expect(
          await auditRows("ssk.document_template.published", id)
        ).toHaveLength(1);

        const again = await publishTemplateAs(fx.dinasB, id, "2099-06-01");

        expect(again.status).toBe(409);
        expect(again.body.error!.code).toBe("STATE_CONFLICT");

        const stored = (await admin()`
        SELECT to_char(effective_from, 'YYYY-MM-DD') AS day, status, body
        FROM awcms_ssk_document_templates WHERE id = ${id}
      `) as { day: string; status: string; body: unknown }[];

        expect(stored[0]).toMatchObject({ day: FAR_DAY, status: "published" });
        expect(stored[0]!.body).toEqual(BLOCKS);

        // A day before today, a malformed id, an unknown id.
        const next = await createTemplateAs(fx.dinasA, {
          documentType: "st",
          legalBasis: "Dasar Hukum Contoh 04",
          blocks: BLOCKS
        });
        const past = await publishTemplateAs(
          fx.dinasB,
          next.body.data!.id,
          "2000-01-01"
        );

        expect(past.status).toBe(400);
        expect(fieldsOf(past.body)).toEqual(["effectiveFrom"]);
        expect((await publishTemplateAs(fx.dinasB, "x", FAR_DAY)).status).toBe(
          400
        );
        expect(
          (
            await publishTemplateAs(
              fx.dinasB,
              "00000000-0000-4000-8000-000000000000",
              FAR_DAY
            )
          ).status
        ).toBe(404);
        expect(
          (await publishTemplateAs(fx.dinasB, next.body.data!.id, "2098-12-31"))
            .body.error?.code
        ).toBe("VALIDATION_ERROR");
      });
    });
  }
);
