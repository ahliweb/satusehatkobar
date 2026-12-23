/**
 * Stage 11.1 evidence of issue S1/02: every scenario of REQ-030, REQ-031,
 * REQ-038 and REQ-039 (TST-030-1 ... TST-039-2) runs in a real browser against
 * the mock generated from the contract (`tools/ssk/mock.ts`), through the
 * harness page of `harness.ts`.
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: it sends the request the contract declares, and it says what the
 * contract's answer means. A refusal scenario (a duplicate code, a parent kind
 * that is not allowed, a village that belongs to another health center) is
 * reached by forcing the contract's declared error example for that one request.
 * What the server does with the rule is proved in stage 11.2 and 11.3.
 *
 * Slice S1/04 added to this suite: the office and account pickers, the step-up
 * dialog, the error codes the server answers (STATE_CONFLICT, ACCESS_DENIED and
 * the two reasons of OUTSIDE_PARENT_AREA), and the controls a caller without the
 * write keys does not get. The end-to-end proof against the real server is
 * `tests/e2e/admin-ssk-units.e2e.ts`.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal
 * scroll at 360 px.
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

// The office the contract's `sskOfficeSearch` example offers.
const OFFICE_ID = "00000000-0000-4000-8000-000000000011";
const USER_ID = "00000000-0000-4000-8000-000000000905";

async function force(page: Page, method: string, path: string, code: string) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, code }
  });
}

/** Answers the next matching request with this envelope, for a variant the contract has no example of. */
async function forceResponse(
  page: Page,
  method: string,
  path: string,
  status: number,
  error: { code: string; message: string; details?: Record<string, unknown> }
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method,
      path,
      response: {
        status,
        body: {
          success: false,
          error,
          meta: { correlationId: "corr-mock" }
        }
      }
    }
  });
}

/** Answers the next read of `path` with this data. */
async function answer(page: Page, path: string, data: unknown) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method: "GET",
      path,
      response: {
        status: 200,
        body: { success: true, data, meta: { correlationId: "corr-mock" } }
      }
    }
  });
}

async function requests(page: Page): Promise<HarnessRequest[]> {
  return (await page.request.get(`${harness.origin}/__harness/log`)).json();
}

async function open(page: Page) {
  await page.goto(`${harness.origin}/`);
  await expect(page.locator("#ssk-units-table")).toBeVisible();
  await expect(page.locator("#ssk-holders-table")).toBeVisible();
}

async function chooseOffice(page: Page) {
  // The list is filled by the picker's first search; wait for the option.
  await expect(
    page.locator(`#ssk-unit-officeId option[value="${OFFICE_ID}"]`)
  ).toHaveCount(1);
  await page.locator("#ssk-unit-officeId").selectOption(OFFICE_ID);
}

async function chooseAccount(page: Page) {
  await page.locator("#ssk-holder-userSearch").fill("Pegawai");
  await expect(
    page.locator(`#ssk-holder-tenantUserId option[value="${USER_ID}"]`)
  ).toHaveCount(1);
  await page.locator("#ssk-holder-tenantUserId").selectOption(USER_ID);
}

async function fillUnit(page: Page, kind: string, level: string, code: string) {
  await chooseOffice(page);
  await page.locator("#ssk-unit-unitKind").selectOption(kind);
  await page.locator("#ssk-unit-orgLevel").selectOption(level);
  await page.locator("#ssk-unit-letterCode").fill(code);
}

test.describe("REQ-030 Unit organisasi", () => {
  test("TST-030-1 a health center registered under the office is saved and offered again", async ({
    page
  }) => {
    await open(page);
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-X");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    await expectInView(page.locator("#ssk-units-flash"));
    const log = await requests(page);
    const post = log.find(
      (entry) => entry.method === "POST" && entry.path === "/api/v1/ssk/units"
    )!;
    expect(post.body).toMatchObject({
      officeId: OFFICE_ID,
      unitKind: "puskesmas",
      orgLevel: "puskesmas",
      letterCode: "PKM-X"
    });
    expect(post.idempotencyKey).toBeTruthy();
    // The list is read again after the save, so the new unit is what the page shows next.
    const after = log.slice(log.indexOf(post) + 1);
    expect(
      after.some(
        (entry) => entry.method === "GET" && entry.path === "/api/v1/ssk/units"
      )
    ).toBe(true);
    await expect(page.locator("#ssk-units-table tbody tr")).toHaveCount(2);
  });

  test("TST-030-2 a letter code that another unit uses is refused at the field", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/units", "DUPLICATE_CODE");
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-1");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-letterCode-error")).toHaveText(
      "Kode surat ini sudah dipakai unit lain."
    );
    await expect(page.locator("#ssk-unit-letterCode")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    const summary = page.locator("#ssk-unit-summary");
    await expect(summary).toBeVisible();
    await expect(summary.getByRole("link")).toHaveAttribute(
      "href",
      "#ssk-unit-letterCode"
    );
    await expect(page.locator("#ssk-units-flash")).toBeHidden();
  });
});

test.describe("REQ-031 Register pejabat bertanggal", () => {
  test("TST-031-1 a Plh from 3 to 7 January is sent as the instants of those WIB days", async ({
    page
  }) => {
    await open(page);
    await page
      .locator("#ssk-holder-unitId")
      .selectOption("00000000-0000-4000-8000-000000000101");
    await page.locator("#ssk-holder-roleKey").selectOption("unit_head");
    await chooseAccount(page);
    await page.locator("#ssk-holder-capacity").selectOption("acting_absent");
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-02");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-03");
    await page.locator("#ssk-holder-effectiveTo").fill("2027-01-07");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Pejabat ditetapkan."
    );
    await expectInView(page.locator("#ssk-holders-flash"));
    const post = (await requests(page)).find(
      (entry) =>
        entry.method === "POST" && entry.path === "/api/v1/ssk/office-holders"
    )!;
    expect(post.body).toEqual({
      unitId: "00000000-0000-4000-8000-000000000101",
      roleKey: "unit_head",
      tenantUserId: USER_ID,
      capacity: "acting_absent",
      decreeRef: "CONTOH-SK-02",
      effectiveFrom: "2027-01-02T17:00:00Z",
      effectiveTo: "2027-01-07T17:00:00Z"
    });
  });

  test("a Plh without an end date is stopped before any request is sent", async ({
    page
  }) => {
    await open(page);
    await page
      .locator("#ssk-holder-unitId")
      .selectOption("00000000-0000-4000-8000-000000000101");
    await chooseAccount(page);
    await page.locator("#ssk-holder-capacity").selectOption("acting_absent");
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-02");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-03");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holder-effectiveTo-error")).toHaveText(
      "Isi kolom ini."
    );
    expect(
      (await requests(page)).some((entry) => entry.method === "POST")
    ).toBe(false);
  });

  test("TST-031-2 a second definitive holder in the same period is refused with the reason", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/office-holders", "HOLDER_OVERLAP");
    await page
      .locator("#ssk-holder-unitId")
      .selectOption("00000000-0000-4000-8000-000000000101");
    await chooseAccount(page);
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-03");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-01");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holder-capacity-error")).toHaveText(
      "Sudah ada pejabat definitif pada masa itu."
    );
    await expect(page.locator("#ssk-holders-flash")).toBeHidden();
  });

  test("the register shows the holder with an ended-early action that asks for a reason", async ({
    page
  }) => {
    await open(page);
    const row = page.locator("#ssk-holders-table tbody tr").first();
    await expect(row).toContainText("Pejabat Contoh 01");
    await expect(row).toContainText("Definitif");
    await row.getByRole("button", { name: /Akhiri masa jabatan/ }).click();
    await expect(page.locator("#ssk-revoke-dialog")).toBeVisible();

    await page.locator("#ssk-revoke-reason").fill("pendek");
    await page.locator("#ssk-revoke-submit").click();
    await expect(page.locator("#ssk-revoke-reason-error")).toHaveText(
      "Tulis alasan paling sedikit 10 karakter."
    );

    await page
      .locator("#ssk-revoke-reason")
      .fill("Pejabat dipindahkan ke unit lain.");
    await page.locator("#ssk-revoke-submit").click();
    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Masa jabatan diakhiri."
    );
    await expectInView(page.locator("#ssk-holders-flash"));
    const post = (await requests(page)).find((entry) =>
      entry.path.endsWith("/revoke")
    )!;
    expect(post.body).toEqual({ reason: "Pejabat dipindahkan ke unit lain." });
  });

  test("TST-031-3 a term that was ended early shows the day it ended and the reason", async ({
    page
  }) => {
    const term = (over: Record<string, unknown>) => ({
      id: "00000000-0000-4000-8000-000000000811",
      unitId: "00000000-0000-4000-8000-000000000101",
      unitName: "Bidang Contoh A",
      roleKey: "unit_head",
      roleLabel: "Atasan unit",
      tenantUserId: USER_ID,
      holderName: "Pejabat Contoh 01",
      capacity: "definitive",
      decreeRef: "CONTOH-SK-01",
      effectiveFrom: "2025-12-31T17:00:00Z",
      effectiveTo: null,
      revokedAt: null,
      revokeReason: null,
      ...over
    });

    await answer(page, "/api/v1/ssk/office-holders", {
      items: [
        term({
          // 1.30 on 5 March in WIB, still 4 March in UTC.
          revokedAt: "2026-03-04T18:30:00Z",
          revokeReason: "Dipindahkan:\nke unit lain."
        }),
        term({ id: "00000000-0000-4000-8000-000000000812" })
      ],
      nextCursor: null
    });
    await open(page);

    const terms = page.locator("#ssk-holders-table tbody tr");
    const ended = terms.nth(0).locator("[data-ssk-ended]");

    await expect(terms.nth(0)).toContainText("Diakhiri lebih awal");
    expect(await ended.innerText()).toBe(
      "Diakhiri pada 5 Maret 2026. Alasan: Dipindahkan:\nke unit lain."
    );
    await expect(terms.nth(1)).toBeVisible();
    await expect(terms.nth(1).locator("[data-ssk-ended]")).toHaveCount(0);

    // Who ends a term is told that the reason will be read.
    await terms
      .nth(1)
      .getByRole("button", { name: /Akhiri masa/ })
      .click();
    await expect(
      page.locator("#ssk-revoke-reason")
    ).toHaveAccessibleDescription(/Alasan ini tampil di tabel pejabat\./);
  });

  async function fillAssign(page: Page) {
    await open(page);
    await page
      .locator("#ssk-holder-unitId")
      .selectOption("00000000-0000-4000-8000-000000000101");
    await chooseAccount(page);
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-03");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-01");
  }

  const holderPosts = async (page: Page) =>
    (await requests(page)).filter(
      (entry) =>
        entry.method === "POST" && entry.path === "/api/v1/ssk/office-holders"
    );

  test("a step-up refusal opens the code dialog, verifies the code and sends the same request again", async ({
    page
  }) => {
    await fillAssign(page);
    await force(page, "POST", "/api/v1/ssk/office-holders", "STEP_UP_REQUIRED");
    await page.locator("#ssk-holder-submit").click();

    const dialog = page.locator("#ssk-stepup-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Kode autentikator").fill("123456");
    await page.locator("#ssk-stepup-dialog-confirm").click();

    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Pejabat ditetapkan."
    );
    const log = await requests(page);
    const posts = log.filter(
      (entry) =>
        entry.method === "POST" && entry.path === "/api/v1/ssk/office-holders"
    );
    expect(posts).toHaveLength(2);
    // The same request, the same key: a replay of a stored result is safe.
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts[1]!.idempotencyKey).toBe(posts[0]!.idempotencyKey);
    const verify = log.find(
      (entry) => entry.path === "/api/v1/auth/mfa/step-up"
    )!;
    expect(verify.body).toEqual({ code: "123456" });
    expect(log.indexOf(verify)).toBeGreaterThan(log.indexOf(posts[0]!));
    expect(log.indexOf(verify)).toBeLessThan(log.indexOf(posts[1]!));
  });

  test("a refused code changes nothing and says so", async ({ page }) => {
    await fillAssign(page);
    await force(page, "POST", "/api/v1/ssk/office-holders", "STEP_UP_REQUIRED");
    await page.locator("#ssk-holder-submit").click();

    await page.locator("#ssk-stepup-dialog-code").fill("000000");
    await page.locator("#ssk-stepup-dialog-confirm").click();

    await expect(page.locator("#ssk-holder-summary")).toContainText(
      "Kode tidak diterima. Tidak ada yang diubah."
    );
    await expect(page.locator("#ssk-holders-flash")).toBeHidden();
    expect(await holderPosts(page)).toHaveLength(1);
  });

  test("a cancelled prompt changes nothing and says so", async ({ page }) => {
    await fillAssign(page);
    await force(page, "POST", "/api/v1/ssk/office-holders", "STEP_UP_REQUIRED");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-stepup-dialog")).toBeVisible();
    await page.getByRole("button", { name: "Batal" }).last().click();

    await expect(page.locator("#ssk-holder-summary")).toContainText(
      "Konfirmasi dibatalkan. Tidak ada yang diubah."
    );
    expect(await holderPosts(page)).toHaveLength(1);
    expect(
      (await requests(page)).some(
        (entry) => entry.path === "/api/v1/auth/mfa/step-up"
      )
    ).toBe(false);
  });

  test("ending a term asks for the code too, and an already ended term is said in words", async ({
    page
  }) => {
    await open(page);
    await force(
      page,
      "POST",
      "/api/v1/ssk/office-holders/00000000-0000-4000-8000-000000000801/revoke",
      "STEP_UP_REQUIRED"
    );
    await page
      .locator("#ssk-holders-table tbody tr")
      .first()
      .getByRole("button", { name: /Akhiri masa jabatan/ })
      .click();
    await page
      .locator("#ssk-revoke-reason")
      .fill("Pejabat dipindahkan ke unit lain.");
    await page.locator("#ssk-revoke-submit").click();
    await expect(page.locator("#ssk-stepup-dialog")).toBeVisible();
    await page.locator("#ssk-stepup-dialog-code").fill("123456");
    await forceResponse(
      page,
      "POST",
      "/api/v1/ssk/office-holders/00000000-0000-4000-8000-000000000801/revoke",
      409,
      { code: "STATE_CONFLICT", message: "Masa ini sudah berakhir." }
    );
    await page.locator("#ssk-stepup-dialog-confirm").click();

    await expect(page.locator("#ssk-revoke-summary")).toContainText(
      "Masa jabatan ini sudah berakhir."
    );
  });
});

test.describe("REQ-038 Hierarki unit yang sah", () => {
  test("TST-038-1 a Pustu under a health center is saved with the health center level", async ({
    page
  }) => {
    await open(page);
    await fillUnit(page, "pustu", "puskesmas", "PUSTU-1");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === "/api/v1/ssk/units"
    )!;
    expect(post.body).toMatchObject({
      unitKind: "pustu",
      orgLevel: "puskesmas"
    });
  });

  test("a unit that somebody else changed is read again, and the next save goes on from it", async ({
    page
  }) => {
    const id = "00000000-0000-4000-8000-000000000101";
    const list = "/api/v1/ssk/units";
    const letterCode = page.locator("#ssk-unit-letterCode");
    const { data } = await (
      await page.request.get(`${harness.origin}${list}`)
    ).json();

    await open(page);
    await page.locator(`[data-ssk-edit-unit="${id}"]`).click();
    await letterCode.fill("CONTOH-1");
    await force(page, "PATCH", `${list}/${id}`, "STALE_VERSION");
    await answer(page, list, {
      ...data,
      items: data.items.map((unit: { id: string }) =>
        unit.id === id ? { ...unit, letterCode: "BARU-1", rowVersion: 9 } : unit
      )
    });
    const release = await hold(page, `${list}?**`, "reads");

    await page.locator("#ssk-unit-submit").click();
    // Nobody leaves the form, or opens another unit, before the answer is there.
    await expect(page.locator("#ssk-units-table")).toHaveCount(0);
    await expect(page.locator("#ssk-units[inert]")).toBeVisible();
    release();

    await expect(page.locator("#ssk-unit-summary")).toHaveText(
      "Unit ini berubah sejak Anda membukanya. Isinya sudah dimuat ulang; periksa lalu coba lagi."
    );
    await expect(letterCode).toHaveValue("BARU-1");
    await letterCode.fill("CONTOH-2");
    await page.locator("#ssk-unit-submit").click();
    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    const patches = (await requests(page)).filter(
      (entry) => entry.method === "PATCH"
    );

    expect(patches.at(-1)?.body).toMatchObject({
      letterCode: "CONTOH-2",
      rowVersion: 9
    });
  });

  for (const [what, readAgain] of [
    [
      "is no longer on the list",
      (page: Page, list: string) =>
        answer(page, list, { items: [], nextCursor: null })
    ],
    [
      "cannot be read again",
      (page: Page, list: string) => force(page, "GET", list, "INTERNAL_ERROR")
    ]
  ] as const) {
    test(`a changed unit that ${what} says that it changed`, async ({
      page
    }) => {
      const id = "00000000-0000-4000-8000-000000000101";
      const list = "/api/v1/ssk/units";

      await open(page);
      await page.locator(`[data-ssk-edit-unit="${id}"]`).click();
      await force(page, "PATCH", `${list}/${id}`, "STALE_VERSION");
      await readAgain(page, list);
      await page.locator("#ssk-unit-submit").click();

      await expect(page.locator("#ssk-unit-summary")).toHaveText(
        "Data sudah berubah. Muat ulang lalu coba lagi."
      );
    });
  }

  test("a unit of a later page is still on the list after it was saved", async ({
    page
  }) => {
    const list = "/api/v1/ssk/units";
    const { data } = await (
      await page.request.get(`${harness.origin}${list}`)
    ).json();
    const [first] = data.items;
    const second = {
      ...first,
      id: "00000000-0000-4000-8000-000000000199",
      name: "Unit Contoh 99",
      letterCode: "LAMA-99"
    };
    const pages = async (changed: object = {}) => {
      await answer(page, list, { items: [first], nextCursor: "next" });
      await answer(page, list, {
        items: [{ ...second, ...changed }],
        nextCursor: null
      });
    };

    await pages();
    await open(page);
    await page.locator("[data-ssk-more-units]").click();
    await page.locator(`[data-ssk-edit-unit="${second.id}"]`).click();
    await pages({ letterCode: "BARU-99" });
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    await expect(page.locator("#ssk-units-table")).toContainText("BARU-99");
  });

  test("TST-038-2 a Pustu under a technical unit is refused and the lawful parent kind is named", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/units", "PARENT_NOT_ALLOWED");
    await fillUnit(page, "pustu", "puskesmas", "PUSTU-2");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-unitKind-error")).toContainText(
      "Jenis induk yang sah: Puskesmas."
    );
    await expect(page.locator("#ssk-unit-summary")).toBeVisible();
  });

  test("the hierarchy is listed parents first with the parent named", async ({
    page
  }) => {
    await open(page);
    const rows = page.locator("#ssk-units-table tbody tr");
    await expect(rows.first()).toContainText("Bidang Contoh A");
    await expect(rows.first()).toContainText("Tidak ada (unit teratas)");
  });
});

test.describe("REQ-039 Wilayah kerja unit", () => {
  async function openAreas(page: Page) {
    await open(page);
    await page
      .getByRole("button", { name: /Wilayah kerja: Puskesmas Contoh 1/ })
      .click();
    await expect(page.locator("#ssk-areas-table")).toBeVisible();
  }

  test("TST-039-1 a village set for the unit is saved", async ({ page }) => {
    await openAreas(page);
    await expect(page.locator("#ssk-areas-table tbody tr")).toHaveCount(2);
    await page
      .locator("#ssk-areas-villageCodes")
      .fill("99.01.01.2001\n99.01.01.2002\n99.01.01.2003");
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-flash")).toHaveText(
      "Wilayah kerja tersimpan."
    );
    await expectInView(page.locator("#ssk-areas-flash"));
    const put = (await requests(page)).find((entry) => entry.method === "PUT")!;
    expect(put.path).toBe(
      "/api/v1/ssk/units/00000000-0000-4000-8000-000000000102/service-areas"
    );
    expect(put.body).toEqual({
      villageCodes: ["99.01.01.2001", "99.01.01.2002", "99.01.01.2003"],
      rowVersion: 1
    });
  });

  test("TST-039-2 a village of another health center is refused and its owner is named", async ({
    page
  }) => {
    await openAreas(page);
    await force(
      page,
      "PUT",
      "/api/v1/ssk/units/00000000-0000-4000-8000-000000000102/service-areas",
      "AREA_TAKEN"
    );
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-villageCodes-error")).toHaveText(
      "Desa 99.01.01.2002 sudah menjadi wilayah kerja Puskesmas Contoh 2."
    );
  });
});

test.describe("pickers (S1/04)", () => {
  test("the office picker searches as the person types and offers what the contract returns", async ({
    page
  }) => {
    await open(page);
    await expect(
      page.locator(`#ssk-unit-officeId option[value="${OFFICE_ID}"]`)
    ).toHaveText(
      "Kantor Contoh 01 (KANTOR-CONTOH-01), di bawah Dinas Kesehatan Contoh"
    );

    await page.locator("#ssk-unit-officeSearch").fill("Kantor");
    await expect
      .poll(async () =>
        (await requests(page)).some(
          (entry) =>
            entry.path === "/api/v1/ssk/offices" &&
            entry.query === "?search=Kantor&limit=25"
        )
      )
      .toBe(true);
  });

  test("a required office is asked for, and the form says so without a request", async ({
    page
  }) => {
    await open(page);
    await page.locator("#ssk-unit-letterCode").fill("PKM-Y");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-officeId-error")).toHaveText(
      "Isi kolom ini."
    );
    expect(
      (await requests(page)).some((entry) => entry.method === "POST")
    ).toBe(false);
  });

  test("the account picker asks for two letters before it searches", async ({
    page
  }) => {
    await open(page);
    await page.locator("#ssk-holder-userSearch").fill("P");
    await expect(page.locator("#ssk-holder-tenantUserId-status")).toHaveText(
      "Ketik paling sedikit 2 huruf untuk mencari."
    );
    await page.waitForTimeout(500);
    expect(
      (await requests(page)).some(
        (entry) => entry.path === "/api/v1/ssk/accounts"
      )
    ).toBe(false);

    await page.locator("#ssk-holder-userSearch").fill("Pe");
    await expect(
      page.locator(`#ssk-holder-tenantUserId option[value="${USER_ID}"]`)
    ).toHaveCount(1);
    const request = (await requests(page)).find(
      (entry) => entry.path === "/api/v1/ssk/accounts"
    )!;
    expect(request.query).toBe("?search=Pe&limit=25");
  });

  test("a refused search is said in words", async ({ page }) => {
    await force(page, "GET", "/api/v1/ssk/accounts", "ACCESS_DENIED");
    await open(page);
    await page.locator("#ssk-holder-userSearch").fill("Pe");

    await expect(page.locator("#ssk-holder-tenantUserId-status")).toHaveText(
      "Anda tidak berwenang melihat data ini."
    );
  });

  test("REQ-077: a search refused for want of a second factor points to My account", async ({
    page
  }) => {
    await force(page, "GET", "/api/v1/ssk/accounts", "MFA_ENROLMENT_REQUIRED");
    await open(page);
    await page.locator("#ssk-holder-userSearch").fill("Pe");

    await expect(page.locator("#ssk-holder-tenantUserId-status")).toHaveText(
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    );
  });

  test("editing a unit fixes its office instead of offering a choice", async ({
    page
  }) => {
    await open(page);
    await page
      .locator("#ssk-units-table tbody tr")
      .first()
      .getByRole("button", { name: /Sunting/ })
      .click();

    await expect(page.locator("#ssk-unit-officeId")).toBeDisabled();
    await page.locator("#ssk-unit-submit").click();
    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    const patch = (await requests(page)).find(
      (entry) => entry.method === "PATCH"
    )!;
    expect(patch.body).toMatchObject({
      officeId: expect.stringMatching(/^[0-9a-f-]{36}$/)
    });
  });
});

test.describe("error codes the server answers (S1/04)", () => {
  test("STATE_CONFLICT on a new unit is shown at the office field", async ({
    page
  }) => {
    await open(page);
    // The contract's 409 of sskUnitCreate lists no STATE_CONFLICT example (a gap
    // recorded in docs/ssk/penyimpangan-hulu.md), so the answer is supplied here.
    await forceResponse(page, "POST", "/api/v1/ssk/units", 409, {
      code: "STATE_CONFLICT",
      message: "Kantor ini sudah terdaftar sebagai unit."
    });
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-Z");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-officeId-error")).toContainText(
      "sudah terdaftar sebagai unit"
    );
  });

  test("a validation answer puts the server's message at the field it names", async ({
    page
  }) => {
    await open(page);
    await forceResponse(page, "POST", "/api/v1/ssk/units", 400, {
      code: "VALIDATION_ERROR",
      message: "Periksa isian yang ditandai.",
      details: {
        fields: [{ field: "letterCode", message: "Kode surat tidak sah." }]
      }
    });
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-Z");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-letterCode-error")).toHaveText(
      "Kode surat tidak sah."
    );
  });

  test("ACCESS_DENIED on a write is said in words and nothing is shown as saved", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/units", "ACCESS_DENIED");
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-Z");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-summary")).toContainText(
      "Anda tidak berwenang melakukan tindakan ini."
    );
    await expect(page.locator("#ssk-units-flash")).toBeHidden();
  });

  test("REQ-077: a write refused for want of a second factor points to My account and nothing is shown as saved", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/units", "MFA_ENROLMENT_REQUIRED");
    await fillUnit(page, "puskesmas", "puskesmas", "PKM-Z");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-unit-summary")).toContainText(
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    );
    await expect(page.locator("#ssk-units-flash")).toBeHidden();
  });

  const AREAS =
    "/api/v1/ssk/units/00000000-0000-4000-8000-000000000102/service-areas";

  const puts = async (page: Page) =>
    (await requests(page)).filter((entry) => entry.method === "PUT");

  async function saveAreas(page: Page) {
    await open(page);
    await page
      .getByRole("button", { name: /Wilayah kerja: Puskesmas Contoh 1/ })
      .click();
    await expect(page.locator("#ssk-areas-table")).toBeVisible();
  }

  test("OUTSIDE_PARENT_AREA names the village that is outside the parent", async ({
    page
  }) => {
    await saveAreas(page);
    await force(page, "PUT", AREAS, "OUTSIDE_PARENT_AREA");
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-villageCodes-error")).toHaveText(
      "Desa 99.01.01.2002 di luar wilayah kerja puskesmas induk."
    );
  });

  test("OUTSIDE_PARENT_AREA with reason used_by_child says a unit below still serves the village", async ({
    page
  }) => {
    await saveAreas(page);
    await forceResponse(page, "PUT", AREAS, 409, {
      code: "OUTSIDE_PARENT_AREA",
      message: "Desa ini masih dilayani unit di bawahnya.",
      details: { villageCode: "99.01.01.2001", reason: "used_by_child" }
    });
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-villageCodes-error")).toHaveText(
      "Unit di bawah puskesmas ini masih melayani desa 99.01.01.2001. Lepaskan dulu di sana."
    );
  });

  test("a work area that somebody else changed is read again, and the next save goes on from it", async ({
    page
  }) => {
    const codes = page.locator("#ssk-areas-villageCodes");

    await saveAreas(page);
    await codes.fill("99.01.01.2001");
    await force(page, "PUT", AREAS, "STALE_VERSION");
    await answer(page, AREAS, {
      unitId: "00000000-0000-4000-8000-000000000102",
      villages: [{ code: "99.01.01.2009", name: "Desa Contoh 9" }],
      rowVersion: 7
    });
    const release = await hold(page, AREAS, "reads");

    await page.locator("#ssk-areas-submit").click();
    // Nobody chooses another unit before the answer is there.
    await expect(page.locator("#ssk-areas-form")).toBeHidden();
    await expect(page.locator("[inert] #ssk-areas-unit")).toBeVisible();
    release();

    await expect(page.locator("#ssk-areas-summary")).toHaveText(
      "Wilayah kerja ini berubah sejak Anda membukanya. Isinya sudah dimuat ulang; periksa lalu coba lagi."
    );
    await expect(codes).toHaveValue("99.01.01.2009");
    await page.locator("#ssk-areas-submit").click();
    await expect(page.locator("#ssk-areas-flash")).toHaveText(
      "Wilayah kerja tersimpan."
    );
    expect((await puts(page)).at(-1)?.body).toEqual({
      villageCodes: ["99.01.01.2009"],
      rowVersion: 7
    });
  });

  test("a work area that cannot be read again says that it changed, and keeps what was typed", async ({
    page
  }) => {
    const codes = page.locator("#ssk-areas-villageCodes");

    await saveAreas(page);
    await codes.fill("99.01.01.2005");
    await force(page, "PUT", AREAS, "STALE_VERSION");
    await force(page, "GET", AREAS, "INTERNAL_ERROR");
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-problem")).toHaveText(
      "Data sudah berubah. Muat ulang lalu coba lagi."
    );
    await page.locator("[data-ssk-retry-areas]").click();
    // The form is hidden until the answer is there.
    await expect(codes).toBeVisible();
    await expect(codes).toHaveValue("99.01.01.2005");
  });

  test("codes typed for one unit are still there after a look at another, until they are saved", async ({
    page
  }) => {
    const mine = "00000000-0000-4000-8000-000000000102";
    const other = "00000000-0000-4000-8000-000000000101";
    const codes = page.locator("#ssk-areas-villageCodes");
    const typed = "99.01.01.2001\n99.01.01.2009";
    const look = async (unitId: string, code: string) => {
      await answer(page, `/api/v1/ssk/units/${unitId}/service-areas`, {
        unitId,
        villages: [{ code, name: "Desa Contoh" }],
        rowVersion: 8
      });
      await page.locator("#ssk-areas-unit").selectOption(unitId);
    };

    await saveAreas(page);
    await codes.fill(typed);
    await look(other, "99.01.01.2007");
    await expect(codes).toHaveValue("99.01.01.2007");
    // Somebody else saved the first unit meanwhile. The codes were typed on the
    // version before that, and the server is told so.
    await look(mine, "99.01.01.2008");
    await expect(codes).toHaveValue(typed);
    await page.locator("#ssk-areas-submit").click();
    await expect(page.locator("#ssk-areas-flash")).toHaveText(
      "Wilayah kerja tersimpan."
    );
    expect((await puts(page)).at(-1)?.body).toEqual({
      villageCodes: typed.split("\n"),
      rowVersion: 1
    });

    await look(other, "99.01.01.2007");
    await expect(codes).toHaveValue("99.01.01.2007");
    await look(mine, "99.01.01.2008");
    await expect(codes).toHaveValue("99.01.01.2008");
  });
});

test.describe("what a caller without the write keys gets (S1/04)", () => {
  test("no unit form, no work area form, no holder form and no end-term button", async ({
    page
  }) => {
    await page.goto(
      `${harness.origin}/?without=manageUnits,assignHolders,revokeHolders`
    );
    await expect(page.locator("#ssk-units-table")).toBeVisible();
    await expect(page.locator("#ssk-holders-table")).toBeVisible();

    await expect(page.locator("#ssk-unit-form")).toHaveCount(0);
    await expect(page.locator("#ssk-holder-form")).toHaveCount(0);
    await expect(page.locator("#ssk-areas-form")).toHaveCount(0);
    await expect(page.locator("[data-ssk-edit-unit]")).toHaveCount(0);
    await expect(page.locator("[data-ssk-revoke]")).toHaveCount(0);
    // No picker is asked for either: they need the key that is not held.
    expect(
      (await requests(page)).filter((entry) =>
        ["/api/v1/ssk/offices", "/api/v1/ssk/accounts"].includes(entry.path)
      )
    ).toEqual([]);
  });

  test("without ssk.office_holders.read the register is not shown and not asked for", async ({
    page
  }) => {
    await page.goto(`${harness.origin}/?without=readHolders`);
    await expect(page.locator("#ssk-units-table")).toBeVisible();

    await expect(page.locator("#ssk-holders")).toHaveCount(0);
    expect(
      (await requests(page)).some(
        (entry) => entry.path === "/api/v1/ssk/office-holders"
      )
    ).toBe(false);
  });
});

test.describe("states of a list", () => {
  test("a refused read is said in words, with no retry offered", async ({
    page
  }) => {
    await force(page, "GET", "/api/v1/ssk/units", "ACCESS_DENIED");
    await page.goto(`${harness.origin}/`);

    await expect(page.locator("#ssk-units-body")).toContainText(
      "Anda tidak berwenang melihat data ini."
    );
    await expect(page.locator("#ssk-units-body button")).toHaveCount(0);
  });
});

for (const width of [1280, 360]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("axe finds no serious or critical violation, with and without the dialog open", async ({
      page
    }) => {
      await open(page);
      const scan = async () =>
        (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze()
        ).violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        );

      expect(await scan()).toEqual([]);

      await page
        .getByRole("button", { name: /Akhiri masa jabatan/ })
        .first()
        .click();
      await expect(page.locator("#ssk-revoke-dialog")).toBeVisible();
      expect(await scan()).toEqual([]);

      await page.locator("#ssk-revoke-dialog [data-ssk-cancel-revoke]").click();
      await force(
        page,
        "POST",
        "/api/v1/ssk/office-holders",
        "STEP_UP_REQUIRED"
      );
      await chooseAccount(page);
      await page
        .locator("#ssk-holder-unitId")
        .selectOption("00000000-0000-4000-8000-000000000101");
      await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-03");
      await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-01");
      await page.locator("#ssk-holder-submit").click();
      await expect(page.locator("#ssk-stepup-dialog")).toBeVisible();
      expect(await scan()).toEqual([]);
    });

    test("the page does not scroll sideways", async ({ page }) => {
      await open(page);
      await page
        .getByRole("button", { name: /Wilayah kerja: Puskesmas Contoh 1/ })
        .click();
      await expect(page.locator("#ssk-areas-table")).toBeVisible();
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );

      expect(overflow).toBeLessThanOrEqual(0);
    });
  });
}
