/**
 * Stage 11.1 evidence of issue S1/08: every scenario of REQ-001 (TST-001-1 and
 * TST-001-2), REQ-002 (TST-002-1 and TST-002-2), REQ-003 (TST-003-1 and TST-003-2)
 * and REQ-004 (TST-004-1 and TST-004-2) runs in a real browser against the mock
 * generated from the contract (`tools/ssk/mock.ts`), through the harness pages
 * `/agendas` (UI-02) and `/agenda?id=...` (UI-03).
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: the request it sends, what it shows for the answer, and what it
 * refuses to send. An answer the mock would not give (three agendas, a proposed
 * agenda, a refusal such as `SELF_DECISION`) is reached by making the harness
 * answer the next matching request with the body the test gives it. What the
 * server and the database do with each rule is proved in stages 11.2 and 11.3.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal
 * scroll at 360 px, on both screens.
 *
 * Issue #279 added what the reader sees of a return or a cancellation afterwards: the
 * mark in the list and the reason, the time and the party in the detail (TST-002-3,
 * TST-002-4, TST-004-3).
 *
 * Issue #294 added what the page offers a reader who may not take the next step, by what
 * the server says of them: nothing, and who takes it (TST-002-6, TST-005-5).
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
const AGENDAS = "/api/v1/ssk/agendas";
const UNITS = "/api/v1/ssk/units";
const UNIT_C = {
  id: ID(103),
  name: "Pustu Contoh C",
  orgLevel: "puskesmas",
  letterCode: "PST-C",
  officeId: ID(113),
  parentUnitId: null,
  unitKind: "pustu",
  letterheadAddress: null,
  letterheadContact: null,
  status: "active",
  rowVersion: 1
};
const UNITS_FAILED =
  "Unit tidak dapat dimuat. Muat ulang halaman untuk memilih unit.";
const NO_UNIT =
  "Hari ini Anda tidak tercatat bekerja di unit yang aktif, jadi agenda belum dapat Anda rencanakan. Minta bagian kepegawaian mencatat tempat kerja Anda. Bila sudah tercatat, minta admin lembaga Anda memeriksa pendaftaran unitnya.";
const TODAY = "2027-02-10";

function agenda(over: Record<string, unknown>) {
  return {
    id: ID(201),
    unit: {
      id: UNIT_A,
      name: "Bidang Contoh A",
      orgLevel: "dinas",
      letterCode: "BID-A"
    },
    title: "Supervisi imunisasi di Puskesmas Contoh 1",
    description: "Pendampingan pencatatan dan rantai dingin vaksin.",
    startsAt: "2027-02-08T01:00:00Z",
    endsAt: "2027-02-09T08:00:00Z",
    locationText: "Puskesmas Contoh 1",
    regionCode: null,
    status: "confirmed",
    lastReason: null,
    activeDutyOrders: 0,
    createdByMe: false,
    mayDecide: true,
    mayCreateDutyOrder: true,
    unitActive: true,
    rowVersion: 3,
    ...over
  };
}

const RETURN_REASON = "Mohon lengkapi:\n1. tempat kegiatan\n2. pelaksana";

/** What the contract says of the last return or cancellation, in WIB 20 January, 10.15. */
const lastReason = (
  givenBy: "creator" | "officer",
  reason = RETURN_REASON
) => ({
  reason,
  givenBy,
  at: "2027-01-20T03:15:00Z"
});
const GIVEN_AT = "20 Januari 2027, 10.15 WIB";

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

/** The next answer to the list of units; without it the mock gives the contract's example. */
async function forceUnits(
  page: Page,
  items: unknown[],
  nextCursor: string | null = null
) {
  await forceBody(page, "GET", UNITS, 200, {
    success: true,
    data: { items, nextCursor },
    meta: { correlationId: "corr-mock" }
  });
}

async function forceList(page: Page, items: unknown[]) {
  await forceBody(page, "GET", AGENDAS, 200, {
    success: true,
    data: { items, nextCursor: null },
    meta: { correlationId: "corr-mock" }
  });
}

async function forceOne(page: Page, item: unknown) {
  await forceBody(page, "GET", `${AGENDAS}/${ID(201)}`, 200, {
    success: true,
    data: item,
    meta: { correlationId: "corr-mock" }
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

/** The query string of a logged request, as an object. */
function queryOf(entry: HarnessRequest | undefined): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(entry?.query ?? ""));
}

async function openList(page: Page, query = "") {
  await page.goto(`${harness.origin}/agendas?today=${TODAY}${query}`);
  await expect(page.locator("#ssk-agenda-body")).not.toContainText("Memuat");
}

async function openDetail(page: Page, query = "") {
  await page.goto(`${harness.origin}/agenda?id=${ID(201)}${query}`);
  await expect(page.locator("#ssk-agenda-detail")).not.toContainText("Memuat");
}

const rows = (page: Page) => page.locator("#ssk-agenda-table tbody tr");

async function fillForm(
  page: Page,
  values: { start: string; end: string; title?: string }
) {
  await page.locator("#ssk-agenda-unitId").selectOption(UNIT_A);
  await page
    .locator("#ssk-agenda-title")
    .fill(values.title ?? "Rapat koordinasi contoh");
  await page.locator("#ssk-agenda-startsAt").fill(values.start);
  await page.locator("#ssk-agenda-endsAt").fill(values.end);
  await page.locator("#ssk-agenda-locationText").fill("Ruang rapat contoh");
}

test.describe("REQ-001 Merencanakan agenda", () => {
  test("TST-001-1 a saved draft appears in the list", async ({ page }) => {
    const draft = agenda({
      id: ID(299),
      title: "Rapat koordinasi contoh",
      status: "draft",
      createdByMe: true,
      rowVersion: 1,
      startsAt: "2027-02-15T01:00:00Z",
      endsAt: "2027-02-15T08:00:00Z"
    });
    await forceList(page, []);
    await forceList(page, [draft]);
    await openList(page);
    await expect(page.locator("#ssk-agenda-unitId option")).toHaveCount(3);

    await fillForm(page, {
      start: "2027-02-15T08:00",
      end: "2027-02-15T15:00"
    });
    await page.locator("#ssk-agenda-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda disimpan sebagai draf."
    );
    await expectInView(page.locator("#ssk-flash"));
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Rapat koordinasi contoh");
    await expect(rows(page).first()).toContainText("Draf");

    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === AGENDAS
    );
    expect(post?.body).toMatchObject({
      unitId: UNIT_A,
      title: "Rapat koordinasi contoh",
      startsAt: "2027-02-15T01:00:00Z",
      endsAt: "2027-02-15T08:00:00Z",
      description: null
    });
  });

  test("TST-001-2 an end before the start is refused and the end field is marked", async ({
    page
  }) => {
    await openList(page);

    await fillForm(page, {
      start: "2027-02-15T15:00",
      end: "2027-02-15T08:00"
    });
    await page.locator("#ssk-agenda-submit").click();

    await expect(page.locator("#ssk-agenda-endsAt")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-agenda-endsAt-error")).toContainText(
      "setelah waktu mulai"
    );
    await expect(page.locator("#ssk-agenda-startsAt")).not.toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-agenda-summary")).toBeVisible();
    // Nothing was sent.
    expect(
      (await requests(page)).filter(
        (entry) => entry.method === "POST" && entry.path === AGENDAS
      )
    ).toHaveLength(0);
  });

  test("the server's own refusal of the end marks the same field", async ({
    page
  }) => {
    await openList(page);
    await forceError(page, "POST", AGENDAS, 400, "VALIDATION_ERROR", {
      fields: [
        { field: "endsAt", message: "Waktu selesai harus setelah mulai." }
      ]
    });

    await fillForm(page, {
      start: "2027-02-15T08:00",
      end: "2027-02-15T15:00"
    });
    await page.locator("#ssk-agenda-submit").click();

    await expect(page.locator("#ssk-agenda-endsAt")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });

  test("TST-001-3 the form asks for the units of a new agenda, and the only one is chosen", async ({
    page
  }) => {
    await forceUnits(page, [UNIT_C]);
    await openList(page);
    const unit = page.locator("#ssk-agenda-unitId");

    await expect(unit.locator("option:checked")).toHaveText("Pustu Contoh C");
    const asked = (await requests(page)).filter(
      (entry) => entry.method === "GET" && entry.path === UNITS
    );
    expect(asked.map(queryOf)).toEqual([{ limit: "50", mayCreate: "agenda" }]);

    // With more than one the writer chooses.
    await openList(page);
    await expect(unit.locator("option")).toHaveCount(3);
    await expect(unit).toHaveValue("");
  });

  test("TST-001-3 units that come in more than one answer are all offered", async ({
    page
  }) => {
    await forceUnits(page, [UNIT_C], "more");
    await forceUnits(page, [
      { ...UNIT_C, id: ID(104), name: "Pustu Contoh D" }
    ]);
    await openList(page);

    await expect(page.locator("#ssk-agenda-unitId option")).toHaveText([
      "Pilih unit",
      "Pustu Contoh C",
      "Pustu Contoh D"
    ]);
    const asked = (await requests(page)).filter(
      (entry) => entry.method === "GET" && entry.path === UNITS
    );
    expect(asked.map(queryOf)).toEqual([
      { limit: "50", mayCreate: "agenda" },
      { limit: "50", mayCreate: "agenda", cursor: "more" }
    ]);
  });

  test("TST-001-4 an account that works in no active unit reads why and who arranges it, instead of a form", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceUnits(page, []);
    await openList(page);

    await expect(page.locator("#ssk-agenda-no-unit")).toHaveText(NO_UNIT);
    await expect(page.locator("#ssk-agenda-form")).toHaveCount(0);
    await expect(rows(page).first()).toBeVisible();
    await expectReadable(page);
  });

  test("units that could not be loaded are no reason to say that the writer works nowhere", async ({
    page
  }) => {
    await forceError(page, "GET", UNITS, 500, "INTERNAL_ERROR");
    await openList(page);

    await expect(page.locator("#ssk-agenda-unitId-error")).toHaveText(
      UNITS_FAILED
    );
    await expect(page.locator("#ssk-agenda-form")).toBeVisible();
    await expect(page.locator("#ssk-agenda-no-unit")).toHaveCount(0);
  });

  test("a caller who may not plan agendas gets no form", async ({ page }) => {
    await openList(page, "&without=create");

    await expect(page.locator("#ssk-agenda-form")).toHaveCount(0);
  });
});

test.describe("REQ-002 Konfirmasi agenda", () => {
  test("TST-002-1 an officer confirms a proposed agenda and can then create a duty order", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);

    await page.locator("#ssk-agenda-confirm").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");
    await expectInView(page.locator("#ssk-flash"));
    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dikonfirmasi"
    );
    await expect(page.locator("#ssk-agenda-create-duty-order")).toBeVisible();
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveText(
      "Buat ST"
    );
    const post = (await requests(page)).find(
      (entry) => entry.path === `${AGENDAS}/${ID(201)}/confirm`
    );
    expect(post?.method).toBe("POST");
    expect(post?.body).toEqual({ rowVersion: 3 });
  });

  test("a confirmed agenda offers no duty order button to a reader without ssk.duty_orders.create", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "confirmed", createdByMe: false }));
    await openDetail(page, "&without=createDutyOrder");

    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dikonfirmasi"
    );
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);
  });

  test("TST-002-2 the creator who is also an officer cannot confirm and is told to ask another officer", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: true }));
    await openDetail(page);

    await expect(page.locator("#ssk-agenda-confirm")).toBeDisabled();
    await expect(page.locator("#ssk-agenda-self-note")).toContainText(
      "pejabat lain"
    );
    await expect(page.locator("#ssk-agenda-confirm")).toHaveAttribute(
      "aria-describedby",
      "ssk-agenda-self-note"
    );
  });

  test("TST-002-2 when the server refuses (SELF_DECISION) the screen names another authorized officer", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/confirm`,
      403,
      "SELF_DECISION"
    );

    await page.locator("#ssk-agenda-confirm").click();

    await expect(page.locator("#ssk-agenda-problem")).toContainText(
      "pejabat lain yang berwenang"
    );
    await expectInView(page.locator("#ssk-agenda-problem"));
    await expect(page.locator("#ssk-agenda-summary")).toContainText("Diajukan");
  });

  test("a caller who holds no office of the unit is told so", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/confirm`,
      403,
      "NOT_OFFICE_HOLDER"
    );

    await page.locator("#ssk-agenda-confirm").click();

    await expect(page.locator("#ssk-agenda-problem")).toContainText(
      "tidak sedang menjabat"
    );
  });

  test("REQ-077: a confirmation refused for want of a second factor points to My account", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/confirm`,
      403,
      "MFA_ENROLMENT_REQUIRED"
    );

    await page.locator("#ssk-agenda-confirm").click();

    await expect(page.locator("#ssk-agenda-problem")).toContainText(
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    );
    await expect(page.locator("#ssk-agenda-summary")).toContainText("Diajukan");
  });

  test("returning a proposal asks for a reason first", async ({ page }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);

    await page.locator("#ssk-agenda-return").click();
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
    await page.locator("#ssk-reason-reason").fill("terlalu singkat");
    await page.locator("#ssk-reason-submit").click();
    // Fifteen characters pass; a shorter one does not.
    await expect(page.locator("#ssk-reason-dialog")).toBeHidden();

    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await page.locator("#ssk-agenda-return").click();
    await page.locator("#ssk-reason-reason").fill("pendek");
    await page.locator("#ssk-reason-submit").click();
    await expect(page.locator("#ssk-reason-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
  });

  test("TST-002-3 the list tells a returned draft from one that was never proposed", async ({
    page
  }) => {
    await forceList(page, [
      agenda({
        id: ID(211),
        status: "draft",
        createdByMe: true,
        lastReason: lastReason("officer")
      }),
      agenda({ id: ID(212), status: "draft", createdByMe: true }),
      agenda({
        id: ID(213),
        status: "proposed",
        createdByMe: true,
        lastReason: lastReason("officer")
      })
    ]);
    await openList(page);

    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toContainText("Draf");
    await expect(rows(page).nth(0)).toContainText("Dikembalikan");
    await expect(rows(page).nth(1)).not.toContainText("Dikembalikan");
    // It waits for the officer again: the mark was for its author.
    await expect(rows(page).nth(2)).not.toContainText("Dikembalikan");
  });

  test("TST-002-3 the officer who returns a proposal sees at once what its author will read", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed", createdByMe: false }));
    await openDetail(page);
    await expect(page.locator("#ssk-agenda-reason")).toHaveCount(0);

    await page.locator("#ssk-agenda-return").click();
    await page
      .locator("#ssk-reason-reason")
      .fill("Tanggal bentrok dengan rapat koordinasi.");
    await page.locator("#ssk-reason-submit").click();

    // The answer is the contract's own example of a return.
    await expect(page.locator("#ssk-agenda-reason")).toContainText(
      "Alasan: Tanggal bentrok dengan rapat koordinasi."
    );
  });

  test("TST-002-4 the officer reads the reason of the return until the agenda is confirmed", async ({
    page
  }) => {
    const again = {
      createdByMe: false,
      lastReason: lastReason("officer"),
      rowVersion: 5
    };

    await forceOne(page, agenda({ ...again, status: "proposed" }));
    await openDetail(page);
    await expect(page.locator("#ssk-agenda-reason")).toContainText(
      `Dikembalikan pejabat unit pada ${GIVEN_AT}.`
    );

    await forceBody(page, "POST", `${AGENDAS}/${ID(201)}/confirm`, 200, {
      success: true,
      data: agenda({ ...again, status: "confirmed", rowVersion: 6 }),
      meta: { correlationId: "corr-mock" }
    });
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dikonfirmasi"
    );
    await expect(page.locator("#ssk-agenda-reason")).toHaveCount(0);
  });
});

/** The page as a reader sees it who may not take the next step: at 360 px, with no axe finding. */
async function expectReadable(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();

  expect(
    results.violations.filter(
      (violation) =>
        violation.impact === "serious" || violation.impact === "critical"
    )
  ).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0);
}

test.describe("what the server would refuse is not offered (#294)", () => {
  const decisions = (page: Page) =>
    page.locator("#ssk-agenda-confirm, #ssk-agenda-return, #ssk-agenda-cancel");
  const nextStep = (page: Page) => page.locator("#ssk-agenda-next-step");

  test("TST-002-6 an official without an office in the unit reads who decides, and gets no buttons", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceOne(page, agenda({ status: "proposed", mayDecide: false }));
    await openDetail(page);

    await expect(nextStep(page)).toHaveText(
      "Hanya pejabat yang berwenang di Bidang Contoh A yang dapat memutuskan agenda ini."
    );
    await expect(decisions(page)).toHaveCount(0);
    await expectReadable(page);
  });

  for (const status of ["draft", "confirmed", "cancelled"]) {
    test(`TST-002-6 the same official gets no "Batalkan" on an agenda that is ${status}, and no words about a decision`, async ({
      page
    }) => {
      await forceOne(page, agenda({ status, mayDecide: false }));
      await openDetail(page, "&without=createDutyOrder");

      await expect(page.locator("#ssk-agenda-facts")).toBeVisible();
      await expect(decisions(page)).toHaveCount(0);
      await expect(nextStep(page)).toHaveCount(0);
    });
  }

  test("a creator who holds no office in the unit still cancels their proposal", async ({
    page
  }) => {
    await forceOne(
      page,
      agenda({ status: "proposed", createdByMe: true, mayDecide: false })
    );
    await openDetail(page);

    await expect(page.locator("#ssk-agenda-cancel")).toBeEnabled();
    await expect(page.locator("#ssk-agenda-confirm")).toHaveCount(0);
    await expect(page.locator("#ssk-agenda-return")).toHaveCount(0);
    await expect(nextStep(page)).toContainText("Hanya pejabat yang berwenang");
  });

  test("TST-005-5 a confirmed agenda of another unit offers no duty order and says who creates it", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceOne(page, agenda({ mayCreateDutyOrder: false }));
    await openDetail(page);

    await expect(nextStep(page)).toHaveText(
      "Anda tidak bekerja di Bidang Contoh A, jadi ST dari agenda ini dibuat pegawai unit itu."
    );
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);
    // The officer of the unit keeps what is theirs.
    await expect(page.locator("#ssk-agenda-cancel")).toBeEnabled();
    await expectReadable(page);
  });

  test("TST-005-6 a confirmed agenda of a unit that is no longer active offers no duty order and says so", async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const mayCreateDutyOrder of [true, false]) {
      await forceOne(page, agenda({ unitActive: false, mayCreateDutyOrder }));
      await openDetail(page);

      await expect(nextStep(page)).toHaveText(
        "Bidang Contoh A sudah tidak aktif, jadi ST baru untuk unit itu tidak dapat dibuat. Bila kegiatannya tetap berjalan, rencanakan di unit yang masih aktif."
      );
      await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(
        0
      );
      await expect(page.locator("#ssk-agenda-cancel")).toBeEnabled();
    }
    await expectReadable(page);
  });

  test("an officer of the unit who works in it reads no such line", async ({
    page
  }) => {
    for (const status of ["proposed", "confirmed"]) {
      await forceOne(page, agenda({ status }));
      await openDetail(page);
      await expect(page.locator("#ssk-agenda-cancel")).toBeEnabled();
      await expect(nextStep(page)).toHaveCount(0);
    }
  });

  test("an officer whose term ended while the page was open is told so, and the buttons go", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "proposed" }));
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/confirm`,
      403,
      "NOT_OFFICE_HOLDER"
    );
    await forceOne(page, agenda({ status: "proposed", mayDecide: false }));

    await page.locator("#ssk-agenda-confirm").click();

    await expect(decisions(page)).toHaveCount(0);
    await expect(nextStep(page)).toBeVisible();
    // Looked at last: the page that was read again must not take it away.
    await expect(page.locator("#ssk-agenda-problem")).toBeVisible();
    await expect(page.locator("#ssk-agenda-problem")).toContainText(
      "tidak sedang menjabat"
    );
  });

  // A return names the office; a cancellation is refused with the bare code (`sskAgendaCancel`).
  for (const [action, code, words] of [
    ["return", "NOT_OFFICE_HOLDER", "tidak sedang menjabat"],
    ["cancel", "ACCESS_DENIED", "tidak berwenang"]
  ] as const) {
    test(`an officer whose term ended while they wrote a reason is told so on the page, and the buttons go: ${action}`, async ({
      page
    }) => {
      await forceOne(page, agenda({ status: "proposed" }));
      await openDetail(page);
      await forceError(
        page,
        "POST",
        `${AGENDAS}/${ID(201)}/${action}`,
        403,
        code
      );
      await forceOne(page, agenda({ status: "proposed", mayDecide: false }));

      await page.locator(`#ssk-agenda-${action}`).click();
      await page.locator("#ssk-reason-reason").fill(RETURN_REASON);
      await page.locator("#ssk-reason-submit").click();

      await expect(page.locator("#ssk-reason-dialog")).toBeHidden();
      await expect(decisions(page)).toHaveCount(0);
      await expect(nextStep(page)).toBeVisible();
      await expect(page.locator("#ssk-agenda-problem")).toBeVisible();
      await expect(page.locator("#ssk-agenda-problem")).toContainText(words);
    });
  }
});

for (const [id, status, givenBy, words] of [
  ["TST-002-3", "draft", "officer", "Dikembalikan pejabat unit"],
  ["TST-002-3", "draft", "creator", "Dikembalikan pembuatnya"],
  ["TST-004-3", "cancelled", "officer", "Dibatalkan pejabat unit"],
  ["TST-004-3", "cancelled", "creator", "Dibatalkan pembuatnya"]
] as const) {
  test(`${id} the detail of an agenda says who gave the reason, when and why: ${status} by the ${givenBy}`, async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await forceOne(
      page,
      agenda({ status, createdByMe: true, lastReason: lastReason(givenBy) })
    );
    await openDetail(page);
    const notice = page.locator("#ssk-agenda-reason");

    await expect(notice).toBeVisible();
    await expect(notice).toContainText(`${words} pada ${GIVEN_AT}.`);
    // Rule 18 of docs/ssk/ux.md: with the lines its writer gave it.
    expect(await notice.innerText()).toContain(`Alasan: ${RETURN_REASON}`);

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();

    expect(
      results.violations.filter(
        (violation) =>
          violation.impact === "serious" || violation.impact === "critical"
      )
    ).toEqual([]);
  });
}

for (const [name, over] of [
  ["a draft that was never returned", { status: "draft" }],
  [
    "a confirmed agenda that was returned before",
    { status: "confirmed", lastReason: lastReason("officer") }
  ],
  [
    "a completed agenda that was returned before",
    { status: "completed", lastReason: lastReason("officer") }
  ]
] as const) {
  test(`the detail shows no reason for ${name}`, async ({ page }) => {
    await forceOne(page, agenda({ createdByMe: true, ...over }));
    await openDetail(page);

    await expect(page.locator("#ssk-agenda-facts")).toBeVisible();
    await expect(page.locator("#ssk-agenda-reason")).toHaveCount(0);
  });
}

test("a reason with a word that is wider than the screen does not push the page sideways", async ({
  page
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await forceOne(
    page,
    agenda({
      status: "draft",
      createdByMe: true,
      lastReason: lastReason(
        "officer",
        `Lihat https://contoh.test/${"undangan".repeat(12)}`
      )
    })
  );
  await openDetail(page);

  await expect(page.locator("#ssk-agenda-reason")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    )
  ).toBeLessThanOrEqual(0);
});

test.describe("REQ-003 Daftar dan kalender", () => {
  test("TST-003-1 the list shows what the server returns, for the unit of the reader", async ({
    page
  }) => {
    await forceList(page, [
      agenda({ id: ID(211), title: "Agenda unit A satu" }),
      agenda({
        id: ID(212),
        title: "Agenda unit A dua",
        startsAt: "2027-02-12T01:00:00Z",
        endsAt: "2027-02-12T05:00:00Z"
      }),
      agenda({
        id: ID(213),
        title: "Agenda unit A tiga",
        startsAt: "2027-02-20T01:00:00Z",
        endsAt: "2027-02-20T05:00:00Z"
      })
    ]);
    await openList(page);

    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator("#ssk-agenda-month")).toHaveText("Februari 2027");
    await expect(page.locator("#ssk-agenda-table")).not.toContainText("unit B");
    // The calendar marks the days that have an agenda.
    await expect(page.locator("[data-ssk-day='2027-02-12']")).toBeVisible();
    await expect(page.locator("[data-ssk-day='2027-02-13']")).toHaveCount(0);

    await page.locator("[data-ssk-day='2027-02-12']").click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Agenda unit A dua");
    await page.locator("[data-ssk-clear-day]").click();
    await expect(rows(page)).toHaveCount(3);

    // The request carries the month and no unit: the server narrows to the unit.
    const get = (await requests(page)).find(
      (entry) => entry.method === "GET" && entry.path === AGENDAS
    );
    expect(queryOf(get)).toMatchObject({
      from: "2027-02-01",
      to: "2027-02-28"
    });
    expect(queryOf(get)).not.toHaveProperty("unitId");
  });

  test("TST-003-2 a search that finds nothing shows the no-results state with a way back", async ({
    page
  }) => {
    await openList(page);
    await forceList(page, []);

    await page.locator("#ssk-agendafilter-search").fill("zzz-tidak-ada");
    await page.locator("#ssk-agenda-search").click();

    await expect(page.locator("#ssk-agenda-body")).toContainText(
      "Tidak ada agenda yang cocok"
    );
    const clear = page.locator("#ssk-agenda-clear-search-empty");
    await expect(clear).toHaveText("Hapus pencarian");
    const searched = (await requests(page)).filter(
      (entry) => entry.method === "GET" && entry.path === AGENDAS
    );
    expect(queryOf(searched.at(-1))).toMatchObject({ search: "zzz-tidak-ada" });

    await clear.click();
    await expect(rows(page).first()).toBeVisible();
    await expect(page.locator("#ssk-agendafilter-search")).toHaveValue("");
    const cleared = (await requests(page)).filter(
      (entry) => entry.method === "GET" && entry.path === AGENDAS
    );
    expect(queryOf(cleared.at(-1))).not.toHaveProperty("search");
  });

  test("an empty month and a failed load are told apart", async ({ page }) => {
    await forceList(page, []);
    await openList(page);
    await expect(page.locator("#ssk-agenda-body")).toContainText(
      "Tidak ada agenda pada periode ini"
    );

    await forceError(page, "GET", AGENDAS, 500, "INTERNAL_ERROR");
    await page.locator("[data-ssk-shift='1']").click();
    await expect(page.locator("#ssk-agenda-body")).toContainText(
      "tidak dapat dimuat"
    );
    await page.locator("[data-ssk-retry-agendas]").click();
    await expect(rows(page).first()).toBeVisible();
  });

  test("the month moves and the period can be dropped to search every date", async ({
    page
  }) => {
    await openList(page);

    await page.locator("[data-ssk-shift='1']").click();
    await expect(page.locator("#ssk-agenda-month")).toHaveText("Maret 2027");
    await page.locator("[data-ssk-toggle-dates]").click();
    await expect(page.locator("#ssk-agenda-month")).toHaveText("Semua agenda");

    const list = (await requests(page)).filter(
      (entry) => entry.method === "GET" && entry.path === AGENDAS
    );
    expect(queryOf(list.at(-2))).toMatchObject({
      from: "2027-03-01",
      to: "2027-03-31"
    });
    expect(queryOf(list.at(-1))).not.toHaveProperty("from");
  });
});

test.describe("REQ-004 Pembatalan agenda", () => {
  test("TST-004-1 a confirmed agenda without a duty order is cancelled with a reason", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "confirmed", createdByMe: false }));
    await openDetail(page);

    await page.locator("#ssk-agenda-cancel").click();
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
    await page
      .locator("#ssk-reason-reason")
      .fill("Kegiatan ditunda karena anggaran belum cair.");
    await page.locator("#ssk-reason-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dibatalkan.");
    await expectInView(page.locator("#ssk-flash"));
    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dibatalkan"
    );
    await expect(page.locator("#ssk-agenda-cancel")).toHaveCount(0);
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);
    const post = (await requests(page)).find(
      (entry) => entry.path === `${AGENDAS}/${ID(201)}/cancel`
    );
    expect(post?.body).toEqual({
      rowVersion: 3,
      reason: "Kegiatan ditunda karena anggaran belum cair."
    });
  });

  test("TST-004-1 a cancellation without a reason is not sent", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "confirmed", createdByMe: false }));
    await openDetail(page);

    await page.locator("#ssk-agenda-cancel").click();
    await page.locator("#ssk-reason-submit").click();

    await expect(page.locator("#ssk-reason-reason")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("TST-004-2 an agenda with a duty order in review is not cancelled and the refusal names its tracking code", async ({
    page
  }) => {
    await forceOne(
      page,
      agenda({ status: "confirmed", createdByMe: false, activeDutyOrders: 1 })
    );
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/cancel`,
      409,
      "AGENDA_HAS_ACTIVE_ORDER",
      { trackingCodes: ["ST-7K3QF"] }
    );

    await page.locator("#ssk-agenda-cancel").click();
    await page
      .locator("#ssk-reason-reason")
      .fill("Kegiatan dibatalkan oleh pimpinan unit.");
    await page.locator("#ssk-reason-submit").click();

    await expect(page.locator("#ssk-reason-summary")).toContainText("ST-7K3QF");
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
    await page.locator("[data-ssk-close-reason]").click();
    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dikonfirmasi"
    );
    await expect(page.locator("#ssk-agenda-orders")).toContainText("1");
  });

  test("a stale version reloads the agenda and says so", async ({ page }) => {
    await forceOne(page, agenda({ status: "draft", createdByMe: true }));
    await openDetail(page);
    await forceError(
      page,
      "POST",
      `${AGENDAS}/${ID(201)}/propose`,
      409,
      "STALE_VERSION"
    );
    await forceOne(
      page,
      agenda({ status: "proposed", createdByMe: true, rowVersion: 4 })
    );

    await page.locator("#ssk-agenda-propose").click();

    await expect(page.locator("#ssk-agenda-problem")).toContainText(
      "sudah berubah"
    );
    await expect(page.locator("#ssk-agenda-summary")).toContainText("Diajukan");
  });
});

test.describe("one main button: the next step of this reader (rule 1)", () => {
  // The whole page, because a second main button elsewhere would spoil it as well.
  const main = (page: Page) => page.locator(".btn-primary:visible");

  for (const [what, over, labels] of [
    [
      "a draft of their own",
      { status: "draft", createdByMe: true },
      ["Ajukan ke pejabat unit"]
    ],
    [
      "a proposal that this officer may decide",
      { status: "proposed" },
      ["Konfirmasi agenda"]
    ],
    ["a confirmed agenda of their unit", {}, ["Buat ST"]],
    [
      "a proposal of their own, which someone else confirms",
      { status: "proposed", createdByMe: true },
      []
    ],
    ["an agenda that was cancelled", { status: "cancelled" }, []]
  ] as const) {
    test(`${what}: ${labels[0] ?? "none"}`, async ({ page }) => {
      await forceOne(page, agenda(over));
      await openDetail(page);
      await expect(page.locator("#ssk-agenda-facts")).toBeVisible();
      await expect(main(page)).toHaveText([...labels]);
    });
  }

  test("a draft that is being edited: only the button that saves it", async ({
    page
  }) => {
    await forceOne(page, agenda({ status: "draft", createdByMe: true }));
    await openDetail(page);
    await page.locator("#ssk-agenda-edit").click();
    await expect(main(page)).toHaveText(["Simpan draf"]);
  });
});

test.describe("REQ-001 Ubah draf", () => {
  test("a creator edits the draft and proposes it", async ({ page }) => {
    await forceOne(
      page,
      agenda({ status: "draft", createdByMe: true, rowVersion: 1 })
    );
    await openDetail(page);

    await page.locator("#ssk-agenda-edit").click();
    await expect(page.locator("#ssk-agendaedit-title")).toHaveValue(
      "Supervisi imunisasi di Puskesmas Contoh 1"
    );
    await expect(page.locator("#ssk-agendaedit-startsAt")).toHaveValue(
      "2027-02-08T08:00"
    );
    await page
      .locator("#ssk-agendaedit-title")
      .fill("Supervisi imunisasi ubahan");
    await page.locator("#ssk-agendaedit-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Draf disimpan.");
    await expectInView(page.locator("#ssk-flash"));
    const patch = (await requests(page)).find(
      (entry) => entry.method === "PATCH"
    );
    expect(patch?.path).toBe(`${AGENDAS}/${ID(201)}`);
    expect(patch?.body).toMatchObject({
      title: "Supervisi imunisasi ubahan",
      rowVersion: 1,
      startsAt: "2027-02-08T01:00:00Z"
    });

    await page.locator("#ssk-agenda-propose").click();
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda diajukan ke pejabat unit."
    );
  });

  test("TST-001-5 the unit of the draft stays chosen when it is not among those offered", async ({
    page
  }) => {
    await forceUnits(page, [UNIT_C]);
    await forceOne(page, agenda({ status: "draft", createdByMe: true }));
    await openDetail(page);
    await page.locator("#ssk-agenda-edit").click();
    const unit = page.locator("#ssk-agendaedit-unitId");

    await expect(unit.locator("option:checked")).toHaveText("Bidang Contoh A");
    await expect(unit.locator("option")).toHaveText([
      "Pilih unit",
      "Pustu Contoh C",
      "Bidang Contoh A"
    ]);
    const asked = (await requests(page)).find(
      (entry) => entry.method === "GET" && entry.path === UNITS
    );
    expect(queryOf(asked)).toEqual({ limit: "50", mayCreate: "agenda" });

    await page.locator("#ssk-agendaedit-title").fill("Judul contoh baru");
    await page.locator("#ssk-agendaedit-submit").click();
    await expect(page.locator("#ssk-flash")).toBeVisible();
    const saved = (await requests(page)).find(
      (entry) => entry.method === "PATCH"
    );
    expect(saved?.body).toMatchObject({
      unitId: UNIT_A,
      title: "Judul contoh baru"
    });
  });

  test("units that could not be loaded are named in the form, which keeps the unit of the draft", async ({
    page
  }) => {
    await forceError(page, "GET", UNITS, 500, "INTERNAL_ERROR");
    await forceOne(page, agenda({ status: "draft", createdByMe: true }));
    await openDetail(page);
    await page.locator("#ssk-agenda-edit").click();

    await expect(page.locator("#ssk-agendaedit-unitId-error")).toHaveText(
      UNITS_FAILED
    );
    await expect(
      page.locator("#ssk-agendaedit-unitId option:checked")
    ).toHaveText("Bidang Contoh A");
  });

  test("a draft that is being edited cannot be proposed as it was saved before", async ({
    page
  }) => {
    const propose = page.locator("#ssk-agenda-propose");

    await forceOne(page, agenda({ status: "draft", createdByMe: true }));
    await openDetail(page);
    await expect(propose).toBeVisible();
    await page.locator("#ssk-agenda-edit").click();
    await page.locator("#ssk-agendaedit-title").fill("Judul contoh baru");
    await expect(propose).toBeHidden();
    await page.locator("#ssk-agendaedit-cancel").click();
    await expect(propose).toBeVisible();
    await expect(page.locator("#ssk-agenda-edit")).toBeFocused();
  });

  test("someone else's draft offers no edit", async ({ page }) => {
    await forceOne(page, agenda({ status: "draft", createdByMe: false }));
    await openDetail(page);

    await expect(page.locator("#ssk-agenda-edit")).toHaveCount(0);
    await expect(page.locator("#ssk-agenda-propose")).toHaveCount(0);
  });

  test("an agenda outside the reader's scope is shown as not found", async ({
    page
  }) => {
    await forceError(page, "GET", `${AGENDAS}/${ID(201)}`, 404, "NOT_FOUND");
    await page.goto(`${harness.origin}/agenda?id=${ID(201)}`);

    await expect(page.locator("#ssk-agenda-load-error")).toContainText(
      "tidak ditemukan"
    );
  });
});

for (const [name, path, ready] of [
  ["list and calendar", `/agendas?today=${TODAY}`, "#ssk-agenda-table"],
  ["detail", `/agenda?id=${ID(201)}`, "#ssk-agenda-facts"]
] as const) {
  test.describe(`${name}: accessibility and narrow screens`, () => {
    test("axe finds no serious or critical violation", async ({ page }) => {
      await page.goto(`${harness.origin}${path}`);
      await expect(page.locator(ready)).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect(
        results.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        )
      ).toEqual([]);
    });

    test("there is no horizontal scroll at 360 px", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`${harness.origin}${path}`);
      await expect(page.locator(ready)).toBeVisible();
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth
      );

      expect(overflow).toBe(false);
    });
  });
}

test("axe finds none in the reason dialog and the edit form", async ({
  page
}) => {
  await forceOne(
    page,
    agenda({ status: "draft", createdByMe: true, rowVersion: 1 })
  );
  await openDetail(page);
  await page.locator("#ssk-agenda-edit").click();
  await expect(page.locator("#ssk-agendaedit-form")).toBeVisible();
  const edit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  await page.locator("#ssk-agendaedit-cancel").click();
  await page.locator("#ssk-agenda-cancel").click();
  await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
  const dialog = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  for (const results of [edit, dialog]) {
    expect(
      results.violations.filter(
        (violation) =>
          violation.impact === "serious" || violation.impact === "critical"
      )
    ).toEqual([]);
  }
});
