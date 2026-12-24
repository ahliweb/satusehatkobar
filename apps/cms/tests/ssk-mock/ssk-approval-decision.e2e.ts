/**
 * Stage 11.1 evidence of issue S1/14: the screen side of TST-005-3 and TST-005-4 and
 * of every scenario of REQ-011 (TST-011-2), REQ-012 (TST-012-1, TST-012-2), REQ-013
 * (TST-013-1 to TST-013-5), REQ-014 (TST-014-1, TST-014-2), REQ-015 (TST-015-1, TST-015-2), REQ-040
 * (TST-040-1, TST-040-2, TST-040-3), REQ-016 (TST-016-2), REQ-017 (TST-017-1,
 * TST-017-2), REQ-018 (TST-018-1, TST-018-2), REQ-019 (TST-019-1, TST-019-2),
 * REQ-020 (TST-020-1, TST-020-2) and REQ-021 (TST-021-1, TST-021-2) runs in a real
 * browser against the mock generated from the contract (`tools/ssk/mock.ts`), through
 * the harness pages `/approvals` (UI-07) and `/duty-order?id=...` (the preview of UI-05
 * and the timeline and cancel of UI-06). The home screen (REQ-022) is in
 * `ssk-home.e2e.ts`.
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: the request it sends, what it shows for the answer, and what it refuses
 * to send. An answer the mock would not give (a returned order, a refusal such as
 * `SELF_DECISION`) is reached by making the harness answer the next matching request
 * with the body the test gives it. What the server and the database do with each
 * rule (which policy version is in force on the day of submission, the skip rules,
 * who holds an office on the day of the decision, the separation of duties, the
 * order of the queue) is proved in stages 11.2 and 11.3; those scenarios appear here
 * only by what the screen shows, sends or refuses to send.
 *
 * Covered by an earlier suite and not repeated: TST-011-1 (the freeze after submit,
 * `ssk-duty-order.e2e.ts`), TST-016-1 (a final step with a condition is refused at
 * publication, `ssk-approval-template.e2e.ts`) and the Plt or Plh capacity of an
 * office holder on UI-10 (`ssk-master-data.e2e.ts`).
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal scroll
 * at 360 px on the queue, the review, the cancel dialog, the preview and the timeline.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";
import { expectInView } from "./helpers";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const UNIT_A = ID(101);
const ORDER = ID(501);
const TASK = ID(601);
const HASH = "3f1c0a5e7b2d4896a0c1e2f3048576b9d8c7a6f5e4d3c2b1a09f8e7d6c5b4a39";
const ORDERS = "/api/v1/ssk/duty-orders";
const ORDER_PATH = `${ORDERS}/${ORDER}`;
const TASKS = "/api/v1/ssk/approval-tasks";
const TASK_DECIDE = `${TASKS}/${TASK}/decisions`;
const TIMELINE = `${ORDER_PATH}/timeline`;
const PREVIEW = `${ORDER_PATH}/approval-preview`;
const CONFLICTS = "/api/v1/ssk/duty-conflicts";
const REASON = "Tujuan belum jelas, tolong lengkapi dasar penugasan.";

const MEMBER_1 = {
  id: ID(401),
  employmentId: ID(301),
  name: "Pegawai Contoh 01",
  nipMasked: "••••••••••••••0001",
  rankGrade: "Penata, III/c",
  positionTitle: "Pengelola Program Contoh",
  unitName: "Bidang Contoh A",
  isLead: true
};
const MEMBER_2 = {
  ...MEMBER_1,
  id: ID(402),
  employmentId: ID(302),
  name: "Pegawai Contoh 02",
  nipMasked: "••••••••••••••0002",
  isLead: false
};

function order(over: Record<string, unknown> = {}) {
  return {
    id: ORDER,
    trackingCode: "ST-7K3QF",
    unit: {
      id: UNIT_A,
      name: "Bidang Contoh A",
      orgLevel: "dinas",
      letterCode: "BID-A"
    },
    agendaId: ID(201),
    agendaPeriod:
      over.agendaId === null
        ? null
        : { startsOn: "2027-02-12", endsOn: "2027-02-14" },
    title: "Supervisi imunisasi di Puskesmas Contoh 1",
    taskText: "Melaksanakan supervisi pencatatan imunisasi.",
    basisText: "Dasar contoh",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: [MEMBER_1],
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-13"
      }
    ],
    hasCost: true,
    status: "in_review",
    currentRound: 1,
    activeStep: null,
    createdByMe: true,
    rowVersion: 5,
    ...over
  };
}

function costs() {
  return {
    lines: [
      {
        id: ID(451),
        memberId: MEMBER_1.id,
        component: "daily_allowance",
        fundingSource: "CONTOH-A",
        accountCode: null,
        quantity: "3.00",
        unitLabel: "hari",
        unitPrice: "100000.00",
        amount: "300000.00"
      }
    ],
    total: "300000.00",
    departFrom: "Kantor Dinas Contoh",
    transportMode: "Kendaraan dinas",
    rowVersion: 5
  };
}

function task(over: Record<string, unknown> = {}) {
  return {
    id: TASK,
    dutyOrder: {
      id: ORDER,
      trackingCode: "ST-7K3QF",
      title: "Supervisi imunisasi di Puskesmas Contoh 1",
      unitName: "Bidang Contoh A",
      startsOn: "2027-02-12",
      endsOn: "2027-02-14",
      memberCount: 1,
      hasCost: true,
      status: "in_review",
      activeRoleLabel: "Sekretaris Dinas"
    },
    stepNo: 2,
    roleLabel: "Sekretaris Dinas",
    openedAt: "2027-02-01T03:12:00Z",
    isLate: false,
    contentSha256: HASH,
    hasOverlapWarning: false,
    ...over
  };
}

type StepOver = Record<string, unknown>;

function step(stepNo: number, over: StepOver = {}) {
  return {
    stepNo,
    roleKey: "unit_head",
    roleLabel: "Kepala Bidang Contoh A",
    unitName: "Bidang Contoh A",
    holderName: "Pejabat Contoh 01",
    capacity: "definitive",
    state: "waiting",
    skipReason: null,
    isFinal: false,
    ...over
  };
}

const ok = (data: unknown) => ({
  success: true,
  data,
  meta: { correlationId: "corr-mock" }
});

async function forceBody(
  page: Page,
  method: string,
  path: string,
  status: number,
  body: unknown
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, response: { status, body } }
  });
}

async function forceError(
  page: Page,
  method: string,
  path: string,
  status: number,
  code: string,
  details: Record<string, unknown> = {}
) {
  await forceBody(page, method, path, status, {
    success: false,
    error: { code, message: "Pesan server yang tidak ditampilkan.", details },
    meta: { correlationId: "corr-mock" }
  });
}

async function requests(page: Page): Promise<HarnessRequest[]> {
  return (await page.request.get(`${harness.origin}/__harness/log`)).json();
}

const only = (log: HarnessRequest[], method: string, path: string) =>
  log.filter((entry) => entry.method === method && entry.path === path);

async function forceTasks(page: Page, items: unknown[]) {
  await forceBody(page, "GET", TASKS, 200, ok({ items, nextCursor: null }));
}

async function forceTimeline(
  page: Page,
  steps: unknown[],
  events: unknown[] = [],
  changedSections: string[] = []
) {
  await forceBody(
    page,
    "GET",
    TIMELINE,
    200,
    ok({ steps, events, changedSections })
  );
}

/** Opens the review of one step: the task list, the order, the timeline and the costs. */
async function openReview(
  page: Page,
  options: {
    task?: Record<string, unknown>;
    order?: Record<string, unknown>;
    timeline?: { steps?: unknown[]; events?: unknown[]; changed?: string[] };
    query?: string;
  } = {}
) {
  await forceTasks(page, [task(options.task)]);
  await forceBody(page, "GET", ORDER_PATH, 200, ok(order(options.order)));
  await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
  await forceTimeline(
    page,
    options.timeline?.steps ?? [step(1, { state: "approved" }), step(2)],
    options.timeline?.events ?? [],
    options.timeline?.changed ?? []
  );
  await page.goto(
    `${harness.origin}/approvals?task=${TASK}${options.query ?? ""}`
  );
  await expect(page.locator("#ssk-decide-form")).toBeVisible();
}

/* ------------------------------------------------------------------ UI-07: the queue */

test.describe("UI-07: the queue", () => {
  const row = (n: number, over: Record<string, unknown> = {}) =>
    task({
      id: ID(600 + n),
      dutyOrder: {
        ...task().dutyOrder,
        id: ID(500 + n),
        trackingCode: `ST-0000${n}`
      },
      ...over
    });

  test("TST-021-1: shows the four orders in the order the server gave, the longest waiting first, and nothing else", async ({
    page
  }) => {
    await forceTasks(page, [
      row(1, { isLate: true, openedAt: "2027-01-28T01:00:00Z" }),
      row(2),
      row(3),
      row(4, { hasOverlapWarning: true })
    ]);
    await page.goto(`${harness.origin}/approvals`);

    const rows = page.locator("#ssk-approval-table tbody tr");

    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toContainText("ST-00001");
    await expect(rows.nth(3)).toContainText("ST-00004");
    await expect(rows.nth(0)).toContainText("28 Januari 2027, 08.00 WIB");
    // REQ-021: late is marked, and there is no way to hurry or skip a step.
    await expect(rows.nth(0)).toContainText("Terlambat");
    await expect(rows.nth(1)).not.toContainText("Terlambat");
    await expect(rows.nth(3)).toContainText("Bentrok dengan ST lain");
    await expect(page.locator("#ssk-approval-body button")).toHaveCount(0);
    await expect(rows.nth(1).locator("a").first()).toHaveAttribute(
      "href",
      `/approvals?task=${ID(602)}`
    );
    const [read] = only(await requests(page), "GET", TASKS);

    expect(read?.query).toBe("");
  });

  test("TST-021-2: an empty queue says that no duty order is waiting", async ({
    page
  }) => {
    await forceTasks(page, []);
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-body")).toContainText(
      "Tidak ada ST yang menunggu keputusan Anda."
    );
    await expect(page.locator("#ssk-approval-table")).toHaveCount(0);
  });

  test("a queue that cannot be read says so and offers a retry", async ({
    page
  }) => {
    await forceError(page, "GET", TASKS, 500, "INTERNAL_ERROR");
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-body [role=alert]")).toContainText(
      "Persetujuan tidak dapat dimuat"
    );
    await page.locator("[data-ssk-retry-queue]").click();
    await expect(page.locator("#ssk-approval-table")).toBeVisible();
  });

  test("a refused reader is told so, not shown an empty queue", async ({
    page
  }) => {
    await forceError(page, "GET", TASKS, 403, "ACCESS_DENIED");
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-body [role=alert]")).toContainText(
      "tidak berwenang"
    );
    await expect(page.locator("#ssk-approval-table")).toHaveCount(0);
  });

  test("TST-077-1: a queue refused for want of a second factor says how to get in", async ({
    page
  }) => {
    await forceError(page, "GET", TASKS, 403, "MFA_ENROLMENT_REQUIRED");
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-body [role=alert]")).toHaveText(
      "Layar ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu buka kembali layar ini."
    );
    // The factor was set up in another tab: the retry reads the queue.
    await page.locator("[data-ssk-retry-queue]").click();
    await expect(page.locator("#ssk-approval-table")).toBeVisible();
  });

  test("more rows are asked for with the cursor of the server", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      TASKS,
      200,
      ok({ items: [row(1)], nextCursor: "cursor-2" })
    );
    await page.goto(`${harness.origin}/approvals`);
    await forceTasks(page, [row(2)]);
    await page.locator("[data-ssk-more]").click();
    await expect(page.locator("#ssk-approval-table tbody tr")).toHaveCount(2);
    const log = only(await requests(page), "GET", TASKS);

    expect(log.at(-1)?.query).toContain("cursor=cursor-2");
  });
});

/* ------------------------------------------------------------------ UI-07: the review and the decision */

test.describe("UI-07: the review and the decision", () => {
  test("shows the order as submitted, the step to decide and the round, and the costs to a reader who may read them", async ({
    page
  }) => {
    await openReview(page);

    await expect(page.locator("#ssk-approval-which")).toContainText(
      "Anda memutuskan langkah 2: Sekretaris Dinas."
    );
    await expect(page.locator("#ssk-approval-which")).toContainText(
      "Putaran 1"
    );
    await expect(
      page.locator("#ssk-duty-title, #ssk-duty-summary")
    ).toContainText("Supervisi imunisasi di Puskesmas Contoh 1");
    await expect(page.locator("#ssk-duty-members-table")).toContainText(
      "Pegawai Contoh 01"
    );
    await expect(page.locator("#ssk-duty-members-table")).toContainText(
      "••••••••••••••0001"
    );
    await expect(page.locator("#ssk-duty-total")).toContainText("300.000");
    await expect(page.locator("#ssk-duty-steps-table")).toContainText(
      "Kepala Bidang Contoh A"
    );
    await expect(page.locator("#ssk-decide-form")).toHaveAttribute(
      "data-task",
      TASK
    );
  });

  test("TST-005-3, TST-005-4: an order that lasts longer than its agenda is warned about above its content, with the dates and the days of both, and can still be decided", async ({
    page
  }) => {
    await openReview(page, { order: { endsOn: "2027-02-16" } });

    const warning = page.locator("#ssk-duty-longer");

    await expect(warning).toContainText("Lebih lama dari agendanya");
    await expect(warning).toContainText(
      "Agenda 12 Februari 2027 - 14 Februari 2027 (3 hari), ST ini 12 Februari 2027 - 16 Februari 2027 (5 hari)."
    );
    expect(
      await warning.evaluate((node) =>
        Boolean(
          node.compareDocumentPosition(
            document.querySelector("#ssk-approval-content")!
          ) & Node.DOCUMENT_POSITION_FOLLOWING
        )
      )
    ).toBe(true);
    await expect(page.locator("#ssk-duty-agenda-period")).toHaveText(
      "12 Februari 2027 - 14 Februari 2027"
    );
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Disetujui. Berikutnya: Verifikator Keuangan."
    );
    expect(only(await requests(page), "POST", TASK_DECIDE)).toHaveLength(1);
  });

  test("TST-005-3, TST-005-4: an order that keeps to its agenda shows the dates of the agenda and no warning; one without an agenda shows neither", async ({
    page
  }) => {
    await openReview(page);
    await expect(page.locator("#ssk-duty-agenda-period")).toHaveText(
      "12 Februari 2027 - 14 Februari 2027"
    );
    await expect(page.locator("#ssk-duty-longer")).toHaveCount(0);

    await openReview(page, {
      order: { agendaId: null, endsOn: "2027-02-16" }
    });
    await expect(page.locator("#ssk-duty-period")).toContainText(
      "16 Februari 2027"
    );
    await expect(page.locator("#ssk-duty-agenda-period")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-longer")).toHaveCount(0);
  });

  test("a reader without the cost permission reads no amount and the screen asks for none", async ({
    page
  }) => {
    await openReview(page, { query: "&without=costsRead" });

    await expect(page.locator("#ssk-duty-cost-note")).toContainText("berbiaya");
    await expect(page.locator("#ssk-duty-total")).toHaveCount(0);
    expect(
      only(await requests(page), "GET", `${ORDER_PATH}/costs`)
    ).toHaveLength(0);
  });

  test("a step that no longer waits for the reader says so and offers the way back", async ({
    page
  }) => {
    await forceTasks(page, []);
    await page.goto(`${harness.origin}/approvals?task=${TASK}`);
    await expect(page.locator("#ssk-approval-gone")).toContainText(
      "tidak lagi menunggu Anda"
    );
    await expect(page.locator("#ssk-approval-back")).toHaveAttribute(
      "href",
      "/approvals"
    );
    await expect(page.locator("#ssk-decide-form")).toHaveCount(0);
  });

  test("TST-020-2: the parts that changed since the previous round are marked, and only those", async ({
    page
  }) => {
    await openReview(page, {
      task: {},
      timeline: { changed: ["members", "costs"] }
    });

    await expect(page.locator("#ssk-approval-changed")).toContainText(
      "Anggota, Biaya"
    );
    await expect(page.locator("#ssk-duty-members-heading")).toContainText(
      "Berubah sejak putaran sebelumnya"
    );
    await expect(page.locator("#ssk-duty-costs-heading")).toContainText(
      "Berubah sejak putaran sebelumnya"
    );
    await expect(
      page.locator("#ssk-duty-destinations-heading")
    ).not.toContainText("Berubah sejak putaran sebelumnya");
    await expect(page.locator("#ssk-duty-summary")).not.toContainText(
      "Berubah sejak putaran sebelumnya"
    );
  });

  test("a first round marks nothing as changed", async ({ page }) => {
    await openReview(page);
    await expect(page.locator("#ssk-approval-changed")).toHaveCount(0);
  });

  test("approving sends the decision and the fingerprint of the round that was read, with no reason", async ({
    page
  }) => {
    await openReview(page);
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();

    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Disetujui. Berikutnya: Verifikator Keuangan."
    );
    await expectInView(page.locator("#ssk-approval-flash"));
    const [post] = only(await requests(page), "POST", TASK_DECIDE);

    expect(post?.body).toEqual({ decision: "approve", contentSha256: HASH });
    expect(post?.idempotencyKey).toBeTruthy();
    await expect(page.locator("#ssk-decide-form")).toHaveCount(0);
    await expect(page.locator("#ssk-approval-back")).toBeVisible();
  });

  test("the final approval says that the duty order is approved", async ({
    page
  }) => {
    await openReview(page);
    await forceBody(
      page,
      "POST",
      TASK_DECIDE,
      200,
      ok({ dutyOrderStatus: "approved", nextRoleLabel: null })
    );
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "persetujuan akhir"
    );
  });

  test("TST-019-1: returning without a reason is refused on the field and nothing is sent", async ({
    page
  }) => {
    await openReview(page);
    await page.locator("#ssk-decide-return").check();
    await page.locator("#ssk-decide-send").click();

    await expect(page.locator("#ssk-decide-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-decide-reason-error")).toBeVisible();
    await expect(page.locator("#ssk-decide-summary")).toBeVisible();
    expect(only(await requests(page), "POST", TASK_DECIDE)).toHaveLength(0);

    // Nine characters are not a reason either.
    await page.locator("#ssk-decide-reason").fill("terlalu s");
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-reason-error")).toBeVisible();
    expect(only(await requests(page), "POST", TASK_DECIDE)).toHaveLength(0);
  });

  test("TST-019-1: returning with a reason sends it, and the creator is told it can submit again", async ({
    page
  }) => {
    await openReview(page);
    await forceBody(
      page,
      "POST",
      TASK_DECIDE,
      200,
      ok({ dutyOrderStatus: "returned", nextRoleLabel: null })
    );
    await page.locator("#ssk-decide-return").check();
    await page.locator("#ssk-decide-reason").fill(REASON);
    await page.locator("#ssk-decide-send").click();

    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Dikembalikan. Pembuat dapat membaca alasan Anda"
    );
    const [post] = only(await requests(page), "POST", TASK_DECIDE);

    expect(post?.body).toEqual({
      decision: "return",
      reason: REASON,
      contentSha256: HASH
    });
  });

  test("TST-019-2: rejecting with a reason ends the duty order and says the creator can read why", async ({
    page
  }) => {
    await openReview(page);
    await forceBody(
      page,
      "POST",
      TASK_DECIDE,
      200,
      ok({ dutyOrderStatus: "rejected", nextRoleLabel: null })
    );
    await page.locator("#ssk-decide-reject").check();
    await page.locator("#ssk-decide-reason").fill(REASON);
    await page.locator("#ssk-decide-send").click();

    await expect(page.locator("#ssk-approval-flash")).toContainText(
      "Ditolak. ST berakhir di sini"
    );
    const [post] = only(await requests(page), "POST", TASK_DECIDE);

    expect(post?.body).toEqual({
      decision: "reject",
      reason: REASON,
      contentSha256: HASH
    });
  });

  test("choosing nothing is refused and nothing is sent", async ({ page }) => {
    await openReview(page);
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-choice-error")).toContainText(
      "Pilih keputusan"
    );
    expect(only(await requests(page), "POST", TASK_DECIDE)).toHaveLength(0);
  });

  test("a reader who may not reject is not offered Reject", async ({
    page
  }) => {
    await openReview(page, { query: "&without=reject" });
    await expect(page.locator("#ssk-decide-approve")).toBeVisible();
    await expect(page.locator("#ssk-decide-return")).toBeVisible();
    await expect(page.locator("#ssk-decide-reject")).toHaveCount(0);
  });

  test("TST-011-2: a decision on a round that was submitted again is refused, and the review is read again", async ({
    page
  }) => {
    await openReview(page);
    await forceError(page, "POST", TASK_DECIDE, 409, "STALE_ROUND");
    await forceTasks(page, [task({ contentSha256: "b".repeat(64) })]);
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();

    await expect(page.locator("#ssk-approval-problem")).toContainText(
      "diajukan ulang sejak Anda membukanya"
    );
    await expectInView(page.locator("#ssk-approval-problem"));
    // The review was loaded again with the new fingerprint; nothing was decided.
    await expect(page.locator("#ssk-decide-form")).toBeVisible();
    expect(only(await requests(page), "GET", TASKS).length).toBeGreaterThan(1);
    await forceBody(
      page,
      "POST",
      TASK_DECIDE,
      200,
      ok({
        dutyOrderStatus: "in_review",
        nextRoleLabel: "Verifikator Keuangan"
      })
    );
    await page.locator("#ssk-decide-approve").check();
    await page.locator("#ssk-decide-send").click();
    const posts = only(await requests(page), "POST", TASK_DECIDE);

    expect(posts.at(-1)?.body).toEqual({
      decision: "approve",
      contentSha256: "b".repeat(64)
    });
  });

  const REFUSALS: [string, number, string, string][] = [
    [
      "TST-018-1: the creator or an executor is told another official has to decide",
      403,
      "SELF_DECISION",
      "Anda pembuat atau pelaksana ST ini"
    ],
    [
      "TST-017-2: an official whose term has ended is told they no longer hold the office",
      403,
      "NOT_OFFICE_HOLDER",
      "tidak sedang memegang jabatan langkah ini"
    ],
    [
      "TST-018-2: a second step of the same person is refused as already decided",
      409,
      "ALREADY_DECIDED",
      "sudah diputuskan"
    ],
    [
      "a reader whose key was withdrawn is told they are not allowed",
      403,
      "ACCESS_DENIED",
      "tidak berwenang"
    ],
    [
      "TST-077-1: an official who has no second factor any more is pointed to My account",
      403,
      "MFA_ENROLMENT_REQUIRED",
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    ]
  ];

  for (const [name, status, code, words] of REFUSALS) {
    test(name, async ({ page }) => {
      await openReview(page);
      await forceError(page, "POST", TASK_DECIDE, status, code);
      await page.locator("#ssk-decide-approve").check();
      await page.locator("#ssk-decide-send").click();

      await expect(page.locator("#ssk-approval-problem")).toContainText(words);
      // The review stays; the reader can read it again.
      await expect(page.locator("#ssk-decide-form")).toBeVisible();
    });
  }

  test("a reason that the server finds too short is shown on the field", async ({
    page
  }) => {
    await openReview(page);
    await forceError(page, "POST", TASK_DECIDE, 400, "VALIDATION_ERROR", {
      fields: [{ field: "reason", message: "x" }]
    });
    await page.locator("#ssk-decide-return").check();
    await page.locator("#ssk-decide-reason").fill(REASON);
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-reason-error")).toBeVisible();
  });

  test("TST-020-1: the timeline keeps the decision of round 1 readable beside the steps of round 2", async ({
    page
  }) => {
    await openReview(page, {
      task: { stepNo: 1, roleLabel: "Kepala Bidang Contoh A" },
      timeline: {
        steps: [step(1, { state: "open" }), step(2), step(3)],
        events: [
          {
            at: "2027-02-01T03:12:00Z",
            kind: "decision",
            round: 1,
            actorLabel: "Sekretaris Dinas",
            summary: "Dikembalikan",
            reason: REASON
          },
          {
            at: "2027-02-03T02:00:00Z",
            kind: "submitted",
            round: 2,
            actorLabel: "Pembuat ST",
            summary: "Diajukan ulang",
            reason: null
          }
        ],
        changed: ["destinations"]
      }
    });

    const events = page.locator("#ssk-duty-events-table tbody tr");

    await expect(events).toHaveCount(2);
    await expect(page.locator("#ssk-duty-events-table thead")).toContainText(
      "Putaran"
    );
    await expect(events.nth(0).locator("td").nth(1)).toHaveText("1");
    await expect(events.nth(1).locator("td").nth(1)).toHaveText("2");
    await expect(events.nth(0)).toContainText(REASON);
    await expect(events.nth(1)).toContainText("Diajukan ulang");
    const steps = page.locator("#ssk-duty-steps-table tbody tr");

    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText("Menunggu keputusan");
  });
});

/* ------------------------------------------------------------------ UI-06: timeline and cancel */

/** Opens the duty order screen on one order. The timeline is forced before this. */
async function openOrder(
  page: Page,
  over: Record<string, unknown>,
  query = ""
) {
  await forceBody(page, "GET", ORDER_PATH, 200, ok(order(over)));
  await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
  await page.goto(`${harness.origin}/duty-order?id=${ORDER}${query}`);
  await expect(page.locator("#ssk-duty-panel")).toBeVisible();
}

test.describe("UI-06: the timeline and the cancel control", () => {
  test("TST-013-1: the creator reads the office, the time and the reason of a return", async ({
    page
  }) => {
    await forceTimeline(
      page,
      [step(1, { state: "approved" }), step(2, { state: "returned" })],
      [
        {
          at: "2027-02-01T03:12:00Z",
          kind: "decision",
          round: 1,
          actorLabel: "Sekretaris Dinas",
          summary: "Dikembalikan",
          reason: REASON
        }
      ]
    );
    await openOrder(page, { status: "returned" });

    const events = page.locator("#ssk-duty-events-table");

    await expect(events).toContainText("Sekretaris Dinas");
    await expect(events).toContainText("1 Februari 2027, 10.12 WIB");
    await expect(events).toContainText(REASON);
    await expect(events).toContainText("Keputusan");
  });

  test("TST-013-2: someone who is not a party is answered that the duty order was not found", async ({
    page
  }) => {
    await forceError(page, "GET", ORDER_PATH, 404, "NOT_FOUND");
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-load-error")).toContainText(
      "Data tidak ditemukan"
    );
    await expect(page.locator("#ssk-duty-timeline-host")).toHaveCount(0);
  });

  test("a timeline the server refuses is worded, and the order stays readable", async ({
    page
  }) => {
    await forceError(page, "GET", TIMELINE, 403, "ACCESS_DENIED");
    await openOrder(page, { status: "in_review" });
    await expect(page.locator("#ssk-duty-timeline-problem")).toContainText(
      "tidak berwenang melihat garis waktu"
    );
    await expect(page.locator("#ssk-duty-summary")).toBeVisible();
  });

  test("TST-017-1: the capacity of the official who holds a step is shown as Plt or Plh", async ({
    page
  }) => {
    await forceTimeline(page, [
      step(1, { state: "approved" }),
      step(2, {
        roleKey: "secretary",
        roleLabel: "Sekretaris Dinas",
        holderName: "Pejabat Contoh 02",
        capacity: "acting_vacant",
        state: "open"
      }),
      step(3, {
        roleKey: "final_approver",
        roleLabel: "Kepala Dinas",
        holderName: "Pejabat Contoh 04",
        capacity: "acting_absent",
        isFinal: true
      })
    ]);
    await openOrder(page, { status: "in_review" });

    const steps = page.locator("#ssk-duty-steps-table tbody tr");

    await expect(steps.nth(1)).toContainText("Plt (jabatan kosong)");
    await expect(steps.nth(1)).toContainText("Pejabat Contoh 02");
    await expect(steps.nth(2)).toContainText("Plh (pejabat berhalangan)");
    await expect(steps.nth(2)).toContainText("Persetujuan akhir");
    await expect(steps.nth(0)).toContainText("Definitif");
  });

  test("TST-016-2: while the final step has not been approved the screen offers no print or issue control", async ({
    page
  }) => {
    await forceTimeline(page, [
      step(1, { state: "approved" }),
      step(2, { isFinal: true, state: "open" })
    ]);
    await openOrder(page, { status: "in_review" });
    await expect(page.locator("#ssk-duty-steps-table")).toContainText(
      "Menunggu keputusan"
    );
    await expect(
      page.getByRole("button", { name: /cetak|terbitkan/i })
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /cetak|terbitkan/i })
    ).toHaveCount(0);
  });

  test("TST-012-1: the creator cancels a draft with a reason, and the order stays readable", async ({
    page
  }) => {
    await openOrder(page, { status: "draft", currentRound: 0, rowVersion: 2 });
    await page.locator("#ssk-duty-cancel-open").click();
    await expect(page.locator("#ssk-cancel-dialog")).toBeVisible();

    // No reason: refused on the field, nothing sent.
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-cancel-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(
      only(await requests(page), "POST", `${ORDER_PATH}/cancel`)
    ).toHaveLength(0);

    await forceBody(
      page,
      "GET",
      ORDER_PATH,
      200,
      ok(order({ status: "cancelled", rowVersion: 3 }))
    );
    await page.locator("#ssk-cancel-reason").fill(REASON);
    await page.locator("#ssk-cancel-submit").click();

    await expect(page.locator("#ssk-flash")).toContainText("ST dibatalkan");
    await expectInView(page.locator("#ssk-flash"));
    const [post] = only(await requests(page), "POST", `${ORDER_PATH}/cancel`);

    expect(post?.body).toEqual({ rowVersion: 2, reason: REASON });
    expect(post?.idempotencyKey).toBeTruthy();
    // The cancelled order is still read, and cannot be cancelled again.
    await expect(page.locator("#ssk-duty-summary")).toBeVisible();
    await expect(page.locator("#ssk-duty-cancel-open")).toHaveCount(0);
  });

  test("TST-012-1: a draft is cancelled at the version that a saved step gave it", async ({
    page
  }) => {
    const draft = { status: "draft", currentRound: 0 };

    await openOrder(page, { ...draft, rowVersion: 2 });
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ ...draft, rowVersion: 3 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-members-form")).toBeVisible();
    await forceBody(
      page,
      "GET",
      ORDER_PATH,
      200,
      ok(order({ status: "cancelled", rowVersion: 4 }))
    );
    await page.locator("#ssk-duty-cancel-open").click();
    await page.locator("#ssk-cancel-reason").fill(REASON);
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText("ST dibatalkan");
    const [post] = only(await requests(page), "POST", `${ORDER_PATH}/cancel`);

    expect(post?.body).toEqual({ rowVersion: 3, reason: REASON });
  });

  test("TST-012-2: an issued duty order offers no cancel and points to revocation by an official", async ({
    page
  }) => {
    await openOrder(page, { status: "issued" });
    await expect(page.locator("#ssk-duty-cancel-open")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-cancel-note")).toContainText(
      "Pejabat mencabutnya"
    );
  });

  test("TST-012-2: when the server finds the order issued meanwhile, the refusal is worded the same way", async ({
    page
  }) => {
    await openOrder(page, { status: "approved" });
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/cancel`,
      409,
      "STATE_CONFLICT"
    );
    await page.locator("#ssk-duty-cancel-open").click();
    await page.locator("#ssk-cancel-reason").fill(REASON);
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-problem, #ssk-duty-problem")).toContainText(
      "tidak dapat dibatalkan"
    );
  });

  test("a reader who may not cancel is not offered the control", async ({
    page
  }) => {
    await openOrder(page, { status: "in_review" }, "&without=cancel");
    await expect(page.locator("#ssk-duty-cancel-open")).toHaveCount(0);
  });

  test("a version that moved on is worded and the order is read again", async ({
    page
  }) => {
    await openOrder(page, { status: "draft", currentRound: 0 });
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/cancel`,
      409,
      "STALE_VERSION"
    );
    await page.locator("#ssk-duty-cancel-open").click();
    await page.locator("#ssk-cancel-reason").fill(REASON);
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toContainText("berubah");
    await expectInView(page.locator("#ssk-duty-problem"));
    expect(
      only(await requests(page), "GET", ORDER_PATH).length
    ).toBeGreaterThan(1);
  });
});

/* ------------- REQ-013: who holds the order, why it came back, who may change it */

test.describe("the top of a duty order (UI-04 to UI-07)", () => {
  const event = (over: Record<string, unknown>) => ({
    at: "2027-02-01T03:12:00Z",
    kind: "decision",
    round: 2,
    actorLabel: "Sekretaris Dinas",
    summary: "Dikembalikan",
    reason: REASON,
    ...over
  });
  /** Round 1 came back too, for a reason that no longer counts. */
  const BEFORE = event({
    at: "2027-01-20T03:12:00Z",
    round: 1,
    actorLabel: "Kepala Bidang Contoh A",
    reason: "Alasan putaran pertama."
  });
  const ENDINGS = [
    {
      status: "returned",
      last: event({}),
      says: "Dikembalikan Sekretaris Dinas pada 1 Februari 2027, 10.12 WIB."
    },
    {
      status: "rejected",
      last: event({ summary: "Ditolak" }),
      says: "Ditolak Sekretaris Dinas pada 1 Februari 2027, 10.12 WIB."
    },
    {
      status: "cancelled",
      last: event({
        kind: "cancelled",
        round: null,
        actorLabel: "Pembuat",
        summary: "ST dibatalkan"
      }),
      says: "Dibatalkan pembuatnya pada 1 Februari 2027, 10.12 WIB."
    },
    {
      status: "revoked",
      last: event({
        kind: "revoked",
        round: null,
        actorLabel: "Penyetuju akhir",
        summary: "ST dicabut"
      }),
      says: "Dicabut Penyetuju akhir pada 1 Februari 2027, 10.12 WIB."
    }
  ];
  const reasonBox = (page: Page) => page.locator("#ssk-duty-reason");
  const holder = (page: Page) => page.locator("#ssk-duty-holder");

  for (const { status, last, says } of ENDINGS) {
    for (const width of [1280, 360]) {
      test(`TST-013-3: a ${status} order says who did it, when and why, in view and above its content at ${width} px`, async ({
        page
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await forceTimeline(page, [], [BEFORE, last]);
        await openOrder(page, { status, currentRound: 2 });

        await expect(reasonBox(page)).toContainText(says);
        await expect(reasonBox(page)).toContainText(`Alasan: ${REASON}`);
        await expect(reasonBox(page)).not.toContainText("putaran pertama");
        await expectInView(reasonBox(page));
        const content = page.locator(
          status === "returned" ? "#ssk-duty-basics-form" : "#ssk-duty-facts"
        );

        expect((await reasonBox(page).boundingBox())!.y).toBeLessThan(
          (await content.boundingBox())!.y
        );
        // It still stands in the timeline, with the rounds before it.
        await expect(page.locator("#ssk-duty-events-table")).toContainText(
          REASON
        );
      });
    }
  }

  test("TST-013-3: an order that did not come back and did not end gives no reason", async ({
    page
  }) => {
    for (const status of ["draft", "in_review", "approved", "issued"]) {
      await forceTimeline(page, [step(1)], [BEFORE]);
      await openOrder(page, { status, currentRound: 2 });
      await expect(page.locator("#ssk-duty-events-table")).toBeVisible();
      await expect(reasonBox(page)).toHaveCount(0);
    }
  });

  test("TST-013-3: the reason shows its lines as they were written, and a long word does not widen the page", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const written = `Baris pertama.\nBaris kedua ${"tautan".repeat(40)}`;

    await forceTimeline(page, [], [event({ reason: written })]);
    await openOrder(page, { status: "returned" });
    await expect
      .poll(() => reasonBox(page).innerText())
      .toContain(`Alasan: ${written}`);
    await noHorizontalScroll(page);
  });

  test("TST-013-3: the reason stays while its author goes through the steps, and each step still starts in view", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceTimeline(
      page,
      [],
      [event({ reason: "Perbaiki tujuannya. ".repeat(50).trim() })]
    );
    await openOrder(page, { status: "returned" });
    await expect(reasonBox(page)).toContainText("Perbaiki tujuannya.");
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ status: "returned", rowVersion: 6 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expectInView(page.locator("#ssk-duty-members-heading"));
    await expect(reasonBox(page)).toContainText("Perbaiki tujuannya.");
    expect(only(await requests(page), "GET", TIMELINE)).toHaveLength(1);
  });

  test("TST-013-3: a reason that could not be read is said to be missing, and the order can still be repaired", async ({
    page
  }) => {
    await forceError(page, "GET", TIMELINE, 500, "INTERNAL_ERROR");
    await openOrder(page, { status: "returned" });
    await expect(reasonBox(page)).toHaveText(
      "Alasannya tidak dapat dimuat saat ini. Muat ulang halaman ini untuk membacanya."
    );
    await expect(page.locator("#ssk-duty-basics-form")).toBeVisible();
    await expect(page.locator("#ssk-duty-timeline-problem")).toBeVisible();
  });

  const ACTIVE = {
    stepNo: 2,
    roleLabel: "Sekretaris Dinas",
    openedAt: "2027-02-01T03:12:00Z"
  };

  test("TST-013-4: an order in review names the official who holds it now and since when", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceTimeline(page, [
      step(1, { state: "approved", holderName: "Pejabat Contoh 01" }),
      step(2, { state: "open", holderName: "Pejabat Contoh 09" })
    ]);
    await openOrder(page, { status: "in_review", activeStep: ACTIVE });
    await expect(holder(page)).toHaveText(
      "Sekarang di meja: Sekretaris Dinas (Pejabat Contoh 09), sejak 1 Februari 2027, 10.12 WIB"
    );
    await expectInView(holder(page));
    await expect(page.locator("#ssk-duty-holder-missing")).toHaveCount(0);
  });

  test("TST-013-4: a step that no official can decide today says so and asks for a replacement", async ({
    page
  }) => {
    await forceTimeline(page, [
      step(2, { state: "open", holderName: null, capacity: null })
    ]);
    await openOrder(page, { status: "in_review", activeStep: ACTIVE });
    await expect(holder(page)).toHaveText(
      "Sekarang di meja: Sekretaris Dinas, sejak 1 Februari 2027, 10.12 WIB"
    );
    await expect(page.locator("#ssk-duty-holder-missing")).toHaveText(
      "Tidak ada pejabat yang dapat memutuskan langkah 2 (Sekretaris Dinas). Minta administrator menetapkan pejabat pengganti."
    );
  });

  test("TST-013-4: without the timeline the office and the time stay, and nothing is claimed about who holds it", async ({
    page
  }) => {
    await forceError(page, "GET", TIMELINE, 403, "ACCESS_DENIED");
    await openOrder(page, { status: "in_review", activeStep: ACTIVE });
    await expect(holder(page)).toHaveText(
      "Sekarang di meja: Sekretaris Dinas, sejak 1 Februari 2027, 10.12 WIB"
    );
    await expect(page.locator("#ssk-duty-holder-missing")).toHaveCount(0);
  });

  test("TST-013-4: an approved order waits for the letter operator, and its letters open from the top", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceTimeline(
      page,
      [step(1, { state: "approved", isFinal: true })],
      [
        event({ at: "2027-01-31T03:12:00Z", summary: "Disetujui" }),
        event({ summary: "Disetujui", reason: null })
      ]
    );
    await openOrder(page, { status: "approved", createdByMe: false });
    await expect(holder(page)).toHaveText(
      "Sekarang di meja: Operator surat, sejak 1 Februari 2027, 10.12 WIB"
    );
    await expectInView(page.locator("#ssk-duty-documents-link"));
  });

  test("TST-013-4: nobody holds an order that was issued, and its letters open from the top", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await openOrder(page, { status: "issued" });
    await expect(page.locator("#ssk-duty-summary")).toBeVisible();
    await expect(holder(page)).toHaveCount(0);
    await expectInView(page.locator("#ssk-duty-documents-link"));
  });

  test("TST-013-4: the review of an official names who holds the step, from the timeline it already reads", async ({
    page
  }) => {
    await openReview(page, {
      order: { activeStep: ACTIVE, createdByMe: false },
      timeline: {
        steps: [step(2, { state: "open", holderName: "Pejabat Contoh 09" })]
      }
    });
    await expect(holder(page)).toHaveText(
      "Sekarang di meja: Sekretaris Dinas (Pejabat Contoh 09), sejak 1 Februari 2027, 10.12 WIB"
    );
    expect(only(await requests(page), "GET", TIMELINE)).toHaveLength(1);
  });

  for (const status of ["draft", "returned"]) {
    test(`TST-013-5: an executor reads a ${status} order without a form, and learns that only its author changes it`, async ({
      page
    }) => {
      await forceTimeline(page, [], [event({})]);
      await openOrder(page, {
        status,
        createdByMe: false,
        members: [],
        destinations: []
      });

      await expect(page.locator("#ssk-duty-note")).toHaveText(
        "Hanya pembuatnya yang dapat mengubah ST ini."
      );
      await expect(holder(page)).toHaveText("Sekarang di meja: Pembuatnya");
      await expect(reasonBox(page)).toHaveCount(status === "returned" ? 1 : 0);
      await expect(page.locator("#ssk-duty-task")).toContainText(
        "supervisi pencatatan"
      );
      // What is still empty is stated, not asked of a reader who cannot fill it in.
      await expect(page.locator("#ssk-duty-summary ~ section")).toHaveText([
        /Belum ada pelaksana\.$/,
        /Belum ada tujuan\.$/,
        /300\.000,00/
      ]);
      await expect(page.locator("#ssk-duty-events-table")).toBeVisible();
      await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
      await expect(page.locator("#ssk-duty-steps button")).toHaveCount(0);
      await expect(page.locator("#ssk-duty-cancel-open")).toHaveCount(0);
      expect(
        only(await requests(page), "GET", "/api/v1/ssk/budget-codes")
      ).toHaveLength(0);
    });
  }

  test("TST-013-5: the author of a draft or a returned order gets the wizard, without a line about the author", async ({
    page
  }) => {
    for (const status of ["draft", "returned"]) {
      await forceTimeline(page, [], [event({})]);
      await openOrder(page, { status });
      await expect(page.locator("#ssk-duty-basics-form")).toBeVisible();
      await expect(page.locator("#ssk-duty-cancel-open")).toBeVisible();
      await expect(holder(page)).toHaveCount(0);
    }
  });

  test("TST-013-5: only the author is offered to cancel an order in review or approved, or told that it was issued", async ({
    page
  }) => {
    for (const status of ["in_review", "approved", "issued"]) {
      await forceTimeline(page, [step(1)], [event({})]);
      await openOrder(page, { status, createdByMe: false });
      await expect(page.locator("#ssk-duty-events-table")).toBeVisible();
      await expect(page.locator("#ssk-duty-cancel button")).toHaveCount(0);
      await expect(page.locator("#ssk-duty-cancel-note")).toHaveCount(0);
    }
  });

  test("the top of a returned and of a revoked order: axe and 360 px", async ({
    page
  }) => {
    await forceTimeline(page, [], [BEFORE, ENDINGS[0]!.last]);
    await openOrder(page, { status: "returned" });
    await expect(reasonBox(page)).toBeVisible();
    await checkBoth(page);

    await forceTimeline(page, [], [BEFORE, ENDINGS[3]!.last]);
    await openOrder(page, { status: "revoked", createdByMe: false });
    await expect(reasonBox(page)).toBeVisible();
    await checkBoth(page);
  });
});

/* ------------------------------------------------------------------ UI-05: the approval preview */

test.describe("UI-05: the approval steps that will apply", () => {
  const draft = (over: Record<string, unknown> = {}) =>
    ok(order({ status: "draft", currentRound: 0, rowVersion: 2, ...over }));

  async function openPreview(
    page: Page,
    preview: unknown,
    status = 200,
    over: Record<string, unknown> = {}
  ) {
    await forceBody(page, "GET", ORDER_PATH, 200, draft(over));
    await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await forceBody(page, "GET", PREVIEW, status, preview);
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await page.locator("#ssk-duty-step-review").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
  }

  const steps = (list: unknown[], membersWithoutPosition: unknown[] = []) =>
    ok({ steps: list, membersWithoutPosition });

  test("TST-014-1: shows the steps the server fixed for this order and sends no choice of version", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1),
        step(2, { roleKey: "secretary", roleLabel: "Sekretaris Dinas" }),
        step(3, {
          roleKey: "final_approver",
          roleLabel: "Kepala Dinas",
          isFinal: true
        })
      ])
    );

    const table = page.locator("#ssk-duty-preview-table");

    await expect(table.locator("tbody tr")).toHaveCount(3);
    await expect(table).toContainText("Kepala Bidang Contoh A");
    await expect(table).toContainText("Pejabat Contoh 01");
    await expect(page.locator("#ssk-duty-preview-section")).toContainText(
      "dikunci saat Anda mengajukan"
    );
    const [read] = only(await requests(page), "GET", PREVIEW);

    expect(read?.query).toBe("");
    expect(read?.body ?? null).toBeNull();
  });

  test("before the order is submitted no step is said to wait for a decision", async ({
    page
  }) => {
    // As the server answers it: what the first step will be once the order is submitted.
    await openPreview(
      page,
      steps([
        step(1, { state: "open" }),
        step(2, { state: "skipped", skipReason: "no_cost" }),
        step(3, { roleKey: "final_approver", isFinal: true })
      ])
    );
    const states = page.locator(
      "#ssk-duty-preview-table tbody .admin-status-pill"
    );

    await expect(states).toContainText([
      "Menunggu giliran",
      "Dilewati",
      "Menunggu giliran"
    ]);
    await expect(page.locator("#ssk-duty-preview-table")).not.toContainText(
      "Menunggu keputusan"
    );
  });

  test("TST-014-2: with no published flow for the level the preview says so before the order is submitted", async ({
    page
  }) => {
    await openPreview(
      page,
      {
        success: false,
        error: { code: "POLICY_NOT_PUBLISHED", message: "x" },
        meta: { correlationId: "corr-mock" }
      },
      409
    );
    await expect(page.locator("#ssk-duty-preview-problem")).toContainText(
      "Alur persetujuan untuk tingkat ini belum ditetapkan"
    );
    expect(
      only(await requests(page), "POST", `${ORDER_PATH}/submit`)
    ).toHaveLength(0);
  });

  test("TST-014-2: when the server refuses the submit for the same reason the screen words it", async ({
    page
  }) => {
    await openPreview(page, steps([step(1)]));
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "POLICY_NOT_PUBLISHED"
    );
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "Alur persetujuan untuk tingkat ini belum ditetapkan"
    );
  });

  test("TST-015-1: the finance step of an order without cost is shown as skipped, with the reason", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1),
        step(2, {
          roleKey: "finance_verifier",
          roleLabel: "Verifikator Keuangan",
          holderName: null,
          capacity: null,
          state: "skipped",
          skipReason: "no_cost"
        }),
        step(3, {
          roleKey: "final_approver",
          roleLabel: "Kepala Dinas",
          isFinal: true
        })
      ])
    );

    const finance = page.locator("#ssk-duty-preview-table tbody tr").nth(1);

    await expect(finance).toContainText("Dilewati");
    await expect(finance).toContainText("ST tidak berbiaya");
    await expect(finance).toContainText("Belum ditetapkan");
  });

  test("TST-015-2: the final approval stays in the steps even when a step before it is skipped", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1, { state: "skipped", skipReason: "no_cost" }),
        step(2, {
          roleKey: "final_approver",
          roleLabel: "Kepala Dinas",
          isFinal: true
        })
      ])
    );

    const last = page.locator("#ssk-duty-preview-table tbody tr").last();

    await expect(last).toContainText("Persetujuan akhir");
    await expect(last).toContainText("Menunggu giliran");
  });

  test("TST-040-1: an order from a subunit starts with the person in charge of the subunit", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1, {
          roleLabel: "Penanggung jawab Pustu Desa Contoh",
          unitName: "Pustu Desa Contoh"
        }),
        step(2, { roleKey: "admin_head", roleLabel: "Kepala Tata Usaha" })
      ])
    );
    await expect(
      page.locator("#ssk-duty-preview-table tbody tr").first()
    ).toContainText("Penanggung jawab Pustu Desa Contoh");
  });

  test("TST-040-2: an order made in the name of the puskesmas shows the subunit step as skipped", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1, { state: "skipped", skipReason: "not_subunit" }),
        step(2, { roleKey: "admin_head", roleLabel: "Kepala Tata Usaha" })
      ])
    );
    await expect(
      page.locator("#ssk-duty-preview-table tbody tr").first()
    ).toContainText("tidak berasal dari subunit");
  });

  test("TST-040-3: the head of administration is shown once, with the earlier step skipped for the same official", async ({
    page
  }) => {
    await openPreview(
      page,
      steps([
        step(1, {
          roleKey: "admin_head",
          roleLabel: "Kepala Tata Usaha",
          state: "skipped",
          skipReason: "same_officer"
        }),
        step(2, { roleKey: "admin_head", roleLabel: "Kepala Tata Usaha" })
      ])
    );

    const rows = page.locator("#ssk-duty-preview-table tbody tr");

    await expect(rows.first()).toContainText(
      "memutuskan di langkah berikutnya, satu kali"
    );
    await expect(rows.nth(1)).toContainText("Menunggu giliran");
  });

  test("TST-078-10: the executors without a recorded position are named, and the order can still be submitted", async ({
    page
  }) => {
    await openPreview(
      page,
      steps(
        [step(1)],
        [
          {
            employmentId: "00000000-0000-4000-8000-000000000302",
            name: "Pegawai Contoh 02"
          }
        ]
      )
    );
    const warning = page.locator("#ssk-duty-missing-positions");

    await expect(warning.getByRole("listitem")).toHaveText([
      "Pegawai Contoh 02"
    ]);
    await expect(warning).toContainText("tercetak sebagai titik-titik");
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("TST-078-11: with every position recorded there is no warning", async ({
    page
  }) => {
    await openPreview(page, steps([step(1)]));
    await expect(page.locator("#ssk-duty-preview-table")).toBeVisible();
    await expect(page.locator("#ssk-duty-missing-positions")).toHaveCount(0);
  });

  test("TST-078-10: the last step asks again after the named executor was taken off and the steps were saved", async ({
    page
  }) => {
    const warning = page.locator("#ssk-duty-missing-positions");
    const save = page.locator("#ssk-duty-save");

    await openPreview(
      page,
      steps(
        [step(1)],
        [{ employmentId: MEMBER_2.employmentId, name: MEMBER_2.name }]
      ),
      200,
      { members: [MEMBER_1, MEMBER_2] }
    );
    await expect(warning).toContainText(MEMBER_2.name);

    await page.locator("#ssk-duty-step-members").click();
    await page.locator('[data-ssk-remove-member="1"]').click();
    await forceBody(page, "GET", ORDER_PATH, 200, draft({ rowVersion: 3 }));
    await forceBody(page, "PATCH", ORDER_PATH, 200, draft({ rowVersion: 3 }));
    await forceBody(page, "GET", PREVIEW, 200, steps([step(1)]));
    await save.click();
    await expect(page.locator("#ssk-duty-destinations")).toBeVisible();
    await save.click();
    await expect(page.locator("#ssk-duty-costs")).toBeVisible();
    await save.click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();

    await expect(page.locator("#ssk-duty-preview-table")).toBeVisible();
    await expect(warning).toHaveCount(0);
    expect(only(await requests(page), "GET", PREVIEW)).toHaveLength(2);
  });

  test("TST-018-1: a step no official can decide names the step and asks for a replacement", async ({
    page
  }) => {
    await openPreview(
      page,
      {
        success: false,
        error: {
          code: "NO_ELIGIBLE_APPROVER",
          message: "x",
          details: { stepNo: 2, roleLabel: "Kepala Bidang Contoh A" }
        },
        meta: { correlationId: "corr-mock" }
      },
      409
    );
    await expect(page.locator("#ssk-duty-preview-problem")).toContainText(
      "Tidak ada pejabat yang dapat memutuskan langkah 2 (Kepala Bidang Contoh A)"
    );
  });
});

/* ------------------------------------------------------------------ accessibility and narrow screens */

async function expectNoSeriousViolation(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  expect(
    results.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical"
    )
  ).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth
  );

  expect(overflow).toBe(false);
}

async function checkBoth(page: Page) {
  await expectNoSeriousViolation(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await noHorizontalScroll(page);
}

test.describe("accessibility and narrow screens", () => {
  test("the queue: axe and 360 px", async ({ page }) => {
    await forceTasks(page, [task({ isLate: true }), task({ id: ID(602) })]);
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-table")).toBeVisible();
    await checkBoth(page);
  });

  test("the empty queue: axe and 360 px", async ({ page }) => {
    await forceTasks(page, []);
    await page.goto(`${harness.origin}/approvals`);
    await expect(page.locator("#ssk-approval-body")).toContainText("Tidak ada");
    await checkBoth(page);
  });

  test("the review with its timeline and decision form: axe and 360 px", async ({
    page
  }) => {
    await openReview(page, {
      task: { hasOverlapWarning: true },
      order: { endsOn: "2027-02-16" },
      timeline: {
        events: [
          {
            at: "2027-02-01T03:12:00Z",
            kind: "decision",
            round: 1,
            actorLabel: "Sekretaris Dinas",
            summary: "Dikembalikan",
            reason: REASON
          }
        ],
        changed: ["members"]
      }
    });
    await expect(page.locator("#ssk-duty-longer")).toBeVisible();
    await page.locator("#ssk-decide-return").check();
    await page.locator("#ssk-decide-send").click();
    await expect(page.locator("#ssk-decide-reason-error")).toBeVisible();
    await checkBoth(page);
  });

  test("the cancel dialog: axe and 360 px", async ({ page }) => {
    await forceBody(
      page,
      "GET",
      ORDER_PATH,
      200,
      ok(order({ status: "draft", currentRound: 0 }))
    );
    await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await page.locator("#ssk-duty-cancel-open").click();
    await page.locator("#ssk-cancel-submit").click();
    await expect(page.locator("#ssk-cancel-reason-error")).toBeVisible();
    await checkBoth(page);
  });

  test("the detail with its timeline: axe and 360 px", async ({ page }) => {
    await forceBody(page, "GET", ORDER_PATH, 200, ok(order()));
    await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-steps-table")).toBeVisible();
    await expect(page.locator("#ssk-duty-events-table")).toBeVisible();
    await checkBoth(page);
  });

  test("the preview of the steps in the review: axe and 360 px", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      ORDER_PATH,
      200,
      ok(order({ status: "draft", currentRound: 0, rowVersion: 2 }))
    );
    await forceBody(page, "GET", `${ORDER_PATH}/costs`, 200, ok(costs()));
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await page.locator("#ssk-duty-step-review").click();
    await expect(page.locator("#ssk-duty-preview-table")).toBeVisible();
    await expect(page.locator("#ssk-duty-missing-positions")).toBeVisible();
    await checkBoth(page);
  });
});
