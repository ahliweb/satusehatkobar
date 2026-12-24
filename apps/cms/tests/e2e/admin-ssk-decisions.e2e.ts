/**
 * Stage 11.3 evidence of issue S1/17: the approval queue and review
 * (`/admin/ssk-approvals`, UI-07), the home screen (`/admin/ssk-home`,
 * UI-01) and the order detail's timeline and cancel control (`/admin/ssk-duty-orders/[id]`,
 * UI-06) against the REAL server and database, for REQ-011 to REQ-013, REQ-016 to
 * REQ-022 (TST-011-2 is proved by the integration tests, see below; TST-012-1,
 * TST-013-1, TST-013-3 to TST-013-5, TST-016-1, TST-017-1, TST-018-1, TST-018-2,
 * TST-019-1, TST-019-2, TST-020-1, TST-021-1, TST-021-2, TST-022-1, TST-022-2), for
 * REQ-005 the warning about an order that lasts longer than its agenda (TST-005-3,
 * TST-005-4), for REQ-082 a returned order on the home screen (TST-082-1), and for
 * REQ-077 the screens of an official without a second factor (TST-077-1; the API side
 * is `tests/integration/ssk-second-factor.integration.test.ts`).
 *
 * Every scenario drives the pages the way an employee and two officials do and then
 * reads the database to prove what the screen claims: which decision rows exist,
 * which state each step is in, which status the order has, and that a refusal left
 * nothing behind. The mock suite (`tests/ssk-mock/`) proves the screens' side of the
 * contract; this proves the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The unit of the world
 * that this file uses is the health laboratory (organization level `uptd`), because
 * no other spec of the suite publishes a flow for that level, so the two-step flow
 * seeded here is the only one in force for it. The officials are appointed in the
 * office register straight in the database, and the sessions are set as cookies.
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so the
 *   row level security policies and the guard triggers' actor-bound branches are not
 *   exercised: they are proved as the runtime role by
 *   `tests/integration/ssk-decision-db.integration.test.ts` and
 *   `ssk-decision-api.integration.test.ts`, which also carry the attacks that must
 *   fail (the creator, an executor, a second decision of one person, a person who
 *   does not hold the office today, a stale round: TST-011-2, TST-017-2, TST-018-1
 *   and TST-018-2 at the table level).
 * - A late step and the overlap warning are server computations proved by the
 *   integration tests; the screens only show what the server returns.
 * - The print form and the numbering are the next slices.
 *
 * Each scenario seeds what it needs with titles that carry the run id, so the file
 * can run twice against one database. The scenarios share one world, so the file
 * runs serially.
 */
import { test, expect, type Page } from "@playwright/test";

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
  "ssk.duty_orders.cancel",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.duty_submissions.create"
] as const;
/** An official: opens the queue; the right to decide comes from the office register. */
const OFFICIAL_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_costs.read",
  "ssk.duty_decisions.approve",
  "ssk.duty_decisions.reject"
] as const;
/** An official who may approve and return but not reject. */
const NO_REJECT_KEYS = OFFICIAL_KEYS.filter(
  (key) => key !== "ssk.duty_decisions.reject"
);

const REASON_RETURN = "Lengkapi dasar penugasan dengan nomor surat permintaan.";
const REASON_REJECT = "Penugasan tidak sesuai dengan agenda unit.";
const REASON_CANCEL = "Kegiatan dibatalkan oleh pemohon kegiatan.";

let world: SskWorld;
/** An employee of the laboratory: creates and submits the orders. */
let creator: SskActor;
/** Holds the head of the laboratory (step 1). */
let head: SskActor;
/** Holds the final approver of the laboratory in the capacity of Plt (step 2). */
let finalApprover: SskActor;
/** Holds the approve key but not the reject key, and holds no office. */
let bystander: SskActor;
/** Carries out every order here, and holds the permissions of an employee too. */
let executor: SskActor;

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);

  const lab = world.offices.lab;

  creator = await world.addActor({
    label: "dec-creator",
    displayName: `Pegawai Contoh Keputusan ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: lab
  });
  head = await world.addActor({
    label: "dec-head",
    displayName: `Pejabat Contoh Kepala ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });
  finalApprover = await world.addActor({
    label: "dec-final",
    displayName: `Pejabat Contoh Akhir ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });
  bystander = await world.addActor({
    label: "dec-bystander",
    displayName: `Pejabat Contoh Tanpa Jabatan ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: NO_REJECT_KEYS }],
    officeId: lab
  });
  executor = await world.addActor({
    label: "dec-exec",
    displayName: `Pelaksana Keputusan ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: lab
  });

  // The head of the laboratory is a definitive holder. The final approver holds the
  // office as Plt (the post is vacant), which the timeline must say (TST-017-1).
  await world.sql`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES
      (${world.tenantId}, ${world.units.lab}, 'unit_head', ${head.tenantUserId},
       'definitive', 'SK Contoh 01', '2026-01-01T00:00:00Z', NULL,
       ${world.admin.tenantUserId}),
      (${world.tenantId}, ${world.units.lab}, 'final_approver',
       ${finalApprover.tenantUserId}, 'acting_vacant', 'SK Contoh 02',
       '2026-01-01T00:00:00Z', '2099-01-01T00:00:00Z', ${world.admin.tenantUserId})
  `;

  // The flow of the laboratory's organization level: the head, then the final approver.
  await seedPublishedPolicy(world.sql, {
    tenantId: world.tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    orgLevel: "uptd",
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
});

test.afterAll(async () => {
  await world?.sql.end();
});

async function signIn(page: Page, actor: SskActor) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:4321";

  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url, httpOnly: true },
    { name: "awcms_tenant_id", value: world.tenantId, url, httpOnly: true }
  ]);
}

// ---- database ------------------------------------------------------------------

type OrderRow = {
  id: string;
  tracking_code: string;
  title: string;
  status: string;
  current_round: number;
};

async function orderByTitle(title: string): Promise<OrderRow> {
  const rows = (await world.sql`
    SELECT id, tracking_code, title, status, current_round
    FROM awcms_ssk_duty_orders
    WHERE tenant_id = ${world.tenantId} AND title = ${title}
    ORDER BY created_at DESC
  `) as OrderRow[];

  expect(rows.length).toBeGreaterThan(0);

  return { ...rows[0]! };
}

async function stepsOf(orderId: string, round: number) {
  const rows = (await world.sql`
    SELECT s.id, s.step_no, s.role_key, s.state
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    WHERE s.tenant_id = ${world.tenantId} AND s.duty_order_id = ${orderId}
      AND r.round_no = ${round}
    ORDER BY s.step_no
  `) as { id: string; step_no: number; role_key: string; state: string }[];

  return rows.map((row) => ({ ...row }));
}

async function decisionsOf(orderId: string) {
  const rows = (await world.sql`
    SELECT r.round_no, s.step_no, d.decision, d.reason, d.decided_by
    FROM awcms_ssk_approval_decisions d
    JOIN awcms_ssk_approval_steps s
      ON s.tenant_id = d.tenant_id AND s.id = d.step_id
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = d.tenant_id AND r.id = d.round_id
    WHERE d.tenant_id = ${world.tenantId} AND s.duty_order_id = ${orderId}
    ORDER BY r.round_no, s.step_no
  `) as {
    round_no: number;
    step_no: number;
    decision: string;
    reason: string | null;
    decided_by: string;
  }[];

  return rows.map((row) => ({ ...row }));
}

let sequence = 0;

function titleOf(label: string): string {
  sequence += 1;

  return `${label} ${world.run} ${sequence}`;
}

// ---- driving the wizard --------------------------------------------------------

/**
 * The creator drives the wizard of a draft, with one executor and no cost, up to its
 * last step. The dates differ per call, so two orders of the one executor never
 * overlap. With `agendaId` the draft is made from that agenda and takes its title.
 */
async function prepareOrder(
  page: Page,
  title: string,
  dates: { startsOn: string; endsOn: string },
  agendaId?: string
): Promise<void> {
  await signIn(page, creator);
  await page.goto(
    `/admin/ssk-duty-orders/new${agendaId ? `?agendaId=${agendaId}` : ""}`
  );
  await expect(page.locator("#ssk-dutynew-form")).toBeVisible();
  if (!agendaId) {
    await page.locator("#ssk-dutynew-unitId").selectOption(world.units.lab);
    await page.locator("#ssk-dutynew-title").fill(title);
  }
  await page.locator("#ssk-dutynew-submit").click();
  await page.waitForURL(/\/admin\/ssk-duty-orders\/[0-9a-f-]{36}$/);
  await expect(page.locator("#ssk-duty-panel")).toBeVisible();

  await page.locator("#ssk-duty-basisText").fill("Surat permintaan CONTOH/021");
  await page
    .locator("#ssk-duty-taskText")
    .fill("Melaksanakan pengambilan dan pemeriksaan contoh uji.");
  await page.locator("#ssk-duty-startsOn").fill(dates.startsOn);
  await page.locator("#ssk-duty-endsOn").fill(dates.endsOn);
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-members-form")).toBeVisible();

  await page.locator("#ssk-duty-staff-search").fill(executor.displayName);
  await page.locator("#ssk-duty-staff-submit").click();
  await expect(page.locator("#ssk-duty-staff-table")).toContainText(
    executor.displayName
  );
  await page.locator("[data-ssk-add-member]").first().click();
  await page.locator("[data-ssk-lead]").first().click();
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();

  await page.locator("#ssk-duty-add-dest").click();
  await page
    .locator("#ssk-duty-dest-0-placeText")
    .fill("Laboratorium Contoh Kabupaten");
  await page.locator("#ssk-duty-dest-0-arriveOn").fill(dates.startsOn);
  await page.locator("#ssk-duty-dest-0-leaveOn").fill(dates.endsOn);
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-costs-form")).toBeVisible();
  await page.locator("#ssk-duty-save").click();
  await expect(page.locator("#ssk-duty-review")).toBeVisible();
}

/** Submits the order that the wizard shows in its last step. */
async function submitPrepared(page: Page, title: string): Promise<OrderRow> {
  await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  await page.locator("#ssk-duty-submit").click();
  await expect(page.locator("#ssk-flash")).toContainText(
    "ST diajukan untuk ditinjau"
  );

  return orderByTitle(title);
}

async function submitOrder(
  page: Page,
  title: string,
  dates: { startsOn: string; endsOn: string }
): Promise<OrderRow> {
  await prepareOrder(page, title, dates);

  return submitPrepared(page, title);
}

/** Opens the review of the step the queue lists for this order, through its row. */
async function openReviewFrom(page: Page, actor: SskActor, order: OrderRow) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-approvals");
  const row = page.locator("#ssk-approval-table tbody tr", {
    hasText: order.tracking_code
  });

  await expect(row).toHaveCount(1);
  await row.locator("a").first().click();
  await expect(page.locator("#ssk-decide-form")).toBeVisible();
}

// ---- the scenarios -------------------------------------------------------------

test.describe("admin ssk decisions against the real server (issue S1/17)", () => {
  test.skip(!seeded, "needs E2E_TENANT_ID and DATABASE_URL");
  test.setTimeout(120_000);

  let order: OrderRow;
  let firstRoundStep: string;

  test("REQ-011, REQ-013 TST-018-1, TST-013-4 at the screen: the creator submits, the flow of the level is fixed and only the head's step opens, the creator reads who has the order now and is not offered the queue", async ({
    page
  }) => {
    const title = titleOf("Pengambilan Contoh Uji Keputusan");

    order = await submitOrder(page, title, {
      startsOn: "2027-08-02",
      endsOn: "2027-08-03"
    });

    expect(order.status).toBe("in_review");
    expect(order.current_round).toBe(1);
    // TST-013-4: the creator reads at the top who has it now, and since when.
    await expect(page.locator("#ssk-duty-holder")).toContainText(
      `Sekarang di meja: Atasan unit (${head.displayName}), sejak `
    );
    const steps = await stepsOf(order.id, 1);

    expect(
      steps.map((step) => [step.step_no, step.role_key, step.state])
    ).toEqual([
      [1, "unit_head", "open"],
      [2, "final_approver", "waiting"]
    ]);
    firstRoundStep = steps[0]!.id;

    // An employee who holds no decision key is told so; the sidebar does not offer
    // the screen either.
    await page.goto("/admin/ssk-approvals");
    await expect(page.locator("#ssk-approval-denied")).toBeVisible();
    await expect(page.locator("#ssk-approval-table")).toHaveCount(0);
    await expect(
      page.locator('a[href="/admin/ssk-approvals"]').first()
    ).toHaveCount(0);
  });

  test("REQ-021, REQ-022 TST-021-1, TST-021-2, TST-022-1, TST-022-2: the head sees the order in the queue and on the home screen, the final approver and an official who holds no office see nothing", async ({
    page
  }) => {
    await signIn(page, head);
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-count")).toContainText("1 menunggu");
    await expect(page.locator("#ssk-home-task-list a")).toHaveCount(1);
    await expect(page.locator("#ssk-home-task-list")).toContainText(
      order.tracking_code
    );
    await expect(page.locator("#ssk-home-task-list a")).toHaveAttribute(
      "href",
      `/admin/ssk-approvals?task=${firstRoundStep}`
    );
    await expect(
      page.locator('a[href="/admin/ssk-approvals"]').first()
    ).toBeVisible();

    await page.goto("/admin/ssk-approvals");
    const rows = page.locator("#ssk-approval-table tbody tr");

    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(order.tracking_code);
    await expect(rows.first()).toContainText(order.title);

    // The second step has not opened, so it is not the final approver's yet.
    await signIn(page, finalApprover);
    await page.goto("/admin/ssk-approvals");
    await expect(page.locator("#ssk-approval-body")).toContainText(
      "Tidak ada ST yang menunggu keputusan Anda."
    );
    await expect(page.locator("#ssk-approval-table")).toHaveCount(0);
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-body")).toContainText(
      "Tidak ada yang menunggu Anda."
    );
    await expect(page.locator("#ssk-home-task-list")).toHaveCount(0);

    // An official who holds the key but no office is not shown the order either.
    await signIn(page, bystander);
    await page.goto("/admin/ssk-approvals");
    await expect(page.locator("#ssk-approval-body")).toContainText(
      "Tidak ada ST yang menunggu keputusan Anda."
    );
    expect(await page.locator("body").innerText()).not.toContain(
      order.tracking_code
    );
  });

  test("REQ-019 TST-019-1, REQ-013 TST-013-1, TST-013-3, TST-013-5, REQ-082 TST-082-1: returning without a reason is refused and writes nothing, returning with one ends the round, the creator finds it on the home screen and reads who returned it and why, and the executor reads the same without a form", async ({
    page
  }) => {
    await openReviewFrom(page, head, order);

    // The reviewer sees what the creator submitted, and no amount of a free order.
    await expect(page.locator("#ssk-approval-which")).toContainText(
      "Atasan unit"
    );
    await expect(page.locator("#ssk-approval-content")).toContainText(
      order.title
    );
    await page.locator("#ssk-decide-return").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(await decisionsOf(order.id)).toEqual([]);

    await page.locator("#ssk-decide-reason").fill("pendek");
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-reason-error")).toBeVisible();
    expect(await decisionsOf(order.id)).toEqual([]);

    await page.locator("#ssk-decide-reason").fill(REASON_RETURN);
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Dikembalikan. Pembuat dapat membaca alasan Anda"
    );

    const decisions = await decisionsOf(order.id);

    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({
      round_no: 1,
      step_no: 1,
      decision: "return",
      reason: REASON_RETURN,
      decided_by: head.tenantUserId
    });
    expect((await orderByTitle(order.title)).status).toBe("returned");
    // Nothing of this round waits any longer.
    expect((await stepsOf(order.id, 1)).map((step) => step.state)).toEqual([
      "returned",
      "closed"
    ]);

    // It waits for its creator now, who reads the office, the reason and the time on the
    // timeline.
    await signIn(page, creator);
    await page.goto("/admin/ssk-home");
    await page
      .getByRole("link", { name: `Perbaiki ${order.title}`, exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/admin/ssk-duty-orders/${order.id}$`)
    );
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    // TST-013-3: the reason stands above the form, before anything is clicked.
    const why = page.locator("#ssk-duty-reason");

    await expect(why).toContainText("Dikembalikan Atasan unit pada ");
    await expect(why).toContainText(`Alasan: ${REASON_RETURN}`);
    await expect(why).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#ssk-duty-basics-form")).toBeVisible();
    await page.locator("#ssk-duty-step-review").click();
    await expect(page.locator("#ssk-duty-events-table")).toContainText(
      REASON_RETURN
    );
    await expect(page.locator("#ssk-duty-events-table")).toContainText(
      "Atasan unit"
    );

    // TST-013-5: an executor may do what every employee may, but this order is not
    // theirs: they read the same reason and get no form and no way to cancel it.
    await signIn(page, executor);
    await page.goto(`/admin/ssk-duty-orders/${order.id}`);
    await expect(page.locator("#ssk-duty-note")).toHaveText(
      "Hanya pembuatnya yang dapat mengubah ST ini."
    );
    await expect(page.locator("#ssk-duty-holder")).toHaveText(
      "Sekarang di meja: Pembuatnya"
    );
    await expect(why).toContainText(`Alasan: ${REASON_RETURN}`);
    await expect(page.locator("#ssk-duty-events-table")).toBeVisible();
    await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-cancel-open")).toHaveCount(0);
  });

  test("REQ-018 TST-018-2, REQ-020 TST-020-1, REQ-017 TST-017-1, REQ-016 TST-016-1: after the return the creator submits again, a step that was decided cannot be decided again, the two officials approve in order, the Plt is named, and the first round stays readable beside the second", async ({
    page
  }) => {
    // Submit again, with no change of content: the returned order is a draft again.
    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${order.id}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await page.locator("#ssk-duty-step-review").click();
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    expect(await orderByTitle(order.title)).toMatchObject({
      status: "in_review",
      current_round: 2
    });

    // TST-018-2: the head's step of the first round is decided; its link no longer
    // offers a form.
    await signIn(page, head);
    await page.goto(`/admin/ssk-approvals?task=${firstRoundStep}`);
    await expect(page.locator("#ssk-approval-gone")).toBeVisible();
    await expect(page.locator("#ssk-decide-form")).toHaveCount(0);

    // The head approves the second round: the final step opens.
    await openReviewFrom(page, head, order);
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toBeVisible();
    expect((await stepsOf(order.id, 2)).map((step) => step.state)).toEqual([
      "approved",
      "open"
    ]);
    expect((await orderByTitle(order.title)).status).toBe("in_review");

    // The head holds no second step in this round: the queue is empty for them now.
    await page.goto("/admin/ssk-approvals");
    await expect(page.locator("#ssk-approval-table")).toHaveCount(0);

    // The final approver (Plt) approves: the order is approved.
    await openReviewFrom(page, finalApprover, order);
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "persetujuan akhir"
    );
    expect((await orderByTitle(order.title)).status).toBe("approved");
    expect((await stepsOf(order.id, 2)).map((step) => step.state)).toEqual([
      "approved",
      "approved"
    ]);

    const decisions = await decisionsOf(order.id);

    expect(
      decisions.map((row) => [row.round_no, row.step_no, row.decision])
    ).toEqual([
      [1, 1, "return"],
      [2, 1, "approve"],
      [2, 2, "approve"]
    ]);

    // TST-020-1 and TST-017-1: the creator reads the first round's decision beside
    // the second round's steps, and the capacity of the final approver.
    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${order.id}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await expect(page.locator("#ssk-duty-events-table")).toContainText(
      REASON_RETURN
    );
    await expect(page.locator("#ssk-duty-steps-table")).toContainText("Plt");
    // The reason of the first round is history now; the letter office has the order.
    await expect(page.locator("#ssk-duty-reason")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-holder")).toContainText(
      "Sekarang di meja: Operator surat, sejak "
    );
  });

  test("REQ-019 TST-019-2: an official who may reject ends the order with a reason, and the creator reads it", async ({
    page
  }) => {
    const title = titleOf("Pengambilan Contoh Uji Ditolak");
    const second = await submitOrder(page, title, {
      startsOn: "2027-08-09",
      endsOn: "2027-08-10"
    });

    await openReviewFrom(page, head, second);
    await expect(page.locator("#ssk-decide-reject")).toBeVisible();

    await page.locator("#ssk-decide-reject").check();
    await page.locator("#ssk-decide-reason").fill(REASON_REJECT);
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Ditolak. ST berakhir di sini"
    );

    expect((await orderByTitle(title)).status).toBe("rejected");
    expect(
      (await decisionsOf(second.id)).map((row) => [
        row.step_no,
        row.decision,
        row.reason
      ])
    ).toEqual([[1, "reject", REASON_REJECT]]);
    expect((await stepsOf(second.id, 1)).map((step) => step.state)).toEqual([
      "rejected",
      "closed"
    ]);

    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${second.id}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await expect(page.locator("#ssk-duty-events-table")).toContainText(
      REASON_REJECT
    );
    await expect(page.locator("#ssk-duty-reason")).toContainText(
      "Ditolak Atasan unit pada "
    );
    await expect(page.locator("#ssk-duty-reason")).toContainText(REASON_REJECT);
  });

  test("REQ-012 TST-012-1: the creator cancels an order that is in review, the steps close and the order leaves the officials' queue", async ({
    page
  }) => {
    const title = titleOf("Pengambilan Contoh Uji Dibatalkan");
    const third = await submitOrder(page, title, {
      startsOn: "2027-08-16",
      endsOn: "2027-08-17"
    });

    await signIn(page, head);
    await page.goto("/admin/ssk-approvals");
    await expect(
      page.locator("#ssk-approval-table tbody tr", {
        hasText: third.tracking_code
      })
    ).toHaveCount(1);

    await signIn(page, creator);
    await page.goto(`/admin/ssk-duty-orders/${third.id}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await page.locator("#ssk-duty-cancel-open").click();
    await expect(page.locator("#ssk-cancel-dialog")).toBeVisible();
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-cancel-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect((await orderByTitle(title)).status).toBe("in_review");

    await page.locator("#ssk-cancel-reason").fill(REASON_CANCEL);
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText("ST dibatalkan");
    await expect(page.locator("#ssk-duty-reason")).toContainText(
      "Dibatalkan pembuatnya pada "
    );
    await expect(page.locator("#ssk-duty-reason")).toContainText(REASON_CANCEL);

    expect((await orderByTitle(title)).status).toBe("cancelled");
    expect((await stepsOf(third.id, 1)).map((step) => step.state)).toEqual([
      "closed",
      "closed"
    ]);

    await signIn(page, head);
    await page.goto("/admin/ssk-approvals");
    await expect(page.locator("#ssk-approval-body")).toContainText(
      "Tidak ada ST yang menunggu keputusan Anda."
    );
  });

  test("an official who holds the key but no office is shown nothing to decide, and a decision sent from behind the screen is refused and writes nothing", async ({
    page
  }) => {
    const title = titleOf("Pengambilan Contoh Uji Tanpa Jabatan");
    const fourth = await submitOrder(page, title, {
      startsOn: "2027-08-23",
      endsOn: "2027-08-24"
    });
    const steps = await stepsOf(fourth.id, 1);

    // The bystander holds the key but no office: the review has nothing to offer.
    await signIn(page, bystander);
    await page.goto(`/admin/ssk-approvals?task=${steps[0]!.id}`);
    await expect(page.locator("#ssk-approval-gone")).toBeVisible();
    await expect(page.locator("#ssk-decide-form")).toHaveCount(0);

    // Calling the API from behind the screen is refused and writes nothing.
    const refused = await page.request.post(
      `/api/v1/ssk/approval-tasks/${steps[0]!.id}/decisions`,
      {
        headers: { "Idempotency-Key": `e2e-${world.run}-${sequence}` },
        data: {
          decision: "approve",
          contentSha256: "0".repeat(64)
        }
      }
    );

    expect([403, 404, 409]).toContain(refused.status());
    expect(await decisionsOf(fourth.id)).toEqual([]);
    expect((await orderByTitle(title)).status).toBe("in_review");
  });

  test("REQ-005 TST-005-3, TST-005-4: an order that lasts longer than its agenda is warned about before it is submitted and in the review, which asks for no agenda, and is approved", async ({
    page
  }) => {
    const title = titleOf("Pengambilan Contoh Uji Lebih Lama");
    // 30 August 00:30 to 31 August 12:00 in WIB; in UTC the first is the 29th.
    const rows = (await world.sql`
      INSERT INTO awcms_ssk_agendas
        (tenant_id, unit_id, title, description, starts_at, ends_at, location_text,
         created_by)
      VALUES (${world.tenantId}, ${world.units.lab}, ${title}, 'Uraian contoh',
              '2027-08-29T17:30:00Z'::timestamptz, '2027-08-31T05:00:00Z'::timestamptz,
              'Aula Contoh', ${creator.tenantUserId})
      RETURNING id
    `) as { id: string }[];
    const agendaId = rows[0]!.id;

    for (const status of ["proposed", "confirmed"]) {
      await world.sql`
        UPDATE awcms_ssk_agendas SET status = ${status}, row_version = row_version + 1
        WHERE tenant_id = ${world.tenantId} AND id = ${agendaId}
      `;
    }

    const warning = page.locator("#ssk-duty-longer");
    const bothPeriods =
      "Agenda 30 Agustus 2027 - 31 Agustus 2027 (2 hari), ST ini 30 Agustus 2027 - 3 September 2027 (5 hari).";

    await prepareOrder(
      page,
      title,
      { startsOn: "2027-08-30", endsOn: "2027-09-03" },
      agendaId
    );
    await expect(warning).toContainText("Lebih lama dari agendanya");
    await expect(warning).toContainText(bothPeriods);
    const longer = await submitPrepared(page, title);

    // The order brings the period: an official who may not open the agenda is warned too.
    const agendaReads: string[] = [];

    page.on("request", (request) => {
      if (request.url().includes("/api/v1/ssk/agendas"))
        agendaReads.push(request.url());
    });
    await openReviewFrom(page, head, longer);
    await expect(warning).toContainText("Lebih lama dari agendanya");
    await expect(warning).toContainText(bothPeriods);
    expect(agendaReads).toEqual([]);
    await expect(page.locator("#ssk-duty-agenda-period")).toHaveText(
      "30 Agustus 2027 - 31 Agustus 2027"
    );

    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Disetujui."
    );
    expect(await decisionsOf(longer.id)).toMatchObject([
      { round_no: 1, step_no: 1, decision: "approve" }
    ]);
  });

  test("REQ-077 TST-077-1 at the screen: an official without a second factor is pointed to the account screen, on the queue and on the home screen", async ({
    page
  }) => {
    const unenrolled = await world.addActor({
      label: "dec-nofactor",
      displayName: `Pejabat Contoh Tanpa Faktor ${world.run}`,
      roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
      officeId: world.offices.lab,
      secondFactor: false
    });

    // The queue's entry permission needs the factor. The screen is refused, on
    // its usual hook, and says how to get in instead of "not allowed".
    await signIn(page, unenrolled);
    await page.goto("/admin/ssk-approvals");

    const notice = page.locator("#ssk-approval-denied");

    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("data-variant", "screen");
    await expect(notice.locator("a")).toHaveAttribute("href", "/admin/account");
    await expect(page.locator("#ssk-approval-root")).toHaveCount(0);

    // The link ends where the factor is set up, not at a dead end.
    await notice.locator("a").click();
    await expect(page).toHaveURL(/\/admin\/account$/);
    await expect(page.locator("#account-mfa-enrol")).toBeVisible();

    // The home screen needs no such permission. It opens, and the notice says why
    // the tasks are missing.
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-root")).toBeVisible();
    await expect(page.locator("#ssk-second-factor-notice")).toHaveAttribute(
      "data-variant",
      "actions"
    );
    // The list of waiting decisions is not offered: the API would refuse it.
    // The screen says the list is withheld, never that nothing waits.
    await expect(page.locator("#ssk-home-root")).toHaveAttribute(
      "data-capabilities",
      /"tasks":false/
    );
    await expect(page.locator("#ssk-home-tasks-hidden")).toBeVisible();

    // The unit screen hides nothing of an official's (its controls are the
    // administrator's), so enrolling would reveal nothing there: no notice.
    await page.goto("/admin/ssk-units");
    await expect(page.locator("#ssk-master-data-root")).toBeVisible();
    await expect(page.locator("#ssk-second-factor-notice")).toHaveCount(0);

    // The API refuses the queue with the code the contract declares.
    const refused = await page.request.get("/api/v1/ssk/approval-tasks");

    expect(refused.status()).toBe(403);
    // `not_enrolled`, not `enrolment_unavailable`: this server lets a person enrol.
    expect((await refused.json()).error).toMatchObject({
      code: "MFA_ENROLMENT_REQUIRED",
      details: { reason: "not_enrolled" }
    });

    // An official with a factor sees no notice.
    await signIn(page, head);
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-root")).toHaveAttribute(
      "data-capabilities",
      /"tasks":true/
    );
    await expect(page.locator("#ssk-second-factor-notice")).toHaveCount(0);
  });
});
