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
 * Also here: axe with no `serious` or `critical` violation and no horizontal
 * scroll at 360 px.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

const OFFICE_ID = "00000000-0000-4000-8000-000000000111";
const USER_ID = "00000000-0000-4000-8000-000000000905";

async function force(page: Page, method: string, path: string, code: string) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, code }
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

async function fillUnit(page: Page, kind: string, level: string, code: string) {
  await page.locator("#ssk-unit-officeId").fill(OFFICE_ID);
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

    await expect(page.locator("#ssk-flash")).toHaveText("Unit tersimpan.");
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
    await expect(page.locator("#ssk-flash")).toBeHidden();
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
    await page.locator("#ssk-holder-tenantUserId").fill(USER_ID);
    await page.locator("#ssk-holder-capacity").selectOption("acting_absent");
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-02");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-03");
    await page.locator("#ssk-holder-effectiveTo").fill("2027-01-07");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Pejabat ditetapkan.");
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
    await page.locator("#ssk-holder-tenantUserId").fill(USER_ID);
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
    await page.locator("#ssk-holder-tenantUserId").fill(USER_ID);
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-03");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-01");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holder-capacity-error")).toHaveText(
      "Sudah ada pejabat definitif pada masa itu."
    );
    await expect(page.locator("#ssk-flash")).toBeHidden();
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
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Masa jabatan diakhiri."
    );
    const post = (await requests(page)).find((entry) =>
      entry.path.endsWith("/revoke")
    )!;
    expect(post.body).toEqual({ reason: "Pejabat dipindahkan ke unit lain." });
  });

  test("a step-up refusal is explained, not retried", async ({ page }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/office-holders", "STEP_UP_REQUIRED");
    await page
      .locator("#ssk-holder-unitId")
      .selectOption("00000000-0000-4000-8000-000000000101");
    await page.locator("#ssk-holder-tenantUserId").fill(USER_ID);
    await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-03");
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-01");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holder-summary")).toContainText(
      "meminta kata sandi Anda lagi"
    );
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(1);
  });
});

test.describe("REQ-038 Hierarki unit yang sah", () => {
  test("TST-038-1 a Pustu under a health center is saved with the health center level", async ({
    page
  }) => {
    await open(page);
    await fillUnit(page, "pustu", "puskesmas", "PUSTU-1");
    await page.locator("#ssk-unit-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Unit tersimpan.");
    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === "/api/v1/ssk/units"
    )!;
    expect(post.body).toMatchObject({
      unitKind: "pustu",
      orgLevel: "puskesmas"
    });
  });

  test("TST-038-2 a Pustu under a technical unit is refused and the lawful parent kind is named", async ({
    page
  }) => {
    await open(page);
    await force(page, "POST", "/api/v1/ssk/units", "PARENT_NOT_ALLOWED");
    await fillUnit(page, "pustu", "uptd", "PUSTU-2");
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

    await expect(page.locator("#ssk-flash")).toHaveText(
      "Wilayah kerja tersimpan."
    );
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
