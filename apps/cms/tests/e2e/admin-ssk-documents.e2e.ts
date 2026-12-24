/**
 * Stage 11.3 evidence of issue S1/22: the document screens (`/admin/ssk-duty-orders/[id]/documents`,
 * UI-08, `/admin/ssk-documents`, UI-08 and the number book, `/admin/ssk-documents/[id]`,
 * UI-09) against the REAL server and database, for REQ-023 to REQ-028, REQ-049 and
 * REQ-027 (TST-023-1, TST-023-2, TST-024-1, TST-024-2, TST-025-1, TST-026-1, TST-026-2,
 * TST-027-1 to TST-027-5, TST-028-1, TST-028-2, TST-049-1), for REQ-013 why an order was
 * revoked, on its own screen (UI-06: TST-013-3), for REQ-078 the whole way from the
 * units screen to the printed letter (TST-078-1), and for REQ-082 the home screen of
 * the letter office (`/admin/ssk-home`, UI-01: TST-082-4).
 *
 * Every scenario drives the pages the way a letter office and a final approver do and
 * then reads the database to prove what the screen claims: which numbers exist and
 * which are void, which template version a letter keeps, which file waits for the scan
 * and which does not exist at all. The mock suite (`tests/ssk-mock/`) proves the
 * screens' side of the contract; this proves the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID`, `DATABASE_URL` and
 * `SSK_FILE_STORE_DIR` (the same absolute directory the app was started with, because
 * the upload is stored by the app and the scan reads it from here), with the app
 * running against that database and the migrations applied. The unit of the world
 * that this file uses is the health laboratory (organization level `uptd`), the same
 * as `admin-ssk-decisions.e2e.ts`; both seed the identical two-step flow, and a
 * flow is a new version each time, so the order of the two files does not matter.
 *
 * ## The scan
 *
 * No scanner product is chosen (OD-26), so the app can never mark a file clean here:
 * the unconfigured adapter fails closed, and the first thing proved is that a file
 * waits. Then the REAL scan code (`scanPendingFilesForTenant`) is run in this process
 * against the same private directory and database with a fake scanner that says
 * clean, as the background job will once a product is chosen. The fake is in this
 * test file only.
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so the
 *   row level security policies and the guard triggers' actor-bound branches are not
 *   exercised: they are proved as the runtime role by
 *   `tests/integration/ssk-issuance-db.integration.test.ts`,
 *   `ssk-document-api.integration.test.ts`, `ssk-signed-file-db.integration.test.ts`
 *   and `ssk-file-scan.integration.test.ts` (TST-025-2 and the attacks that must
 *   fail).
 * - Who signs a travel order (TST-050-1, TST-050-2) is proved by
 *   `ssk-issuance-db.integration.test.ts` and the mock suite, and the cost step of the
 *   form by `admin-ssk-duty-orders.e2e.ts`. The costs of the one costed order here
 *   (TST-026-1) are written through the API.
 * - The print form is the API's page, opened in its own tab; here it is fetched with
 *   the reader's session and its text is read (TST-049-1, TST-028-1).
 *
 * Each scenario seeds what it needs with titles that carry the run id, so the file
 * can run twice against one database. The scenarios share one world, so the file
 * runs serially.
 */
import { test, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";

import { seedBudgetCodes } from "../integration/ssk-budget-code-fixtures";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "../integration/ssk-version-fixtures";
import { pngImage } from "../support/ssk-logo-image";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import type { SskFileScanner } from "../../src/modules/ssk/application/file-scanner";
import { resolveSskFileStore } from "../../src/modules/ssk/infrastructure/file-store-resolver";
import { unconfiguredFileScanner } from "../../src/modules/ssk/infrastructure/file-scanner-resolver";
import {
  seedSskWorld,
  stepUp,
  type SskActor,
  type SskWorld
} from "./support/e2e-ssk-fixture";

const tenantId = process.env.E2E_TENANT_ID;
const databaseUrl = process.env.DATABASE_URL;
const storeDir = process.env.SSK_FILE_STORE_DIR;
const seeded = Boolean(tenantId && databaseUrl && storeDir);
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:4321";

// This spec authenticates as somebody other than the owner, so it must NOT
// inherit the shared owner session the `write` project supplies.
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

/** What a pegawai holds in `docs/ssk/spec/access.yaml` for the duty order screens. */
const EMPLOYEE_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.budget_codes.read",
  "ssk.duty_submissions.create",
  "ssk.documents.read"
] as const;
const OFFICIAL_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_decisions.approve",
  "ssk.documents.read",
  "ssk.documents.revoke"
] as const;
/** The letter office: reads, issues and takes the signed scan. It decides nothing. */
const OPERATOR_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.documents.read",
  "ssk.documents.publish",
  "ssk.documents.update",
  "ssk.document_templates.read",
  "ssk.office_holders.read"
] as const;
const READER_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.documents.read"
] as const;

/** The blocks of every ST template this file publishes: the standard structure. */
const TEMPLATE_BLOCKS = [
  { kind: "letterhead" },
  { kind: "duty_form" },
  { kind: "initials" },
  { kind: "signature" }
] as const;
/** The same for the travel orders. */
const SPD_TEMPLATE_BLOCKS = [
  { kind: "letterhead" },
  { kind: "travel_form" },
  { kind: "initials" },
  { kind: "signature" },
  { kind: "itinerary" }
] as const;

const REASON = "Tanggal pelaksanaan salah tercetak pada surat.";
const DATED_ON = "2027-05-10";

let world: SskWorld;
let creator: SskActor;
let head: SskActor;
let finalApprover: SskActor;
let operator: SskActor;
let operatorTwo: SskActor;
let reader: SskActor;
let executorEmployment: string;
/** The entry of the shared list that the cost lines of this file name. */
let fundingSource: string;

/** The scanner of this file: says clean, as a product will; counts what it was asked. */
function fakeCleanScanner(): SskFileScanner & { calls: number } {
  const scanner = {
    name: "e2e-fake",
    calls: 0,
    async scan() {
      scanner.calls += 1;

      return { verdict: "clean" as const };
    }
  };

  return scanner;
}

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);

  const lab = world.offices.lab;

  creator = await world.addActor({
    label: "doc-creator",
    displayName: `Pegawai Contoh Surat ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: lab
  });
  head = await world.addActor({
    label: "doc-head",
    displayName: `Pejabat Contoh Kepala ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });
  finalApprover = await world.addActor({
    label: "doc-final",
    displayName: `Pejabat Contoh Akhir ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });
  operator = await world.addActor({
    label: "doc-operator",
    displayName: `Operator Contoh Surat ${world.run}`,
    roles: [{ roleCode: "ssk_operator_surat", keys: OPERATOR_KEYS }],
    officeId: lab
  });
  operatorTwo = await world.addActor({
    label: "doc-operator2",
    displayName: `Operator Contoh Kedua ${world.run}`,
    roles: [{ roleCode: "ssk_operator_surat", keys: OPERATOR_KEYS }],
    officeId: lab
  });
  reader = await world.addActor({
    label: "doc-reader",
    displayName: `Pegawai Contoh Pembaca ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: READER_KEYS }],
    officeId: lab
  });

  executorEmployment = await addExecutor("Pelaksana Contoh Surat");
  fundingSource = `Sumber Contoh Surat ${world.run}`;
  await seedBudgetCodes(world.sql, {
    tenantId: world.tenantId,
    createdBy: world.admin.tenantUserId,
    fundingSources: [fundingSource]
  });

  await world.sql`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES
      (${world.tenantId}, ${world.units.lab}, 'unit_head', ${head.tenantUserId},
       'definitive', 'SK Contoh 11', '2026-01-01T00:00:00Z', NULL,
       ${world.admin.tenantUserId}),
      (${world.tenantId}, ${world.units.lab}, 'final_approver',
       ${finalApprover.tenantUserId}, 'definitive', 'SK Contoh 12',
       '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId}),
      (${world.tenantId}, ${world.units.lab}, 'commitment_officer',
       ${head.tenantUserId}, 'definitive', 'SK Contoh 13',
       '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId})
  `;

  await seedPublishedPolicy(world.sql, {
    tenantId: world.tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    orgLevel: "uptd",
    effectiveFrom: await nextEffectiveFrom(
      "awcms_ssk_approval_policies",
      "org_level",
      "uptd"
    ),
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
  await seedPublishedTemplate(world.sql, {
    tenantId: world.tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    documentType: "st",
    blocks: TEMPLATE_BLOCKS,
    effectiveFrom: await nextEffectiveFrom(
      "awcms_ssk_document_templates",
      "document_type",
      "st"
    )
  });
  await seedPublishedTemplate(world.sql, {
    tenantId: world.tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    documentType: "spd",
    blocks: SPD_TEMPLATE_BLOCKS,
    effectiveFrom: await nextEffectiveFrom(
      "awcms_ssk_document_templates",
      "document_type",
      "spd"
    )
  });

  // Revoking is a step-up operation: a real second factor cannot be enrolled from a
  // test, so the sessions of the two who revoke are stamped as freshly stepped up.
  await stepUp({ sql: world.sql, tenantId: world.tenantId }, finalApprover);
  // The unit head holds the revoke key too, but not the final office (TST-028-2).
  await stepUp({ sql: world.sql, tenantId: world.tenantId }, head);
});

test.afterAll(async () => {
  await world?.sql.end();
});

/** A person with an employment at the laboratory; answers the id of the employment. */
async function addExecutor(name: string): Promise<string> {
  const profile = (await world.sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${world.tenantId}, 'person', ${`${name} ${world.run}`})
    RETURNING id
  `) as { id: string }[];
  const employmentNo = `99${Date.now().toString().slice(-10)}${Math.floor(
    Math.random() * 1_000_000
  )
    .toString()
    .padStart(6, "0")}`;
  const employment = (await world.sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on)
    VALUES (${world.tenantId}, ${profile[0]!.id}, ${employmentNo}, '2026-01-01')
    RETURNING id
  `) as { id: string }[];

  await world.sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${world.tenantId}, ${employment[0]!.id}, ${world.offices.lab}, 'permanent',
            'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  return employment[0]!.id;
}

/**
 * The first day a new version of a flow or a template may take effect: the day after
 * the latest one already there, because a version cannot take effect before the one it
 * follows. A second run against the same database must not collide with the first.
 */
async function nextEffectiveFrom(
  table: "awcms_ssk_approval_policies" | "awcms_ssk_document_templates",
  column: "org_level" | "document_type",
  value: string
): Promise<string> {
  const rows = (await world.sql`
    SELECT to_char(
             greatest(coalesce(max(effective_from) + 1, DATE '2026-01-01'), DATE '2026-01-01'),
             'YYYY-MM-DD') AS day
    FROM ${world.sql(table)}
    WHERE tenant_id = ${world.tenantId} AND ${world.sql(column)} = ${value}
  `) as { day: string }[];

  return rows[0]!.day;
}

async function signIn(page: Page, actor: SskActor) {
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url: baseUrl, httpOnly: true },
    {
      name: "awcms_tenant_id",
      value: world.tenantId,
      url: baseUrl,
      httpOnly: true
    }
  ]);
}

// ---- the API, as a person with a token ------------------------------------------

let keyCounter = 0;

async function api<T = unknown>(
  actor: SskActor,
  method: "GET" | "POST" | "PATCH" | "PUT",
  path: string,
  body?: unknown,
  extra: { raw?: Uint8Array; contentType?: string } = {}
): Promise<{ status: number; body: { data?: T; error?: { code: string } } }> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${actor.token}`,
    "x-awcms-tenant-id": world.tenantId
  };

  if (method !== "GET") {
    keyCounter += 1;
    headers["idempotency-key"] = `e2e-doc-${world.run}-${keyCounter}`;
  }

  if (extra.raw) {
    headers["content-type"] = extra.contentType ?? "application/pdf";
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: extra.raw
      ? new Blob([extra.raw as BlobPart])
      : body === undefined
        ? undefined
        : JSON.stringify(body)
  });
  const text = await response.text();

  return {
    status: response.status,
    body: text.startsWith("{") ? JSON.parse(text) : {}
  };
}

type Order = {
  id: string;
  rowVersion: number;
  trackingCode: string;
  members: { id: string }[];
};
/** Default: the one executor of this file and no cost. */
type OrderOptions = { executors?: readonly string[]; withCost?: boolean };

let sequence = 0;

/** An order written and submitted; the officials have not decided on it yet. */
async function submittedOrder(
  label: string,
  { executors = [executorEmployment], withCost = false }: OrderOptions = {}
): Promise<{ id: string; rowVersion: number; title: string }> {
  sequence += 1;

  const title = `${label} ${world.run} ${sequence}`;
  const created = await api<Order>(creator, "POST", "/api/v1/ssk/duty-orders", {
    unitId: world.units.lab,
    title
  });

  expect(created.status).toBe(201);

  const id = created.body.data!.id;
  const day = String(10 + sequence).padStart(2, "0");
  const filled = await api<Order>(
    creator,
    "PATCH",
    `/api/v1/ssk/duty-orders/${id}`,
    {
      rowVersion: created.body.data!.rowVersion,
      taskText: "Melakukan pengambilan dan pemeriksaan contoh uji.",
      basisText: "Surat permintaan CONTOH/031.",
      startsOn: `2027-06-${day}`,
      endsOn: `2027-06-${day}`,
      members: executors.map((employmentId, index) => ({
        employmentId,
        isLead: index === 0
      })),
      destinations: [
        {
          placeText: "Laboratorium Contoh Kabupaten",
          arriveOn: `2027-06-${day}`,
          leaveOn: `2027-06-${day}`
        }
      ]
    }
  );

  expect(filled.status).toBe(200);

  let { rowVersion } = filled.body.data!;

  if (withCost) {
    const costed = await api<{ rowVersion: number }>(
      creator,
      "PUT",
      `/api/v1/ssk/duty-orders/${id}/costs`,
      {
        rowVersion,
        departFrom: "Laboratorium Contoh",
        transportMode: "Kendaraan dinas",
        lines: filled.body.data!.members.map((member) => ({
          memberId: member.id,
          component: "daily_allowance",
          fundingSource,
          accountCode: null,
          quantity: "1.00",
          unitLabel: "hari",
          unitPrice: "150000.00"
        }))
      }
    );

    expect(costed.status).toBe(200);
    rowVersion = costed.body.data!.rowVersion;
  }

  const sent = await api(
    creator,
    "POST",
    `/api/v1/ssk/duty-orders/${id}/submit`,
    { rowVersion }
  );

  expect(sent.status).toBe(200);

  return { id, rowVersion, title };
}

type Task = { id: string; contentSha256: string; dutyOrder: { id: string } };

async function decide(actor: SskActor, orderId: string) {
  const tasks = await api<{ items: Task[] }>(
    actor,
    "GET",
    "/api/v1/ssk/approval-tasks"
  );
  const task = tasks.body.data!.items.find(
    (item) => item.dutyOrder.id === orderId
  );

  expect(task).toBeTruthy();

  const result = await api(
    actor,
    "POST",
    `/api/v1/ssk/approval-tasks/${task!.id}/decisions`,
    { decision: "approve", contentSha256: task!.contentSha256 }
  );

  expect(result.status).toBe(200);
}

/** The version the order has now: submitting and each decision move it on. */
async function currentVersion(orderId: string): Promise<number> {
  const rows = (await world.sql`
    SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders
    WHERE tenant_id = ${world.tenantId} AND id = ${orderId}
  `) as { row_version: number }[];

  return rows[0]!.row_version;
}

/** An order approved by its whole flow. */
async function approvedOrder(label: string, options?: OrderOptions) {
  const order = await submittedOrder(label, options);

  await decide(head, order.id);
  await decide(finalApprover, order.id);

  return { ...order, rowVersion: await currentVersion(order.id) };
}

// ---- the database ----------------------------------------------------------------

type DocumentRow = {
  id: string;
  document_type: string;
  status: string;
  number: string;
  template_version: number;
};

async function documentsOf(orderId: string): Promise<DocumentRow[]> {
  const rows = (await world.sql`
    SELECT d.id, d.document_type, d.status, n.formatted AS number,
           t.version::int AS template_version
    FROM awcms_ssk_documents d
    JOIN awcms_ssk_document_numbers n
      ON n.tenant_id = d.tenant_id AND n.id = d.number_id
    JOIN awcms_ssk_document_templates t
      ON t.tenant_id = d.tenant_id AND t.id = d.template_id
    WHERE d.tenant_id = ${world.tenantId} AND d.duty_order_id = ${orderId}
    ORDER BY d.created_at, d.id
  `) as DocumentRow[];

  return rows.map((row) => ({ ...row }));
}

async function numberRow(formatted: string) {
  const rows = (await world.sql`
    SELECT status, value::int AS value, void_reason
    FROM awcms_ssk_document_numbers
    WHERE tenant_id = ${world.tenantId} AND formatted = ${formatted}
  `) as { status: string; value: number; void_reason: string | null }[];

  return rows[0] ? { ...rows[0] } : null;
}

async function filesOf(documentId: string) {
  const rows = (await world.sql`
    SELECT id, scan_status, scan_reason, file_sha256, byte_size::int AS size, storage_key
    FROM awcms_ssk_document_files
    WHERE tenant_id = ${world.tenantId} AND document_id = ${documentId}
    ORDER BY created_at, id
  `) as {
    id: string;
    scan_status: string;
    scan_reason: string | null;
    file_sha256: string;
    size: number;
    storage_key: string;
  }[];

  return rows.map((row) => ({ ...row }));
}

async function statusOfDocument(documentId: string): Promise<string> {
  const rows = (await world.sql`
    SELECT status FROM awcms_ssk_documents
    WHERE tenant_id = ${world.tenantId} AND id = ${documentId}
  `) as { status: string }[];

  return rows[0]!.status;
}

async function countNumbers(): Promise<number> {
  const rows = (await world.sql`
    SELECT count(*)::int AS n FROM awcms_ssk_document_numbers
    WHERE tenant_id = ${world.tenantId}
  `) as { n: number }[];

  return rows[0]!.n;
}

const documentsUrl = (orderId: string) =>
  `/admin/ssk-duty-orders/${orderId}/documents`;

/** A 2 MiB PDF whose bytes differ per label. */
function pdfOf(label: string, size = 2 * 1024 * 1024): Buffer {
  const head = Buffer.from(`%PDF-1.7\n% ${label} ${world.run}\n`);
  const tail = Buffer.from("\ntrailer\n%%EOF\n");

  return Buffer.concat([
    head,
    Buffer.alloc(size - head.length - tail.length, 0x20),
    tail
  ]);
}

const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** The scan job, in this process, over the private store and the database of the app. */
async function scan(scanner: SskFileScanner) {
  const store = resolveSskFileStore({ SSK_FILE_STORE_DIR: storeDir! });

  if (!store.configured) throw new Error("the private store is not configured");

  return scanPendingFilesForTenant(world.sql, world.tenantId, {
    store: store.store,
    scanner
  });
}

// ---- the scenarios --------------------------------------------------------------

test.describe("admin ssk documents against the real server (issue S1/22)", () => {
  test.skip(
    !seeded,
    "needs E2E_TENANT_ID, DATABASE_URL and SSK_FILE_STORE_DIR"
  );
  test.setTimeout(120_000);

  let first: { id: string; rowVersion: number; title: string };
  let firstDocument: DocumentRow;

  test("REQ-023 TST-023-2: an order that is not approved is not offered the issue control, and a request to issue it takes no number", async ({
    page
  }) => {
    const submittedOnly = await submittedOrder("Surat Belum Disetujui");
    const waiting = {
      ...submittedOnly,
      rowVersion: await currentVersion(submittedOnly.id)
    };
    const before = await countNumbers();

    await signIn(page, operator);
    await page.goto(documentsUrl(waiting.id));
    await expect(page.locator("#ssk-doc-not-approved")).toBeVisible();
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);

    const refused = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${waiting.id}/documents`,
      { datedOn: DATED_ON, rowVersion: waiting.rowVersion }
    );

    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(await countNumbers()).toBe(before);
    expect(await documentsOf(waiting.id)).toEqual([]);
  });

  test("REQ-023, REQ-026, REQ-082 TST-023-1, TST-026-2, TST-025-1, TST-082-4: the letter office finds an approved order without cost on the home screen and issues it: one ST and no SPD, the number the server took, and the template version it keeps", async ({
    page
  }) => {
    first = await approvedOrder("Surat Pertama");

    await signIn(page, operator);
    await page.goto("/admin/ssk-home");

    const waiting = page.getByRole("link", {
      name: `Terbitkan ${first.title}`,
      exact: true
    });

    await waiting.click();
    await expect(page).toHaveURL(new RegExp(`${documentsUrl(first.id)}$`));
    await expect(page.locator("#ssk-doc-issue-form")).toBeVisible();
    await page.locator("#ssk-doc-dated").fill(DATED_ON);
    await page.locator("#ssk-doc-issue-send").click();

    await expect(page.locator("#ssk-doc-flash")).toContainText("1 ST");
    const documents = await documentsOf(first.id);

    // TST-026-2: an order without cost has only the ST.
    expect(documents.map((row) => row.document_type)).toEqual(["st"]);
    firstDocument = documents[0]!;
    expect(firstDocument.status).toBe("issued");

    const shown = page.locator("[data-ssk-number]");

    await expect(shown).toHaveCount(1);
    await expect(shown.first()).toHaveText(firstDocument.number);
    // The form leaves once the letters exist: a second issue is not offered.
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);

    // TST-025-1: the letter keeps the template version it was issued with while the
    // templates move on.
    const version = firstDocument.template_version;

    await seedPublishedTemplate(world.sql, {
      tenantId: world.tenantId,
      drafter: world.admin.tenantUserId,
      publisher: world.adminB.tenantUserId,
      documentType: "st",
      blocks: TEMPLATE_BLOCKS,
      effectiveFrom: await nextEffectiveFrom(
        "awcms_ssk_document_templates",
        "document_type",
        "st"
      )
    });
    await page.reload();
    await expect(
      page.locator(`[data-ssk-template-version="${firstDocument.id}"]`)
    ).toContainText(String(version));
    expect((await documentsOf(first.id))[0]!.template_version).toBe(version);

    // Issued, it waits for nobody.
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-body")).toContainText("menunggu");
    await expect(waiting).toHaveCount(0);
  });

  test("REQ-023 TST-023-1: two operators issue two orders of the same unit at once and get two different numbers", async () => {
    const one = await approvedOrder("Surat Serentak Satu");
    const two = await approvedOrder("Surat Serentak Dua");
    const [a, b] = await Promise.all([
      api(operator, "POST", `/api/v1/ssk/duty-orders/${one.id}/documents`, {
        datedOn: DATED_ON,
        rowVersion: one.rowVersion
      }),
      api(operatorTwo, "POST", `/api/v1/ssk/duty-orders/${two.id}/documents`, {
        datedOn: DATED_ON,
        rowVersion: two.rowVersion
      })
    ]);

    expect(a.status).toBe(201);
    expect(b.status).toBe(201);

    const numberA = (await documentsOf(one.id))[0]!.number;
    const numberB = (await documentsOf(two.id))[0]!.number;

    expect(numberA).not.toBe(numberB);

    const rows = (await world.sql`
      SELECT value::int AS value FROM awcms_ssk_document_numbers
      WHERE tenant_id = ${world.tenantId} AND formatted IN (${numberA}, ${numberB})
      ORDER BY value
    `) as { value: number }[];

    // Two consecutive values: no gap and no repeat.
    expect(rows).toHaveLength(2);
    expect(rows[1]!.value - rows[0]!.value).toBe(1);
  });

  test("REQ-023, REQ-026, REQ-028 TST-026-1, TST-026-3: the letter office issues an order with a cost and three executors: one ST and an SPD for each, in the order of the executors, whose print preview names them, and revoking the signed ST ends them all", async ({
    page
  }) => {
    const names = ["Satu", "Dua", "Tiga"].map(
      (last) => `Pelaksana Contoh ${last}`
    );
    const executors: string[] = [];

    for (const name of names) executors.push(await addExecutor(name));

    const order = await approvedOrder("Surat Perjalanan", {
      executors,
      withCost: true
    });

    await signIn(page, operator);
    await page.goto(documentsUrl(order.id));
    await expect(page.locator("#ssk-doc-issue-summary")).toHaveText(
      "Penerbitan menghasilkan 1 ST dan 3 SPD, satu untuk tiap pelaksana."
    );
    await page.locator("#ssk-doc-dated").fill(DATED_ON);
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-flash")).toHaveText(
      "Surat diterbitkan: 1 ST dan 3 SPD."
    );

    // What the screen says is what was kept: a commit that fails takes every letter back.
    const documents = await documentsOf(order.id);
    const letters = await Promise.all(
      documents.map(async (row) => ({
        ...row,
        value: (await numberRow(row.number))!.value
      }))
    );
    const [st] = letters.filter((row) => row.document_type === "st");
    const travel = letters
      .filter((row) => row.document_type === "spd")
      .sort((a, b) => a.value - b.value);

    expect(letters).toHaveLength(4);
    expect(letters.every((row) => row.status === "issued")).toBe(true);
    expect(travel.map((row) => row.value - travel[0]!.value)).toEqual([
      0, 1, 2
    ]);

    for (const [index, row] of travel.entries()) {
      await expect(
        page.locator("#ssk-doc-table tr", {
          has: page.locator(`[data-ssk-number="${row.id}"]`)
        })
      ).toContainText(
        `Surat Perintah Perjalanan Dinas (SPD) untuk ${names[index]} ${world.run}`
      );
    }

    // TST-026-3: whose SPD is about to be printed is read before the form is opened.
    const travelOf = (index: number) =>
      `Surat Perintah Perjalanan Dinas (SPD) untuk ${names[index]} ${world.run}`;
    const parentList = page.locator(".admin-breadcrumb li").nth(1);

    await expect(parentList).toHaveText("Surat");
    await page.goto(`/admin/ssk-documents/${travel[1]!.id}`);
    await expect(page.locator("#ssk-print-kind")).toHaveText(travelOf(1));
    await expect(page.locator("[data-ssk-sibling]")).toHaveText([
      `${st!.number} - Surat Tugas (ST)`,
      `${travel[0]!.number} - ${travelOf(0)}`,
      `${travel[2]!.number} - ${travelOf(2)}`
    ]);
    await expect(parentList).toHaveText("Surat");

    // The scan of the ST signs the ST alone: a travel order waits for its own.
    const uploaded = await api(
      operator,
      "POST",
      `/api/v1/ssk/documents/${st!.id}/signed-files`,
      undefined,
      { raw: new Uint8Array(pdfOf("tst-026-1", 4096)) }
    );

    expect(uploaded.status).toBe(201);
    await scan(fakeCleanScanner());
    expect(await statusOfDocument(st!.id)).toBe("signed");

    for (const row of travel) {
      expect(await statusOfDocument(row.id)).toBe("issued");
    }

    await signIn(page, finalApprover);
    await page.goto(documentsUrl(order.id));
    await page.locator(`[data-ssk-revoke="${st!.id}"]`).click();
    await page.locator("#ssk-doc-reason").fill(REASON);
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-flash")).toContainText("dicabut");

    for (const row of letters) {
      expect(await statusOfDocument(row.id)).toBe("revoked");
      expect((await numberRow(row.number))!.status).toBe("void");
    }
  });

  test("REQ-027 TST-027-1, TST-027-3: the signed PDF waits for the scan, is never served before it, and once the scan says clean the letter and its duty order are signed and the letter shows its fingerprint", async ({
    page
  }) => {
    const bytes = pdfOf("tst-027-1");
    const fingerprint = sha256(bytes);

    await signIn(page, operator);
    await page.goto(documentsUrl(first.id));
    await page.locator(`[data-ssk-upload="${firstDocument.id}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "st-bertanda-tangan.pdf",
      mimeType: "application/pdf",
      buffer: bytes
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-flash")).toHaveText(
      `Berkas untuk ${firstDocument.number} diunggah dan sedang diperiksa. Hasilnya tampil di sini.`
    );
    expect(await filesOf(firstDocument.id)).toHaveLength(1);

    const [file] = await filesOf(firstDocument.id);

    expect(file).toMatchObject({
      scan_status: "pending",
      file_sha256: fingerprint,
      size: bytes.length
    });
    expect(await statusOfDocument(firstDocument.id)).toBe("issued");

    // Not served before the scan: the answer is a refusal, not the bytes.
    const early = await api(
      operator,
      "GET",
      `/api/v1/ssk/documents/${firstDocument.id}/signed-files/${file!.id}`
    );

    expect(early.status).toBe(409);

    // No scanner is configured: the scan holds the file and the letter stays issued.
    const held = await scan(unconfiguredFileScanner);

    expect(held).toMatchObject({ held: 1, clean: 0, signed: 0 });
    expect((await filesOf(firstDocument.id))[0]!.scan_status).toBe("pending");
    expect(await statusOfDocument(firstDocument.id)).toBe("issued");

    // The scan says clean (the fake of this file): the letter is signed.
    const scanner = fakeCleanScanner();
    const done = await scan(scanner);

    expect(done).toMatchObject({ clean: 1, signed: 1, held: 0 });
    expect(scanner.calls).toBe(1);
    expect((await filesOf(firstDocument.id))[0]!.scan_status).toBe("clean");
    expect(await statusOfDocument(firstDocument.id)).toBe("signed");

    // The open screen follows by itself: the order above the letters, and the letter.
    await expect(page.locator("#ssk-doc-head")).toContainText(
      "Ditandatangani",
      { timeout: 20_000 }
    );
    await expect(page.locator("#ssk-doc-flash")).toHaveText(
      `Berkas untuk ${firstDocument.number} lolos pemeriksaan. Surat sudah bertanda tangan.`
    );
    await expect(page.locator(".ssk-doc-sha").first()).toContainText(
      fingerprint
    );
    await expect(page.locator("[data-ssk-download]").first()).toBeVisible();

    const served = await fetch(
      `${baseUrl}/api/v1/ssk/documents/${firstDocument.id}/signed-files/${file!.id}`,
      {
        headers: {
          authorization: `Bearer ${operator.token}`,
          "x-awcms-tenant-id": world.tenantId
        }
      }
    );

    expect(served.status).toBe(200);
    // A signed scan is an attachment the browser never renders. The route also names
    // `default-src 'none'; sandbox`, but the platform middleware owns the policy of
    // every rendered response and replaces it, so what holds on the real server is
    // the disposition, the type and `nosniff`.
    expect(served.headers.get("content-type")).toBe("application/pdf");
    expect(served.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("cache-control")).toBe("private, no-store");
    expect(sha256(new Uint8Array(await served.arrayBuffer()))).toBe(
      fingerprint
    );

    // TST-027-3: the order's own screen follows its ST, and its timeline says so.
    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${first.id}`);
    await expect(page.locator("#ssk-duty-header")).toContainText(
      "Ditandatangani"
    );
    await expect(page.locator("#ssk-duty-events-table")).toContainText(
      "Pindaian bertanda tangan diterima"
    );
  });

  test("REQ-027 TST-027-4, TST-027-5: a locked replacement is rejected, the open screen says why with the number of the letter, and the scan in force stays", async ({
    page
  }) => {
    const [inForce] = await filesOf(firstDocument.id);
    const [file, replacement] = [0, 1].map((n) =>
      page.locator(".ssk-doc-file").nth(n)
    );

    await signIn(page, operator);
    await page.goto(documentsUrl(first.id));
    await page.locator(`[data-ssk-upload="${firstDocument.id}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "pengganti.pdf",
      mimeType: "application/pdf",
      buffer: pdfOf("tst-027-4 << /Encrypt 9 0 R >>")
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(replacement!).toContainText("Berkas pengganti");
    await expect(replacement!).toContainText("Sedang diperiksa");

    expect(await scan(fakeCleanScanner())).toMatchObject({ rejected: 1 });
    await expect(page.locator("#ssk-doc-problem")).toHaveText(
      `Pemeriksaan menolak berkas untuk ${firstDocument.number}. PDF ini terkunci. Simpan ulang tanpa kata sandi, lalu unggah.`,
      { timeout: 20_000 }
    );
    await expect(page.locator("#ssk-doc-flash")).toBeHidden();
    await expect(replacement!).toContainText("Berkas yang lama tetap berlaku.");
    await expect(file!.locator("[data-ssk-download]")).toHaveAttribute(
      "href",
      `/api/v1/ssk/documents/${firstDocument.id}/signed-files/${inForce!.id}`
    );
    expect(await statusOfDocument(firstDocument.id)).toBe("signed");
  });

  test("REQ-027 TST-027-2: a text file named .pdf is refused on the screen and by the server, and nothing is stored", async ({
    page
  }) => {
    const order = await approvedOrder("Surat Berkas Palsu");
    const issued = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(issued.status).toBe(201);

    const [document] = await documentsOf(order.id);

    await signIn(page, operator);
    await page.goto(documentsUrl(order.id));
    await page.locator(`[data-ssk-upload="${document!.id}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "bukan-pdf.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("hanya teks, bukan PDF")
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toBeVisible();

    // The server refuses the same bytes by their content, whatever the name says.
    const refused = await api(
      operator,
      "POST",
      `/api/v1/ssk/documents/${document!.id}/signed-files`,
      undefined,
      { raw: new TextEncoder().encode("hanya teks, bukan PDF") }
    );

    expect(refused.status).toBe(415);
    expect(await filesOf(document!.id)).toEqual([]);
    expect(await statusOfDocument(document!.id)).toBe("issued");
  });

  test("REQ-028 TST-028-2: the unit head, who holds the revoke key but not the final office, is refused, in words, and nothing changes", async ({
    page
  }) => {
    await signIn(page, head);
    await page.goto(documentsUrl(first.id));
    await page.locator(`[data-ssk-revoke="${firstDocument.id}"]`).click();
    await page.locator("#ssk-doc-reason").fill(REASON);
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-revoke-summary")).toContainText(
      "Hanya pemberi persetujuan akhir"
    );
    await expect(page.locator("#ssk-doc-flash")).not.toContainText("dicabut");

    expect(await statusOfDocument(firstDocument.id)).toBe("signed");
    expect((await numberRow(firstDocument.number))!.status).toBe("issued");

    // The letter office has no revoke control at all.
    await signIn(page, operator);
    await page.goto(documentsUrl(first.id));
    await expect(
      page.locator(`[data-ssk-revoke="${firstDocument.id}"]`)
    ).toHaveCount(0);
  });

  test("REQ-028, REQ-024, REQ-013 TST-028-1, TST-024-1, TST-024-2, TST-013-3: the final approver revokes with a reason that the order's own screen shows too, the number stays in the book as void, the print is marked, and the next letter takes the next number", async ({
    page
  }) => {
    const before = await numberRow(firstDocument.number);

    await signIn(page, finalApprover);
    await page.goto(documentsUrl(first.id));
    await page.locator(`[data-ssk-revoke="${firstDocument.id}"]`).click();
    await page.locator("#ssk-doc-reason").fill(REASON);
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-flash")).toContainText("dicabut");
    await expect(
      page.locator(`[data-ssk-revoke-reason="${firstDocument.id}"]`)
    ).toContainText(REASON);

    expect(await statusOfDocument(firstDocument.id)).toBe("revoked");
    expect(await numberRow(firstDocument.number)).toMatchObject({
      status: "void",
      void_reason: REASON
    });

    // TST-013-3: the order's own screen says who revoked it, when and why.
    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${first.id}`);
    await expect(page.locator("#ssk-duty-reason")).toContainText(
      "Dicabut Penyetuju akhir pada "
    );
    await expect(page.locator("#ssk-duty-reason")).toContainText(
      `Alasan: ${REASON}`
    );

    // TST-028-1: the print of the revoked letter says so.
    const printed = await fetch(
      `${baseUrl}/api/v1/ssk/documents/${firstDocument.id}/print`,
      {
        headers: {
          authorization: `Bearer ${finalApprover.token}`,
          "x-awcms-tenant-id": world.tenantId
        }
      }
    );
    const html = await printed.text();

    expect(printed.status).toBe(200);
    expect(html).toContain("DICABUT");
    expect(html).toContain(firstDocument.number);

    // A revoked letter takes no file.
    const files = await filesOf(firstDocument.id);
    const late = await api(
      operator,
      "POST",
      `/api/v1/ssk/documents/${firstDocument.id}/signed-files`,
      undefined,
      { raw: new Uint8Array(pdfOf("after-revoke", 4096)) }
    );

    expect(late.status).toBeGreaterThanOrEqual(400);
    expect(await filesOf(firstDocument.id)).toEqual(files);

    // TST-024-1: the next letter is not given the revoked number: the sequence goes on.
    const next = await approvedOrder("Surat Sesudah Pencabutan");
    const issued = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${next.id}/documents`,
      { datedOn: DATED_ON, rowVersion: next.rowVersion }
    );

    expect(issued.status).toBe(201);

    const [after] = await documentsOf(next.id);
    const afterRow = await numberRow(after!.number);

    expect(after!.number).not.toBe(firstDocument.number);
    expect(afterRow!.value).toBeGreaterThan(before!.value);

    // TST-024-2: the number book of the year shows the void number with its reason.
    await signIn(page, operator);
    await page.goto("/admin/ssk-documents");
    await page.locator("#ssk-doc-ledger-apply").click();
    const ledger = page.locator("#ssk-doc-ledger-table");

    await expect(ledger).toContainText(firstDocument.number);
    await expect(ledger).toContainText(REASON);
    await expect(ledger).toContainText(after!.number);

    // A pegawai reads the letters of their own orders only: the book shows them none.
    await signIn(page, reader);
    await page.goto("/admin/ssk-documents");
    await page.locator("#ssk-doc-ledger-apply").click();
    await expect(page.locator("#ssk-doc-ledger")).toContainText(
      "Tidak ada nomor surat yang cocok."
    );
    await expect(page.locator("#ssk-doc-ledger-table")).toHaveCount(0);
  });

  test("REQ-049 TST-049-1: the print preview names the letter and the form comes from the server with the letterhead of the unit", async ({
    page
  }) => {
    const order = await approvedOrder("Surat Cetak");
    const issued = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(issued.status).toBe(201);

    const [document] = await documentsOf(order.id);

    await signIn(page, creator);
    await page.goto(`/admin/ssk-documents/${document!.id}`);
    await expect(page.locator("#ssk-print-number")).toContainText(
      document!.number
    );
    await expect(page.locator("#ssk-print-open")).toBeVisible();

    const printed = await fetch(
      `${baseUrl}/api/v1/ssk/documents/${document!.id}/print`,
      {
        headers: {
          authorization: `Bearer ${creator.token}`,
          "x-awcms-tenant-id": world.tenantId
        }
      }
    );
    const html = await printed.text();

    expect(printed.status).toBe(200);
    expect(html).toContain(document!.number);
    expect(html).toContain(world.names.lab);
    expect(html).not.toContain("DICABUT");

    // The form carries no script, is never cached, and names only its own
    // stylesheet, which the real build serves as CSS.
    expect(html).not.toContain("<script");
    expect(printed.headers.get("cache-control")).toBe("private, no-store");
    // The platform policy replaces the route's own (see the upload scenario): it
    // admits only this origin, forbids framing, and the form is opened in its own tab.
    expect(printed.headers.get("content-security-policy")).toContain(
      "default-src 'self'"
    );
    expect(printed.headers.get("x-frame-options")).toBe("DENY");
    expect(printed.headers.get("x-content-type-options")).toBe("nosniff");

    const sheet = await fetch(`${baseUrl}/css/ssk-print.css`);

    expect(sheet.status).toBe(200);
    expect(sheet.headers.get("content-type")).toContain("text/css");

    // In a real browser under the platform policy the form is styled by its own
    // stylesheet and nothing is blocked: the policy is the platform's, not the route's.
    const blocked: string[] = [];

    page.on("console", (message) => {
      if (/content security policy|refused to/i.test(message.text())) {
        blocked.push(message.text());
      }
    });
    await page.goto(`/api/v1/ssk/documents/${document!.id}/print`);
    await expect(page.locator("h1")).toHaveCSS("text-align", "center");
    await expect(page.locator(".clause").first()).toHaveCSS("display", "grid");
    expect(blocked).toEqual([]);
    // The body in the order of the regulation (TST-049-5).
    await expect(page.locator(".clause h2")).toHaveText([
      "Dasar",
      "Kepada",
      "Untuk"
    ]);

    // A pegawai who is not the order's own sees no trace of it: not the print either.
    const outside = await api(
      reader,
      "GET",
      `/api/v1/ssk/documents/${document!.id}`
    );

    expect([403, 404]).toContain(outside.status);
  });

  test("REQ-078 TST-078-1: the rank an administrator records on the units screen is printed on the next letter, for the executor and for the signer", async ({
    page
  }) => {
    const ranks: [name: string, rank: string][] = [
      [`Pelaksana Contoh Surat ${world.run}`, "Penata Muda, III/a"],
      [finalApprover.displayName, "Pembina, IV/a"]
    ];

    await signIn(page, world.adminLab);
    await page.goto("/admin/ssk-units");

    for (const [name, rank] of ranks) {
      await page.locator("#ssk-position-search").fill(name);
      await page.locator("#ssk-position-apply").click();
      await page.getByRole("button", { name: `Isi: ${name}` }).click();
      await page.locator("#ssk-position-positionTitle").fill("Jabatan Contoh");
      await page.locator("#ssk-position-rankGrade").fill(rank);
      await page.locator("#ssk-position-travelClass").selectOption("C");
      await page.locator("#ssk-position-save").click();
      await expect(page.locator("#ssk-position-flash")).toHaveText(
        `Jabatan ${name} tersimpan.`
      );
    }

    const order = await approvedOrder("Surat Berpangkat");
    const issued = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(issued.status).toBe(201);

    const [document] = await documentsOf(order.id);

    await signIn(page, operator);
    await page.goto(`/api/v1/ssk/documents/${document!.id}/print`);
    await expect(page.locator("h1")).toBeVisible();

    for (const [, rank] of ranks) {
      await expect(page.locator("body")).toContainText(rank);
    }
  });

  test("REQ-080 TST-080-1, TST-080-2, TST-080-6, TST-080-8: the logos uploaded on the units screen are drawn on the next letter, and stay on it after they are taken off", async ({
    page
  }) => {
    const logos = [
      {
        admin: world.admin,
        place: "region",
        name: "Logo daerah",
        width: 40,
        picture: pngImage(40, 48, [20, 90, 160])
      },
      {
        admin: world.adminLab,
        place: world.units.lab,
        name: `Logo ${world.names.lab}`,
        width: 56,
        picture: pngImage(56, 48, [160, 60, 20])
      }
    ];
    const flash = page.locator("#ssk-logo-flash");

    for (const logo of logos) {
      await signIn(page, logo.admin);
      await page.goto("/admin/ssk-units");
      await page.locator(`[data-ssk-logo-upload="${logo.place}"]`).click();
      await page.locator("#ssk-logo-image").setInputFiles({
        name: "logo.png",
        mimeType: "image/png",
        buffer: Buffer.from(logo.picture)
      });
      await page.locator("#ssk-logo-upload-submit").click();
      await expect(flash).toContainText(`${logo.name} disimpan.`);
    }

    const order = await approvedOrder("Surat Berlogo");
    const issued = await api(
      operator,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(issued.status).toBe(201);

    const [document] = await documentsOf(order.id);
    // Drawn, not only named: the pictures come with the page, under the platform policy.
    const expectBothLogos = async () => {
      await signIn(page, operator);
      await page.goto(`/api/v1/ssk/documents/${document!.id}/print`);

      const images = page.locator("header.letterhead img");

      await expect(images).toHaveCount(logos.length);

      for (const [index, logo] of logos.entries()) {
        await expect(images.nth(index)).toHaveAttribute("alt", logo.name);
        await expect(images.nth(index)).toHaveJSProperty(
          "naturalWidth",
          logo.width
        );
      }
    };

    await expectBothLogos();

    for (const logo of logos) {
      await signIn(page, logo.admin);
      await page.goto("/admin/ssk-units");
      await page.locator(`[data-ssk-logo-remove="${logo.place}"]`).click();
      await page.locator("#ssk-logo-remove-submit").click();
      await expect(flash).toHaveText(`${logo.name} dilepas dari kop.`);
    }

    await expectBothLogos();
  });

  test("the controls follow the permissions: the creator of an order sees its letters and no control, and nobody outside the letter office can issue", async ({
    page
  }) => {
    const order = await approvedOrder("Surat Pembaca");

    await signIn(page, creator);
    await page.goto(documentsUrl(order.id));
    await expect(page.locator("#ssk-doc-no-publish")).toBeVisible();
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
    // Nor what issuing needs: this role may read neither the templates nor the register.
    await expect(page.locator("#ssk-doc-checks")).toHaveCount(0);

    const before = await countNumbers();
    const refused = await api(
      reader,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(refused.status).toBe(403);
    expect(await countNumbers()).toBe(before);

    // The decider of the order is not the one who issues it (SOD-04).
    const decider = await api(
      finalApprover,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      { datedOn: DATED_ON, rowVersion: order.rowVersion }
    );

    expect(decider.status).toBe(403);
    expect(await documentsOf(order.id)).toEqual([]);
  });
});
