/**
 * Stage 11.1 evidence of issue S1/11: every scenario of REQ-005 (TST-005-1 to
 * TST-005-4), REQ-006 (TST-006-1, TST-006-2), REQ-007 (TST-007-1, TST-007-2,
 * TST-007-4), REQ-008 (TST-008-1, TST-008-2), REQ-009 (TST-009-1, TST-009-2),
 * REQ-010 (TST-010-1, TST-010-2), REQ-011 (TST-011-1, TST-011-3), REQ-034
 * (TST-034-1, TST-034-2), REQ-035 (TST-035-1) and REQ-051 (TST-051-1, TST-051-2)
 * runs in a real browser against the mock generated from the contract
 * (`tools/ssk/mock.ts`), through the
 * harness pages `/duty-orders` (UI-04), `/duty-order-new` (the form that starts a
 * draft) and `/duty-order?id=...` (UI-05 and UI-06).
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: the request it sends, what it shows for the answer, and what it
 * refuses to send. An answer the mock would not give (a draft, a refusal such as
 * `MEMBER_CONFLICT`) is reached by making the harness answer the next matching
 * request with the body the test gives it. What the server and the database do
 * with each rule (the snapshot of TST-007-1, the freeze of TST-011-1, the audit of
 * TST-035-2, the scope of TST-034-2) is proved in stages 11.2 and 11.3; those
 * scenarios appear here only by what the screen shows or refuses to send.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal
 * scroll at 360 px, on every step of the wizard and on the read-only detail.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";
import { expectCleanPastes, expectInView, hold } from "./helpers";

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
const AGENDA_ID = ID(201);
const ORDERS = "/api/v1/ssk/duty-orders";
const UNITS = "/api/v1/ssk/units";
const ORDER_PATH = `${ORDERS}/${ORDER}`;
const COSTS_PATH = `${ORDER_PATH}/costs`;
const CONFLICTS = "/api/v1/ssk/duty-conflicts";
const NIP_MASKED = "••••••••••••••0001";
const CANNOT_BE_CHOSEN = "Tidak dapat dipilih lagi. Keluarkan dari daftar.";
const UNIT_CLOSED =
  "Bidang Contoh A sudah tidak aktif, jadi ST baru untuk unit itu tidak dapat dibuat. Bila kegiatannya tetap berjalan, rencanakan di unit yang masih aktif.";

const MEMBER_1 = {
  id: ID(401),
  employmentId: ID(301),
  name: "Pegawai Contoh 01",
  nipMasked: NIP_MASKED,
  rankGrade: "Penata, III/c",
  positionTitle: "Pengelola Program Contoh",
  unitName: "Bidang Contoh A",
  isLead: true
};
const MEMBER_2 = {
  id: ID(402),
  employmentId: ID(302),
  name: "Pegawai Contoh 02",
  nipMasked: "••••••••••••••0002",
  rankGrade: "Penata, III/c",
  positionTitle: "Pelaksana Contoh",
  unitName: "Bidang Contoh A",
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
    agendaId: AGENDA_ID,
    agendaPeriod:
      over.agendaId === null
        ? null
        : { startsOn: "2027-02-12", endsOn: "2027-02-14" },
    title: "Supervisi imunisasi di Puskesmas Contoh 1",
    taskText: "Melaksanakan supervisi pencatatan imunisasi.",
    basisText: null,
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: [MEMBER_1, MEMBER_2],
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-13"
      }
    ],
    hasCost: false,
    status: "draft",
    currentRound: 0,
    activeStep: null,
    createdByMe: true,
    rowVersion: 2,
    ...over
  };
}

function costs(over: Record<string, unknown> = {}) {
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
      },
      {
        id: ID(452),
        memberId: null,
        component: "transport",
        fundingSource: "CONTOH-A",
        accountCode: null,
        quantity: "1.00",
        unitLabel: "kali",
        unitPrice: "250000.00",
        amount: "250000.00"
      }
    ],
    total: "550000.00",
    departFrom: "Kantor Dinas Contoh",
    transportMode: "Kendaraan dinas",
    rowVersion: 5,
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

/** Answers the next read of the duty order (the screen reads it once per load). */
async function forceOrder(page: Page, over: Record<string, unknown> = {}) {
  await forceBody(page, "GET", ORDER_PATH, 200, ok(order(over)));
}

async function forceCosts(page: Page, over: Record<string, unknown> = {}) {
  await forceBody(page, "GET", COSTS_PATH, 200, ok(costs(over)));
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

/**
 * Opens the wizard on a draft order. The costs are read as well; `costsOver` shapes
 * that answer, and `null` leaves the cost read to the mock.
 */
async function openOrder(
  page: Page,
  over: Record<string, unknown> = {},
  query = "",
  costsOver: Record<string, unknown> | null = {}
) {
  await forceOrder(page, over);
  if (costsOver !== null) await forceCosts(page, costsOver);
  await page.goto(`${harness.origin}/duty-order?id=${ORDER}${query}`);
  await expect(page.locator("#ssk-duty-panel")).toBeVisible();
  await expect(page.locator("#ssk-duty-detail")).not.toContainText("Memuat");
}

const NO_COSTS = {
  lines: [],
  total: "0.00",
  departFrom: null,
  transportMode: null
};

async function step(page: Page, name: string) {
  await page.locator(`#ssk-duty-step-${name}`).click();
}

/* ------------------------------------------------------------------ UI-04 */

test.describe("UI-04: the list", () => {
  const item = (over: Record<string, unknown>) => ({
    id: ORDER,
    trackingCode: "ST-7K3QF",
    title: "Supervisi imunisasi di Puskesmas Contoh 1",
    unitName: "Bidang Contoh A",
    startsOn: "2027-02-08",
    endsOn: "2027-02-09",
    memberCount: 2,
    hasCost: true,
    status: "in_review",
    activeRoleLabel: "Sekretaris Dinas",
    ...over
  });

  test("shows the rows with cost and status as text, and who holds each", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      ORDERS,
      200,
      ok({
        items: [
          item({}),
          item({
            id: ID(502),
            trackingCode: "ST-2M9XA",
            hasCost: false,
            status: "draft",
            activeRoleLabel: null
          })
        ],
        nextCursor: null
      })
    );
    await page.goto(`${harness.origin}/duty-orders`);

    const table = page.locator("#ssk-duty-table");

    await expect(table).toContainText("ST-7K3QF");
    await expect(table).toContainText("Berbiaya");
    await expect(table).toContainText("Tanpa biaya");
    await expect(table).toContainText("Sedang ditinjau");
    await expect(table).toContainText("Draf");
    await expect(table).toContainText("Sekretaris Dinas");
    await expect(table).toContainText("8 Februari 2027 - 9 Februari 2027");
    await expect(table.locator("a").first()).toHaveAttribute(
      "href",
      `/duty-order?id=${ORDER}`
    );
    await expect(page.locator("#ssk-duty-create")).toHaveAttribute(
      "href",
      "/duty-order-new"
    );
  });

  test("TST-013-4: names who holds each order now: the office of its step, the letter operator or its author; no one once it was issued or ended", async ({
    page
  }) => {
    const HOLDER = {
      draft: "Pembuatnya",
      in_review: "Sekretaris Dinas",
      returned: "Pembuatnya",
      approved: "Operator surat",
      issued: "Tidak ada orang",
      signed: "Tidak ada orang",
      rejected: "Tidak ada orang",
      cancelled: "Tidak ada orang",
      revoked: "Tidak ada orang"
    };

    await forceBody(
      page,
      "GET",
      ORDERS,
      200,
      ok({
        items: Object.keys(HOLDER).map((status, index) =>
          item({
            id: ID(510 + index),
            status,
            activeRoleLabel: status === "in_review" ? "Sekretaris Dinas" : null
          })
        ),
        nextCursor: null
      })
    );
    await page.goto(`${harness.origin}/duty-orders`);
    await expect(
      page.locator("#ssk-duty-table tbody td:last-child")
    ).toHaveText(Object.values(HOLDER));
  });

  test("has four states: empty, no result with a way out, and failed with a retry", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      ORDERS,
      200,
      ok({ items: [], nextCursor: null })
    );
    await page.goto(`${harness.origin}/duty-orders`);
    await expect(page.locator("#ssk-duty-list-body")).toContainText(
      "Belum ada ST."
    );

    await forceBody(
      page,
      "GET",
      ORDERS,
      200,
      ok({ items: [], nextCursor: null })
    );
    await page.locator("#ssk-duty-search").fill("tidak ada");
    await page.locator("#ssk-duty-status").selectOption("draft");
    await page.locator("#ssk-duty-mine").check();
    await page.locator("#ssk-duty-search-submit").click();
    await expect(page.locator("#ssk-duty-list-body")).toContainText(
      "Tidak ada ST yang cocok"
    );
    const log = only(await requests(page), "GET", ORDERS);
    const query = Object.fromEntries(
      new URLSearchParams(log.at(-1)?.query ?? "")
    );

    expect(query).toMatchObject({
      search: "tidak ada",
      status: "draft",
      mine: "true"
    });

    await forceError(page, "GET", ORDERS, 500, "INTERNAL_ERROR");
    await page.locator("#ssk-duty-clear").click();
    await expect(
      page.locator("#ssk-duty-list-body [role=alert]")
    ).toContainText("ST tidak dapat dimuat.");
    await page.locator("[data-ssk-retry-list]").click();
    await expect(page.locator("#ssk-duty-table")).toBeVisible();
  });

  test("a reader who may not create sees no create link", async ({ page }) => {
    await page.goto(`${harness.origin}/duty-orders?without=create`);
    await expect(page.locator("#ssk-duty-table")).toBeVisible();
    await expect(page.locator("#ssk-duty-create")).toHaveCount(0);
  });
});

/* -------------------------------------------------- starting a draft: REQ-005, REQ-006 */

test.describe("starting a draft", () => {
  const agenda = (over: Record<string, unknown> = {}) => ({
    id: AGENDA_ID,
    unit: {
      id: UNIT_A,
      name: "Bidang Contoh A",
      orgLevel: "dinas",
      letterCode: "BID-A"
    },
    title: "Supervisi Imunisasi",
    description: null,
    startsAt: "2027-02-08T01:00:00Z",
    endsAt: "2027-02-09T08:00:00Z",
    locationText: "Puskesmas Contoh 1",
    regionCode: null,
    status: "confirmed",
    activeDutyOrders: 0,
    createdByMe: false,
    mayDecide: false,
    mayCreateDutyOrder: true,
    unitActive: true,
    rowVersion: 3,
    ...over
  });

  test("TST-005-1: from a confirmed agenda it sends the agenda and its unit, and the title, time and place are the agenda's", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/agendas/${AGENDA_ID}`,
      200,
      ok(agenda())
    );
    await page.goto(`${harness.origin}/duty-order-new?agendaId=${AGENDA_ID}`);

    await expect(page.locator("#ssk-dutynew-agenda-title")).toHaveText(
      "Supervisi Imunisasi"
    );
    await expect(page.locator("#ssk-dutynew-agenda-when")).toContainText(
      "8 Februari 2027"
    );
    await expect(page.locator("#ssk-dutynew-agenda-place")).toHaveText(
      "Puskesmas Contoh 1"
    );
    await expect(page.locator("#ssk-dutynew-unit-fixed")).toContainText(
      "Bidang Contoh A"
    );
    // The title is optional here: the server copies the agenda's.
    await page.locator("#ssk-dutynew-submit").click();
    await page.waitForURL(`**/duty-order?id=${ORDER}`);

    const [post] = only(await requests(page), "POST", ORDERS);

    expect(post?.body).toEqual({ unitId: UNIT_A, agendaId: AGENDA_ID });
    expect(post?.idempotencyKey).toBeTruthy();
  });

  test("TST-005-1: an agenda that is not confirmed offers no form", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/agendas/${AGENDA_ID}`,
      200,
      ok(agenda({ status: "proposed" }))
    );
    await page.goto(`${harness.origin}/duty-order-new?agendaId=${AGENDA_ID}`);

    await expect(page.locator("#ssk-dutynew-not-confirmed")).toContainText(
      "harus dikonfirmasi"
    );
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);
  });

  test("TST-005-5: the link to the form for an agenda of another unit says who creates the duty order, and offers no form", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/agendas/${AGENDA_ID}`,
      200,
      ok(agenda({ mayCreateDutyOrder: false }))
    );
    await page.goto(`${harness.origin}/duty-order-new?agendaId=${AGENDA_ID}`);

    await expect(page.locator("#ssk-dutynew-other-unit")).toHaveText(
      "Anda tidak bekerja di Bidang Contoh A, jadi ST dari agenda ini dibuat pegawai unit itu."
    );
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);
    await expect(page.locator("#ssk-dutynew-back")).toBeVisible();
    await expectNoSeriousViolation(page);
    await noHorizontalScroll(page);
  });

  test("TST-005-6: the link to the form for an agenda of a unit that is no longer active says so, and offers no form", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/agendas/${AGENDA_ID}`,
      200,
      ok(agenda({ unitActive: false }))
    );
    await page.goto(`${harness.origin}/duty-order-new?agendaId=${AGENDA_ID}`);

    await expect(page.locator("#ssk-dutynew-unit-inactive")).toHaveText(
      UNIT_CLOSED
    );
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);
    await expect(page.locator("#ssk-dutynew-back")).toBeVisible();
    await expectNoSeriousViolation(page);
    await noHorizontalScroll(page);
  });

  test("a unit that is closed while the form of its agenda is open is named above the form, which has no field for it", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/agendas/${AGENDA_ID}`,
      200,
      ok(agenda())
    );
    await page.goto(`${harness.origin}/duty-order-new?agendaId=${AGENDA_ID}`);
    await forceError(page, "POST", ORDERS, 400, "VALIDATION_ERROR", {
      fields: [{ field: "unitId", message: "Unit tidak aktif." }]
    });
    await page.locator("#ssk-dutynew-submit").click();
    const summary = page.locator("#ssk-dutynew-summary");

    await expect(summary).toContainText(UNIT_CLOSED);
    await expect(summary.locator("a")).toHaveCount(0);
  });

  test("TST-005-2 (screen side): the detail of an order never reads the agenda, so a changed agenda title cannot reach it", async ({
    page
  }) => {
    await openOrder(page, { title: "Judul ST yang tersimpan" });
    await expect(page.locator("#ssk-duty-title")).toHaveValue(
      "Judul ST yang tersimpan"
    );
    const log = await requests(page);

    expect(log.filter((entry) => entry.path.includes("/agendas"))).toEqual([]);
  });

  test("TST-006-1: without an agenda it takes a unit and a title, and sends no agenda", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/duty-order-new`);
    await expect(page.locator("#ssk-dutynew-unitId option")).not.toHaveCount(1);

    await page.locator("#ssk-dutynew-submit").click();
    await expect(page.locator("#ssk-dutynew-summary")).toContainText(
      "Periksa isian yang ditandai"
    );
    expect(only(await requests(page), "POST", ORDERS)).toHaveLength(0);

    await page.locator("#ssk-dutynew-unitId").selectOption({ index: 1 });
    await page
      .locator("#ssk-dutynew-title")
      .fill("Pembinaan posyandu tanpa agenda");
    await page.locator("#ssk-dutynew-submit").click();
    await page.waitForURL(`**/duty-order?id=${ORDER}`);

    const [post] = only(await requests(page), "POST", ORDERS);
    const body = post?.body as Record<string, unknown>;

    expect(body.title).toBe("Pembinaan posyandu tanpa agenda");
    expect(body.unitId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body).not.toHaveProperty("agendaId");
  });

  test("TST-006-3: it asks for the units of a new duty order, and the only one is chosen", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      UNITS,
      200,
      ok({
        items: [{ id: ID(103), name: "Pustu Contoh C", status: "active" }],
        nextCursor: null
      })
    );
    await page.goto(`${harness.origin}/duty-order-new`);
    const unit = page.locator("#ssk-dutynew-unitId");

    await expect(unit.locator("option:checked")).toHaveText("Pustu Contoh C");
    const asked = only(await requests(page), "GET", UNITS);

    expect(asked).toHaveLength(1);
    expect(
      Object.fromEntries(new URLSearchParams(asked[0]?.query ?? ""))
    ).toEqual({ limit: "50", mayCreate: "duty_order" });

    // With more than one the writer chooses.
    await page.goto(`${harness.origin}/duty-order-new`);
    await expect(unit.locator("option")).toHaveCount(3);
    await expect(unit).toHaveValue("");
  });

  test("units that could not be loaded are no reason to say that the writer works nowhere", async ({
    page
  }) => {
    await forceError(page, "GET", UNITS, 500, "INTERNAL_ERROR");
    await page.goto(`${harness.origin}/duty-order-new`);

    await expect(page.locator("#ssk-dutynew-unitId-error")).toHaveText(
      "Unit tidak dapat dimuat. Muat ulang halaman untuk memilih unit."
    );
    await expect(page.locator("#ssk-dutynew-form")).toBeVisible();
    await expect(page.locator("#ssk-dutynew-no-unit")).toHaveCount(0);
  });

  test("TST-006-4: an account that works in no active unit reads why and who arranges it, instead of a form", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceBody(
      page,
      "GET",
      UNITS,
      200,
      ok({ items: [], nextCursor: null })
    );
    await page.goto(`${harness.origin}/duty-order-new`);

    await expect(page.locator("#ssk-dutynew-no-unit")).toHaveText(
      "Hari ini Anda tidak tercatat bekerja di unit yang aktif, jadi ST belum dapat Anda buat. Minta bagian kepegawaian mencatat tempat kerja Anda. Bila sudah tercatat, minta admin lembaga Anda memeriksa pendaftaran unitnya."
    );
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);
    await expect(page.locator("#ssk-dutynew-back")).toBeVisible();
    await expectNoSeriousViolation(page);
    await noHorizontalScroll(page);
  });

  test("TST-006-1: the basis is typed in the first step and saved with the draft", async ({
    page
  }) => {
    await openOrder(page, { agendaId: null, basisText: null });
    await expect(page.locator("#ssk-duty-basisText-hint")).toContainText(
      "Wajib sebelum pengajuan"
    );
    await page
      .locator("#ssk-duty-basisText")
      .fill("Surat permintaan CONTOH/001");
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-members-form")).toBeVisible();

    const [patch] = only(await requests(page), "PATCH", ORDER_PATH);

    expect(patch?.body).toMatchObject({
      basisText: "Surat permintaan CONTOH/001",
      title: "Supervisi imunisasi di Puskesmas Contoh 1",
      startsOn: "2027-02-12",
      endsOn: "2027-02-14",
      rowVersion: 2
    });
  });

  test("a server refusal of the form is worded, never the server's text", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/duty-order-new`);
    await page.locator("#ssk-dutynew-unitId").selectOption({ index: 1 });
    await page.locator("#ssk-dutynew-title").fill("Pembinaan posyandu");
    await forceError(page, "POST", ORDERS, 403, "ACCESS_DENIED");
    await page.locator("#ssk-dutynew-submit").click();

    await expect(page.locator("#ssk-dutynew-summary")).toContainText(
      "Anda tidak berwenang"
    );
    await expect(page.locator("body")).not.toContainText(
      "Pesan server yang tidak ditampilkan"
    );
  });
});

/* ------------------------------------------------------------- step 1: basis and period */

test.describe("step 1: basis and period", () => {
  test("marks every field that is wrong and sends nothing", async ({
    page
  }) => {
    await openOrder(page);
    await page.locator("#ssk-duty-title").fill("");
    await page.locator("#ssk-duty-taskText").fill("ab");
    await page.locator("#ssk-duty-endsOn").fill("2027-02-01");
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-basics-summary")).toContainText(
      "Periksa isian yang ditandai"
    );
    await expect(page.locator("#ssk-duty-title")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-taskText-error")).toContainText(
      "3 sampai 4000"
    );
    await expect(page.locator("#ssk-duty-endsOn-error")).toContainText(
      "tidak boleh mendahului"
    );
    expect(only(await requests(page), "PATCH", ORDER_PATH)).toHaveLength(0);
  });

  test("a stale version reloads the order and says so", async ({ page }) => {
    await openOrder(page);
    await forceError(page, "PATCH", ORDER_PATH, 409, "STALE_VERSION");
    await forceOrder(page, { title: "Judul terbaru dari server" });
    await forceCosts(page);
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "berubah sejak Anda membukanya"
    );
    await expectInView(page.locator("#ssk-duty-problem"));
    await expect(page.locator("#ssk-duty-title")).toHaveValue(
      "Judul terbaru dari server"
    );
    await expect(page.locator("#ssk-duty-basics-heading")).toBeFocused();
  });
});

/* ------------------------------------------------------------- step 2: members */

test.describe("step 2: members", () => {
  test("TST-035-1: the NIP is shown masked, in the results and in the list, and no full number is on the page", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "members");
    await expect(page.locator("#ssk-duty-members-table")).toContainText(
      NIP_MASKED
    );
    await page.locator("#ssk-duty-staff-search").fill("Contoh");
    await page.locator("#ssk-duty-staff-submit").click();
    await expect(page.locator("#ssk-duty-staff-table")).toContainText(
      NIP_MASKED
    );
    const text = await page.locator("body").innerText();

    expect(text).not.toMatch(/\d{9,}/);
    const search = only(await requests(page), "GET", "/api/v1/ssk/staff");

    expect(search).toHaveLength(1);
  });

  test("TST-007-1 (screen side): a found employee is added once, and only ids travel when saved", async ({
    page
  }) => {
    await openOrder(page, { members: [] });
    await step(page, "members");
    await expect(page.locator("#ssk-duty-members-form")).toContainText(
      "Belum ada pelaksana"
    );
    await page.locator("#ssk-duty-staff-search").fill("Contoh");
    await page.locator("#ssk-duty-staff-submit").click();
    await page.locator("[data-ssk-add-member]").first().click();
    await expect(page.locator("#ssk-duty-members-table")).toContainText(
      "Pegawai Contoh 01"
    );
    await page.locator("[data-ssk-add-member]").first().click();
    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "sudah menjadi pelaksana"
    );
    await expectInView(page.locator("#ssk-duty-problem"));
    await page.locator("[data-ssk-lead]").first().click();
    await expect(page.locator("#ssk-duty-problem")).toBeHidden();
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();

    const [patch] = only(await requests(page), "PATCH", ORDER_PATH);

    expect(patch?.body).toEqual({
      rowVersion: 2,
      members: [{ employmentId: ID(301), isLead: true }]
    });
  });

  test("the search stays as it was typed while executors are added and removed", async ({
    page
  }) => {
    const search = page.locator("#ssk-duty-staff-search");
    const rows = page.locator("#ssk-duty-members-table tbody tr");

    await openOrder(page, { members: [] });
    await step(page, "members");
    await search.fill("Contoh");
    await page.locator("#ssk-duty-staff-submit").click();
    await page.locator("[data-ssk-add-member]").first().click();
    await expect(rows).toHaveCount(1);
    await expect(search).toHaveValue("Contoh");
    await page.locator("[data-ssk-remove-member]").click();
    await expect(rows).toHaveCount(0);
    await expect(search).toHaveValue("Contoh");
  });

  test("a list with no member is not saved", async ({ page }) => {
    await openOrder(page, { members: [] });
    await step(page, "members");
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-members-summary")).toContainText(
      "paling sedikit satu pelaksana"
    );
    expect(only(await requests(page), "PATCH", ORDER_PATH)).toHaveLength(0);
  });

  test("TST-007-4: a save refused for one executor names them, marks the row and can be sent again", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "members");
    await forceError(page, "PATCH", ORDER_PATH, 400, "VALIDATION_ERROR", {
      fields: [
        { field: "members.1.employmentId", message: "Tidak dapat dipilih." }
      ]
    });
    await page.locator("#ssk-duty-save").click();

    const summary = page.locator("#ssk-duty-members-summary");
    const rows = page.locator("#ssk-duty-members-table tbody tr");
    const remove = page.getByRole("button", {
      name: "Hapus Pegawai Contoh 02"
    });

    await expect(summary.getByRole("listitem")).toHaveText([
      `Pegawai Contoh 02: ${CANNOT_BE_CHOSEN}`
    ]);
    await expect(rows.nth(0)).not.toContainText(CANNOT_BE_CHOSEN);
    await expect(rows.nth(1)).toContainText(CANNOT_BE_CHOSEN);
    await expect(remove).toHaveAccessibleDescription(CANNOT_BE_CHOSEN);

    await summary.getByRole("link").click();
    await expect(remove).toBeFocused();
    await remove.click();
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();
  });

  test("TST-007-4: of two refused executors, the one still on the list stays marked", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "members");
    await forceError(page, "PATCH", ORDER_PATH, 400, "VALIDATION_ERROR", {
      fields: [0, 1].map((index) => ({
        field: `members.${index}.employmentId`,
        message: "Tidak dapat dipilih."
      }))
    });
    await page.locator("#ssk-duty-save").click();
    await expect(
      page.locator("#ssk-duty-members-summary").getByRole("listitem")
    ).toHaveCount(2);
    await page.getByRole("button", { name: "Hapus Pegawai Contoh 01" }).click();
    await expect(
      page.getByRole("button", { name: "Hapus Pegawai Contoh 02" })
    ).toHaveAccessibleDescription(CANNOT_BE_CHOSEN);
  });

  test("an executor who still has cost lines: the reason is shown, and they stay off the list while the lines are deleted", async ({
    page
  }) => {
    const [, transport] = costs().lines;

    await openOrder(page, { hasCost: true });
    await step(page, "members");
    await page.getByRole("button", { name: "Hapus Pegawai Contoh 01" }).click();
    await forceError(page, "PATCH", ORDER_PATH, 400, "VALIDATION_ERROR", {
      fields: [{ field: "members", message: "Hapus baris biayanya dahulu." }]
    });
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-members-summary")).toContainText(
      "Hapus baris biayanya dahulu."
    );

    await step(page, "costs");
    await page.locator("[data-ssk-remove-line]").first().click();
    await forceBody(
      page,
      "PUT",
      COSTS_PATH,
      200,
      ok(costs({ lines: [transport], total: "250000.00", rowVersion: 6 }))
    );
    await forceOrder(page, { hasCost: true, rowVersion: 6 });
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();

    await step(page, "members");
    const table = page.locator("#ssk-duty-members-table");

    await expect(table).toContainText("Pegawai Contoh 02");
    await expect(table).not.toContainText("Pegawai Contoh 01");
  });

  test("a failed search is worded and the list stays", async ({ page }) => {
    await openOrder(page);
    await step(page, "members");
    await forceError(page, "GET", "/api/v1/ssk/staff", 500, "INTERNAL_ERROR");
    await page.locator("#ssk-duty-staff-submit").click();

    await expect(page.locator("#ssk-duty-staff-error")).toContainText(
      "Pegawai tidak dapat dimuat"
    );
    await expect(page.locator("#ssk-duty-members-table")).toBeVisible();
  });

  test("TST-081-8: a search of employees that is refused says at which place", async ({
    page
  }) => {
    const message =
      "Ada karakter yang tidak terlihat pada posisi ke-5. Ketik ulang bagian itu.";

    await openOrder(page);
    await step(page, "members");
    await forceError(
      page,
      "GET",
      "/api/v1/ssk/staff",
      400,
      "VALIDATION_ERROR",
      {
        fields: [
          { field: "search", code: "HIDDEN_CHARACTER", position: 4, message }
        ]
      }
    );
    await page.locator("#ssk-duty-staff-search").fill("Conto\u200bh");
    await page.locator("#ssk-duty-staff-submit").click();

    await expect(page.locator("#ssk-duty-staff-error")).toHaveText(
      `Nama pegawai: ${message}`
    );
  });
});

/* ------------------------------------------------------------- step 3: destinations */

test.describe("step 3: destinations", () => {
  test("TST-008-1: two destinations on the 12th and 13th are sent in order", async ({
    page
  }) => {
    await openOrder(page, { destinations: [] });
    await step(page, "destinations");
    for (const [index, [place, day]] of [
      ["Puskesmas Contoh 1", "2027-02-12"],
      ["Puskesmas Contoh 2", "2027-02-13"]
    ].entries()) {
      await page.locator("#ssk-duty-add-dest").click();
      await page.locator(`#ssk-duty-dest-${index}-placeText`).fill(place!);
      await page.locator(`#ssk-duty-dest-${index}-arriveOn`).fill(day!);
      await page.locator(`#ssk-duty-dest-${index}-leaveOn`).fill(day!);
    }
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-costs-form")).toBeVisible();

    const [patch] = only(await requests(page), "PATCH", ORDER_PATH);

    expect(patch?.body).toEqual({
      rowVersion: 2,
      destinations: [
        {
          placeText: "Puskesmas Contoh 1",
          regionCode: null,
          arriveOn: "2027-02-12",
          leaveOn: "2027-02-12"
        },
        {
          placeText: "Puskesmas Contoh 2",
          regionCode: null,
          arriveOn: "2027-02-13",
          leaveOn: "2027-02-13"
        }
      ]
    });
  });

  test("TST-008-2: a destination on the 15th marks its row and nothing is sent", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "destinations");
    await page.locator("#ssk-duty-add-dest").click();
    await page.locator("#ssk-duty-dest-1-placeText").fill("Puskesmas Contoh 2");
    await page.locator("#ssk-duty-dest-1-arriveOn").fill("2027-02-15");
    await page.locator("#ssk-duty-dest-1-leaveOn").fill("2027-02-15");
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-dest-1-arriveOn")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-dest-1-leaveOn-error")).toContainText(
      "12 Februari 2027 sampai 14 Februari 2027"
    );
    await expect(page.locator("#ssk-duty-dest-0-arriveOn")).not.toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(only(await requests(page), "PATCH", ORDER_PATH)).toHaveLength(0);
  });

  test("TST-008-2: when the server refuses a row it is that row that is marked", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "destinations");
    await forceBody(page, "PATCH", ORDER_PATH, 400, {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Pesan server yang tidak ditampilkan.",
        details: {
          fields: [
            {
              field: "destinations.0.leaveOn",
              message: "Tanggal tujuan harus berada di dalam rentang ST."
            }
          ]
        }
      },
      meta: { correlationId: "corr-mock" }
    });
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-dest-0-leaveOn")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-dest-1-leaveOn")).toHaveCount(0);
  });

  test("a row can be removed, and the list may not be empty", async ({
    page
  }) => {
    await openOrder(page);
    await step(page, "destinations");
    await page.locator("[data-ssk-remove-dest]").first().click();
    await expect(page.locator("#ssk-duty-dest-0")).toHaveCount(0);
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-summary")).toContainText(
      "Tambahkan paling sedikit satu tujuan"
    );
  });
});

/* ------------------------------------------------------------- step 4: costs */

test.describe("step 4: costs", () => {
  async function fillLine(
    page: Page,
    index: number,
    row: {
      component: string;
      quantity: string;
      unit: string;
      price: string;
    }
  ) {
    await page.locator("#ssk-duty-add-line").click();
    await page
      .locator(`#ssk-duty-line-${index}-component`)
      .selectOption(row.component);
    await page
      .locator(`#ssk-duty-line-${index}-fundingSource`)
      .selectOption("CONTOH-A");
    await page.locator(`#ssk-duty-line-${index}-quantity`).fill(row.quantity);
    await page.locator(`#ssk-duty-line-${index}-unitLabel`).fill(row.unit);
    await page.locator(`#ssk-duty-line-${index}-unitPrice`).fill(row.price);
  }

  test("TST-009-1: it sends quantities and prices as decimal strings and shows the server's total", async ({
    page
  }) => {
    await openOrder(page, { hasCost: false }, "", NO_COSTS);
    await step(page, "costs");
    await expect(page.locator("#ssk-duty-cost-empty")).toBeVisible();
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
    await page.locator("#ssk-duty-departFrom").fill("Kantor Dinas Contoh");
    await page.locator("#ssk-duty-transportMode").fill("Kendaraan dinas");
    await forceOrder(page, { hasCost: true, rowVersion: 5 });
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    await expect(page.locator("#ssk-duty-review-total")).toHaveText(
      "Rp 550.000,00"
    );
    const [put] = only(await requests(page), "PUT", COSTS_PATH);

    expect(put?.body).toEqual({
      rowVersion: 2,
      departFrom: "Kantor Dinas Contoh",
      transportMode: "Kendaraan dinas",
      lines: [
        {
          memberId: null,
          component: "daily_allowance",
          fundingSource: "CONTOH-A",
          accountCode: null,
          quantity: "3.00",
          unitLabel: "hari",
          unitPrice: "100000.00"
        },
        {
          memberId: null,
          component: "transport",
          fundingSource: "CONTOH-A",
          accountCode: null,
          quantity: "1.00",
          unitLabel: "kali",
          unitPrice: "250000.00"
        }
      ]
    });
    await step(page, "costs");
    await expect(page.locator("#ssk-duty-total")).toHaveText("Rp 550.000,00");
  });

  test("TST-009-2: the amount is never sent, and what the server answers is what is shown", async ({
    page
  }) => {
    await openOrder(page, { hasCost: true });
    await step(page, "costs");
    await expect(page.locator("#ssk-duty-line-0-amount")).toHaveText(
      "Rp 300.000,00"
    );
    // The person changes the price; the amount shown for the line is no longer the saved one.
    await page.locator("#ssk-duty-line-0-unitPrice").fill("120000");
    await page.locator("#ssk-duty-add-line").click();
    await expect(page.locator("#ssk-duty-line-0-amount")).toHaveText(
      "Tampil setelah disimpan"
    );
    await page.locator("[data-ssk-remove-line]").last().click();
    // The server answers an amount that is NOT quantity x price: it is shown as given.
    await forceBody(
      page,
      "PUT",
      COSTS_PATH,
      200,
      ok(
        costs({
          lines: [
            {
              ...costs().lines[0],
              unitPrice: "120000.00",
              amount: "359999.00"
            }
          ],
          total: "359999.00"
        })
      )
    );
    await forceOrder(page, { hasCost: true });
    await page.locator("#ssk-duty-line-1 [data-ssk-remove-line]").click();
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review-total")).toHaveText(
      "Rp 359.999,00"
    );

    const [put] = only(await requests(page), "PUT", COSTS_PATH);
    const lines = (put?.body as { lines: Record<string, unknown>[] }).lines;

    expect(lines).toHaveLength(1);
    for (const line of lines) {
      expect(Object.keys(line).sort()).toEqual([
        "accountCode",
        "component",
        "fundingSource",
        "memberId",
        "quantity",
        "unitLabel",
        "unitPrice"
      ]);
    }
    expect(lines[0]).toMatchObject({
      quantity: "3.00",
      unitPrice: "120000.00"
    });
    await step(page, "costs");
    await expect(page.locator("#ssk-duty-line-0-amount")).toHaveText(
      "Rp 359.999,00"
    );
  });

  test("saved numbers come back as a person writes them, and are sent as they were stored", async ({
    page
  }) => {
    const [allowance, transport] = costs().lines;

    await openOrder(page, { hasCost: true }, "", {
      lines: [
        allowance,
        { ...transport, quantity: "1.50", unitPrice: "250000.25" }
      ]
    });
    await step(page, "costs");
    const line = (index: number, name: string) =>
      page.locator(`#ssk-duty-line-${index}-${name}`);

    await expect(line(0, "quantity")).toHaveValue("3");
    await expect(line(0, "unitPrice")).toHaveValue("100000");
    await expect(line(1, "quantity")).toHaveValue("1,50");
    await expect(line(1, "unitPrice")).toHaveValue("250000,25");
    // Written differently is not changed: the amounts are still those of the server.
    await expect(line(0, "amount")).toHaveText("Rp 300.000,00");
    await expect(line(1, "amount")).toHaveText("Rp 250.000,00");

    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    const [put] = only(await requests(page), "PUT", COSTS_PATH);

    expect(put?.body).toMatchObject({
      lines: [
        { quantity: "3.00", unitPrice: "100000.00" },
        { quantity: "1.50", unitPrice: "250000.25" }
      ]
    });
  });

  test("TST-009-2: an amount is told only while its line says what was saved", async ({
    page
  }) => {
    await openOrder(page, { hasCost: true });
    await step(page, "costs");
    const line = (index: number, name: string) =>
      page.locator(`#ssk-duty-line-${index}-${name}`);
    const group = page.locator("#ssk-duty-line-0");
    const others = page.locator("#ssk-duty-line-1");

    for (const [name, change, stored] of [
      ["quantity", "4", "3"],
      ["unitLabel", "malam", "hari"],
      ["unitPrice", "120000", "100000"]
    ] as const) {
      await line(0, name).fill(change);
      await expect(line(0, "amount")).toHaveText("Tampil setelah disimpan");
      await expect(group).not.toContainText("Dihitung server");
      await line(0, name).fill(stored);
      await expect(line(0, "amount")).toHaveText("Rp 300.000,00");
      await expect(group).toContainText("Dihitung server");
    }
    await line(0, "component").selectOption("lodging");
    await expect(line(0, "amount")).toHaveText("Tampil setelah disimpan");
    // Another line keeps the amount that was saved for it.
    await expect(line(1, "amount")).toHaveText("Rp 250.000,00");
    await expect(others).toContainText("Dihitung server");
  });

  test("a bad number marks its field and sends nothing", async ({ page }) => {
    await openOrder(page, { hasCost: true });
    await step(page, "costs");
    await page.locator("#ssk-duty-line-0-quantity").fill("0");
    await page.locator("#ssk-duty-line-1-unitPrice").fill("1.000.000");
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-line-0-quantity-error")).toContainText(
      "lebih dari nol"
    );
    await expect(
      page.locator("#ssk-duty-line-1-unitPrice-error")
    ).toContainText("paling banyak dua desimal");
    expect(only(await requests(page), "PUT", COSTS_PATH)).toHaveLength(0);
  });

  test("TST-051-1: an order with cost lines and no departure place is stopped and the field marked", async ({
    page
  }) => {
    await openOrder(page, { hasCost: true });
    await step(page, "costs");
    await page.locator("#ssk-duty-departFrom").fill("");
    await page.locator("#ssk-duty-save").click();

    await expect(page.locator("#ssk-duty-departFrom")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-departFrom-error")).toBeVisible();
    await expect(page.locator("#ssk-duty-transportMode")).not.toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-review")).toHaveCount(0);
    expect(only(await requests(page), "PUT", COSTS_PATH)).toHaveLength(0);
  });

  test("TST-051-2: an order without cost lines is not asked for the departure place or the means of transport", async ({
    page
  }) => {
    await openOrder(page, { hasCost: false }, "", NO_COSTS);
    await step(page, "costs");

    await expect(page.locator("#ssk-duty-departFrom")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-transportMode")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-spd")).toHaveCount(0);
    // Adding a line asks for them; removing it takes them away again.
    await page.locator("#ssk-duty-add-line").click();
    await expect(page.locator("#ssk-duty-departFrom")).toBeVisible();
    await page.locator("[data-ssk-remove-line]").click();
    await expect(page.locator("#ssk-duty-departFrom")).toHaveCount(0);
    // Saving no lines sends none and no SPD fields.
    await forceOrder(page, { hasCost: false });
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    const [put] = only(await requests(page), "PUT", COSTS_PATH);

    expect(put?.body).toMatchObject({
      lines: [],
      departFrom: null,
      transportMode: null
    });
  });

  test("TST-034-1: a reader who cannot read costs sees that the order has cost, with no amount and no cost request", async ({
    page
  }) => {
    await forceOrder(page, { hasCost: true, status: "in_review" });
    await page.goto(
      `${harness.origin}/duty-order?id=${ORDER}&without=costsRead,costsUpdate,update,submit`
    );
    await expect(page.locator("#ssk-duty-cost-note")).toContainText(
      "ST ini berbiaya"
    );
    await expect(page.locator("#ssk-duty-hascost")).toHaveText("Berbiaya");
    const text = await page.locator("#ssk-duty-panel").innerText();

    expect(text).not.toMatch(/Rp\s?\d/);
    expect(only(await requests(page), "GET", COSTS_PATH)).toHaveLength(0);
  });

  test("TST-034-2: when the server refuses the cost read, the screen says so and shows no amount", async ({
    page
  }) => {
    await forceOrder(page, { hasCost: true, status: "in_review" });
    await forceError(page, "GET", COSTS_PATH, 403, "ACCESS_DENIED");
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);

    await expect(page.locator("#ssk-duty-costs-problem")).toContainText(
      "tidak berwenang melihat biaya"
    );
    expect(await page.locator("#ssk-duty-panel").innerText()).not.toMatch(
      /Rp\s?\d/
    );
  });
});

/* ------------------------------------------ step 4: the shared list (REQ-079) */

test.describe("step 4: funding sources and account codes (REQ-079)", () => {
  const BUDGET_CODES = "/api/v1/ssk/budget-codes";
  const LOAD_FAILED =
    "Daftar sumber dana dan kode rekening tidak dapat dimuat. Baris yang sudah tersimpan tetap dapat dibaca.";
  const NOT_LISTED =
    "Kode ini tidak ada di daftar atau sudah tidak aktif. Pilih dari daftar.";
  const funding = (page: Page, index: number) =>
    page.locator(`#ssk-duty-line-${index}-fundingSource`);
  const account = (page: Page, index: number) =>
    page.locator(`#ssk-duty-line-${index}-accountCode`);
  const line = (over: Record<string, unknown>, index = 0) => ({
    ...costs().lines[index]!,
    ...over
  });
  const budgetCode = (over: Record<string, unknown>) => ({
    id: ID(701),
    kind: "funding_source",
    code: "CONTOH-A",
    name: "Sumber dana contoh A",
    status: "active",
    rowVersion: 1,
    ...over
  });

  async function openCosts(
    page: Page,
    lines: unknown[] = costs().lines,
    query = ""
  ) {
    await openOrder(page, { hasCost: true }, query, { lines });
    await step(page, "costs");
  }

  test("TST-079-1: a line chooses from the active entries, written as code and name", async ({
    page
  }) => {
    await openCosts(page);
    await expect(funding(page, 0).locator("option")).toHaveText([
      "Pilih sumber dana",
      "CONTOH-A, Sumber dana contoh A",
      "CONTOH-B, Sumber dana contoh B"
    ]);
    await expect(account(page, 0).locator("option")).toHaveText([
      "Tidak diisi",
      "9.9.99.01, Perjalanan dinas dalam daerah (contoh)",
      "9.9.99.02, Perjalanan dinas luar daerah (contoh)"
    ]);
    await expect(funding(page, 0)).toHaveValue("CONTOH-A");
    await account(page, 0).selectOption("9.9.99.02");
    await funding(page, 1).selectOption("CONTOH-B");
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();

    const [put] = only(await requests(page), "PUT", COSTS_PATH);

    expect(put?.body).toMatchObject({
      lines: [
        { fundingSource: "CONTOH-A", accountCode: "9.9.99.02" },
        { fundingSource: "CONTOH-B", accountCode: null }
      ]
    });
  });

  test("TST-079-4: a deactivated or unlisted stored code stays, is marked and stops the save", async ({
    page
  }) => {
    await openCosts(page, [
      line({ fundingSource: "CONTOH-LAMA" }),
      line({ accountCode: "8.8.88" }, 1)
    ]);
    await expect(funding(page, 0)).toHaveValue("CONTOH-LAMA");
    await expect(funding(page, 0).locator("option:checked")).toHaveText(
      "CONTOH-LAMA, Sumber dana contoh yang tidak dipakai lagi (tidak aktif)"
    );
    await expect(account(page, 1).locator("option:checked")).toHaveText(
      "8.8.88 (tidak ada di daftar)"
    );
    // Said at once, before anything is pressed.
    await expect(
      page.locator("#ssk-duty-line-0-fundingSource-error")
    ).toHaveText(NOT_LISTED);
    await expect(page.locator("#ssk-duty-line-1-accountCode-error")).toHaveText(
      NOT_LISTED
    );
    await expect(funding(page, 0)).toHaveAttribute("aria-invalid", "true");
    await expect(
      page.locator("#ssk-duty-line-1-fundingSource-error")
    ).toBeHidden();

    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-costs-summary")).toBeFocused();
    await expect(page.locator("#ssk-duty-costs-summary a")).toHaveCount(2);
    expect(only(await requests(page), "PUT", COSTS_PATH)).toHaveLength(0);

    await funding(page, 0).selectOption("CONTOH-A");
    await expect(
      page.locator("#ssk-duty-line-0-fundingSource-error")
    ).toBeHidden();
    await expect(funding(page, 0)).not.toHaveAttribute("aria-invalid", "true");
    await account(page, 1).selectOption("");
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    expect(only(await requests(page), "PUT", COSTS_PATH)).toHaveLength(1);
  });

  test("TST-079-6: without an active funding source the step says who fills the list", async ({
    page
  }) => {
    await forceBody(
      page,
      "GET",
      BUDGET_CODES,
      200,
      ok({
        items: [budgetCode({ status: "inactive" })],
        canManage: false
      })
    );
    await openOrder(page, { hasCost: false }, "", NO_COSTS);
    await step(page, "costs");
    await expect(page.locator("#ssk-duty-no-funding")).toHaveText(
      "Belum ada sumber dana yang dapat dipilih. Daftarnya diisi admin lembaga dinas."
    );
    await expect(page.locator("#ssk-duty-add-line")).toHaveCount(0);
  });

  test("a list the author's account may not read yet names who can change that, and offers no retry", async ({
    page
  }) => {
    await forceError(page, "GET", BUDGET_CODES, 403, "ACCESS_DENIED");
    await openCosts(page);
    await expect(page.locator("#ssk-duty-budget-problem")).toHaveText(
      "Akun Anda belum diberi izin membaca daftar sumber dana dan kode rekening, jadi biaya belum dapat diisi. Minta admin tenant memberikannya."
    );
    await expect(page.locator("[data-ssk-retry-budget]")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-add-line")).toHaveCount(0);
    await expect(funding(page, 0)).toHaveValue("CONTOH-A");
  });

  test("a list that cannot be read keeps the lines and what was typed, and can be read again", async ({
    page
  }) => {
    await forceError(page, "GET", BUDGET_CODES, 429, "RATE_LIMITED");
    await openCosts(page);
    await expect(page.locator("#ssk-duty-budget-problem")).toContainText(
      LOAD_FAILED
    );
    await expect(funding(page, 0)).toHaveValue("CONTOH-A");
    await expect(funding(page, 0).locator("option:checked")).toHaveText(
      "CONTOH-A"
    );
    await expect(
      page.locator("#ssk-duty-line-0-fundingSource-error")
    ).toBeHidden();
    await expect(page.locator("#ssk-duty-add-line")).toHaveCount(0);
    await page.locator("#ssk-duty-line-0-quantity").fill("7");
    await page.locator("[data-ssk-retry-budget]").click();

    await expect(page.locator("#ssk-duty-budget-problem")).toHaveCount(0);
    await expect(funding(page, 0).locator("option:checked")).toHaveText(
      "CONTOH-A, Sumber dana contoh A"
    );
    await expect(page.locator("#ssk-duty-line-0-quantity")).toHaveValue("7");
    await expect(page.locator("#ssk-duty-add-line")).toBeVisible();
    await expect(funding(page, 0)).toBeFocused();
  });

  test("a refused amount is explained at its field, a refused total above the form", async ({
    page
  }) => {
    await openCosts(page);
    await forceError(page, "PUT", COSTS_PATH, 400, "VALIDATION_ERROR", {
      fields: [
        { field: "lines.1.unitPrice", message: "Jumlah baris terlalu besar." },
        { field: "lines", message: "Total biaya terlalu besar." }
      ]
    });
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-line-1-unitPrice-error")).toHaveText(
      "Jumlah baris terlalu besar."
    );
    await expect(page.locator("#ssk-duty-costs-summary")).toContainText(
      "Total biaya terlalu besar."
    );
  });

  test("TST-079-3: a save the server refuses for a code marks that field and reads the list again", async ({
    page
  }) => {
    await openCosts(page);
    await forceError(page, "PUT", COSTS_PATH, 400, "VALIDATION_ERROR", {
      fields: [{ field: "lines.1.fundingSource", message: "Tidak aktif." }]
    });
    await page.locator("#ssk-duty-save").click();
    await expect(
      page.locator("#ssk-duty-line-1-fundingSource-error")
    ).toHaveText(NOT_LISTED);
    await expect(funding(page, 1)).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#ssk-duty-costs-summary")).toContainText(
      NOT_LISTED
    );
    expect(only(await requests(page), "GET", BUDGET_CODES)).toHaveLength(2);
  });

  test("TST-079-5: a refused submission names the cost line, leads to it, and can be sent again", async ({
    page
  }) => {
    const noConflicts = () =>
      forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));

    await openOrder(page, { hasCost: true });
    await noConflicts();
    await step(page, "review");
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      400,
      "VALIDATION_ERROR",
      { fields: [{ field: "lines.1.fundingSource", message: "Tidak aktif." }] }
    );
    await page.locator("#ssk-duty-submit").click();
    const missing = page.locator(
      '#ssk-duty-missing [data-missing="line.1.fundingSource"]'
    );

    await expect(missing).toContainText(
      "Sumber dana baris biaya 2 tidak ada di daftar atau sudah tidak aktif."
    );
    await missing.locator("button").click();
    await expect(
      page.locator("#ssk-duty-line-1-fundingSource-error")
    ).toHaveText(NOT_LISTED);
    await expect(page.locator("#ssk-duty-costs-summary")).toContainText(
      "Sumber dana"
    );
    await funding(page, 1).selectOption("CONTOH-B");
    await forceOrder(page, { hasCost: true });
    await noConflicts();
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("the list is asked for only by who may change the costs of a draft", async ({
    page
  }) => {
    await openCosts(page, costs().lines, "&without=costsUpdate");
    await expect(funding(page, 0)).toBeDisabled();
    await expect(funding(page, 0)).toHaveValue("CONTOH-A");
    await expect(
      page.locator("#ssk-duty-line-0-fundingSource-error")
    ).toBeHidden();
    await openOrder(page, { status: "in_review", hasCost: true });
    expect(only(await requests(page), "GET", BUDGET_CODES)).toHaveLength(0);
  });
});

/* ------------------------------------------------------------- step 5: review and submit */

test.describe("step 5: check and submit", () => {
  const conflict = (over: Record<string, unknown>) => ({
    employmentId: ID(301),
    name: "Pegawai Contoh 01",
    otherTrackingCode: "ST-2M9XA",
    overlapFrom: "2027-02-14",
    overlapTo: "2027-02-14",
    severity: "block",
    ...over
  });

  async function openReview(
    page: Page,
    over: Record<string, unknown> = {},
    conflicts: unknown[] = []
  ) {
    await forceOrder(page, over);
    await forceCosts(page);
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts }));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-panel")).toBeVisible();
    await step(page, "review");
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
  }

  test("TST-006-2: an order without an agenda and without a basis lists the basis as missing and cannot be submitted; the way back marks the field", async ({
    page
  }) => {
    await openReview(page, { agendaId: null, basisText: null });

    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Dasar penugasan"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();
    await expect(page.locator("#ssk-duty-submit-why")).toContainText(
      "Lengkapi dulu yang masih kurang."
    );
    await page.locator("[data-ssk-fix=basis]").click();
    await expect(page.locator("#ssk-duty-basisText")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-duty-basisText-error")).toBeVisible();
    expect(
      only(await requests(page), "POST", `${ORDER_PATH}/submit`)
    ).toHaveLength(0);
  });

  test("TST-006-2: when the server finds the basis missing, the review lists it and the order stays a draft", async ({
    page
  }) => {
    await openReview(page, { agendaId: AGENDA_ID });
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceBody(page, "POST", `${ORDER_PATH}/submit`, 400, {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Pesan server yang tidak ditampilkan.",
        details: {
          fields: [{ field: "basisText", message: "Dasar wajib diisi." }]
        }
      },
      meta: { correlationId: "corr-mock" }
    });
    await page.locator("#ssk-duty-submit").click();

    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Dasar penugasan"
    );
    // Nothing is marked on this step; what is missing stands in its list.
    await expect(page.locator("#ssk-duty-problem")).toHaveText(
      "Lengkapi dulu yang masih kurang."
    );
    await expectInView(page.locator("#ssk-duty-problem"));

    // Once the step is saved again the order can be sent again, without a reload.
    await page.locator("[data-ssk-fix=basis]").click();
    await page.locator("#ssk-duty-basisText").fill("Undangan CONTOH/01/2027.");
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ basisText: "Undangan CONTOH/01/2027.", rowVersion: 3 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-members-form")).toBeVisible();
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await step(page, "review");
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("a submission refused for a reason that no step names is told in the server's words", async ({
    page
  }) => {
    await openReview(page);
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      400,
      "VALIDATION_ERROR",
      { fields: [{ field: "body", message: "ST belum lengkap." }] }
    );
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toHaveText(
      "ST belum lengkap."
    );
  });

  test("a submission of an order that changed meanwhile reads it again, says so and repeats the clash check", async ({
    page
  }) => {
    await openReview(page);
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "STALE_VERSION"
    );
    await forceOrder(page, { rowVersion: 4 });
    await forceCosts(page);
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "berubah sejak Anda membukanya"
    );
    await expectInView(page.locator("#ssk-duty-problem"));
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
    await expect(page.locator("#ssk-duty-review-heading")).toBeFocused();
  });

  test("TST-007-4: a submission refused for one executor names them, leads to the row and can be sent again", async ({
    page
  }) => {
    await openReview(page);
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      400,
      "VALIDATION_ERROR",
      {
        fields: [
          { field: "members.1.employmentId", message: "Tidak dapat dipilih." }
        ]
      }
    );
    await page.locator("#ssk-duty-submit").click();

    const missing = page.locator("#ssk-duty-missing [data-missing]");

    await expect(missing).toHaveCount(1);
    await expect(missing).toContainText(
      "Pegawai Contoh 02 tidak dapat menjadi pelaksana lagi. Keluarkan dari daftar atau pilih pegawai lain."
    );
    await missing.getByRole("button").click();

    const remove = page.getByRole("button", {
      name: "Hapus Pegawai Contoh 02"
    });

    await expect(page.locator("#ssk-duty-members-summary")).toContainText(
      `Pegawai Contoh 02: ${CANNOT_BE_CHOSEN}`
    );
    await expect(remove).toHaveAccessibleDescription(CANNOT_BE_CHOSEN);
    await remove.click();
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ members: [MEMBER_1], rowVersion: 3 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-destinations-form")).toBeVisible();
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await step(page, "review");
    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Semua isian wajib sudah terisi"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("a complete order says nothing is missing and can be submitted, sending the version it was shown", async ({
    page
  }) => {
    await openReview(page);

    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Semua isian wajib sudah terisi"
    );
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
    await forceOrder(page, {
      status: "in_review",
      currentRound: 1,
      rowVersion: 3,
      activeStep: {
        stepNo: 1,
        roleLabel: "Kepala Bidang Contoh A",
        openedAt: "2027-02-01T03:12:00Z"
      }
    });
    await forceCosts(page);
    await page.locator("#ssk-duty-submit").click();

    // TST-011-1: once in review the content is read-only; the forms are gone.
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    await expectInView(page.locator("#ssk-flash"));
    await expect(page.locator("#ssk-duty-note")).toContainText(
      "tidak dapat diubah lagi"
    );
    await expect(page.locator("#ssk-duty-holder")).toContainText(
      "Kepala Bidang Contoh A"
    );
    await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
    await expect(page.locator("#ssk-duty-steps")).toBeEmpty();
    const [post] = only(await requests(page), "POST", `${ORDER_PATH}/submit`);

    expect(post?.body).toEqual({ rowVersion: 2 });
  });

  test("TST-005-4: an order that lasts longer than its agenda is warned about, with the dates and the days of both, and can still be submitted", async ({
    page
  }) => {
    await openReview(page, { endsOn: "2027-02-16" });

    const warning = page.locator("#ssk-duty-longer");

    await expect(warning).toContainText("Lebih lama dari agendanya");
    await expect(warning).toContainText(
      "Agenda 12 Februari 2027 - 14 Februari 2027 (3 hari), ST ini 12 Februari 2027 - 16 Februari 2027 (5 hari)."
    );
    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Semua isian wajib sudah terisi"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    expect(
      only(await requests(page), "POST", `${ORDER_PATH}/submit`)
    ).toHaveLength(1);
  });

  for (const [name, over] of [
    ["lasts as long as its agenda", {}],
    [
      "is on other days, as many as its agenda has",
      { startsOn: "2027-02-11", endsOn: "2027-02-13" }
    ],
    [
      "was made without an agenda",
      { agendaId: null, basisText: "Dasar contoh", endsOn: "2027-02-16" }
    ]
  ] as const) {
    test(`TST-005-4: an order that ${name} gets no such warning`, async ({
      page
    }) => {
      await openReview(page, over);
      await expect(page.locator("#ssk-duty-missing")).toContainText(
        "Semua isian wajib sudah terisi"
      );
      await expect(page.locator("#ssk-duty-longer")).toHaveCount(0);
    });
  }

  test("TST-010-1: a clash with a costed order is named and blocks the submit", async ({
    page
  }) => {
    await openReview(page, { hasCost: true }, [conflict({})]);

    await expect(page.locator("#ssk-duty-conflict-list")).toContainText(
      "ST-2M9XA"
    );
    await expect(page.locator("#ssk-duty-conflict-list")).toContainText(
      "tidak dapat diajukan"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();
    await expect(page.locator("#ssk-duty-submit-why")).toContainText(
      "Selesaikan bentrok"
    );
    const [check] = only(await requests(page), "POST", CONFLICTS);

    expect(check?.body).toEqual({
      employmentIds: [ID(301), ID(302)],
      startsOn: "2027-02-12",
      endsOn: "2027-02-14",
      hasCost: true,
      ignoreDutyOrderId: ORDER
    });
  });

  test("TST-010-1: when the server refuses the submit for a clash, the order it names is shown", async ({
    page
  }) => {
    await openReview(page, { hasCost: true });
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "MEMBER_CONFLICT",
      { trackingCodes: ["ST-2M9XA"] }
    );
    await page.locator("#ssk-duty-submit").click();

    await expect(page.locator("#ssk-duty-problem")).toContainText("ST-2M9XA");
    await expect(page.locator("#ssk-duty-review")).toBeVisible();
  });

  test("TST-010-2: a clash with an order that has no cost is only a warning, the submit goes ahead and the warning is shown", async ({
    page
  }) => {
    await openReview(page, { hasCost: false }, [
      conflict({ severity: "warn" })
    ]);

    await expect(page.locator("#ssk-duty-conflict-list")).toContainText(
      "penyetuju akan melihat peringatannya"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    await forceBody(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      200,
      ok({
        status: "in_review",
        round: 1,
        contentSha256: "a".repeat(64),
        steps: [],
        warnings: [conflict({ severity: "warn" })]
      })
    );
    await forceOrder(page, { status: "in_review", currentRound: 1 });
    await forceCosts(page);
    await page.locator("#ssk-duty-submit").click();

    await expect(page.locator("#ssk-duty-submit-warnings")).toContainText(
      "ST-2M9XA"
    );
  });

  test("a clash check answered after the dates were changed does not replace the new one", async ({
    page
  }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });

    await openOrder(page);
    await page.route(
      `**${CONFLICTS}`,
      async (route) => {
        await held;
        await route.fulfill({
          json: ok({
            conflicts: [
              {
                employmentId: MEMBER_1.employmentId,
                name: MEMBER_1.name,
                otherTrackingCode: "ST-2M9XA",
                overlapFrom: "2027-02-14",
                overlapTo: "2027-02-14",
                severity: "block"
              }
            ]
          })
        });
      },
      { times: 1 }
    );
    await step(page, "review");
    await step(page, "basics");
    await page.locator("#ssk-duty-endsOn").fill("2027-02-13");
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ endsOn: "2027-02-13", rowVersion: 3 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-flash")).toBeVisible();
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await step(page, "review");
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();

    const late = page.waitForResponse(`**${CONFLICTS}`);

    answer();
    await (await late).finished();
    await page.waitForTimeout(200);
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("what an earlier check found is not told while the new one runs", async ({
    page
  }) => {
    const box = page.locator("#ssk-duty-conflicts");
    const none = page.locator("#ssk-duty-conflicts-none");

    await openOrder(page);
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await step(page, "review");
    await expect(none).toBeVisible();

    // The dates are moved, so the last answer was about other days.
    await step(page, "basics");
    await page.locator("#ssk-duty-endsOn").fill("2027-02-13");
    await forceBody(
      page,
      "PATCH",
      ORDER_PATH,
      200,
      ok(order({ endsOn: "2027-02-13", rowVersion: 3 }))
    );
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-flash")).toBeVisible();
    let release = await hold(page, CONFLICTS);

    await step(page, "review");
    await expect(box).toContainText("Memuat");
    await expect(none).toHaveCount(0);
    await forceError(page, "POST", CONFLICTS, 500, "INTERNAL_ERROR");
    release();
    await expect(page.locator("#ssk-duty-conflicts-error")).toBeVisible();

    // A check that failed is not told either once it is made again.
    await step(page, "costs");
    release = await hold(page, CONFLICTS);
    await step(page, "review");
    await expect(box).toContainText("Memuat");
    await expect(page.locator("#ssk-duty-conflicts-error")).toHaveCount(0);
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    release();
    await expect(none).toBeVisible();
  });

  test("the refusals of a submit are worded: no published flow, no approver, stale version", async ({
    page
  }) => {
    await openReview(page);
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "POLICY_NOT_PUBLISHED"
    );
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "belum ditetapkan"
    );
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "NO_ELIGIBLE_APPROVER"
    );
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toContainText(
      "Tidak ada pejabat"
    );
  });

  test("a submission that goes through takes the refusal before it away", async ({
    page
  }) => {
    await openReview(page);
    await forceError(
      page,
      "POST",
      `${ORDER_PATH}/submit`,
      409,
      "POLICY_NOT_PUBLISHED"
    );
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-duty-problem")).toBeVisible();
    await forceOrder(page, {
      status: "in_review",
      currentRound: 1,
      rowVersion: 3
    });
    await forceCosts(page);
    await page.locator("#ssk-duty-submit").click();
    await expect(page.locator("#ssk-flash")).toContainText(
      "ST diajukan untuk ditinjau"
    );
    await expect(page.locator("#ssk-duty-problem")).toBeHidden();
  });

  test("an order with cost and no SPD fields lists them as missing", async ({
    page
  }) => {
    await forceOrder(page, { hasCost: true });
    await forceCosts(page, {
      departFrom: null,
      transportMode: "Kendaraan dinas"
    });
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await step(page, "review");

    await expect(page.locator("#ssk-duty-missing")).toContainText(
      "Tempat berangkat"
    );
    await expect(page.locator("#ssk-duty-missing")).not.toContainText(
      "Alat angkut"
    );
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();
  });
});

/* ------------------------------------------------------------- changes that were not saved (TST-011-3) */

test.describe("TST-011-3: a change that was not saved", () => {
  const NOT_SAVED = (name: string) =>
    `Perubahan di langkah ${name} belum disimpan.`;
  const EDITS = [
    {
      step: "basics",
      name: "Dasar dan jangka waktu",
      edit: (page: Page) =>
        page.locator("#ssk-duty-title").fill("Judul contoh yang baru"),
      kept: (page: Page) =>
        expect(page.locator("#ssk-duty-title")).toHaveValue(
          "Judul contoh yang baru"
        ),
      saved: { title: "Judul contoh yang baru" }
    },
    {
      step: "members",
      name: "Pelaksana",
      edit: (page: Page) =>
        page.getByRole("button", { name: "Hapus Pegawai Contoh 02" }).click(),
      kept: (page: Page) =>
        expect(page.locator("#ssk-duty-members-table tbody tr")).toHaveCount(1),
      saved: { members: [MEMBER_1] }
    },
    {
      step: "destinations",
      name: "Tujuan",
      edit: (page: Page) =>
        page.locator("#ssk-duty-dest-0-placeText").fill("Puskesmas Contoh 2"),
      kept: (page: Page) =>
        expect(page.locator("#ssk-duty-dest-0-placeText")).toHaveValue(
          "Puskesmas Contoh 2"
        ),
      saved: {
        destinations: [
          {
            placeText: "Puskesmas Contoh 2",
            regionCode: null,
            arriveOn: "2027-02-12",
            leaveOn: "2027-02-13"
          }
        ]
      }
    }
  ];

  /** The last step, with a conflict check that finds nothing. */
  async function review(page: Page) {
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await step(page, "review");
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
  }

  for (const change of EDITS) {
    test(`in the step "${change.name}" is named on the last step, which submits only after it is saved`, async ({
      page
    }) => {
      await openOrder(page);
      await step(page, change.step);
      await change.edit(page);
      await review(page);

      const missing = page.locator("#ssk-duty-missing [data-missing]");

      await expect(missing).toHaveCount(1);
      await expect(missing).toContainText(NOT_SAVED(change.name));
      await expect(page.locator("#ssk-duty-submit")).toBeDisabled();

      await missing.getByRole("button").click();
      await change.kept(page);
      await forceBody(
        page,
        "PATCH",
        ORDER_PATH,
        200,
        ok(order({ ...change.saved, rowVersion: 3 }))
      );
      await page.locator("#ssk-duty-save").click();
      await expect(page.locator("#ssk-flash")).toContainText("tersimpan");
      await review(page);
      await expect(missing).toHaveCount(0);
      await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
    });
  }

  test('in the step "Biaya" is named too, and saving it leads back to a last step that submits', async ({
    page
  }) => {
    await openOrder(page, { hasCost: true });
    await step(page, "costs");
    await page.locator("#ssk-duty-line-0-quantity").fill("4");
    await review(page);

    const missing = page.locator("#ssk-duty-missing [data-missing]");

    await expect(missing).toHaveCount(1);
    await expect(missing).toContainText(NOT_SAVED("Biaya"));
    await expect(page.locator("#ssk-duty-submit")).toBeDisabled();

    await missing.getByRole("button").click();
    await expect(page.locator("#ssk-duty-line-0-quantity")).toHaveValue("4");
    await forceBody(page, "PUT", COSTS_PATH, 200, ok(costs({ rowVersion: 6 })));
    await forceOrder(page, { hasCost: true, rowVersion: 6 });
    await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
    await expect(missing).toHaveCount(0);
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });

  test("is not claimed for a step that was only looked at, also when its text holds CRLF", async ({
    page
  }) => {
    await openOrder(page, {
      hasCost: true,
      taskText: "Baris pertama.\r\nBaris kedua."
    });
    for (const name of ["members", "destinations", "costs", "basics"]) {
      await step(page, name);
    }
    await review(page);
    await expect(page.locator("#ssk-duty-missing [data-missing]")).toHaveCount(
      0
    );
    await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
  });
});

/* ------------------------------------------------------------- where a step starts (rules 13 and 14) */

test("a step stands still while it is being saved, so its refusal and nothing typed is lost", async ({
  page
}) => {
  await openOrder(page);
  const release = await hold(page, ORDER_PATH);

  await page.locator("#ssk-duty-title").fill("Judul contoh yang baru");
  await page.locator("#ssk-duty-save").click();
  // A real press at the place of the link: the step must not change under the request.
  await page.evaluate(() => scrollTo(0, 0));
  const link = (await page.locator("#ssk-duty-step-costs").boundingBox())!;

  await page.mouse.click(link.x + link.width / 2, link.y + link.height / 2);
  await forceError(page, "PATCH", ORDER_PATH, 429, "RATE_LIMITED");
  release();
  await expect(page.locator("#ssk-duty-basics-summary")).toContainText(
    "Terlalu banyak permintaan"
  );
  await expect(page.locator("#ssk-duty-title")).toHaveValue(
    "Judul contoh yang baru"
  );
  // Afterwards the links work again.
  await step(page, "costs");
  await expect(page.locator("#ssk-duty-costs")).toBeVisible();
});

test("a button of a step keeps the focus of the keyboard in the step", async ({
  page
}) => {
  const heading = (name: string) => page.locator(`#ssk-duty-${name}-heading`);
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).press("Enter");

  await openOrder(page, { hasCost: true });
  await step(page, "members");
  const lead = page.locator("#ssk-duty-members-table tbody tr button").nth(2);

  await expect(lead).toHaveText("Jadikan ketua");
  await lead.press("Enter");
  await expect(lead).toHaveAttribute("aria-pressed", "true");
  await expect(lead).toBeFocused();

  // The next row takes the place of the one that went; after the last one, the heading.
  await press("Hapus Pegawai Contoh 01");
  await expect(
    page.getByRole("button", { name: "Hapus Pegawai Contoh 02" })
  ).toBeFocused();
  await press("Hapus Pegawai Contoh 02");
  await expect(heading("members")).toBeFocused();

  await page.locator("#ssk-duty-staff-submit").press("Enter");
  const add = page.locator("[data-ssk-add-member]").first();

  await add.press("Enter");
  await expect(page.locator("#ssk-duty-members-table tbody tr")).toHaveCount(1);
  await expect(add).toBeFocused();

  // A new row is where the reader goes on.
  await step(page, "destinations");
  await press("Tambah tujuan");
  await expect(page.locator("#ssk-duty-dest-1-placeText")).toBeFocused();
  await expectInView(page.locator("#ssk-duty-dest-1"));
  await press("Hapus tujuan 2");
  await expect(heading("destinations")).toBeFocused();

  await step(page, "costs");
  await press("Tambah baris biaya");
  await expect(page.locator("#ssk-duty-line-2-component")).toBeFocused();
  await expectInView(page.locator("#ssk-duty-line-2"));
  await press("Hapus baris biaya 1");
  await expect(
    page.getByRole("button", { name: "Hapus baris biaya 1" })
  ).toBeFocused();
});

for (const { width, height } of [
  { width: 1280, height: 720 },
  { width: 360, height: 740 }
]) {
  test.describe(`rule 14 at ${width} px: a step`, () => {
    test.use({ viewport: { width, height } });

    /** The heading of the step is on the screen, and the keyboard goes on from it. */
    async function expectStart(page: Page, name: string) {
      const heading = page.locator(`#ssk-duty-${name}-heading`);

      await expect(heading).toBeFocused();
      await expectInView(heading);
    }

    test("starts at its heading after the one before was saved, with the message above it", async ({
      page
    }) => {
      await openOrder(page, { hasCost: true });
      for (const [next, saved] of [
        ["members", "Dasar dan jangka waktu tersimpan."],
        ["destinations", "Pelaksana tersimpan."],
        ["costs", "Tujuan tersimpan."]
      ] as const) {
        await forceBody(
          page,
          "PATCH",
          ORDER_PATH,
          200,
          ok(order({ hasCost: true }))
        );
        await page.locator("#ssk-duty-save").click();
        await expectStart(page, next);
        await expect(page.locator("#ssk-flash")).toHaveText(saved);
        await expectInView(page.locator("#ssk-flash"));
      }
      await forceBody(page, "PUT", COSTS_PATH, 200, ok(costs()));
      await forceOrder(page, { hasCost: true });
      await page.locator("#ssk-duty-save").click();
      await expectStart(page, "review");
      await expect(page.locator("#ssk-flash")).toHaveText("Biaya tersimpan.");
      await expectInView(page.locator("#ssk-flash"));
    });

    test("starts at its heading below the message for a reader who scrolled while it was saved", async ({
      page
    }) => {
      await openOrder(page);
      const release = await hold(page, ORDER_PATH);

      await page.locator("#ssk-duty-save").click();
      await page.mouse.wheel(0, 9999);
      // The page arrives a moment after the wheel; the answer comes only then.
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollHeight - innerHeight - scrollY
          )
        )
        .toBeLessThan(1);
      release();
      await expectStart(page, "members");
      await expectInView(page.locator("#ssk-flash"));
    });

    test("starts at its heading from a link and from Kembali, also below a long title", async ({
      page
    }) => {
      await openOrder(page, { title: "Supervisi contoh ".repeat(12).trim() });
      for (const name of ["destinations", "costs", "review", "basics"]) {
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
        await page.locator(`#ssk-duty-step-${name}`).press("Enter");
        await expectStart(page, name);
      }
      await step(page, "costs");
      await page.locator("#ssk-duty-back-step").click();
      await expectStart(page, "destinations");
    });

    test("keeps its start while the conflict check answers, and a new check keeps the focus", async ({
      page
    }) => {
      await openOrder(page);
      const release = await hold(page, CONFLICTS);

      await step(page, "review");
      await expectStart(page, "review");
      await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
      release();
      await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
      await expectStart(page, "review");

      await forceBody(
        page,
        "POST",
        CONFLICTS,
        200,
        ok({
          conflicts: [
            {
              employmentId: MEMBER_1.employmentId,
              name: MEMBER_1.name,
              otherTrackingCode: "ST-2M9XA",
              overlapFrom: "2027-02-14",
              overlapTo: "2027-02-14",
              severity: "warn"
            }
          ]
        })
      );
      await page.locator("#ssk-duty-check-conflicts").press("Enter");
      await expect(page.locator("#ssk-duty-conflict-list")).toBeVisible();
      await expect(page.locator("#ssk-duty-check-conflicts")).toBeFocused();
      await expectInView(page.locator("#ssk-duty-check-conflicts"));
    });

    test("leaves a reader who went on in place when the conflict check answers", async ({
      page
    }) => {
      const heading = page.locator("#ssk-duty-review-heading");
      const steps = page.locator("#ssk-duty-preview-section [role=region]");
      const submit = page.locator("#ssk-duty-submit");

      /** Opens the step, goes on to `node` and only then lets the check answer. */
      async function answerAt(node: Locator, goOn: () => Promise<void>) {
        const top = () => node.evaluate((it) => it.getBoundingClientRect().top);

        await openOrder(page);
        const release = await hold(page, CONFLICTS);

        await step(page, "review");
        await expectStart(page, "review");
        await expect(steps).toBeVisible();
        await goOn();
        const before = await top();

        await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
        release();
        await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
        // The answer above it may take a line more than "Memuat…" did.
        expect(Math.abs((await top()) - before)).toBeLessThan(40);
      }

      await answerAt(submit, async () => {
        await submit.evaluate((node) => node.scrollIntoView({ block: "end" }));
        await expect(heading).not.toBeInViewport();
      });
      await expect(heading).toBeFocused();

      await answerAt(steps, () => steps.focus());
      await expect(steps).toBeFocused();
    });

    test("that refuses the submission says so on the screen, from the heading down", async ({
      page
    }) => {
      await openOrder(page);
      await forceBody(page, "POST", CONFLICTS, 200, ok({ conflicts: [] }));
      await step(page, "review");
      await expect(page.locator("#ssk-duty-conflicts-none")).toBeVisible();
      await forceError(
        page,
        "POST",
        `${ORDER_PATH}/submit`,
        400,
        "VALIDATION_ERROR",
        { fields: [{ field: "basisText", message: "Dasar wajib diisi." }] }
      );
      await page.locator("#ssk-duty-submit").click();
      await expectInView(page.locator("#ssk-duty-problem"));
      await expectStart(page, "review");
      await expectInView(page.locator("[data-missing=basis]"));
    });
  });
}

/* ------------------------------------------------------------- UI-06: read-only detail */

test.describe("UI-06: the detail", () => {
  test("a submitted order is read-only and shows its members, destinations and costs", async ({
    page
  }) => {
    await openOrder(page, {
      status: "in_review",
      hasCost: true,
      currentRound: 1,
      activeStep: {
        stepNo: 2,
        roleLabel: "Sekretaris Dinas",
        openedAt: "2027-02-01T03:12:00Z"
      }
    });

    await expect(page.locator("#ssk-duty-summary")).toContainText("ST-7K3QF");
    await expect(page.locator("#ssk-duty-round")).toContainText("Putaran 1");
    await expect(page.locator("#ssk-duty-holder")).toContainText(
      "Sekretaris Dinas"
    );
    await expect(page.locator("#ssk-duty-period")).toContainText(
      "12 Februari 2027"
    );
    await expect(page.locator("#ssk-duty-members-table")).toContainText(
      NIP_MASKED
    );
    await expect(page.locator("#ssk-duty-destinations-table")).toContainText(
      "Puskesmas Contoh 1"
    );
    await expect(page.locator("#ssk-duty-cost-table")).toContainText(
      "Uang harian"
    );
    await expect(
      page.locator("#ssk-duty-cost-table tbody tr").first()
    ).toContainText("3 hari");
    await expect(page.locator("#ssk-duty-total")).toHaveText("Rp 550.000,00");
    await expect(page.locator("#ssk-duty-depart")).toHaveText(
      "Kantor Dinas Contoh"
    );
    await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
  });

  test("TST-005-3: it shows the dates of the agenda the order was made from, and never asks for the agenda", async ({
    page
  }) => {
    await openOrder(page, { status: "in_review", endsOn: "2027-02-16" });

    await expect(page.locator("#ssk-duty-agenda-period")).toHaveText(
      "12 Februari 2027 - 14 Februari 2027"
    );
    await expect(page.locator("#ssk-duty-facts")).toContainText(
      "Tanggal agenda"
    );
    expect(
      (await requests(page)).filter((entry) => entry.path.includes("/agendas"))
    ).toEqual([]);

    await openOrder(page, {
      status: "in_review",
      agendaId: null,
      basisText: "Dasar contoh"
    });
    await expect(page.locator("#ssk-duty-basis")).toHaveText("Dasar contoh");
    await expect(page.locator("#ssk-duty-facts")).not.toContainText(
      "Tanggal agenda"
    );
  });

  test("a draft the reader may not change is read-only too, and says why", async ({
    page
  }) => {
    await openOrder(page, {}, "&without=update");
    await expect(page.locator("#ssk-duty-note")).toContainText(
      "tidak dapat mengubahnya"
    );
    await expect(page.locator("form[data-ssk-step]")).toHaveCount(0);
  });

  test("a returned order opens the wizard again", async ({ page }) => {
    await openOrder(page, { status: "returned", currentRound: 1 });
    await expect(page.locator("#ssk-duty-note")).toContainText(
      "dikembalikan untuk diperbaiki"
    );
    await expect(page.locator("#ssk-duty-basics-form")).toBeVisible();
  });

  test("an order outside the reader's scope is shown as not found", async ({
    page
  }) => {
    await forceError(page, "GET", ORDER_PATH, 404, "NOT_FOUND");
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-load-error")).toContainText(
      "tidak ditemukan"
    );
  });

  test("a refused read is worded and offers no retry", async ({ page }) => {
    await forceError(page, "GET", ORDER_PATH, 403, "ACCESS_DENIED");
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-load-error")).toContainText(
      "tidak berwenang"
    );
    await expect(page.locator("[data-ssk-retry-order]")).toHaveCount(0);
  });
});

/* ------------------------------------------------------------- accessibility and narrow screens */

const STEPS = ["basics", "members", "destinations", "costs", "review"] as const;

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

for (const name of STEPS.filter((entry) => entry !== "review")) {
  test(`TST-081-9: every text field of the step ${name} cleans a paste and says so`, async ({
    page
  }) => {
    await openOrder(page, { hasCost: true });
    await step(page, name);
    await expectCleanPastes(page);
  });
}

test.describe("accessibility and narrow screens", () => {
  test("the list: axe finds no serious or critical violation, and there is no horizontal scroll at 360 px", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/duty-orders`);
    await expect(page.locator("#ssk-duty-table")).toBeVisible();
    await expectNoSeriousViolation(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await noHorizontalScroll(page);
  });

  test("the start form: axe and 360 px", async ({ page }) => {
    await page.goto(`${harness.origin}/duty-order-new`);
    await expect(page.locator("#ssk-dutynew-form")).toBeVisible();
    await expectNoSeriousViolation(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await noHorizontalScroll(page);
  });

  for (const name of STEPS) {
    test(`the wizard, step ${name}: axe and 360 px`, async ({ page }) => {
      await forceBody(
        page,
        "POST",
        CONFLICTS,
        200,
        ok({
          conflicts: [
            {
              employmentId: ID(301),
              name: "Pegawai Contoh 01",
              otherTrackingCode: "ST-2M9XA",
              overlapFrom: "2027-02-14",
              overlapTo: "2027-02-14",
              severity: "warn"
            }
          ]
        })
      );
      await openOrder(page, { hasCost: true, endsOn: "2027-02-16" });
      await step(page, name);
      await expect(
        page.locator(
          `#ssk-duty-${name === "review" ? "review" : `${name}-form`}`
        )
      ).toBeVisible();
      if (name === "members") {
        await page.locator("#ssk-duty-staff-search").fill("Contoh");
        await page.locator("#ssk-duty-staff-submit").click();
        await expect(page.locator("#ssk-duty-staff-table")).toBeVisible();
      }
      if (name === "review") {
        await expect(page.locator("#ssk-duty-longer")).toBeVisible();
        await expect(page.locator("#ssk-duty-conflict-list")).toBeVisible();
      }
      await expectNoSeriousViolation(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await noHorizontalScroll(page);
    });
  }

  test("the errors of a step: axe and 360 px", async ({ page }) => {
    await openOrder(page);
    await page.locator("#ssk-duty-title").fill("");
    await page.locator("#ssk-duty-save").click();
    await expect(page.locator("#ssk-duty-basics-summary")).toBeVisible();
    await expectNoSeriousViolation(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await noHorizontalScroll(page);
  });

  test("the read-only detail: axe and 360 px", async ({ page }) => {
    await openOrder(page, { status: "in_review", hasCost: true });
    await expect(page.locator("#ssk-duty-cost-table")).toBeVisible();
    await expectNoSeriousViolation(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await noHorizontalScroll(page);
  });
});
