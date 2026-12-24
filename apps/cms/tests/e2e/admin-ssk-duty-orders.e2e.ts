/**
 * Stage 11.3 evidence of issue S1/13: the duty order list (`/admin/ssk-duty-orders`,
 * UI-04), the form that starts a draft and the wizard and detail
 * (`/admin/ssk-duty-orders/[id]`, UI-05 and UI-06) against the REAL server and
 * database, for REQ-005 to REQ-011, REQ-034, REQ-035 and REQ-051 (TST-005-1,
 * TST-005-2, TST-006-1 to TST-006-3, TST-007-1, TST-008-1, TST-008-2, TST-009-1,
 * TST-010-1, TST-010-2, TST-011-1, TST-034-1, TST-034-2, TST-035-1, TST-051-1,
 * TST-051-2), and of issue #260: the cost step chooses from the shared list of
 * funding sources (REQ-079, TST-079-1 and TST-079-5).
 *
 * Every scenario drives the page the way an employee does (the form, the staff
 * search, the step buttons, the review) and then reads the database to prove what
 * the screen claims: which rows exist, what the server computed, which status the
 * order is in, and that a refusal left nothing behind. The mock suite
 * (`tests/ssk-mock/`) proves the screen's side of the contract; this proves the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The office tree, the
 * units, the people and the published approval flow are seeded straight into the
 * database by `support/e2e-ssk-fixture.ts` and this file, and the session is set
 * as a cookie (no login form is driven).
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so
 *   the row level security policies are not exercised: they are proved as the
 *   runtime role by `tests/integration/ssk-duty-order-db.integration.test.ts`.
 *   The scope of rows is therefore the API's own predicate, which is what the
 *   "another unit's order is not found" scenario relies on.
 * - Approval of a submitted order is the subject of `admin-ssk-decisions.e2e.ts`.
 *   Submitting here writes one round, sets the order in review and forms the steps
 *   of the flow in force, so each health center needs a holder of the final step
 *   (since S1/15 a submit with a step no official can decide is refused); the
 *   holders are appointed in `beforeAll` and never decide anything in this file.
 * - The print form (`ssk.documents.read`, TST-035-2) has no screen yet: a document
 *   exists only after approval and numbering. Its opening, the full number and the
 *   audit row are proved by `tests/integration/ssk-duty-order-api.integration.test.ts`.
 * - TST-007-2 (a position change after submission) is the snapshot's subject and is
 *   proved by the integration tests; the screen shows the order, not the snapshot.
 *
 * Each scenario seeds what it needs with names and titles that carry the run id, so
 * the file can run twice against one database and two specs never meet each other's
 * rows. The scenarios share one world, so the file runs serially.
 */
import { test, expect, type Page } from "@playwright/test";

import { seedBudgetCodes } from "../integration/ssk-budget-code-fixtures";
import { seedPublishedPolicy } from "../integration/ssk-version-fixtures";
import {
  seedSskWorld,
  type SskActor,
  type SskWorld
} from "./support/e2e-ssk-fixture";

const tenantId = process.env.E2E_TENANT_ID;
const databaseUrl = process.env.DATABASE_URL;
const seeded = Boolean(tenantId && databaseUrl);

// This spec authenticates as somebody other than the owner, so it must NOT
// inherit the shared owner session the `write` project supplies.
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

/** What a pegawai holds in `docs/ssk/spec/access.yaml` for the duty order screens. */
const EMPLOYEE_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.budget_codes.read",
  "ssk.duty_submissions.create"
] as const;
/** The letter office: reads the order, never an amount. */
const OPERATOR_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.documents.read"
] as const;
/** Finance of an institution: reads orders and their costs. */
const FINANCE_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_costs.read",
  "ssk.budget_codes.read"
] as const;

let world: SskWorld;
/** The active entry of the shared list that the cost lines of this file use. */
let fundingSource: string;
/** An employee of unit A (the first health center). */
let employeeA: SskActor;
/** The letter office of unit A. */
let operatorA: SskActor;
/** Finance of unit B (the second health center). */
let financeB: SskActor;
/** Executors of unit A, found by the staff search. */
const executors: { id: string; name: string; employeeNo: string }[] = [];

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);

  // Entries are added on `/admin/ssk-budget-codes`; `admin-ssk-budget-codes.e2e.ts` proves it.
  fundingSource = `Sumber Contoh ${world.run}`;
  await seedBudgetCodes(world.sql, {
    tenantId: world.tenantId,
    createdBy: world.admin.tenantUserId,
    fundingSources: [fundingSource]
  });

  const pkm1 = world.offices.pkm1;
  const pkm2 = world.offices.pkm2;

  employeeA = await world.addActor({
    label: "duty-emp-a",
    displayName: `Pegawai Contoh A ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: pkm1
  });
  operatorA = await world.addActor({
    label: "duty-operator-a",
    displayName: `Operator Contoh A ${world.run}`,
    roles: [{ roleCode: "ssk_operator_surat", keys: OPERATOR_KEYS }],
    officeId: pkm1
  });
  financeB = await world.addActor({
    label: "duty-finance-b",
    displayName: `Keuangan Contoh B ${world.run}`,
    roles: [{ roleCode: "ssk_keuangan", keys: FINANCE_KEYS }],
    officeId: pkm2
  });

  // The flow of a health center has one final step, and a submission is refused
  // when nobody holds it (S1/15). One definitive holder per health center.
  for (const [label, officeId, unitId] of [
    ["duty-final-a", pkm1, world.units.pkm1],
    ["duty-final-b", pkm2, world.units.pkm2]
  ] as const) {
    const holder = await world.addActor({
      label,
      displayName: `Pejabat Contoh ${label} ${world.run}`,
      roles: [],
      officeId
    });

    await world.sql`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, effective_to, created_by)
      VALUES (${world.tenantId}, ${unitId}, 'final_approver',
              ${holder.tenantUserId}, 'definitive', 'SK Contoh 01',
              '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId})
    `;
  }

  // Two people the staff search will find, employed at unit A.
  for (const [index, label] of ["satu", "dua"].entries()) {
    const person = await world.addActor({
      label: `duty-exec-${label}`,
      displayName: `Pelaksana ${label} ${world.run}`,
      roles: [],
      officeId: pkm1
    });
    const rows = (await world.sql`
      SELECT e.id, e.employee_no
      FROM awcms_hr_employments e
      WHERE e.tenant_id = ${world.tenantId} AND e.tenant_user_id = ${person.tenantUserId}
    `) as { id: string; employee_no: string }[];

    executors[index] = {
      id: rows[0]!.id,
      name: person.displayName,
      employeeNo: rows[0]!.employee_no
    };
  }

  // A flow in force for the organization level of a health center, or a submission
  // is answered POLICY_NOT_PUBLISHED. One is enough for every run of this file.
  const existing = (await world.sql`
    SELECT 1 FROM awcms_ssk_approval_policies
    WHERE tenant_id = ${world.tenantId} AND org_level = 'puskesmas' AND status = 'published'
    LIMIT 1
  `) as unknown[];

  if (existing.length === 0) {
    await seedPublishedPolicy(world.sql, {
      tenantId: world.tenantId,
      drafter: world.admin.tenantUserId,
      publisher: world.adminB.tenantUserId,
      orgLevel: "puskesmas",
      effectiveFrom: "2026-01-01"
    });
  }
});

test.afterAll(async () => {
  await world?.sql.end();
});

async function signIn(page: Page, actor: SskActor) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:4321";

  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url, httpOnly: true },
    { name: "awcms_tenant_id", value: world.tenantId, url, httpOnly: true }
  ]);
}

async function openOrder(page: Page, actor: SskActor, orderId: string) {
  await signIn(page, actor);
  await page.goto(`/admin/ssk-duty-orders/${orderId}`);
  await expect(page.locator("#ssk-duty-panel")).toBeVisible();
  await expect(page.locator("#ssk-duty-detail")).not.toContainText("Memuat");
}

async function step(page: Page, name: string) {
  await page.locator(`#ssk-duty-step-${name}`).click();
}

// ---- database ------------------------------------------------------------------

type OrderRow = {
  id: string;
  tracking_code: string;
  title: string;
  status: string;
  agenda_id: string | null;
  basis_text: string | null;
  starts_on: string;
  ends_on: string;
  has_cost: boolean;
  depart_from: string | null;
  transport_mode: string | null;
  current_round: number;
  row_version: number;
  created_by: string;
};

async function orderByTitle(title: string): Promise<OrderRow | undefined> {
  const rows = (await world.sql`
    SELECT id, tracking_code, title, status, agenda_id, basis_text,
           starts_on::text AS starts_on, ends_on::text AS ends_on, has_cost,
           depart_from, transport_mode, current_round, row_version, created_by
    FROM awcms_ssk_duty_orders
    WHERE tenant_id = ${world.tenantId} AND title = ${title}
    ORDER BY created_at DESC
  `) as OrderRow[];

  return rows[0] ? { ...rows[0] } : undefined;
}

async function costLines(orderId: string) {
  const rows = (await world.sql`
    SELECT component, quantity::text AS quantity, unit_price::text AS unit_price,
           amount::text AS amount
    FROM awcms_ssk_duty_order_cost_lines
    WHERE tenant_id = ${world.tenantId} AND duty_order_id = ${orderId}
    ORDER BY line_no
  `) as {
    component: string;
    quantity: string;
    unit_price: string;
    amount: string;
  }[];

  return rows.map((row) => ({ ...row }));
}

async function countOf(table: string, orderId: string): Promise<number> {
  const rows = (await world.sql.unsafe(
    `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1 AND duty_order_id = $2`,
    [world.tenantId, orderId]
  )) as { n: number }[];

  return rows[0]!.n;
}

let sequence = 0;

function titleOf(label: string): string {
  sequence += 1;

  return `${label} ${world.run} ${sequence}`;
}

// ---- driving the wizard --------------------------------------------------------

/** Starts a draft without an agenda and lands on its wizard. Returns its id. */
async function startDraft(page: Page, title: string): Promise<string> {
  await signIn(page, employeeA);
  await page.goto("/admin/ssk-duty-orders/new");
  await expect(page.locator("#ssk-dutynew-form")).toBeVisible();
  // The only unit of the employee is chosen already (TST-006-3).
  await expect(page.locator("#ssk-dutynew-unitId")).toHaveValue(
    world.units.pkm1
  );
  await page.locator("#ssk-dutynew-title").fill(title);
  await page.locator("#ssk-dutynew-submit").click();
  await page.waitForURL(/\/admin\/ssk-duty-orders\/[0-9a-f-]{36}$/);
  await expect(page.locator("#ssk-duty-panel")).toBeVisible();

  return page.url().split("/").pop()!;
}

async function fillBasis(
  page: Page,
  input: { basis: string; startsOn: string; endsOn: string }
) {
  await page.locator("#ssk-duty-basisText").fill(input.basis);
  await page
    .locator("#ssk-duty-taskText")
    .fill("Melaksanakan supervisi dan pendampingan.");
  await page.locator("#ssk-duty-startsOn").fill(input.startsOn);
  await page.locator("#ssk-duty-endsOn").fill(input.endsOn);
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-members-form")).toBeVisible();
}

async function addExecutor(page: Page, index: number, lead: boolean) {
  await page
    .locator("#ssk-duty-staff-search")
    .fill(`${executors[index]!.name}`);
  await page.locator("#ssk-duty-staff-submit").click();
  await expect(page.locator("#ssk-duty-staff-table")).toContainText(
    executors[index]!.name
  );
  await page.locator("[data-ssk-add-member]").first().click();
  if (lead) await page.locator("[data-ssk-lead]").first().click();
}

async function fillDestinations(
  page: Page,
  rows: { place: string; arrive: string; leave: string }[]
) {
  for (const [index, row] of rows.entries()) {
    await page.locator("#ssk-duty-add-dest").click();
    await page.locator(`#ssk-duty-dest-${index}-placeText`).fill(row.place);
    await page.locator(`#ssk-duty-dest-${index}-arriveOn`).fill(row.arrive);
    await page.locator(`#ssk-duty-dest-${index}-leaveOn`).fill(row.leave);
  }
}

async function fillLine(
  page: Page,
  index: number,
  row: {
    component: string;
    quantity: string;
    unit: string;
    price: string;
    funding?: string;
  }
) {
  await page.locator("#ssk-duty-add-line").click();
  await page
    .locator(`#ssk-duty-line-${index}-component`)
    .selectOption(row.component);
  await page
    .locator(`#ssk-duty-line-${index}-fundingSource`)
    .selectOption(row.funding ?? fundingSource);
  await page.locator(`#ssk-duty-line-${index}-quantity`).fill(row.quantity);
  await page.locator(`#ssk-duty-line-${index}-unitLabel`).fill(row.unit);
  await page.locator(`#ssk-duty-line-${index}-unitPrice`).fill(row.price);
}

/**
 * Fills the first three steps and, when asked, the cost step, ending on the review.
 * The executor is one person, so two orders of the same period clash.
 */
async function fillWizard(
  page: Page,
  input: {
    basis: string;
    startsOn: string;
    endsOn: string;
    executor: number;
    costs: boolean;
    /** The funding source of the cost lines; the one of this file when left out. */
    funding?: string;
  }
) {
  await fillBasis(page, input);
  await addExecutor(page, input.executor, true);
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();
  await fillDestinations(page, [
    { place: "Puskesmas Contoh 1", arrive: input.startsOn, leave: input.endsOn }
  ]);
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-costs-form")).toBeVisible();

  if (input.costs) {
    await fillLine(page, 0, {
      component: "daily_allowance",
      quantity: "3",
      unit: "hari",
      price: "100000",
      funding: input.funding
    });
    await fillLine(page, 1, {
      component: "transport",
      quantity: "1",
      unit: "kali",
      price: "250000",
      funding: input.funding
    });
    await page.locator("#ssk-duty-departFrom").fill("Kantor Dinas Contoh");
    await page.locator("#ssk-duty-transportMode").fill("Kendaraan dinas");
  }

  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-review")).toBeVisible();
}

// ---- the scenarios -----------------------------------------------------------

test.describe("admin ssk duty orders against the real server (issue S1/13)", () => {
  test.skip(!seeded, "needs E2E_TENANT_ID and DATABASE_URL");
  // One scenario fills three whole wizards: more than the default 30 s on a busy host.
  test.setTimeout(120_000);

  test("REQ-005 TST-005-1, TST-005-2: a draft from a confirmed agenda carries its title, and a later change of the agenda does not reach the order", async ({
    page
  }) => {
    const agendaTitle = titleOf("Supervisi Imunisasi");
    const rows = (await world.sql`
      INSERT INTO awcms_ssk_agendas
        (tenant_id, unit_id, title, description, starts_at, ends_at, location_text,
         created_by)
      VALUES (${world.tenantId}, ${world.units.pkm1}, ${agendaTitle}, 'Uraian contoh',
              '2027-03-08T01:00:00Z'::timestamptz, '2027-03-08T05:00:00Z'::timestamptz,
              'Aula Contoh', ${employeeA.tenantUserId})
      RETURNING id
    `) as { id: string }[];
    const agendaId = rows[0]!.id;

    // The state machine allows draft, proposed, confirmed, in that order, one step at a time.
    for (const status of ["proposed", "confirmed"]) {
      await world.sql`
        UPDATE awcms_ssk_agendas SET status = ${status}, row_version = row_version + 1
        WHERE tenant_id = ${world.tenantId} AND id = ${agendaId}
      `;
    }

    await signIn(page, employeeA);
    await page.goto(`/admin/ssk-duty-orders/new?agendaId=${agendaId}`);
    await expect(page.locator("#ssk-dutynew-agenda-title")).toHaveText(
      agendaTitle
    );
    await expect(page.locator("#ssk-dutynew-agenda-place")).toHaveText(
      "Aula Contoh"
    );
    // Both screens of an order name the list it is part of.
    const parentList = page.locator(".admin-breadcrumb li").nth(1);

    await expect(parentList).toHaveText("Surat Tugas");
    await page.locator("#ssk-dutynew-submit").click();
    await page.waitForURL(/\/admin\/ssk-duty-orders\/[0-9a-f-]{36}$/);
    await expect(page.locator("#ssk-duty-title")).toHaveValue(agendaTitle);
    await expect(parentList).toHaveText("Surat Tugas");

    const order = await orderByTitle(agendaTitle);

    expect(order).toMatchObject({
      status: "draft",
      agenda_id: agendaId,
      created_by: employeeA.tenantUserId
    });

    // TST-005-2: the agenda's title changes (a confirmed agenda may refuse it; the
    // outcome does not matter here), and the order keeps its own.
    await world.sql`
      UPDATE awcms_ssk_agendas SET title = ${`${agendaTitle} diubah`}
      WHERE tenant_id = ${world.tenantId} AND id = ${agendaId}
    `.catch(() => undefined);
    await page.reload();
    await expect(page.locator("#ssk-duty-title")).toHaveValue(agendaTitle);
    expect((await orderByTitle(agendaTitle))?.title).toBe(agendaTitle);

    // TST-005-4: an order that keeps the dates of its agenda is not warned about.
    await page.locator("#ssk-duty-step-review").click();
    await expect(page.locator("#ssk-duty-missing")).toBeVisible();
    await expect(page.locator("#ssk-duty-longer")).toHaveCount(0);
  });

  test("REQ-006 to REQ-011: the wizard saves a draft step by step, the server computes the total, and a complete order is submitted and frozen", async ({
    page
  }) => {
    const title = titleOf("Supervisi Lengkap");
    const orderId = await startDraft(page, title);

    // TST-006-1: a draft without an agenda is stored with its basis.
    expect(await orderByTitle(title)).toMatchObject({
      id: orderId,
      status: "draft",
      agenda_id: null
    });
    await fillBasis(page, {
      basis: "Surat permintaan CONTOH/001",
      startsOn: "2027-04-12",
      endsOn: "2027-04-14"
    });
    expect(await orderByTitle(title)).toMatchObject({
      basis_text: "Surat permintaan CONTOH/001",
      starts_on: "2027-04-12",
      ends_on: "2027-04-14"
    });

    // TST-007-1 and TST-035-1: an employee found by name is added, shown with the
    // number masked, and the full number is nowhere on the page.
    await addExecutor(page, 0, true);
    await expect(page.locator("#ssk-duty-staff-table")).toContainText(
      executors[0]!.employeeNo.slice(-4)
    );
    expect(await page.locator("body").innerText()).not.toContain(
      executors[0]!.employeeNo
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();
    expect(await countOf("awcms_ssk_duty_order_members", orderId)).toBe(1);

    // TST-008-1: two destinations, on the 12th and the 13th, are stored in order.
    await fillDestinations(page, [
      {
        place: "Puskesmas Contoh 1",
        arrive: "2027-04-12",
        leave: "2027-04-12"
      },
      { place: "Puskesmas Contoh 2", arrive: "2027-04-13", leave: "2027-04-13" }
    ]);
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-costs-form")).toBeVisible();

    const destinations = (await world.sql`
      SELECT place_text FROM awcms_ssk_duty_order_destinations
      WHERE tenant_id = ${world.tenantId} AND duty_order_id = ${orderId}
      ORDER BY sort_no
    `) as { place_text: string }[];

    expect(destinations.map((row) => row.place_text)).toEqual([
      "Puskesmas Contoh 1",
      "Puskesmas Contoh 2"
    ]);

    // TST-051-2: an order with no cost line is not asked for a departure place.
    await expect(page.locator("#ssk-duty-departFrom")).toHaveCount(0);

    // TST-009-1: 3 days at 100000 and 1 trip at 250000; the total is the server's.
    await fillLine(page, 0, {
      component: "daily_allowance",
      quantity: "3",
      unit: "hari",
      price: "100000"
    });
    await fillLine(page, 1, {
      component: "transport",
      quantity: "1",
      unit: "kali",
      price: "250000"
    });

    // TST-051-1: with cost lines and no departure place the step is stopped.
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-departFrom")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-review")).toHaveCount(0);
    expect(await costLines(orderId)).toEqual([]);

    await page.locator("#ssk-duty-departFrom").fill("Kantor Dinas Contoh");
    await page.locator("#ssk-duty-transportMode").fill("Kendaraan dinas");
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    await expect(page.locator("#ssk-duty-review-total")).toHaveText(
      "Rp 550.000,00"
    );
    expect(await costLines(orderId)).toEqual([
      {
        component: "daily_allowance",
        quantity: "3.00",
        unit_price: "100000.00",
        amount: "300000.00"
      },
      {
        component: "transport",
        quantity: "1.00",
        unit_price: "250000.00",
        amount: "250000.00"
      }
    ]);
    expect(await orderByTitle(title)).toMatchObject({
      has_cost: true,
      depart_from: "Kantor Dinas Contoh",
      transport_mode: "Kendaraan dinas"
    });

    // TST-011-1: submitted, the order is in review, one round is written, and the
    // content is read-only.
    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Semua isian wajib sudah terisi"
    );
    // TST-078-10: nobody recorded this executor's rank and travel class. The screen
    // names them and the submission below goes through.
    await expect(page.locator("#ssk-duty-missing-positions")).toContainText(
      executors[0]!.name
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
    expect(await orderByTitle(title)).toMatchObject({
      status: "in_review",
      current_round: 1
    });
    expect(await countOf("awcms_ssk_duty_order_rounds", orderId)).toBe(1);

    // The database refuses a change of the frozen content from behind the screen.
    const refused = await world.sql`
      UPDATE awcms_ssk_duty_orders SET title = ${`${title} diubah`}
      WHERE tenant_id = ${world.tenantId} AND id = ${orderId}
    `.then(
      () => false,
      () => true
    );

    expect(refused).toBe(true);
    expect((await orderByTitle(title))?.title).toBe(title);
  });

  test("REQ-008 TST-008-2: a destination outside the dates is marked on its row and nothing is saved", async ({
    page
  }) => {
    const title = titleOf("Supervisi Tujuan Jauh");
    const orderId = await startDraft(page, title);

    await fillBasis(page, {
      basis: "Surat permintaan CONTOH/002",
      startsOn: "2027-05-12",
      endsOn: "2027-05-14"
    });
    await addExecutor(page, 0, true);
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();
    await fillDestinations(page, [
      {
        place: "Puskesmas Contoh 1",
        arrive: "2027-05-12",
        leave: "2027-05-12"
      },
      { place: "Puskesmas Contoh 2", arrive: "2027-05-15", leave: "2027-05-15" }
    ]);
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-dest-1-arriveOn")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-dest-0-arriveOn")).not.toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(await countOf("awcms_ssk_duty_order_destinations", orderId)).toBe(0);
  });

  test("REQ-006 TST-006-2: an order with no agenda and no basis lists the basis as missing and cannot be submitted", async ({
    page
  }) => {
    const title = titleOf("Supervisi Tanpa Dasar");
    const orderId = await startDraft(page, title);

    await step(page, "review");
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Dasar penugasan"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();
    expect(await orderByTitle(title)).toMatchObject({
      id: orderId,
      status: "draft"
    });
    expect(await countOf("awcms_ssk_duty_order_rounds", orderId)).toBe(0);
  });

  test("REQ-010 TST-010-1: a costed order that clashes with another costed order is named and cannot be submitted", async ({
    page
  }) => {
    // The first order of the same executor, submitted with a cost, 12 to 14 June.
    const firstTitle = titleOf("Supervisi Pertama Bentrok");
    await startDraft(page, firstTitle);
    await fillWizard(page, {
      basis: "Surat permintaan CONTOH/003",
      startsOn: "2027-06-12",
      endsOn: "2027-06-14",
      executor: 1,
      costs: true
    });
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    const first = await orderByTitle(firstTitle);

    expect(first?.status).toBe("in_review");

    // The second order, 14 to 16 June, with a cost, for the same person.
    const secondTitle = titleOf("Supervisi Kedua Bentrok");
    const secondId = await startDraft(page, secondTitle);
    await fillWizard(page, {
      basis: "Surat permintaan CONTOH/004",
      startsOn: "2027-06-14",
      endsOn: "2027-06-16",
      executor: 1,
      costs: true
    });

    await expect(page.locator("#ssk-duty-conflict-list")).toContainText(
      first!.tracking_code
    );
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();
    expect(await orderByTitle(secondTitle)).toMatchObject({
      id: secondId,
      status: "draft"
    });
    expect(await countOf("awcms_ssk_duty_order_rounds", secondId)).toBe(0);

    // TST-010-2: the same days with no cost on the second order are only a warning.
    const thirdTitle = titleOf("Supervisi Ketiga Tanpa Biaya");
    const thirdId = await startDraft(page, thirdTitle);
    await fillWizard(page, {
      basis: "Surat permintaan CONTOH/005",
      startsOn: "2027-06-14",
      endsOn: "2027-06-14",
      executor: 1,
      costs: false
    });
    await expect(page.locator("#ssk-duty-conflict-list")).toContainText(
      first!.tracking_code
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-submit-warnings")).toContainText(
      first!.tracking_code
    );
    expect(await orderByTitle(thirdTitle)).toMatchObject({
      id: thirdId,
      status: "in_review",
      has_cost: false
    });
  });

  test("REQ-034 TST-034-1: the letter office sees that the order has a cost and no figure", async ({
    page
  }) => {
    const title = titleOf("Supervisi Berbiaya Operator");
    await startDraft(page, title);
    await fillWizard(page, {
      basis: "Surat permintaan CONTOH/006",
      startsOn: "2027-07-12",
      endsOn: "2027-07-14",
      executor: 0,
      costs: true
    });
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    const order = await orderByTitle(title);

    await openOrder(page, operatorA, order!.id);
    await expect(page.locator("#ssk-duty-hascost")).toHaveText("Berbiaya");
    await expect(page.locator("#ssk-duty-cost-note")).toContainText(
      "ST ini berbiaya"
    );
    expect(await page.locator("#ssk-duty-panel").innerText()).not.toMatch(
      /Rp\s?\d/
    );
    // The numbers of the executors stay masked for the letter office as well.
    expect(await page.locator("body").innerText()).not.toContain(
      executors[0]!.employeeNo
    );

    // TST-034-2: finance of another health center does not find the order, or its costs.
    await openOrderRefused(page, financeB, order!.id);
  });

  test("REQ-079 TST-079-1, TST-079-5: a funding source that the dinas adds is chosen at a health center, and switched off before the submission it stops the order at its cost line", async ({
    page
  }) => {
    const added = `Dana Baru ${world.run}`;

    await signIn(page, world.admin);
    await page.goto("/admin/ssk-budget-codes");
    await page.locator("#ssk-budget-add").click();
    await page.locator("#ssk-budget-code").fill(added);
    await page.locator("#ssk-budget-name").fill("Sumber dana contoh");
    await page.locator("#ssk-budget-add-submit").click();
    await expect(page.locator("#ssk-budget-flash")).toContainText(added);

    const title = titleOf("Supervisi Sumber Dana Dinonaktifkan");
    const orderId = await startDraft(page, title);

    await fillWizard(page, {
      basis: "Surat permintaan CONTOH/007",
      startsOn: "2027-08-09",
      endsOn: "2027-08-10",
      executor: 0,
      costs: true,
      funding: added
    });
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();

    // Meanwhile the dinas switches the code off; the open page does not know it yet.
    await world.sql`
      UPDATE awcms_ssk_budget_codes
      SET status = 'inactive', row_version = row_version + 1
      WHERE tenant_id = ${world.tenantId} AND code = ${added}
    `;
    await page.locator("#ssk-duty-submit").click();

    const missing = page.locator(
      '#ssk-duty-missing [data-missing="line.0.fundingSource"]'
    );

    await expect(missing).toContainText(
      "Sumber dana baris biaya 1 tidak ada di daftar atau sudah tidak aktif."
    );
    expect(await orderByTitle(title)).toMatchObject({ status: "draft" });
    expect(await countOf("awcms_ssk_duty_order_rounds", orderId)).toBe(0);

    // The way back leads to the line; with a code of the list the order goes through.
    await missing.locator("button").click();
    for (const index of [0, 1]) {
      await page
        .locator(`#ssk-duty-line-${index}-fundingSource`)
        .selectOption(fundingSource);
    }
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    expect(await orderByTitle(title)).toMatchObject({
      status: "in_review",
      current_round: 1
    });
  });

  test("the controls follow the permissions: the letter office has no create link, and a user with no read key is shown the denial", async ({
    page
  }) => {
    await signIn(page, operatorA);
    await page.goto("/admin/ssk-duty-orders");
    await expect(page.locator("#ssk-duty-table")).toBeVisible();
    await expect(page.locator("#ssk-duty-create")).toHaveCount(0);

    const employee = await page.context().newPage();

    await signIn(employee, employeeA);
    await employee.goto("/admin/ssk-duty-orders");
    await expect(employee.locator("#ssk-duty-table")).toBeVisible();
    await expect(employee.locator("#ssk-duty-create")).toBeVisible();
    await employee.close();

    const outsider = await page.context().browser()!.newContext();
    const denied = await outsider.newPage();
    const url = process.env.E2E_BASE_URL ?? "http://localhost:4321";

    await outsider.addCookies([
      {
        name: "awcms_session",
        value: world.outsider.token,
        url,
        httpOnly: true
      },
      {
        name: "awcms_tenant_id",
        value: world.tenantId,
        url,
        httpOnly: true
      }
    ]);
    await denied.goto(`${url}/admin/ssk-duty-orders`);
    await expect(denied.locator("#ssk-duty-denied")).toBeVisible();
    await expect(denied.locator("#ssk-duty-table")).toHaveCount(0);
    await outsider.close();
  });
});

/** Opens an order the reader's scope does not reach: the screen says it is not found. */
async function openOrderRefused(page: Page, actor: SskActor, orderId: string) {
  await signIn(page, actor);
  await page.goto(`/admin/ssk-duty-orders/${orderId}`);
  await expect(page.locator("#ssk-duty-load-error")).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(/Rp\s?\d/);
}
