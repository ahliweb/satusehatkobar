/**
 * The signed-scan HTTP surface of S1/20 driven through the REAL route handlers against
 * a real PostgreSQL (`sskSignedFileUpload`, `sskSignedFileDownload`, and the
 * `signedFile` of a document view).
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, idempotency,
 * error codes, response shapes against the contract, audit, the private store).
 * The database layer, as the runtime role, is proven by
 * `ssk-signed-file-db.integration.test.ts`. A superuser stands in for the scanner
 * (S1/21) where a test needs a file to turn clean.
 *
 *   TST-027-1  a PDF is uploaded, waits for the scan, and is downloadable only after
 *              it is clean, with its fingerprint shown.
 *   TST-027-2  a text file named like a PDF is refused and nothing is stored.
 *   THR-011    type from content; 10 MiB ceiling read under the cap; not served
 *              before it is clean or after it is rejected.
 *   THR-012    the bytes live only in the private store, under a random key; a
 *              stored object that no longer matches its fingerprint is never served.
 *   THR-002    a replay with the same key answers with the first result.
 *   ADR-SSK-0015  the store is called between two transactions, against a fake S3 server.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test
} from "bun:test";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync as readFile,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { resetProviderCircuitBreakersForTests } from "../../src/lib/database/circuit-breaker";
import { resetRateLimitForTests } from "../../src/lib/security/rate-limit";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import { sha256Hex } from "../../src/modules/ssk/domain/signed-file";
import { resolveSskFileStore } from "../../src/modules/ssk/infrastructure/file-store-resolver";
import { GET as downloadFile } from "../../src/pages/api/v1/ssk/documents/[documentId]/signed-files/[fileId]";
import { POST as uploadFile } from "../../src/pages/api/v1/ssk/documents/[documentId]/signed-files";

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
import { s3Error, startFakeS3, type S3Intercept } from "../support/fake-s3";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { GET as getDocument } from "../../src/pages/api/v1/ssk/documents/[documentId]/index";
import { POST as revokeDoc } from "../../src/pages/api/v1/ssk/documents/[documentId]/revoke";
import { POST as issueDocs } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/documents";
import { GET as listTasks } from "../../src/pages/api/v1/ssk/approval-tasks/index";
import { POST as decide } from "../../src/pages/api/v1/ssk/approval-tasks/[taskId]/decisions";
import {
  GET as getOrder,
  PATCH as updateOrder
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]";
import { POST as submitOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/submit";
import { POST as createOrder } from "../../src/pages/api/v1/ssk/duty-orders/index";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

const admin = () => getHandlerAdminSql();
let handlerReady = false;
let tenantId = "";
let counter = 0;
let keyCounter = 0;

type Actor = { token: string; userId: string };

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

const PEGAWAI_KEYS = [
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_submissions.create",
  "ssk.units.read",
  "ssk.documents.read"
] as const;
const PEJABAT_KEYS = [
  "ssk.duty_decisions.approve",
  "ssk.duty_orders.read",
  "ssk.units.read",
  "ssk.documents.read",
  "ssk.documents.revoke"
] as const;
const OPERATOR_KEYS = [
  "ssk.duty_orders.read",
  "ssk.units.read",
  "ssk.documents.read",
  "ssk.documents.publish",
  "ssk.documents.update"
] as const;

type RoleGrant = { roleCode: string; keys: readonly string[] };

const PEGAWAI: RoleGrant = { roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS };
const PEJABAT: RoleGrant = { roleCode: "ssk_pejabat", keys: PEJABAT_KEYS };
const OPERATOR: RoleGrant = {
  roleCode: "ssk_operator_surat",
  keys: OPERATOR_KEYS
};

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
  const token = `ssk-dc-${tag}-${Math.random().toString(36).slice(2)}`;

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
        reason: "ssk decision fixture"
      })
    );
  }

  if (officeId) {
    const employment = await one(sql`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${profileId}, ${`9932${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
      RETURNING id
    `);

    await sql`
      INSERT INTO awcms_hr_employment_terms
        (tenant_id, employment_id, office_id, employment_type, status, effective_from)
      VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
    `;
  }

  return { token, userId };
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  method: "GET" | "POST" | "PATCH",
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
    headers["idempotency-key"] = options.key ?? `dc-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-decision" }
  });
}

type Doc = {
  id: string;
  dutyOrderId: string;
  documentType: string;
  memberId: string | null;
  number: string;
  datedOn: string;
  templateVersion: number;
  status: string;
  contentSha256: string;
  signedFile: unknown;
  revokeReason: string | null;
};
type Task = {
  id: string;
  dutyOrder: { id: string };
  contentSha256: string;
};
type Order = { id: string; status: string; rowVersion: number };

type Fixture = {
  creator: Actor;
  head: Actor;
  chief: Actor;
  operator: Actor;
  stranger: Actor;
  noRole: Actor;
  unit: string;
  executor: string;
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
  const dinas = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name)
    VALUES (${tenantId}, 'dc-d0', 'Kantor dc-d0')
    RETURNING id
  `);
  const office = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, 'dc-pkm', 'Kantor dc-pkm', ${dinas})
    RETURNING id
  `);
  const otherOffice = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, 'dc-pkm2', 'Kantor dc-pkm2', ${dinas})
    RETURNING id
  `);

  const creator = await seedActor(
    "creator",
    [PEGAWAI],
    "Pegawai Contoh 01",
    office
  );
  const head = await seedActor("head", [PEJABAT], "Pejabat Contoh 01", office);
  const chief = await seedActor(
    "chief",
    [PEJABAT],
    "Pejabat Contoh 02",
    office
  );
  const operator = await seedActor(
    "operator",
    [OPERATOR],
    "Operator Contoh 01",
    office
  );
  const stranger = await seedActor(
    "stranger",
    [OPERATOR],
    "Operator Contoh 02",
    otherOffice
  );
  const noRole = await seedActor("norole", [], "Pegawai Contoh 04", null);

  for (const [officeId, code] of [
    [dinas, "DNS"],
    [otherOffice, "DC2"]
  ] as const) {
    await admin()`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${tenantId}, ${officeId}, ${officeId},
              ${code === "DNS" ? "dinas" : "puskesmas"},
              ${code === "DNS" ? "dinas" : "puskesmas"}, ${code}, ${creator.userId})
    `;
  }

  const unit = await one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${office}, ${office}, 'puskesmas', 'puskesmas', 'DC', ${creator.userId})
    RETURNING id
  `);

  await seedPublishedPolicy(admin(), {
    tenantId,
    drafter: creator.userId,
    publisher: chief.userId,
    orgLevel: "puskesmas",
    effectiveFrom: "2026-01-01",
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
  await seedPublishedTemplate(admin(), {
    tenantId,
    drafter: creator.userId,
    publisher: chief.userId,
    effectiveFrom: "2026-01-01"
  });

  for (const [roleKey, holder] of [
    ["unit_head", head],
    ["final_approver", chief]
  ] as const) {
    await admin()`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, created_by)
      VALUES (${tenantId}, ${unit}::uuid, ${roleKey}, ${holder.userId}::uuid,
              'definitive', 'SK Contoh 01', '2026-01-01T00:00:00Z', ${creator.userId}::uuid)
    `;
  }

  const profile = await one(admin()`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', 'Pelaksana Contoh 01')
    RETURNING id
  `);
  const executor = await one(admin()`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on)
    VALUES (${tenantId}, ${profile}, '990000000000000031', '2026-01-01')
    RETURNING id
  `);

  await admin()`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${tenantId}, ${executor}, ${office}, 'permanent', 'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  return {
    creator,
    head,
    chief,
    operator,
    stranger,
    noRole,
    unit,
    executor
  };
}

async function auditRows(action: string, resourceId: string) {
  return (await admin()`
    SELECT severity, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = ${action} AND resource_id = ${resourceId}
  `) as { severity: string; attributes: Record<string, unknown> }[];
}

const DATED_ON = "2027-04-14";

const suiteBody = () => {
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

  /** A submitted order of the unit; returns its id. */
  async function submitted(title: string): Promise<string> {
    const created = await call<Order>(
      createOrder,
      "POST",
      "/api/v1/ssk/duty-orders",
      fx.creator.token,
      { body: { unitId: fx.unit, title } }
    );

    expect(created.status).toBe(201);

    const id = created.body.data!.id;
    const filled = await call<Order>(
      updateOrder,
      "PATCH",
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      {
        params: { dutyOrderId: id },
        body: {
          rowVersion: created.body.data!.rowVersion,
          taskText: "Melakukan supervisi dan pendampingan.",
          basisText: "Surat Contoh nomor CONTOH/001.",
          startsOn: "2027-04-12",
          endsOn: "2027-04-13",
          members: [{ employmentId: fx.executor, isLead: true }],
          destinations: [
            {
              placeText: "Puskesmas Contoh 1",
              arriveOn: "2027-04-12",
              leaveOn: "2027-04-13"
            }
          ]
        }
      }
    );

    expect(filled.status).toBe(200);

    const sent = await call(
      submitOrder,
      "POST",
      `/api/v1/ssk/duty-orders/${id}/submit`,
      fx.creator.token,
      {
        params: { dutyOrderId: id },
        body: { rowVersion: filled.body.data!.rowVersion }
      }
    );

    expect(sent.status).toBe(200);

    return id;
  }

  const decideAs = async (actor: Actor, orderId: string) => {
    const page = await call<{ items: Task[] }>(
      listTasks,
      "GET",
      "/api/v1/ssk/approval-tasks",
      actor.token
    );
    const task = page.body.data!.items.find(
      (item) => item.dutyOrder.id === orderId
    )!;
    const result = await call(
      decide,
      "POST",
      `/api/v1/ssk/approval-tasks/${task.id}/decisions`,
      actor.token,
      {
        params: { taskId: task.id },
        body: { decision: "approve", contentSha256: task.contentSha256 }
      }
    );

    expect(result.status).toBe(200);
  };

  /** An order approved by its whole flow; returns its id and row version. */
  async function approved(title: string): Promise<Order> {
    const id = await submitted(title);

    await decideAs(fx.head, id);
    await decideAs(fx.chief, id);

    const order = await call<Order>(
      getOrder,
      "GET",
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      { params: { dutyOrderId: id } }
    );

    expect(order.body.data!.status).toBe("approved");

    return order.body.data!;
  }

  const issue = (
    actor: Actor | null,
    order: { id: string },
    body: unknown,
    key?: string | null
  ) =>
    call<{ documents: Doc[] }>(
      issueDocs,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      actor?.token ?? null,
      { params: { dutyOrderId: order.id }, body, key }
    );
  const encoder = new TextEncoder();

  /**
   * A small file shaped like a PDF; `label` makes the bytes (and the SHA-256) differ.
   * Filled and then written into, not spread: the ceiling test pads with 10 MiB.
   */
  const pdfBytes = (label: string, padding = 0): Uint8Array => {
    const head = encoder.encode(
      `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${label}\n`
    );
    const tail = encoder.encode("trailer\n<< /Root 1 0 R >>\n%%EOF\n");
    const bytes = new Uint8Array(head.length + padding + tail.length).fill(
      0x20
    );

    bytes.set(head, 0);
    bytes.set(tail, head.length + padding);

    return bytes;
  };

  function callRaw(
    handler: Parameters<typeof invoke>[0],
    method: "GET" | "POST",
    path: string,
    token: string | null,
    options: {
      params?: Record<string, string>;
      body?: Uint8Array;
      contentType?: string | null;
      key?: string | null;
    } = {}
  ) {
    const headers: Record<string, string> = { "x-awcms-tenant-id": tenantId };

    if (token) {
      headers.authorization = `Bearer ${token}`;
    }

    if (options.contentType !== null && method === "POST") {
      headers["content-type"] = options.contentType ?? "application/pdf";
    }

    if (method === "POST" && options.key !== null) {
      keyCounter += 1;
      headers["idempotency-key"] = options.key ?? `sf-key-${keyCounter}`;
    }

    const url = new URL(`http://integration.test${path}`);
    const request = new Request(url.toString(), {
      method,
      headers,
      body:
        method === "POST" ? (options.body as BodyInit | undefined) : undefined
    });
    const context = {
      request,
      url,
      params: options.params ?? {},
      locals: { correlationId: "corr-ssk-signed-file" },
      cookies: createCookieJar(),
      clientAddress: "127.0.0.1"
    } as unknown as Parameters<typeof handler>[0];

    return handler(context);
  }

  type FileView = {
    id: string;
    fileSha256: string;
    byteSize: number;
    scanStatus: string;
    uploadedAt: string;
  };

  async function envelope<T>(response: Response) {
    return {
      status: response.status,
      body: JSON.parse(await response.text()) as Envelope<T>,
      response
    };
  }

  const upload = async (
    actor: Actor | null,
    documentId: string,
    bytes: Uint8Array | undefined,
    options: { contentType?: string | null; key?: string | null } = {}
  ) =>
    envelope<FileView>(
      await callRaw(
        uploadFile,
        "POST",
        `/api/v1/ssk/documents/${documentId}/signed-files`,
        actor?.token ?? null,
        { params: { documentId }, body: bytes, ...options }
      )
    );
  const download = (actor: Actor, documentId: string, fileId: string) =>
    callRaw(
      downloadFile,
      "GET",
      `/api/v1/ssk/documents/${documentId}/signed-files/${fileId}`,
      actor.token,
      { params: { documentId, fileId } }
    );

  let storeDir = "";

  /** One issued document (an ST) of a fresh approved order. */
  async function issuedDocument(title: string): Promise<Doc> {
    const order = await approved(title);
    const response = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });

    expect(response.status).toBe(201);

    return response.body.data!.documents[0]!;
  }

  const fileRows = async (documentId: string) =>
    (await admin()`
      SELECT id, storage_key, file_sha256, byte_size::int AS byte_size, scan_status,
             superseded_at, document_content_sha256
      FROM awcms_ssk_document_files
      WHERE tenant_id = ${tenantId} AND document_id = ${documentId}::uuid
      ORDER BY created_at, id
    `) as {
      id: string;
      storage_key: string;
      file_sha256: string;
      byte_size: number;
      scan_status: string;
      superseded_at: Date | null;
      document_content_sha256: string;
    }[];
  const storedObjects = (): string[] => {
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          walk(full);
        } else {
          found.push(full);
        }
      }
    };

    walk(storeDir);

    return found;
  };
  /**
   * The scan job of S1/21 against the real private store, with a fake scanner that says
   * clean. It runs on the superuser connection of the handler database (no acting user,
   * as the worker role has none); the worker role's own privileges are proved in
   * ssk-file-scan.integration.test.ts.
   */
  const scanWithFakeScanner = async () => {
    const resolution = resolveSskFileStore();

    if (!resolution.configured) {
      throw new Error("the private store is not configured");
    }

    return scanPendingFilesForTenant(admin(), tenantId, {
      store: resolution.store,
      scanner: {
        name: "fake",
        async scan() {
          return { verdict: "clean" };
        }
      }
    });
  };
  const markScan = (id: string, status: "clean" | "rejected") =>
    admin()`
      UPDATE awcms_ssk_document_files SET scan_status = ${status}, scanned_at = now()
      WHERE tenant_id = ${tenantId} AND id = ${id}::uuid
    `;

  /** The chief revokes a document, through the API and after a step-up. */
  async function revoke(documentId: string): Promise<void> {
    await admin()`
      UPDATE awcms_sessions
      SET assurance_level = 'aal2', stepped_up_at = now(), last_authenticated_at = now()
      WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(fx.chief.token)}
    `;

    const revoked = await call<Doc>(
      revokeDoc,
      "POST",
      `/api/v1/ssk/documents/${documentId}/revoke`,
      fx.chief.token,
      {
        params: { documentId },
        body: { reason: "Tanggal pelaksanaan salah tercetak." }
      }
    );

    expect(revoked.status).toBe(200);
  }

  beforeAll(() => {
    storeDir = mkdtempSync(path.join(tmpdir(), "ssk-files-"));
    process.env.SSK_FILE_STORE_DIR = storeDir;
  });

  afterAll(() => {
    delete process.env.SSK_FILE_STORE_DIR;
    rmSync(storeDir, { recursive: true, force: true });
  });

  test("default-deny: no token is 401, no permission is 403, and reading does not allow uploading", async () => {
    if (!handlerReady) return;
    const id = "00000000-0000-4000-8000-000000000401";
    const bytes = pdfBytes("deny");

    expect((await upload(null, id, bytes)).status).toBe(401);
    expect((await upload(fx.noRole, id, bytes)).status).toBe(403);
    // A person who can only read cannot upload.
    expect((await upload(fx.creator, id, bytes)).status).toBe(403);
    expect((await download(fx.noRole, id, id)).status).toBe(403);
    expect(storedObjects()).toEqual([]);
  });

  test("TST-027-1: the upload waits for the scan; it downloads only once clean, with its fingerprint", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah pindaian");
    const bytes = pdfBytes("tst-027-1", 2048);
    const fingerprint = await sha256Hex(bytes);
    const uploaded = await upload(fx.operator, document.id, bytes);

    expect(uploaded.status).toBe(201);

    const file = uploaded.body.data!;

    expect(Object.keys(file).sort()).toEqual(
      Object.keys(CONTRACT.components.schemas.SignedFile!.properties).sort()
    );
    expect(file).toMatchObject({
      fileSha256: fingerprint,
      byteSize: bytes.length,
      scanStatus: "pending"
    });

    // The row binds the file to the exact issued content, and the bytes are in the store
    // under a random key that names nobody.
    const [row] = await fileRows(document.id);

    expect(row!.document_content_sha256).toBe(document.contentSha256);
    expect(row!.storage_key).toMatch(
      /^ssk-files\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/
    );
    expect(row!.storage_key).not.toContain(document.number);
    expect(storedObjects()).toHaveLength(1);

    // Not downloadable before the scan (THR-011), and the refusal is audited.
    const early = await download(fx.operator, document.id, file.id);

    expect(early.status).toBe(409);
    expect((await envelope(early)).body.error!.code).toBe("FILE_NOT_READY");
    expect(
      await auditRows("ssk.signed_file.download_refused", file.id)
    ).toHaveLength(1);

    // The document view shows the pending file.
    const pending = await call<Doc>(
      getDocument,
      "GET",
      `/api/v1/ssk/documents/${document.id}`,
      fx.operator.token,
      { params: { documentId: document.id } }
    );

    expect(pending.body.data!.signedFile).toEqual(file);

    // The scan job (S1/21) finds it, the scanner says clean (a fake: no product is
    // chosen, OD-26): the document becomes signed and the file is served, byte for byte.
    const scanned = await scanWithFakeScanner();

    expect(scanned).toMatchObject({ examined: 1, clean: 1, signed: 1 });

    const served = await download(fx.creator, document.id, file.id);

    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("application/pdf");
    expect(served.headers.get("content-disposition")).toStartWith("attachment");
    expect(served.headers.get("cache-control")).toContain("no-store");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(
      Buffer.from(await served.arrayBuffer()).equals(Buffer.from(bytes))
    ).toBe(true);

    const view = await call<Doc>(
      getDocument,
      "GET",
      `/api/v1/ssk/documents/${document.id}`,
      fx.operator.token,
      { params: { documentId: document.id } }
    );

    expect(view.body.data!.status).toBe("signed");
    expect(view.body.data!.signedFile).toMatchObject({
      id: file.id,
      fileSha256: fingerprint,
      scanStatus: "clean"
    });

    // Both events are audited with codes only: no hash, name or number.
    const uploads = await auditRows("ssk.signed_file.uploaded", file.id);
    const downloads = await auditRows("ssk.signed_file.downloaded", file.id);

    expect(uploads).toHaveLength(1);
    expect(downloads).toHaveLength(1);
    expect(JSON.stringify([uploads, downloads])).not.toContain(fingerprint);
    expect(JSON.stringify([uploads, downloads])).not.toContain(document.number);
  });

  test("TST-027-2: a text file named like a PDF, a wrong type or an empty body is refused and nothing is stored", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah salah jenis");
    const before = storedObjects().length;
    const fake = await upload(
      fx.operator,
      document.id,
      encoder.encode("Ini hanya teks biasa, bukan PDF. scan.pdf")
    );

    expect(fake.status).toBe(415);
    expect(fake.body.error!.code).toBe("UNSUPPORTED_FILE");

    // A PDF-looking head with no end marker is not accepted either.
    const cut = await upload(
      fx.operator,
      document.id,
      encoder.encode("%PDF-1.7\n1 0 obj\n<< >>\nendobj\n")
    );

    expect(cut.status).toBe(415);

    const wrongType = await upload(
      fx.operator,
      document.id,
      pdfBytes("typed"),
      {
        contentType: "image/png"
      }
    );

    expect(wrongType.status).toBe(415);
    expect(wrongType.body.error!.code).toBe("UNSUPPORTED_FILE");

    const noType = await upload(fx.operator, document.id, pdfBytes("typed"), {
      contentType: null
    });

    expect(noType.status).toBe(415);

    const empty = await upload(fx.operator, document.id, new Uint8Array(0));

    expect(empty.status).toBe(400);
    expect(await fileRows(document.id)).toEqual([]);
    expect(storedObjects()).toHaveLength(before);
  });

  test("a body over 10 MiB is 413 and is not stored; exactly 10 MiB is taken", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah besar");
    const ceiling = 10 * 1024 * 1024;
    const base = pdfBytes("big").length;
    const tooBig = await upload(
      fx.operator,
      document.id,
      pdfBytes("big", ceiling)
    );

    expect(tooBig.status).toBe(413);
    expect(tooBig.body.error!.code).toBe("PAYLOAD_TOO_LARGE");
    expect(await fileRows(document.id)).toEqual([]);

    const exact = await upload(
      fx.operator,
      document.id,
      pdfBytes("big", ceiling - base)
    );

    expect(exact.status).toBe(201);
    expect(exact.body.data!.byteSize).toBe(ceiling);
  });

  test("THR-002: the same key and bytes replay the first result; the same bytes under a new key are refused; the same key with other bytes is a conflict", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah ulang");
    const bytes = pdfBytes("replay");
    const first = await upload(fx.operator, document.id, bytes, {
      key: "sf-replay-1"
    });
    const again = await upload(fx.operator, document.id, bytes, {
      key: "sf-replay-1"
    });

    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.data).toEqual(first.body.data);
    expect(await fileRows(document.id)).toHaveLength(1);
    expect(
      await auditRows("ssk.signed_file.uploaded", first.body.data!.id)
    ).toHaveLength(1);

    const sameBytes = await upload(fx.operator, document.id, bytes, {
      key: "sf-replay-2"
    });

    expect(sameBytes.status).toBe(409);
    expect(sameBytes.body.error!.code).toBe("STATE_CONFLICT");
    expect(await fileRows(document.id)).toHaveLength(1);

    const otherBytes = await upload(
      fx.operator,
      document.id,
      pdfBytes("other"),
      {
        key: "sf-replay-1"
      }
    );

    expect(otherBytes.status).toBe(409);
    expect(otherBytes.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(await fileRows(document.id)).toHaveLength(1);
    // The refused copies left no object behind.
    expect(
      storedObjects().filter((file) => file.endsWith(first.body.data!.id))
        .length
    ).toBe(0);
    expect(
      (await fileRows(document.id))
        .map((row) => row.storage_key)
        .every((key) =>
          storedObjects().some((file) => file.endsWith(key.split("/").pop()!))
        )
    ).toBe(true);
  });

  test("a second upload retires the first one that never became clean; a clean one stays live", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah pengganti");
    const one = await upload(fx.operator, document.id, pdfBytes("v1"));
    const two = await upload(fx.operator, document.id, pdfBytes("v2"));

    expect(one.status).toBe(201);
    expect(two.status).toBe(201);

    let rows = await fileRows(document.id);

    expect(rows.map((row) => row.superseded_at !== null)).toEqual([
      true,
      false
    ]);

    await markScan(two.body.data!.id, "clean");

    const three = await upload(fx.operator, document.id, pdfBytes("v3"));

    expect(three.status).toBe(201);
    rows = await fileRows(document.id);
    // The clean file stays live until its replacement is clean.
    expect(rows.map((row) => row.superseded_at !== null)).toEqual([
      true,
      false,
      false
    ]);

    const view = await call<Doc>(
      getDocument,
      "GET",
      `/api/v1/ssk/documents/${document.id}`,
      fx.operator.token,
      { params: { documentId: document.id } }
    );

    expect((view.body.data!.signedFile as FileView).id).toBe(two.body.data!.id);
  });

  test("a rejected file is never served, and a swapped object is never served", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah ditolak");
    const bad = await upload(fx.operator, document.id, pdfBytes("rejected"));

    await markScan(bad.body.data!.id, "rejected");

    const refused = await download(fx.operator, document.id, bad.body.data!.id);

    expect(refused.status).toBe(404);

    const good = await upload(fx.operator, document.id, pdfBytes("tamper"));

    await markScan(good.body.data!.id, "clean");

    const [, goodRow] = await fileRows(document.id);
    const objectPath = path.join(storeDir, goodRow!.storage_key);

    expect(readFile(objectPath).length).toBe(good.body.data!.byteSize);
    writeFileSync(objectPath, Buffer.from(pdfBytes("swapped-content")));

    const swapped = await download(
      fx.operator,
      document.id,
      good.body.data!.id
    );

    expect(swapped.status).toBe(503);
    expect((await envelope(swapped)).body.error!.code).toBe(
      "STORAGE_UNAVAILABLE"
    );
  });

  test("a document outside the scope or another document's file id is 404", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah luar lingkup");
    const other = await issuedDocument("Unggah dokumen lain");
    const mine = await upload(fx.operator, document.id, pdfBytes("scope"));

    await markScan(mine.body.data!.id, "clean");

    expect(
      (await upload(fx.stranger, document.id, pdfBytes("scope2"))).status
    ).toBe(404);
    expect(
      (await download(fx.stranger, document.id, mine.body.data!.id)).status
    ).toBe(404);
    expect(
      (await download(fx.operator, other.id, mine.body.data!.id)).status
    ).toBe(404);
    expect(
      (
        await download(
          fx.operator,
          document.id,
          "00000000-0000-4000-8000-0000000004ff"
        )
      ).status
    ).toBe(404);
    expect(await fileRows(document.id)).toHaveLength(1);
    expect(
      (await upload(fx.operator, "not-a-uuid", pdfBytes("bad-id"))).status
    ).toBe(400);
  });

  test("a revoked document takes no file", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah dicabut");

    await revoke(document.id);

    const before = storedObjects().length;
    const refused = await upload(fx.operator, document.id, pdfBytes("revoked"));

    expect(refused.status).toBe(409);
    expect(refused.body.error!.code).toBe("STATE_CONFLICT");
    expect(await fileRows(document.id)).toEqual([]);
    expect(storedObjects()).toHaveLength(before);
  });

  test("fail closed: with no private store configured the upload and the download are 503 and nothing is kept", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah tanpa penyimpanan");
    const kept = await upload(fx.operator, document.id, pdfBytes("kept"));

    await markScan(kept.body.data!.id, "clean");
    delete process.env.SSK_FILE_STORE_DIR;

    try {
      const before = storedObjects().length;
      const refused = await upload(
        fx.operator,
        document.id,
        pdfBytes("no-store")
      );

      expect(refused.status).toBe(503);
      expect(refused.body.error!.code).toBe("STORAGE_UNAVAILABLE");
      expect(await fileRows(document.id)).toHaveLength(1);
      expect(storedObjects()).toHaveLength(before);
      expect(
        (await download(fx.operator, document.id, kept.body.data!.id)).status
      ).toBe(503);

      // A relative directory is not a configuration either.
      process.env.SSK_FILE_STORE_DIR = "relative/dir";
      expect(
        (await upload(fx.operator, document.id, pdfBytes("rel"))).status
      ).toBe(503);
    } finally {
      process.env.SSK_FILE_STORE_DIR = storeDir;
    }
  });

  test("a write ceiling answers 429 with Retry-After", async () => {
    if (!handlerReady) return;
    const document = await issuedDocument("Unggah batas");

    resetRateLimitForTests();

    let limited: Response | null = null;

    for (let index = 0; index < 70 && !limited; index += 1) {
      const response = await callRaw(
        uploadFile,
        "POST",
        `/api/v1/ssk/documents/${document.id}/signed-files`,
        fx.operator.token,
        {
          params: { documentId: document.id },
          body: pdfBytes(`limit-${index}`)
        }
      );

      if (response.status === 429) {
        limited = response;
      }
    }

    expect(limited).not.toBeNull();
    expect(limited!.headers.get("retry-after")).toMatch(/^\d+$/);
    resetRateLimitForTests();
  });

  describe("with object storage, called between two transactions (ADR-SSK-0015)", () => {
    let during: S3Intercept = () => undefined;
    let s3: ReturnType<typeof startFakeS3>;

    beforeAll(() => {
      s3 = startFakeS3((request) => during(request));
      delete process.env.SSK_FILE_STORE_DIR;
      Object.assign(process.env, s3.env);
    });

    afterEach(() => {
      during = () => undefined;
      resetProviderCircuitBreakersForTests();
    });

    afterAll(async () => {
      for (const name of Object.keys(s3.env)) {
        delete process.env[name];
      }

      process.env.SSK_FILE_STORE_DIR = storeDir;
      await s3.stop();
    });

    test("no transaction is open while a file is written, scanned or read", async () => {
      if (!handlerReady) return;
      const document = await issuedDocument("Unggah ke penyimpanan objek");
      const bytes = pdfBytes("object-storage", 2048);
      const calls = new Set<string>();

      during = async (request) => {
        const [row] = (await admin()`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND state LIKE 'idle in transaction%'
        `) as { n: number }[];

        calls.add(`${request.method} with ${row!.n} open`);
      };

      const uploaded = await upload(fx.operator, document.id, bytes);

      expect(uploaded.status).toBe(201);
      expect(await scanWithFakeScanner()).toMatchObject({ clean: 1 });

      const served = await download(
        fx.operator,
        document.id,
        uploaded.body.data!.id
      );

      expect(served.status).toBe(200);
      expect(
        Buffer.from(await served.arrayBuffer()).equals(Buffer.from(bytes))
      ).toBe(true);
      expect(calls).toEqual(new Set(["PUT with 0 open", "GET with 0 open"]));
    });

    test("a document revoked while its file is written takes no file, and the object is removed", async () => {
      if (!handlerReady) return;
      const document = await issuedDocument("Dicabut saat mengunggah");
      const before = [...s3.objects.keys()];

      during = async (request) => {
        if (request.method === "PUT") await revoke(document.id);
      };

      const refused = await upload(
        fx.operator,
        document.id,
        pdfBytes("revoked-meanwhile")
      );

      expect(refused.status).toBe(409);
      expect(refused.body.error!.code).toBe("STATE_CONFLICT");
      expect(await fileRows(document.id)).toEqual([]);
      expect(s3.requests.at(-1)!.method).toBe("DELETE");
      expect([...s3.objects.keys()]).toEqual(before);
    });

    test("two requests with one key at the same moment leave one row, one object and one audit row", async () => {
      if (!handlerReady) return;
      const document = await issuedDocument("Unggah serentak");
      const before = [...s3.objects.keys()];
      const bothWriting = Promise.withResolvers<void>();
      let writing = 0;

      during = async (request) => {
        if (request.method !== "PUT") return;

        writing += 1;

        if (writing === 2) bothWriting.resolve();

        await bothWriting.promise;
      };

      const bytes = pdfBytes("same-moment");
      const answers = await Promise.all(
        [1, 2].map(() =>
          upload(fx.operator, document.id, bytes, { key: "sf-same-moment" })
        )
      );
      const [row, ...others] = await fileRows(document.id);

      expect(others).toEqual([]);
      expect([...s3.objects.keys()]).toEqual([...before, row!.storage_key]);
      expect(await auditRows("ssk.signed_file.uploaded", row!.id)).toHaveLength(
        1
      );

      // The one that comes second gets the first result, or hears that the file is there.
      const taken = answers.filter(({ status }) => status === 201);

      expect(taken.length).toBeGreaterThan(0);

      for (const { body } of taken) {
        expect(body.data!.id).toBe(row!.id);
      }

      for (const { status, body } of answers) {
        if (status !== 201) expect(body.error!.code).toBe("STATE_CONFLICT");
      }
    });

    test("a store that fails is 503 with its reason in the audit, without waiting for it again; the same request works once it is back", async () => {
      if (!handlerReady) return;
      const document = await issuedDocument("Penyimpanan gagal");
      const bytes = pdfBytes("store-down");
      const send = () =>
        upload(fx.operator, document.id, bytes, { key: "sf-store-down" });

      const removal = Promise.withResolvers<void>();

      during = (request) => {
        if (request.method === "PUT") return s3Error(500, "InternalError");

        removal.resolve();

        return new Promise<Response>(() => undefined);
      };

      const refused = await send();

      expect(refused.status).toBe(503);
      expect(refused.body.error!.code).toBe("STORAGE_UNAVAILABLE");
      expect(await fileRows(document.id)).toEqual([]);
      expect(
        (await auditRows("ssk.signed_file.upload_refused", document.id)).map(
          (row) => row.attributes.reason
        )
      ).toEqual(["store_unavailable"]);
      // A write that failed may still have arrived. This removal is never answered.
      await removal.promise;
      expect(s3.requests.at(-1)!.method).toBe("DELETE");

      during = () => undefined;

      const sent = await send();

      expect(sent.status).toBe(201);
      await markScan(sent.body.data!.id, "clean");

      during = () => s3Error(503, "SlowDown");

      const unread = await download(
        fx.operator,
        document.id,
        sent.body.data!.id
      );

      expect(unread.status).toBe(503);
      expect(
        (
          await auditRows(
            "ssk.signed_file.download_refused",
            sent.body.data!.id
          )
        ).map((row) => row.attributes.reason)
      ).toEqual(["store_unavailable"]);
    });
  });
};

const suite = integrationEnabled ? describe : describe.skip;

suite("ssk signed file HTTP surface (issue S1/20)", suiteBody);
