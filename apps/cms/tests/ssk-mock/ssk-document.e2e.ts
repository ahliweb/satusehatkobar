/**
 * Stage 11.1 evidence of issue S1/18: the screen side of every scenario of REQ-023
 * (TST-023-1, TST-023-2), REQ-024 (TST-024-1, TST-024-2), REQ-025 (TST-025-1,
 * TST-025-2), REQ-026 (TST-026-1, TST-026-2), REQ-027 (TST-027-1, TST-027-2),
 * REQ-028 (TST-028-1, TST-028-2), REQ-049 (TST-049-1, TST-049-2) and REQ-050
 * (TST-050-1, TST-050-2) runs in a real browser against the mock generated from the
 * contract (`tools/ssk/mock.ts`), through the harness pages `/documents` (the list
 * and the number book of UI-08), `/document-order?id=...` (the letters of one duty
 * order, UI-08) and `/document-print?id=...` (the print preview, UI-09).
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: the request it sends, what it shows for the answer, and what it refuses
 * to send. An answer the mock would not give (a list that already holds the letters,
 * a file that turned clean) is reached by making the harness answer the next
 * matching request with the body the test gives it. What the server and the
 * database do with each rule (the number taken in one transaction without a gap or
 * a repeat, the snapshot that cannot change, the scan, the revocation of the SPD
 * with its ST, the layout of the print form) is proved in stages 11.2 and 11.3;
 * those scenarios appear here only by what the screen shows, sends or refuses to
 * send. TST-025-2 (the database refuses to change an issued document) has no screen
 * side at all: the only test of it here is that the screen offers no edit control.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal scroll
 * at 360 px on the list, the number book, the letters of an order (with the upload
 * and the revoke panel open) and the print preview.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";
import { expectInView, hold } from "./helpers";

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
const ST = ID(701);
const SPD_1 = ID(702);
const SPD_2 = ID(703);
const SPD_3 = ID(704);
const FILE = ID(751);
const HASH = "3f1c0a5e7b2d4896a0c1e2f3048576b9d8c7a6f5e4d3c2b1a09f8e7d6c5b4a39";
const ORDER_PATH = `/api/v1/ssk/duty-orders/${ORDER}`;
const ORDER_DOCS = `${ORDER_PATH}/documents`;
const TEMPLATES = "/api/v1/ssk/document-templates";
const HOLDERS = "/api/v1/ssk/office-holders";
const LEDGER = "/api/v1/ssk/document-numbers";

const member = (n: number) => ({
  id: ID(400 + n),
  employmentId: ID(300 + n),
  name: `Pegawai Contoh ${String(n).padStart(2, "0")}`,
  nipMasked: `••••••••••••••000${n}`,
  rankGrade: "Penata, III/c",
  positionTitle: "Pengelola Program Contoh",
  unitName: "Bidang Contoh A",
  isLead: n === 1
});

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
    title: "Supervisi imunisasi di Puskesmas Contoh 1",
    taskText: "Melaksanakan supervisi pencatatan imunisasi.",
    basisText: "Dasar contoh",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: [member(1), member(2), member(3)],
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-13"
      }
    ],
    hasCost: true,
    status: "approved",
    currentRound: 1,
    activeStep: null,
    createdByMe: true,
    rowVersion: 7,
    ...over
  };
}

function doc(over: Record<string, unknown> = {}) {
  return {
    id: ST,
    dutyOrderId: ORDER,
    documentType: "st",
    memberId: null,
    number: "CONTOH/014/BID-A/2027",
    datedOn: "2027-02-03",
    templateVersion: 1,
    status: "issued",
    contentSha256: HASH,
    signedFile: null,
    replacement: null,
    revokeReason: null,
    ...over
  };
}

const spd = (n: number, over: Record<string, unknown> = {}) =>
  doc({
    id: [SPD_1, SPD_2, SPD_3][n - 1],
    documentType: "spd",
    memberId: ID(400 + n),
    number: `CONTOH/${String(20 + n).padStart(3, "0")}/BID-A/2027`,
    ...over
  });

const signedFile = (over: Record<string, unknown> = {}) => ({
  id: FILE,
  fileSha256: HASH,
  byteSize: 2_097_152,
  scanStatus: "pending",
  rejectionReason: null,
  uploadedAt: "2027-02-04T04:00:00Z",
  ...over
});

const templateRow = (documentType: "st" | "spd", over = {}) => ({
  id: ID(documentType === "st" ? 801 : 802),
  documentType,
  version: 3,
  status: "published",
  legalBasis: "Dasar hukum contoh",
  signerTitle: null,
  effectiveFrom: "2026-01-01",
  draftedByMe: false,
  blocks: [],
  ...over
});

const holderRow = (over = {}) => ({
  id: ID(901),
  unitId: UNIT_A,
  unitName: "Bidang Contoh A",
  roleKey: "commitment_officer",
  roleLabel: "Pejabat Pembuat Komitmen",
  tenantUserId: ID(950),
  holderName: "Pejabat Contoh 07",
  capacity: "definitive",
  decreeRef: "SK/CONTOH/1",
  effectiveFrom: "2026-01-01",
  effectiveTo: null,
  revokedAt: null,
  ...over
});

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

async function forceHtml(page: Page, path: string, html: string) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method: "GET",
      path,
      response: { status: 200, body: html, html: true }
    }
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

type Open = {
  order?: Record<string, unknown>;
  documents?: unknown[];
  templates?: unknown[];
  holders?: unknown[];
  query?: string;
};

/** Opens the letters of one duty order: the order, its letters, the templates and the signers. */
async function openOrder(page: Page, options: Open = {}) {
  await forceBody(page, "GET", ORDER_PATH, 200, ok(options.order ?? order()));
  await forceBody(
    page,
    "GET",
    ORDER_DOCS,
    200,
    ok({ documents: options.documents ?? [] })
  );
  await forceBody(
    page,
    "GET",
    TEMPLATES,
    200,
    ok({
      items: options.templates ?? [templateRow("st"), templateRow("spd")],
      nextCursor: null
    })
  );
  await forceBody(
    page,
    "GET",
    HOLDERS,
    200,
    ok({ items: options.holders ?? [holderRow()], nextCursor: null })
  );
  await page.goto(
    `${harness.origin}/document-order?id=${ORDER}${options.query ?? ""}`
  );
  await expect(page.locator("#ssk-doc-order-title")).toBeVisible();
}

const pdfBytes = (size = 2048) =>
  Buffer.concat([
    Buffer.from("%PDF-1.7\n"),
    Buffer.alloc(size, 0x20),
    Buffer.from("\n%%EOF\n")
  ]);

/* ------------------------------------------------------------------ UI-08: issue (REQ-023, REQ-026, REQ-050) */

test.describe("UI-08: issuing the letters", () => {
  test("TST-023-1: an approved order is issued with its date and version, and the numbers are the server's", async ({
    page
  }) => {
    await openOrder(page);
    await expect(page.locator("#ssk-doc-issue-form")).toBeVisible();
    await expect(page.locator("#ssk-doc-dated")).toHaveValue(
      /^\d{4}-\d{2}-\d{2}$/
    );
    await page.locator("#ssk-doc-dated").fill("2027-02-03");
    await forceBody(
      page,
      "POST",
      ORDER_DOCS,
      201,
      ok({
        documents: [
          doc(),
          spd(1, { number: "CONTOH/021/BID-A/2027" }),
          spd(2, { number: "CONTOH/022/BID-A/2027" }),
          spd(3, { number: "CONTOH/023/BID-A/2027" })
        ]
      })
    );
    await page.locator("#ssk-doc-issue-send").click();

    await expect(page.locator("#ssk-doc-flash")).toContainText(
      "1 ST dan 3 SPD"
    );
    await expectInView(page.locator("#ssk-doc-flash"));
    const numbers = page.locator("[data-ssk-number]");

    await expect(numbers).toHaveCount(4);
    await expect(numbers.nth(0)).toHaveText("CONTOH/014/BID-A/2027");
    await expect(numbers.nth(3)).toHaveText("CONTOH/023/BID-A/2027");
    // The form leaves once the letters exist: a second issue is not offered.
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
    const posts = only(await requests(page), "POST", ORDER_DOCS);

    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ datedOn: "2027-02-03", rowVersion: 7 });
    expect(posts[0]!.idempotencyKey).toBeTruthy();
  });

  test("TST-023-1: a double press sends one request", async ({ page }) => {
    await openOrder(page);
    await page.locator("#ssk-doc-dated").fill("2027-02-03");
    await page
      .locator("#ssk-doc-issue-send")
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
    await expect(page.locator("#ssk-doc-flash")).toBeVisible();
    expect(only(await requests(page), "POST", ORDER_DOCS)).toHaveLength(1);
  });

  test("TST-023-2: an order that is not approved is not offered the issue control and no request is sent", async ({
    page
  }) => {
    await openOrder(page, { order: order({ status: "in_review" }) });
    await expect(page.locator("#ssk-doc-not-approved")).toContainText(
      "Hanya surat tugas yang sudah disetujui"
    );
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
    expect(only(await requests(page), "POST", ORDER_DOCS)).toHaveLength(0);
  });

  test("TST-023-2: a refusal NOT_APPROVED from the server says that no number was taken and reloads the order", async ({
    page
  }) => {
    await openOrder(page);
    await forceError(page, "POST", ORDER_DOCS, 409, "NOT_APPROVED");
    await forceBody(
      page,
      "GET",
      ORDER_PATH,
      200,
      ok(order({ status: "returned", rowVersion: 8 }))
    );
    await forceBody(page, "GET", ORDER_DOCS, 200, ok({ documents: [] }));
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-problem")).toContainText(
      "tidak ada nomor yang diambil"
    );
    await expectInView(page.locator("#ssk-doc-problem"));
    await expect(page.locator("#ssk-doc-not-approved")).toBeVisible();
    await expect(page.locator("[data-ssk-number]")).toHaveCount(0);
  });

  test("an order without the publish capability sees the reason and no control", async ({
    page
  }) => {
    await openOrder(page, { query: "&without=publish" });
    await expect(page.locator("#ssk-doc-no-publish")).toBeVisible();
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
  });

  test("a stale version is worded and the screen reads the order again", async ({
    page
  }) => {
    await openOrder(page);
    await forceError(page, "POST", ORDER_DOCS, 409, "STALE_VERSION");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-problem")).toContainText(
      "berubah sejak Anda membukanya"
    );
    expect(
      only(await requests(page), "GET", ORDER_PATH).length
    ).toBeGreaterThan(1);
  });

  test("the decider of the order is told in words that another officer has to issue (SOD-04)", async ({
    page
  }) => {
    await openOrder(page);
    await forceError(page, "POST", ORDER_DOCS, 403, "SELF_DECISION");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-problem")).toContainText(
      "ikut memutuskan surat tugas ini"
    );
  });

  test("an empty date is refused on the screen with no request", async ({
    page
  }) => {
    await openOrder(page);
    await page.locator("#ssk-doc-dated").fill("");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-dated-error")).toBeVisible();
    expect(only(await requests(page), "POST", ORDER_DOCS)).toHaveLength(0);
  });

  test("TST-026-1: an order with cost and three executors says it makes one ST and three SPD", async ({
    page
  }) => {
    await openOrder(page);
    await expect(page.locator("#ssk-doc-issue-summary")).toHaveText(
      "Penerbitan menghasilkan 1 ST dan 3 SPD, satu untuk tiap pelaksana."
    );
  });

  test("TST-026-2: an order without cost makes only the ST and asks for no signer of the SPD", async ({
    page
  }) => {
    await openOrder(page, { order: order({ hasCost: false }) });
    await expect(page.locator("#ssk-doc-issue-summary")).toHaveText(
      "Penerbitan menghasilkan 1 ST."
    );
    await expect(page.locator("#ssk-doc-issuer-note")).toBeVisible();
    await expect(page.locator("#ssk-doc-template-spd")).toHaveCount(0);
    await expect(page.locator("#ssk-doc-issuers")).toHaveCount(0);
  });

  test("TST-050-1: the signer of the travel orders is shown by name before issuing", async ({
    page
  }) => {
    await openOrder(page);
    await expect(page.locator("#ssk-doc-issuers")).toContainText(
      "Pejabat Contoh 07, Pejabat Pembuat Komitmen"
    );
    await expect(page.locator("#ssk-doc-template-st")).toContainText("versi 3");
    await expect(page.locator("#ssk-doc-template-spd")).toContainText(
      "versi 3"
    );
    const holders = only(await requests(page), "GET", HOLDERS);

    expect(holders[0]!.query).toContain("activeOn=");
  });

  test("TST-050-2: with no signer of the travel orders the screen says so and a refusal NO_SPD_ISSUER says that no number was taken", async ({
    page
  }) => {
    await openOrder(page, { holders: [] });
    await expect(page.locator("#ssk-doc-issuer-none")).toContainText(
      "Belum ada pejabat pembuat komitmen"
    );
    // The check is a hint: the server decides, and the screen still sends.
    await forceError(page, "POST", ORDER_DOCS, 409, "NO_SPD_ISSUER");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-problem")).toContainText(
      "tidak ada nomor yang diambil"
    );
    await expect(page.locator("[data-ssk-number]")).toHaveCount(0);
  });

  test("a revoked or expired holder of the SPD signer office does not count as a signer", async ({
    page
  }) => {
    await openOrder(page, {
      holders: [
        holderRow({ revokedAt: "2026-06-01T00:00:00Z" }),
        holderRow({ id: ID(902), effectiveTo: "2026-02-01T00:00:00Z" }),
        holderRow({ id: ID(903), roleKey: "unit_head" })
      ]
    });
    await expect(page.locator("#ssk-doc-issuer-none")).toBeVisible();
  });

  test("a missing template for a kind is named, and the link goes to the templates", async ({
    page
  }) => {
    await openOrder(page, { templates: [templateRow("st")] });
    await expect(page.locator("#ssk-doc-template-spd")).toContainText(
      "Tidak ada templat terbit yang berlaku untuk SPD"
    );
    await expect(
      page.getByRole("link", { name: "Buka templat naskah" })
    ).toHaveAttribute("href", "/templates");
  });

  const lettersOfAll = () => [doc(), spd(1), spd(2), spd(3)];

  for (const [what, documents] of [
    ["before the letters exist", []],
    ["once the letters exist", lettersOfAll()]
  ] as const) {
    test(`a reader who cannot issue is not told about templates and signers, ${what}`, async ({
      page
    }) => {
      await openOrder(page, {
        query: "&without=publish",
        documents: [...documents]
      });
      await expect(page.locator("#ssk-doc-checks")).toHaveCount(0);

      // Most roles may read neither list, so the screen does not ask for them either.
      const log = await requests(page);

      expect(only(log, "GET", TEMPLATES)).toHaveLength(0);
      expect(only(log, "GET", HOLDERS)).toHaveLength(0);
    });
  }

  test("what issuing needs leaves together with the form, once the letters are issued", async ({
    page
  }) => {
    await openOrder(page);
    await expect(page.locator("#ssk-doc-issuers")).toBeVisible();
    await forceBody(
      page,
      "POST",
      ORDER_DOCS,
      201,
      ok({ documents: lettersOfAll() })
    );
    // The order cannot be read again at that moment, so the page still holds it as approved.
    await forceError(page, "GET", ORDER_PATH, 500, "INTERNAL_ERROR");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("[data-ssk-number]")).toHaveCount(4);
    await expect(page.locator("#ssk-doc-checks")).toHaveCount(0);
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
  });

  test("an order that ended without letters is not prepared for any", async ({
    page
  }) => {
    await openOrder(page, { order: order({ status: "cancelled" }) });
    await expect(page.locator("#ssk-doc-not-approved")).toBeVisible();
    await expect(page.locator("#ssk-doc-checks")).toHaveCount(0);
  });

  test("templates and signers that are still being read are said to load, not to have failed", async ({
    page
  }) => {
    const releases = [
      await hold(page, `${TEMPLATES}*`, "reads"),
      await hold(page, `${HOLDERS}*`, "reads")
    ];

    await openOrder(page);
    const checks = page.locator("#ssk-doc-checks");

    await expect(checks.getByRole("status")).toHaveText("Memuat…");
    await expect(checks).not.toContainText("tidak dapat dibaca");
    for (const release of releases) release();
    await expect(page.locator("#ssk-doc-template-st")).toContainText("versi 3");
    await expect(page.locator("#ssk-doc-issuers")).toBeVisible();
    await expect(checks.getByRole("status")).toHaveCount(0);
  });

  test("templates and signers that could not be read are said so to who may issue", async ({
    page
  }) => {
    await forceError(page, "GET", TEMPLATES, 500, "INTERNAL_ERROR");
    await forceError(page, "GET", HOLDERS, 500, "INTERNAL_ERROR");
    await openOrder(page);
    await expect(page.locator("#ssk-doc-templates-problem")).toHaveText(
      "Templat tidak dapat dibaca."
    );
    await expect(page.locator("#ssk-doc-issuer-problem")).toHaveText(
      "Register pejabat tidak dapat dibaca."
    );
    // The checks are a hint: the letters can still be issued.
    await expect(page.locator("#ssk-doc-issue-send")).toBeEnabled();
  });

  test("TST-024-2: a refusal TEMPLATE_NOT_PUBLISHED says that no number was taken", async ({
    page
  }) => {
    await openOrder(page);
    await forceError(page, "POST", ORDER_DOCS, 409, "TEMPLATE_NOT_PUBLISHED");
    await page.locator("#ssk-doc-issue-send").click();
    await expect(page.locator("#ssk-doc-problem")).toContainText(
      "tidak ada nomor yang diambil"
    );
  });
});

/* ------------------------------------------------------------------ UI-08: the letters (REQ-025, REQ-024, REQ-028) */

test.describe("UI-08: the letters of an order", () => {
  const issued = () => [doc(), spd(1), spd(2), spd(3)];

  test("TST-025-1: each letter shows its number, date and the template version it was issued with, and offers no edit control", async ({
    page
  }) => {
    await openOrder(page, {
      documents: issued(),
      order: order({ status: "issued" })
    });
    await expect(page.locator("[data-ssk-number]")).toHaveCount(4);
    await expect(
      page.locator(`[data-ssk-template-version="${ST}"]`)
    ).toHaveText("Versi 1");
    await expect(page.locator("#ssk-doc-issue-form")).toHaveCount(0);
    // Print, upload and revoke are the only things a letter offers: nothing edits it.
    const labels = await page
      .locator("#ssk-doc-table button, #ssk-doc-table a")
      .allTextContents();

    expect(labels.filter((label) => /ubah|edit|simpan/i.test(label))).toEqual(
      []
    );
    await expect(
      page.locator("#ssk-doc-table input, #ssk-doc-table textarea")
    ).toHaveCount(0);
  });

  test("TST-025-1: a letter keeps its version while the templates move on", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc({ templateVersion: 3 })],
      order: order({ status: "issued" }),
      templates: [
        templateRow("st", { version: 3 }),
        templateRow("st", {
          id: ID(803),
          version: 4,
          effectiveFrom: "2026-06-01"
        })
      ]
    });
    await expect(
      page.locator(`[data-ssk-template-version="${ST}"]`)
    ).toHaveText("Versi 3");
    // The version is the letter's own: what is in force now is not even asked for.
    expect(only(await requests(page), "GET", TEMPLATES)).toHaveLength(0);
  });

  test("an SPD row names its executor", async ({ page }) => {
    await openOrder(page, {
      documents: issued(),
      order: order({ status: "issued" })
    });
    await expect(page.locator("#ssk-doc-table")).toContainText(
      "Pegawai Contoh 02"
    );
  });

  test("TST-024-1: revoking asks for a reason, sends it with a confirmation of identity and shows the letter revoked", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc(), spd(1)],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-revoke="${ST}"]`).click();
    await expect(page.locator("#ssk-doc-revoke-form")).toBeVisible();
    const reason = "Tanggal pelaksanaan salah tercetak.";

    await page.locator("#ssk-doc-reason").fill(reason);
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/revoke`,
      403,
      "STEP_UP_REQUIRED"
    );
    await forceBody(
      page,
      "GET",
      ORDER_DOCS,
      200,
      ok({
        documents: [
          doc({ status: "revoked", revokeReason: reason }),
          spd(1, { status: "revoked" })
        ]
      })
    );
    await page.locator("#ssk-doc-revoke-send").click();
    const dialog = page.locator("#ssk-document-stepup-dialog");

    await expect(dialog).toBeVisible();
    await dialog
      .getByLabel("Kode aplikasi autentikator")
      .or(dialog.locator("input[name='code']"))
      .first()
      .fill("123456");
    await page.locator("#ssk-document-stepup-dialog-confirm").click();

    await expect(page.locator("#ssk-doc-flash")).toContainText("Surat dicabut");
    await expectInView(page.locator("#ssk-doc-flash"));
    await expect(
      page.locator(`[data-ssk-revoke-reason="${ST}"]`)
    ).toContainText(reason);
    await expect(page.locator(`[data-ssk-revoke="${ST}"]`)).toHaveCount(0);
    const log = await requests(page);
    const posts = only(log, "POST", `/api/v1/ssk/documents/${ST}/revoke`);

    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toEqual({ reason });
    expect(posts[1]!.idempotencyKey).toBe(posts[0]!.idempotencyKey);
    // The SPD has no revoke control of its own: it goes with its ST.
    await expect(page.locator(`[data-ssk-revoke="${SPD_1}"]`)).toHaveCount(0);
  });

  test("TST-024-1: a reason shorter than ten characters is refused with no request", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc()],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-revoke="${ST}"]`).click();
    await page.locator("#ssk-doc-reason").fill("salah");
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-reason-error")).toBeVisible();
    expect(
      only(await requests(page), "POST", `/api/v1/ssk/documents/${ST}/revoke`)
    ).toHaveLength(0);
  });

  test("TST-028-2: an officer who is not the final approver is refused in words and nothing changes", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc()],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-revoke="${ST}"]`).click();
    await page
      .locator("#ssk-doc-reason")
      .fill("Tanggal pelaksanaan salah tercetak.");
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/revoke`,
      403,
      "NOT_OFFICE_HOLDER"
    );
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-revoke-summary")).toContainText(
      "Hanya pemberi persetujuan akhir"
    );
    await expect(page.locator(`[data-ssk-number="${ST}"]`)).toBeVisible();
    await expect(page.locator("#ssk-doc-revoke-form")).toBeVisible();
  });

  test("REQ-077: a revocation refused for want of a second factor points to My account and asks for no code", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc()],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-revoke="${ST}"]`).click();
    await page
      .locator("#ssk-doc-reason")
      .fill("Tanggal pelaksanaan salah tercetak.");
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/revoke`,
      403,
      "MFA_ENROLMENT_REQUIRED"
    );
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-revoke-summary")).toContainText(
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    );
    // One request: a code cannot help an account that has no authenticator.
    expect(
      only(await requests(page), "POST", `/api/v1/ssk/documents/${ST}/revoke`)
    ).toHaveLength(1);
  });

  test("TST-028-2: a caller without the revoke capability is not offered the control", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc()],
      order: order({ status: "issued" }),
      query: "&without=revoke"
    });
    await expect(page.locator("[data-ssk-revoke]")).toHaveCount(0);
  });

  test("TST-028-1: a revoked letter is marked revoked with its reason and takes no file", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [
        doc({ status: "revoked", revokeReason: "Salah tanggal terbit." })
      ],
      order: order({ status: "revoked" })
    });
    await expect(
      page.locator(`[data-ssk-revoke-reason="${ST}"]`)
    ).toContainText("Dicabut: Salah tanggal terbit.");
    await expect(page.locator("[data-ssk-upload]")).toHaveCount(0);
    await expect(page.locator("[data-ssk-revoke]")).toHaveCount(0);
  });

  test("an SPD revoked with its ST says so", async ({ page }) => {
    await openOrder(page, {
      documents: [spd(1, { status: "revoked" })],
      order: order({ status: "revoked" })
    });
    await expect(page.locator("#ssk-doc-table")).toContainText(
      "Dicabut bersama ST-nya"
    );
  });

  test("an order the reader cannot see is not found in words", async ({
    page
  }) => {
    await forceError(page, "GET", ORDER_PATH, 404, "NOT_FOUND");
    await page.goto(`${harness.origin}/document-order?id=${ORDER}`);
    await expect(page.locator("#ssk-doc-load-problem")).toContainText(
      "tidak ditemukan"
    );
  });
});

/* ------------------------------------------------------------------ UI-08: the signed file (REQ-027) */

test.describe("UI-08: the signed file", () => {
  const withLetter = (
    file: unknown = null,
    over: Record<string, unknown> = {}
  ) =>
    ({
      documents: [doc({ signedFile: file, ...over })],
      order: order({ status: "issued" })
    }) satisfies Open;

  test("TST-027-1: a PDF is sent as itself with its size, then the screen waits for the check and shows the fingerprint and the download once it is clean", async ({
    page
  }) => {
    await openOrder(page, { ...withLetter(), query: "&poll=500" });
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    const pdf = pdfBytes();
    // The screen asks for the list again on its own clock, so every read is
    // answered with what is true at that moment, not with one forced answer.
    let letter = doc({ signedFile: signedFile({ byteSize: pdf.length }) });

    await page.route(`**${ORDER_DOCS}`, (route) =>
      route.fulfill({ json: ok({ documents: [letter] }) })
    );
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "st-bertanda-tangan.pdf",
      mimeType: "application/pdf",
      buffer: pdf
    });
    await forceBody(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/signed-files`,
      201,
      ok(signedFile({ byteSize: pdf.length }))
    );
    // A fetch with a Blob body reports no body to the request event; a route
    // handler sees the bytes that leave the browser.
    let seen!: (value: { sent: Buffer | null; contentType: string }) => void;
    const routed = new Promise<{ sent: Buffer | null; contentType: string }>(
      (resolve) => (seen = resolve)
    );

    await page.route(`**/documents/${ST}/signed-files`, async (route) => {
      seen({
        sent: route.request().postDataBuffer(),
        contentType: route.request().headers()["content-type"] ?? ""
      });
      await route.continue();
    });
    const [request] = await Promise.all([
      page.waitForRequest(
        (candidate) =>
          candidate.method() === "POST" &&
          candidate.url().endsWith(`/documents/${ST}/signed-files`)
      ),
      page.locator("#ssk-doc-upload-send").click()
    ]);

    const { sent, contentType } = await routed;

    expect(contentType).toBe("application/pdf");
    expect(sent).not.toBeNull();
    expect(Buffer.compare(sent!, pdf)).toBe(0);
    expect(request.headers()["idempotency-key"]).toBeTruthy();
    await expect(page.locator("#ssk-doc-flash")).toHaveText(
      "Berkas untuk CONTOH/014/BID-A/2027 diunggah dan sedang diperiksa. Hasilnya tampil di sini."
    );
    await expectInView(page.locator("#ssk-doc-flash"));
    await expect(page.locator("[data-ssk-scan='pending']")).toContainText(
      "Sedang diperiksa"
    );
    await expect(page.locator("[data-ssk-download]")).toHaveCount(0);

    letter = doc({
      status: "signed",
      signedFile: signedFile({ scanStatus: "clean", byteSize: pdf.length })
    });
    await expect(page.locator("[data-ssk-scan='clean']")).toBeVisible();
    await expect(page.locator(".ssk-doc-sha")).toHaveText(HASH);
    const download = page.locator(`[data-ssk-download="${ST}"]`);

    await expect(download).toHaveAttribute(
      "href",
      `/api/v1/ssk/documents/${ST}/signed-files/${FILE}`
    );
    await expect(page.locator("#ssk-doc-table")).toContainText(
      "Ditandatangani"
    );
  });

  /** The letters of an issued order whose file is being checked, answered as they are at that moment. */
  async function openWaiting(page: Page) {
    const now = { status: "issued", letter: doc({ signedFile: signedFile() }) };
    const orderReads: string[] = [];
    let refuse = 0;

    await page.route(`**${ORDER_DOCS}`, (route) =>
      route.fulfill({ json: ok({ documents: [now.letter] }) })
    );
    await page.route(`**${ORDER_PATH}`, (route) => {
      orderReads.push(now.status);

      return refuse-- > 0
        ? route.fulfill({ status: 500, json: { success: false } })
        : route.fulfill({ json: ok(order({ status: now.status })) });
    });
    await openOrder(page, { query: "&poll=300" });
    await expect(page.locator("#ssk-doc-head")).toContainText("Diterbitkan");

    return {
      orderReads,
      /** The scan is clean: the ST and its order are signed. */
      sign: ({ refusedReads = 0 } = {}) => {
        refuse = refusedReads;
        now.status = "signed";
        now.letter = doc({
          status: "signed",
          signedFile: signedFile({ scanStatus: "clean" })
        });
      }
    };
  }

  test("TST-027-3: the order at the top of the screen is signed with its ST, without a reload", async ({
    page
  }) => {
    const { orderReads, sign } = await openWaiting(page);
    const [code, fingerprint] = await Promise.all(
      ["#ssk-doc-order-code", ".ssk-doc-sha"].map((selector) =>
        page.locator(selector).elementHandle()
      )
    );

    // A letter that still waits says nothing new, neither about its order nor about itself:
    // the texts stay as they are under a reader who is copying from them.
    await page.waitForResponse(`**${ORDER_DOCS}`);
    await page.waitForResponse(`**${ORDER_DOCS}`);
    expect(orderReads).toEqual(["issued"]);
    expect(await code!.evaluate((node) => node.isConnected)).toBe(true);
    expect(await fingerprint!.evaluate((node) => node.isConnected)).toBe(true);

    sign();
    await expect(page.locator("#ssk-doc-head")).toContainText("Ditandatangani");
    await expect(page.locator("#ssk-doc-table")).toContainText(
      "Ditandatangani"
    );
    expect(orderReads).toEqual(["issued", "signed"]);
  });

  test("TST-027-3: an order that cannot be read at that moment is asked for again", async ({
    page
  }) => {
    const { sign } = await openWaiting(page);

    sign({ refusedReads: 2 });
    await expect(page.locator("#ssk-doc-table")).toContainText(
      "Ditandatangani"
    );
    await expect(page.locator("#ssk-doc-head")).toContainText("Ditandatangani");
  });

  test("TST-027-2: a file named .pdf that is not a PDF is refused on the screen and nothing is sent", async ({
    page
  }) => {
    await openOrder(page, withLetter());
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "scan.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("MZ not a pdf, only named like one")
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "bukan berkas PDF"
    );
    expect(
      only(
        await requests(page),
        "POST",
        `/api/v1/ssk/documents/${ST}/signed-files`
      )
    ).toHaveLength(0);
  });

  test("TST-027-2: a file the server refuses by its content (415) says that nothing was stored", async ({
    page
  }) => {
    await openOrder(page, withLetter());
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "scan.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes()
    });
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/signed-files`,
      415,
      "UNSUPPORTED_FILE"
    );
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "bukan berkas PDF"
    );
    await expect(page.locator("[data-ssk-scan]")).toHaveCount(0);
  });

  test("a file larger than 10 MB is refused on the screen, and a 413 from the server is worded", async ({
    page
  }) => {
    await openOrder(page, withLetter());
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "besar.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes(10_485_760)
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "lebih besar dari 10 MB"
    );
    expect(
      only(
        await requests(page),
        "POST",
        `/api/v1/ssk/documents/${ST}/signed-files`
      )
    ).toHaveLength(0);

    await page.locator("#ssk-doc-file").setInputFiles({
      name: "kecil.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes()
    });
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/signed-files`,
      413,
      "PAYLOAD_TOO_LARGE"
    );
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "lebih besar dari 10 MB"
    );
  });

  test("an empty file and no file at all are refused on the screen", async ({
    page
  }) => {
    await openOrder(page, withLetter());
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "Pilih berkas PDF"
    );
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "kosong.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(0)
    });
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "Berkas kosong"
    );
  });

  test("a state conflict on upload says that the letter cannot take a file now", async ({
    page
  }) => {
    await openOrder(page, withLetter());
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "scan.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes()
    });
    await forceError(
      page,
      "POST",
      `/api/v1/ssk/documents/${ST}/signed-files`,
      409,
      "STATE_CONFLICT"
    );
    await page.locator("#ssk-doc-upload-send").click();
    await expect(page.locator("#ssk-doc-file-error")).toContainText(
      "tidak dapat menerima berkas"
    );
  });

  test("a rejected file shows its fingerprint, no download, and asks for another file", async ({
    page
  }) => {
    await openOrder(
      page,
      withLetter(
        signedFile({ scanStatus: "rejected", rejectionReason: "encrypted" })
      )
    );
    await expect(page.locator("[data-ssk-scan='rejected']")).toContainText(
      "Ditolak oleh pemeriksaan"
    );
    await expect(page.locator("[data-ssk-scan='rejected']")).toContainText(
      HASH
    );
    await expect(page.locator("[data-ssk-download]")).toHaveCount(0);
    await expect(page.locator(`[data-ssk-upload="${ST}"]`)).toHaveText(
      "Unggah berkas lain"
    );
    // The page tells the result of a check that ended while it was open, not an old one.
    await expect(page.locator("#ssk-doc-problem")).toBeHidden();
  });

  const FLASH = "#ssk-doc-flash";
  const PROBLEM = "#ssk-doc-problem";
  const [NO_ST, NO_SPD_1, NO_SPD_2, NO_SPD_3] = [14, 21, 22, 23].map(
    (n) => `CONTOH/0${n}/BID-A/2027`
  );
  const REASONS = {
    encrypted: "PDF ini terkunci. Simpan ulang tanpa kata sandi, lalu unggah.",
    active_content:
      "PDF ini memuat skrip, formulir, atau lampiran. Pindai suratnya langsung ke PDF, lalu unggah.",
    damaged:
      "Berkas ini rusak atau bukan PDF yang utuh. Pindai ulang suratnya, lalu unggah.",
    infected:
      "Pemindai menemukan ancaman di berkas ini. Jangan membukanya; pindai ulang suratnya dari kertas, dan beri tahu admin sistem."
  };
  const rejected = (rejectionReason: string, over = {}) =>
    signedFile({ scanStatus: "rejected", rejectionReason, ...over });
  const clean = (over = {}) => signedFile({ scanStatus: "clean", ...over });
  const cellOf = (page: Page, letter: string) =>
    page
      .locator("#ssk-doc-table tbody tr")
      .filter({ has: page.locator(`[data-ssk-number="${letter}"]`) })
      .locator(".ssk-doc-file");

  /**
   * The letters of an order, its ST first, every read answered with what `show` said last;
   * the order says what its ST says. With `poll` null the page looks again as often as it
   * does for a reader. `refuse` lets the next read fail, and `hold` answers it with what is
   * true at that moment, but not before the returned function is called.
   */
  async function openLetters(
    page: Page,
    first: ReturnType<typeof doc>[],
    poll: number | null = 300
  ) {
    let letters = first;
    let reads = 0;
    let next = {} as { refused?: true; held?: Promise<void> };

    await page.route(`**${ORDER_DOCS}`, async (route) => {
      const documents = letters;
      const { refused, held } = next;

      next = {};
      reads += 1;
      await held;
      await route.fulfill(
        refused
          ? { status: 500, json: { success: false } }
          : { json: ok({ documents }) }
      );
    });
    await page.route(`**${ORDER_PATH}`, (route) =>
      route.fulfill({ json: ok(order({ status: letters[0]!.status })) })
    );
    await openOrder(page, { query: poll === null ? "" : `&poll=${poll}` });

    return {
      show: (...now: ReturnType<typeof doc>[]) => {
        letters = now;
      },
      refuse: () => {
        next = { refused: true };
      },
      hold: () => {
        let release = () => {};

        next = { held: new Promise((resolve) => (release = resolve)) };

        return release;
      },
      reads: () => reads
    };
  }

  /** Uploads a scan for a letter; the server answers with `file`. */
  async function send(page: Page, letter: string, file = signedFile()) {
    await page.locator(`[data-ssk-upload="${letter}"]`).click();
    await page.locator("#ssk-doc-file").setInputFiles({
      name: "pindaian.pdf",
      mimeType: "application/pdf",
      buffer: pdfBytes()
    });
    await forceBody(
      page,
      "POST",
      `/api/v1/ssk/documents/${letter}/signed-files`,
      201,
      ok(file)
    );
    await page.locator("#ssk-doc-upload-send").click();
  }

  test("TST-027-4: a clean check is told with the number of the letter, in the place of the upload", async ({
    page
  }) => {
    const letters = await openLetters(page, [doc()]);

    letters.show(doc({ signedFile: signedFile() }));
    await send(page, ST);
    await expect(page.locator(FLASH)).toContainText("sedang diperiksa");

    letters.show(doc({ status: "signed", signedFile: clean() }));
    await expect(page.locator(FLASH)).toHaveText(
      `Berkas untuk ${NO_ST} lolos pemeriksaan. Surat sudah bertanda tangan.`
    );
    await expect(page.locator(PROBLEM)).toBeHidden();
    await expect(page.locator("main")).not.toContainText(/sedang diperiksa/i);
  });

  test("TST-027-4: the page asks no more once every result is told", async ({
    page
  }) => {
    const letters = await openLetters(page, [
      doc({ signedFile: signedFile() })
    ]);

    letters.show(doc({ status: "signed", signedFile: clean() }));
    await expect(page.locator(FLASH)).toContainText("lolos pemeriksaan");
    const looked = letters.reads();

    await page.waitForTimeout(600);
    expect(letters.reads()).toBe(looked);
  });

  test("TST-027-4: a rejection is told with the number, the reason and what to do, and nothing says that the file is being checked", async ({
    page
  }) => {
    const letters = await openLetters(page, [doc()]);

    letters.show(doc({ signedFile: signedFile() }));
    await send(page, ST);
    await expect(page.locator(FLASH)).toContainText("sedang diperiksa");

    letters.show(doc({ signedFile: rejected("encrypted") }));
    await expect(page.locator(PROBLEM)).toHaveText(
      `Pemeriksaan menolak berkas untuk ${NO_ST}. ${REASONS.encrypted}`
    );
    await expect(page.locator(FLASH)).toBeHidden();
    await expect(cellOf(page, ST)).toContainText(
      `${REASONS.encrypted} Surat belum bertanda tangan.`
    );
    // The hidden line keeps its text, so this asks for what a reader sees.
    await expect(page.locator("main")).not.toContainText(/sedang diperiksa/i, {
      useInnerText: true
    });
  });

  test("TST-027-4: results that come together are told together, each reason with its letter", async ({
    page
  }) => {
    const waiting = [
      doc({ signedFile: signedFile() }),
      ...[1, 2, 3].map((n) =>
        spd(n, { signedFile: signedFile({ id: ID(751 + n) }) })
      )
    ];
    const letters = await openLetters(page, waiting);

    await expect(page.locator("[data-ssk-scan='pending']")).toHaveCount(4);
    letters.show(
      doc({ signedFile: rejected("active_content") }),
      spd(1, { status: "signed", signedFile: clean({ id: ID(752) }) }),
      spd(2, { signedFile: rejected("damaged", { id: ID(753) }) }),
      spd(3, { status: "signed", signedFile: clean({ id: ID(754) }) })
    );
    await expect(page.locator(FLASH)).toHaveText(
      `Berkas untuk ${NO_SPD_1}, ${NO_SPD_3} lolos pemeriksaan. Surat sudah bertanda tangan.`
    );
    await expect(page.locator(PROBLEM)).toHaveText(
      `Pemeriksaan menolak berkas untuk ${NO_ST}. ${REASONS.active_content} ` +
        `Pemeriksaan menolak berkas untuk ${NO_SPD_2}. ${REASONS.damaged}`
    );
  });

  test("TST-027-4: a finding of the scanner says not to open the file", async ({
    page
  }) => {
    await openOrder(page, withLetter(rejected("infected")));
    await expect(cellOf(page, ST)).toContainText(REASONS.infected);
  });

  test("TST-027-4: a result that another action already brought in is told as well", async ({
    page
  }) => {
    // On the clock of the test, so the page does not look again before the upload has.
    await page.clock.install();
    const letters = await openLetters(
      page,
      [doc({ signedFile: signedFile() }), spd(1)],
      60_000
    );

    letters.show(
      doc({ status: "signed", signedFile: clean() }),
      spd(1, { signedFile: signedFile({ id: ID(752) }) })
    );
    await send(page, SPD_1, signedFile({ id: ID(752) }));
    await expect(page.locator(FLASH)).toContainText(
      `${NO_SPD_1} diunggah dan sedang diperiksa`
    );
    await expect(page.locator("[data-ssk-scan='clean']")).toBeVisible();
    await page.clock.fastForward(60_000);
    await expect(page.locator(FLASH)).toContainText(
      `${NO_ST} lolos pemeriksaan`
    );
  });

  test("TST-027-4: a result is told although the letters could not be read after the upload", async ({
    page
  }) => {
    const letters = await openLetters(page, [doc()]);

    letters.refuse();
    letters.show(doc({ signedFile: signedFile() }));
    await send(page, ST);
    await expect(page.locator(FLASH)).toContainText("Hasilnya tampil di sini.");
    await expect(page.locator("[data-ssk-scan='pending']")).toBeVisible();
    letters.show(doc({ status: "signed", signedFile: clean() }));
    await expect(page.locator(FLASH)).toContainText(
      `${NO_ST} lolos pemeriksaan`
    );
  });

  test("TST-027-4: an answer from before the upload that comes after it does not end the wait", async ({
    page
  }) => {
    const signed = doc({ status: "signed", signedFile: clean() });
    const letters = await openLetters(page, [
      doc({ signedFile: signedFile() }),
      spd(1)
    ]);
    const looked = letters.reads();
    const release = letters.hold();

    letters.show(signed, spd(1));
    await expect.poll(letters.reads).toBe(looked + 1);
    letters.show(signed, spd(1, { signedFile: signedFile({ id: ID(752) }) }));
    await send(page, SPD_1, signedFile({ id: ID(752) }));
    await expect(cellOf(page, SPD_1)).toContainText("Sedang diperiksa");

    release();
    await expect(page.locator(FLASH)).toContainText(
      `${NO_ST} lolos pemeriksaan`
    );
    await expect(cellOf(page, SPD_1)).toContainText("Sedang diperiksa");
    letters.show(
      signed,
      spd(1, { status: "signed", signedFile: clean({ id: ID(752) }) })
    );
    await expect(page.locator(FLASH)).toContainText(
      `${NO_SPD_1} lolos pemeriksaan`
    );
  });

  test("TST-027-4: a page that has waited 15 minutes says that it stops, and waits again after the next upload", async ({
    page
  }) => {
    await page.clock.install();
    const letters = await openLetters(
      page,
      [doc({ signedFile: signedFile() })],
      null
    );

    await page.clock.fastForward("14:45");
    await expect.poll(letters.reads).toBe(2);
    await expect(page.locator(FLASH)).toBeHidden();
    await page.clock.fastForward("00:20");
    await expect(page.locator(FLASH)).toHaveText(
      "Halaman ini berhenti menunggu hasil pemeriksaan. Muat ulang halaman ini nanti untuk melihat hasilnya."
    );
    const looked = letters.reads();

    await page.clock.fastForward("05:00");
    await page.waitForTimeout(300);
    expect(letters.reads()).toBe(looked);

    letters.show(doc({ signedFile: signedFile({ id: ID(752) }) }));
    await send(page, ST, signedFile({ id: ID(752) }));
    await expect(page.locator(FLASH)).toContainText("diunggah");
    letters.show(doc({ status: "signed", signedFile: clean({ id: ID(752) }) }));
    await page.clock.fastForward("00:10");
    await expect(page.locator(FLASH)).toContainText("lolos pemeriksaan");
  });

  test("TST-027-4: a result that comes with the last look is told, and the page looks once more for the others", async ({
    page
  }) => {
    await page.clock.install();
    const letter = (n: 0 | 1 | 2, passed: boolean) => {
      const file = { id: ID(751 + n) };
      const over = passed
        ? { status: "signed", signedFile: clean(file) }
        : { signedFile: signedFile(file) };

      return n === 0 ? doc(over) : spd(n, over);
    };
    const letters = await openLetters(
      page,
      [letter(0, false), letter(1, false), letter(2, false)],
      null
    );

    // Each look brings one result, the second one after the 15 minutes. The page tells it
    // and sets the time of its next look at once, so the clock waits for the words: a count
    // of the reads is ahead of the page, which may not have the answer yet.
    letters.show(letter(0, false), letter(1, false), letter(2, true));
    await page.clock.fastForward("14:55");
    await expect(page.locator(FLASH)).toContainText(
      `${NO_SPD_2} lolos pemeriksaan`
    );
    letters.show(letter(0, true), letter(1, false), letter(2, true));
    await page.clock.fastForward("00:10");
    await expect(page.locator(FLASH)).toContainText(
      `${NO_ST} lolos pemeriksaan`
    );
    letters.show(letter(0, true), letter(1, true), letter(2, true));
    await page.clock.fastForward("00:10");
    await expect(page.locator(FLASH)).toContainText(
      `${NO_SPD_1} lolos pemeriksaan`
    );
  });

  test("TST-027-5: a replacement that waits is shown below the file in force, which stays downloadable", async ({
    page
  }) => {
    const inForce = { status: "signed", signedFile: clean() };
    const better = { id: ID(752), fileSha256: "a".repeat(64) };
    const letters = await openLetters(page, [
      doc({ ...inForce, replacement: signedFile(better) })
    ]);
    const [file, replacement] = [0, 1].map((n) => cellOf(page, ST).nth(n));

    await expect(file!).toContainText("Diperiksa, bersih");
    await expect(file!.locator(`[data-ssk-download="${ST}"]`)).toHaveAttribute(
      "href",
      `/api/v1/ssk/documents/${ST}/signed-files/${FILE}`
    );
    await expect(replacement!).toContainText("Berkas pengganti");
    await expect(replacement!).toContainText("Sedang diperiksa");
    await expect(replacement!).toContainText(
      "Berkas di atas tetap berlaku sampai berkas pengganti ini bersih."
    );

    letters.show(doc({ ...inForce, replacement: rejected("damaged", better) }));
    await expect(page.locator(PROBLEM)).toHaveText(
      `Pemeriksaan menolak berkas untuk ${NO_ST}. ${REASONS.damaged}`
    );
    await expect(replacement!).toContainText(
      `${REASONS.damaged} Berkas yang lama tetap berlaku.`
    );
    await expect(page.locator("[data-ssk-download]")).toHaveCount(1);
    await expect(page.locator("#ssk-doc-table")).not.toContainText(
      "belum bertanda tangan"
    );
  });

  test("TST-027-5: a replacement that turns out clean takes the place of the file in force", async ({
    page
  }) => {
    const better = { id: ID(752), fileSha256: "a".repeat(64) };
    const letters = await openLetters(page, [
      doc({
        status: "signed",
        signedFile: clean(),
        replacement: signedFile(better)
      })
    ]);

    await expect(cellOf(page, ST)).toHaveCount(2);
    letters.show(doc({ status: "signed", signedFile: clean(better) }));
    await expect(page.locator(FLASH)).toContainText(
      `${NO_ST} lolos pemeriksaan`
    );
    await expect(cellOf(page, ST)).toHaveCount(1);
    await expect(page.locator(".ssk-doc-sha")).toHaveText(better.fileSha256);
  });

  test("TST-027-6: nobody waits for the file of a letter that was revoked", async ({
    page
  }) => {
    const revoked = {
      status: "revoked",
      revokeReason: "Tanggal pelaksanaan salah tercetak."
    };
    const letters = await openLetters(
      page,
      [
        doc({ ...revoked, signedFile: signedFile() }),
        spd(1, {
          status: "revoked",
          signedFile: clean({ id: ID(752) }),
          replacement: signedFile({ id: ID(753) })
        }),
        spd(2, {
          status: "revoked",
          signedFile: rejected("damaged", { id: ID(754) })
        })
      ],
      50
    );

    await expect(cellOf(page, ST)).toContainText("Tidak diperiksa");
    await expect(cellOf(page, ST)).toContainText(
      "Surat dicabut sebelum berkas ini selesai diperiksa."
    );
    // What was in force stays as evidence; what never came into force says nothing more.
    await expect(cellOf(page, SPD_1)).toHaveCount(1);
    await expect(cellOf(page, SPD_1)).toContainText("Diperiksa, bersih");
    await expect(cellOf(page, SPD_2)).toContainText("Ditolak oleh pemeriksaan");
    await expect(cellOf(page, SPD_2)).not.toContainText("lalu unggah");
    await expect(page.locator("main")).not.toContainText(/sedang diperiksa/i);
    await page.waitForTimeout(300);
    expect(letters.reads()).toBe(1);
  });

  test("TST-027-6: a letter that is revoked during the check ends the wait without a result", async ({
    page
  }) => {
    const letters = await openLetters(
      page,
      [doc({ signedFile: signedFile() })],
      200
    );

    // Judged clean and revoked between two looks: the letter is no longer signed.
    letters.show(
      doc({
        status: "revoked",
        revokeReason: "Tanggal pelaksanaan salah tercetak.",
        signedFile: clean()
      })
    );
    await expect(page.locator("#ssk-doc-table")).toContainText("Dicabut");
    const looked = letters.reads();

    await page.waitForTimeout(600);
    expect(letters.reads()).toBe(looked);
    await expect(page.locator(FLASH)).toBeHidden();
    await expect(page.locator(PROBLEM)).toBeHidden();
  });

  test("a caller without the update capability is not offered the upload", async ({
    page
  }) => {
    await openOrder(page, { ...withLetter(), query: "&without=update" });
    await expect(page.locator("[data-ssk-upload]")).toHaveCount(0);
  });
});

test.describe("the way from the duty order to its letters", () => {
  const detail = async (page: Page, status: string) => {
    await forceBody(page, "GET", ORDER_PATH, 200, ok(order({ status })));
    await page.goto(`${harness.origin}/duty-order?id=${ORDER}`);
    await expect(page.locator("#ssk-duty-timeline-host")).toBeVisible();
  };

  for (const status of ["approved", "issued", "signed", "revoked"]) {
    test(`an order that is ${status} links to its letters`, async ({
      page
    }) => {
      await detail(page, status);
      await expect(page.locator("#ssk-duty-documents-link")).toHaveAttribute(
        "href",
        `/document-order?id=${ORDER}`
      );
    });
  }

  test("an order still in review has no link to letters", async ({ page }) => {
    await detail(page, "in_review");
    await expect(page.locator("#ssk-duty-documents-link")).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ UI-08: the list and the number book (REQ-024) */

test.describe("UI-08: the list and the number book", () => {
  test("the list shows the approved orders and each opens its letters", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-orders-table")).toBeVisible();
    const first = only(
      await requests(page),
      "GET",
      "/api/v1/ssk/duty-orders"
    )[0]!;

    expect(first.query).toContain("status=approved");
    await expect(page.locator("[data-ssk-open-order]").first()).toHaveAttribute(
      "href",
      /\/document-order\?id=/
    );
  });

  test("a change of status reads the list again with that status", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-orders-table")).toBeVisible();
    await page.locator("#ssk-doc-status").selectOption("issued");
    await expect
      .poll(async () =>
        only(await requests(page), "GET", "/api/v1/ssk/duty-orders").some(
          (entry) => entry.query.includes("status=issued")
        )
      )
      .toBe(true);
  });

  test("TST-024-2: the number book shows a revoked number as void with its reason", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-table")).toBeVisible();
    const rows = page.locator("#ssk-doc-ledger-table tbody tr");

    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("CONTOH/013/BID-A/2027");
    await expect(rows.nth(1)).toContainText("Dibatalkan");
    await expect(rows.nth(1)).toContainText(
      "Tanggal pelaksanaan salah tercetak."
    );
    await expect(rows.nth(0)).toContainText("Terpakai");
  });

  test("the number book filters by year, kind and search", async ({ page }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-table")).toBeVisible();
    await page.locator("#ssk-doc-year").fill("2027");
    await page.locator("#ssk-doc-kind").selectOption("spd");
    await page.locator("#ssk-doc-search").fill("021");
    await page.locator("#ssk-doc-ledger-apply").click();
    await expect
      .poll(async () =>
        only(await requests(page), "GET", LEDGER).some(
          (entry) =>
            entry.query.includes("year=2027") &&
            entry.query.includes("documentType=spd") &&
            entry.query.includes("search=021")
        )
      )
      .toBe(true);
  });

  test("a year that is not four digits is refused with no request", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-table")).toBeVisible();
    const before = only(await requests(page), "GET", LEDGER).length;

    await page.locator("#ssk-doc-year").fill("27");
    await page.locator("#ssk-doc-ledger-apply").click();
    await expect(page.locator("#ssk-doc-year-error")).toBeVisible();
    expect(only(await requests(page), "GET", LEDGER)).toHaveLength(before);
  });

  test("an empty book and an empty list say so", async ({ page }) => {
    await forceBody(
      page,
      "GET",
      LEDGER,
      200,
      ok({ items: [], nextCursor: null })
    );
    await forceBody(
      page,
      "GET",
      "/api/v1/ssk/duty-orders",
      200,
      ok({ items: [], nextCursor: null })
    );
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-body")).toContainText(
      "Tidak ada nomor"
    );
    await expect(page.locator("#ssk-doc-orders-body")).toContainText(
      "Tidak ada surat tugas"
    );
  });

  test("a failed read says so and offers to try again", async ({ page }) => {
    await forceError(page, "GET", LEDGER, 500, "INTERNAL_ERROR");
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-body")).toContainText(
      "tidak dapat dimuat"
    );
    await page.locator("[data-ssk-retry-ledger]").click();
    await expect(page.locator("#ssk-doc-ledger-table")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ UI-09: the print preview (REQ-026, REQ-028, REQ-049) */

test.describe("UI-09: the print preview", () => {
  const PRINT = `/api/v1/ssk/documents/${ST}/print`;
  const open = async (
    page: Page,
    document: unknown,
    siblings: unknown[] = []
  ) => {
    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/documents/${(document as { id: string }).id}`,
      200,
      ok(document)
    );
    await forceBody(
      page,
      "GET",
      ORDER_DOCS,
      200,
      ok({ documents: [document, ...siblings] })
    );
    await page.goto(
      `${harness.origin}/document-print?id=${(document as { id: string }).id}`
    );
    await expect(page.locator("#ssk-print-number")).toBeVisible();
  };

  test("TST-049-1: the form opens in its own tab, from the server, and the screen draws none of it", async ({
    page
  }) => {
    await open(page, doc());
    await expect(page.locator("#ssk-print-number")).toHaveText(
      "CONTOH/014/BID-A/2027"
    );
    await expect(page.locator("#ssk-print-template")).toHaveText("Versi 1");
    const link = page.locator("#ssk-print-open");

    await expect(link).toHaveAttribute("href", PRINT);
    await expect(link).toHaveAttribute("target", "_blank");
    // No frame: the platform does not allow the form inside another page.
    await expect(page.locator("iframe")).toHaveCount(0);
    await forceHtml(
      page,
      PRINT,
      "<!doctype html><html><body><h1>PEMERINTAH KABUPATEN CONTOH</h1><p><strong>Puskesmas Contoh 1</strong></p></body></html>"
    );
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      link.click()
    ]);

    await popup.waitForLoadState();
    expect(new URL(popup.url()).pathname).toBe(PRINT);
    await expect(popup.locator("h1")).toHaveText("PEMERINTAH KABUPATEN CONTOH");
  });

  test("TST-049-2: an SPD says it prints on two A4 sheets with the arrival and departure columns, on paper", async ({
    page
  }) => {
    await open(page, spd(1));
    await expect(page.locator("[data-ssk-print-note='spd']")).toContainText(
      "dua lembar A4"
    );
    await expect(page.locator("[data-ssk-print-note='st']")).toHaveCount(0);
    await expect(page.locator("#ssk-print-howto")).toContainText(
      "ditandatangani di atas kertas"
    );
  });

  test("an ST says it is one sheet and gives the ink and the stamp", async ({
    page
  }) => {
    await open(page, doc());
    await expect(page.locator("[data-ssk-print-note='st']")).toContainText(
      "satu lembar"
    );
    await expect(page.locator("#ssk-print-checklist")).toContainText(
      "tinta biru tua"
    );
  });

  test("TST-028-1: a revoked letter is announced before the tab opens", async ({
    page
  }) => {
    await open(
      page,
      doc({ status: "revoked", revokeReason: "Salah tanggal." })
    );
    await expect(page.locator("#ssk-print-revoked")).toContainText("DICABUT");
    await expect(page.locator("#ssk-print-status")).toContainText("Dicabut");
  });

  test("an issued letter has no revoked notice", async ({ page }) => {
    await open(page, doc());
    await expect(page.locator("#ssk-print-revoked")).toHaveCount(0);
  });

  test("TST-026-1: the other letters of the order are linked", async ({
    page
  }) => {
    await open(page, doc(), [spd(1), spd(2)]);
    await expect(page.locator("[data-ssk-sibling]")).toHaveCount(2);
    await expect(page.locator(`[data-ssk-sibling="${SPD_1}"]`)).toContainText(
      "CONTOH/021/BID-A/2027"
    );
  });

  test("TST-026-3: the preview of an SPD names its executor, and so does the list of the other letters", async ({
    page
  }) => {
    await forceBody(page, "GET", ORDER_PATH, 200, ok(order()));
    await open(page, spd(2), [doc(), spd(1), spd(3)]);
    await expect(page.locator("#ssk-print-kind")).toHaveText(
      "Surat Perintah Perjalanan Dinas (SPD) untuk Pegawai Contoh 02"
    );
    await expect(page.locator("[data-ssk-sibling]")).toHaveText([
      "CONTOH/014/BID-A/2027 - Surat Tugas (ST)",
      "CONTOH/021/BID-A/2027 - Surat Perintah Perjalanan Dinas (SPD) untuk Pegawai Contoh 01",
      "CONTOH/023/BID-A/2027 - Surat Perintah Perjalanan Dinas (SPD) untuk Pegawai Contoh 03"
    ]);
  });

  test("an SPD whose duty order cannot be read is still shown, and can be printed", async ({
    page
  }) => {
    await forceError(page, "GET", ORDER_PATH, 500, "INTERNAL_ERROR");
    await open(page, spd(2), [doc()]);
    await expect(page.locator("#ssk-print-kind")).toHaveText("SPD");
    await expect(page.locator("#ssk-print-now")).toBeEnabled();
  });

  test("the print button opens the form in a tab that prints once it has loaded", async ({
    page
  }) => {
    await open(page, doc());
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page.locator("#ssk-print-now").click()
    ]);

    await popup.waitForLoadState();
    expect(new URL(popup.url()).pathname).toBe(PRINT);
  });

  test("a letter outside the reader's scope is not found, in words", async ({
    page
  }) => {
    await forceError(
      page,
      "GET",
      `/api/v1/ssk/documents/${ST}`,
      404,
      "NOT_FOUND"
    );
    await page.goto(`${harness.origin}/document-print?id=${ST}`);
    await expect(page.locator("#ssk-print-problem")).toContainText(
      "tidak ditemukan"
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
  test("the list and the number book: axe and 360 px", async ({ page }) => {
    await page.goto(`${harness.origin}/documents`);
    await expect(page.locator("#ssk-doc-ledger-table")).toBeVisible();
    await expect(page.locator("#ssk-doc-orders-table")).toBeVisible();
    await checkBoth(page);
  });

  test("the issue form with its checks: axe and 360 px", async ({ page }) => {
    await openOrder(page);
    await expect(page.locator("#ssk-doc-issuers")).toBeVisible();
    await checkBoth(page);
  });

  test("the letters with a clean file and the upload panel: axe and 360 px", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [
        doc({
          status: "signed",
          signedFile: signedFile({ scanStatus: "clean" })
        }),
        spd(1, { signedFile: signedFile({ scanStatus: "pending" }) }),
        spd(2, { status: "revoked" })
      ],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-upload="${ST}"]`).click();
    await expect(page.locator("#ssk-doc-upload-form")).toBeVisible();
    await checkBoth(page);
  });

  test("the results of a check, a replacement and a revoked letter's file: axe and 360 px", async ({
    page
  }) => {
    const file = (n: number, over = {}) =>
      signedFile({ id: ID(750 + n), ...over });
    const refused = { scanStatus: "rejected", rejectionReason: "infected" };
    let judged = false;

    await page.route(`**${ORDER_DOCS}`, (route) =>
      route.fulfill({
        json: ok({
          documents: [
            doc({
              status: "signed",
              signedFile: file(1, { scanStatus: "clean" }),
              replacement: file(2, judged ? refused : {})
            }),
            spd(1, {
              status: judged ? "signed" : "issued",
              signedFile: file(3, judged ? { scanStatus: "clean" } : {})
            }),
            spd(2, { signedFile: file(4) }),
            spd(3, { status: "revoked", signedFile: file(5) })
          ]
        })
      })
    );
    await openOrder(page, {
      order: order({ status: "signed" }),
      query: "&poll=300"
    });
    await expect(page.locator("[data-ssk-scan='pending']")).toHaveCount(3);
    judged = true;
    await expect(page.locator("#ssk-doc-flash")).toBeVisible();
    await expect(page.locator("#ssk-doc-problem")).toBeVisible();
    await checkBoth(page);
  });

  test("the revoke panel and the failed state: axe and 360 px", async ({
    page
  }) => {
    await openOrder(page, {
      documents: [doc()],
      order: order({ status: "issued" })
    });
    await page.locator(`[data-ssk-revoke="${ST}"]`).click();
    await page.locator("#ssk-doc-reason").fill("salah");
    await page.locator("#ssk-doc-revoke-send").click();
    await expect(page.locator("#ssk-doc-reason-error")).toBeVisible();
    await checkBoth(page);
  });

  test("the print preview of a revoked SPD: axe and 360 px", async ({
    page
  }) => {
    const document = spd(1, {
      status: "revoked",
      revokeReason: "Salah tanggal."
    });

    await forceBody(
      page,
      "GET",
      `/api/v1/ssk/documents/${SPD_1}`,
      200,
      ok(document)
    );
    await forceBody(
      page,
      "GET",
      ORDER_DOCS,
      200,
      ok({ documents: [doc(), document] })
    );
    await page.goto(`${harness.origin}/document-print?id=${SPD_1}`);
    await expect(page.locator("#ssk-print-number")).toBeVisible();
    await checkBoth(page);
  });
});
