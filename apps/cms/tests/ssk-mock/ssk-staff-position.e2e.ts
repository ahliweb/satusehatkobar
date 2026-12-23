/**
 * The rank and position section of screen UI-10 (issue #249, REQ-078) in a real
 * browser, against the mock generated from the contract (`harness.ts`).
 *
 * The mock keeps no state, so a test proves the screen's side of a scenario: what it
 * sends, and what it says about the answer. What the server and the database do with
 * the rule is proved in `tests/integration/ssk-staff-position-db.integration.test.ts`.
 *
 * The browser clock stands at 1 March 2027, 10:00 WIB: the contract's examples lie
 * around that day.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";

const PATH = "/api/v1/ssk/staff-positions";
// The three employees of the `sskStaffPositionList` example.
const RECORDED = "00000000-0000-4000-8000-000000000301";
const NOT_RECORDED = "00000000-0000-4000-8000-000000000302";
const MOVED = "00000000-0000-4000-8000-000000000303";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

async function force(page: Page, method: string, code: string) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path: PATH, code }
  });
}

/** Answers the next matching request with this body, where the contract has no example. */
async function answer(
  page: Page,
  method: string,
  status: number,
  body: Record<string, unknown>
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method,
      path: PATH,
      response: {
        status,
        body: { ...body, meta: { correlationId: "corr-mock" } }
      }
    }
  });
}

const answerPage = (page: Page, items: unknown[], nextCursor: string | null) =>
  answer(page, "GET", 200, { success: true, data: { items, nextCursor } });

async function requests(page: Page, method: string): Promise<HarnessRequest[]> {
  const log = (await (
    await page.request.get(`${harness.origin}/__harness/log`)
  ).json()) as HarnessRequest[];

  return log.filter((entry) => entry.method === method && entry.path === PATH);
}

/** Holds the saves of this page back; the returned function lets them go. */
async function holdSaves(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(`**${PATH}`, async (route) => {
    if (route.request().method() === "POST") await released;
    await route.continue();
  });

  return release;
}

async function open(page: Page) {
  await page.clock.setFixedTime(new Date("2027-03-01T03:00:00Z"));
  await page.goto(`${harness.origin}/staff-positions`);
  await expect(page.locator("#ssk-positions-table")).toBeVisible();
}

const rowOf = (page: Page, employmentId: string) =>
  page.locator("#ssk-positions-table tbody tr", {
    has: page.locator(`[data-ssk-position-edit="${employmentId}"]`)
  });
const button = (page: Page, employmentId: string) =>
  page.locator(`[data-ssk-position-edit="${employmentId}"]`);
const dialog = (page: Page) => page.locator("#ssk-position-dialog");
const entry = (id: string, name: string) => ({
  employmentId: id,
  name,
  nipMasked: null,
  unitId: "00000000-0000-4000-8000-000000000101",
  unitName: "Bidang Contoh A",
  jobTitle: null,
  current: null,
  upcoming: null
});

test.describe("REQ-078 Pangkat, jabatan, dan tingkat biaya", () => {
  test("TST-078-1 an employee with nothing recorded is filled in from the list", async ({
    page
  }) => {
    await open(page);
    await expect(rowOf(page, NOT_RECORDED)).toContainText("Belum diisi");
    await expect(rowOf(page, NOT_RECORDED)).toContainText(
      "Data kepegawaian: Analis Contoh"
    );

    await button(page, NOT_RECORDED).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator("#ssk-position-title")).toHaveText(
      "Pangkat dan jabatan Pegawai Contoh 02"
    );
    // The position comes from the personnel data, the day is today in WIB, and the
    // class is not guessed.
    await expect(page.locator("#ssk-position-positionTitle")).toHaveValue(
      "Analis Contoh"
    );
    await expect(page.locator("#ssk-position-effectiveFrom")).toHaveValue(
      "2027-03-01"
    );
    await expect(page.locator("#ssk-position-travelClass")).toHaveValue("");

    await page.locator("#ssk-position-rankGrade").fill("Penata Muda, III/a");
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();

    await expect(dialog(page)).toBeHidden();
    await expect(page.locator("#ssk-position-flash")).toHaveText(
      "Jabatan Pegawai Contoh 02 tersimpan."
    );
    await expect(rowOf(page, NOT_RECORDED)).toContainText("Penata Muda, III/a");
    await expect(rowOf(page, NOT_RECORDED)).toContainText("1 Maret 2027");
    await expect(rowOf(page, NOT_RECORDED)).not.toContainText("Belum diisi");
    // The keyboard stays where the work is, and the list is not read again.
    await expect(button(page, NOT_RECORDED)).toBeFocused();
    expect(await requests(page, "GET")).toHaveLength(1);

    const [post] = await requests(page, "POST");
    expect(post!.body).toEqual({
      employmentId: NOT_RECORDED,
      rankGrade: "Penata Muda, III/a",
      positionTitle: "Analis Contoh",
      travelClass: "C",
      effectiveFrom: "2027-03-01"
    });
    expect(post!.idempotencyKey).toBeTruthy();
  });

  test("TST-078-2 the row shows the position in force and the next one, and a later day is said back", async ({
    page
  }) => {
    await open(page);
    const row = rowOf(page, RECORDED);
    await expect(row).toContainText("Pengelola Program Contoh");
    await expect(row).toContainText("Penata, III/c");
    await expect(row).toContainText("1 April 2026");
    await expect(row).toContainText(
      "Mulai 1 April 2027: Kepala Seksi Contoh (Penata Tingkat I, III/d), tingkat C"
    );

    await button(page, RECORDED).click();
    await expect(page.locator("#ssk-position-positionTitle")).toHaveValue(
      "Pengelola Program Contoh"
    );
    await expect(page.locator("#ssk-position-rankGrade")).toHaveValue(
      "Penata, III/c"
    );
    await expect(page.locator("#ssk-position-travelClass")).toHaveValue("C");
    await expect(page.locator("#ssk-position-current")).toHaveText(
      "Yang tercatat sekarang berlaku sejak 1 April 2026. Isi tanggal itu bila hanya membetulkan salah ketik."
    );
    await expect(page.locator("#ssk-position-upcoming")).toHaveText(
      "Sudah tercatat mulai 1 April 2027: Kepala Seksi Contoh (Penata Tingkat I, III/d), tingkat C. Isi tanggal itu untuk menggantinya."
    );
    // Both days are read out with the date field.
    await expect(
      page.locator("#ssk-position-effectiveFrom")
    ).toHaveAccessibleDescription(/sejak 1 April 2026.*mulai 1 April 2027/);

    await page.locator("#ssk-position-effectiveFrom").fill("2027-05-01");
    await page.locator("#ssk-position-save").click();
    await expect(page.locator("#ssk-position-flash")).toHaveText(
      /tersimpan dan berlaku mulai 1 Mei 2027\.$/
    );
  });

  test("TST-078-3 a day before a position that already began is refused at the date", async ({
    page
  }) => {
    await open(page);
    await button(page, RECORDED).click();
    await force(page, "POST", "VALIDATION_ERROR");
    await page.locator("#ssk-position-effectiveFrom").fill("2026-02-01");
    await page.locator("#ssk-position-save").click();

    await expect(page.locator("#ssk-position-effectiveFrom-error")).toHaveText(
      "Sudah ada jabatan yang mulai berlaku sesudah tanggal ini. Isi tanggal mulai jabatan itu atau sesudahnya."
    );
    await expect(page.locator("#ssk-position-effectiveFrom")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-position-summary")).toBeFocused();
    await expect(dialog(page)).toBeVisible();
  });

  test("TST-078-4 a person who left the unit meanwhile, and a caller without the right, are told so", async ({
    page
  }) => {
    await open(page);
    await button(page, RECORDED).click();
    await answer(page, "POST", 400, {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Request is invalid.",
        details: {
          fields: [{ field: "employmentId", message: "Tidak ditemukan." }]
        }
      }
    });
    await page.locator("#ssk-position-save").click();
    await expect(page.locator("#ssk-position-summary")).toContainText(
      "Pegawai ini tidak lagi bekerja di unit Anda."
    );

    await force(page, "POST", "ACCESS_DENIED");
    await page.locator("#ssk-position-save").click();
    await expect(page.locator("#ssk-position-summary")).toContainText(
      "Anda tidak berwenang melakukan tindakan ini."
    );

    await force(page, "POST", "MFA_ENROLMENT_REQUIRED");
    await page.locator("#ssk-position-save").click();
    await expect(page.locator("#ssk-position-summary")).toContainText(
      "autentikasi dua faktor"
    );
  });

  test("TST-078-5 the rank may stay empty, the class may not", async ({
    page
  }) => {
    await open(page);
    await button(page, NOT_RECORDED).click();
    await page.locator("#ssk-position-positionTitle").fill("");
    await page.locator("#ssk-position-effectiveFrom").fill("");
    await page.locator("#ssk-position-save").click();

    await expect(page.locator("#ssk-position-travelClass-error")).toHaveText(
      "Pilih tingkat biaya."
    );
    await expect(page.locator("#ssk-position-positionTitle-error")).toHaveText(
      "Isi jabatannya."
    );
    await expect(page.locator("#ssk-position-effectiveFrom-error")).toHaveText(
      "Isi tanggal."
    );
    expect(await requests(page, "POST")).toHaveLength(0);

    await page.locator("#ssk-position-positionTitle").fill("Pengemudi Contoh");
    await page.locator("#ssk-position-effectiveFrom").fill("2027-03-01");
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await expect(dialog(page)).toBeHidden();
    const [post] = await requests(page, "POST");
    expect(post!.body).toMatchObject({ rankGrade: null, travelClass: "C" });
  });

  test("TST-078-6 an entry of a former unit counts as not filled in, and says where it is from", async ({
    page
  }) => {
    await open(page);
    const row = rowOf(page, MOVED);
    await expect(row).toContainText("Belum diisi");
    await expect(row).toContainText(
      "Tercatat untuk Bidang Contoh B, jadi tidak dicetak."
    );
    await expect(button(page, MOVED)).toHaveText("Isi");

    await button(page, MOVED).click();
    await expect(page.locator("#ssk-position-positionTitle")).toHaveValue(
      "Pengemudi Contoh"
    );
    await expect(page.locator("#ssk-position-travelClass")).toHaveValue("C");
    await expect(page.locator("#ssk-position-current")).toBeHidden();
    await expect(page.locator("#ssk-position-upcoming")).toBeHidden();
  });
});

test.describe("An answer that comes after the form was closed", () => {
  test("a save is told with the name once the form of the next person is closed, which stays as it is until then", async ({
    page
  }) => {
    await open(page);
    const release = await holdSaves(page);

    await button(page, NOT_RECORDED).click();
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();

    await button(page, MOVED).click();
    await page.locator("#ssk-position-positionTitle").fill("Isian Berikutnya");
    release();

    await expect(page.locator("#ssk-position-save")).toBeEnabled();
    await expect(rowOf(page, NOT_RECORDED)).toContainText("1 Maret 2027");
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator("#ssk-position-positionTitle")).toHaveValue(
      "Isian Berikutnya"
    );
    await expect(page.locator("#ssk-position-flash")).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(page.locator("#ssk-position-flash")).toHaveText(
      "Jabatan Pegawai Contoh 02 tersimpan."
    );
  });

  test("a refusal waits until the form of the next person is closed", async ({
    page
  }) => {
    await open(page);
    const release = await holdSaves(page);
    const problem = page.locator("#ssk-position-problem");

    await force(page, "POST", "VALIDATION_ERROR");
    await button(page, NOT_RECORDED).click();
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await page.locator("[data-ssk-position-cancel]").click();
    await button(page, MOVED).click();
    release();

    await expect(page.locator("#ssk-position-save")).toBeEnabled();
    await expect(page.locator("#ssk-position-summary")).toBeHidden();
    await expect(problem).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(problem).toHaveText(
      "Jabatan Pegawai Contoh 02 tidak tersimpan. Sudah ada jabatan yang mulai berlaku sesudah tanggal ini. Isi tanggal mulai jabatan itu atau sesudahnya."
    );
    await expect(rowOf(page, NOT_RECORDED)).toContainText("Belum diisi");

    // It has been seen: the next form takes it away.
    await button(page, NOT_RECORDED).click();
    await expect(problem).toBeHidden();
  });
});

test.describe("The list", () => {
  test("searches by name and keeps to those not filled in", async ({
    page
  }) => {
    await open(page);
    await page.locator("#ssk-position-search").fill("P");
    await page.locator("#ssk-position-apply").click();
    await expect(page.locator("#ssk-position-search-error")).toHaveText(
      "Ketik paling sedikit 2 huruf untuk mencari."
    );
    expect(await requests(page, "GET")).toHaveLength(1);

    await page.locator("#ssk-position-search").fill("Pegawai");
    await page.locator("#ssk-position-recorded").selectOption("missing");
    await page.locator("#ssk-position-apply").click();
    await expect(page.locator("#ssk-position-search-error")).toBeHidden();
    await expect.poll(async () => (await requests(page, "GET")).length).toBe(2);
    const query = new URLSearchParams((await requests(page, "GET"))[1]!.query);
    expect(query.get("search")).toBe("Pegawai");
    expect(query.get("missing")).toBe("true");
  });

  test("says which of three things an empty list means", async ({ page }) => {
    await open(page);
    const words = page.locator("#ssk-position-body");

    await answerPage(page, [], null);
    await page.locator("#ssk-position-apply").click();
    await expect(words).toContainText("Belum ada pegawai di unit Anda.");

    await page.locator("#ssk-position-recorded").selectOption("missing");
    await answerPage(page, [], null);
    await page.locator("#ssk-position-apply").click();
    await expect(words).toContainText(
      "Semua pegawai di unit Anda sudah diisi."
    );

    await page.locator("#ssk-position-search").fill("Tidak Ada");
    await answerPage(page, [], null);
    await page.locator("#ssk-position-apply").click();
    await expect(words).toContainText("Tidak ada pegawai yang cocok.");
  });

  test("continues below the last row, also after a failed read", async ({
    page
  }) => {
    await open(page);
    await answerPage(page, [entry(RECORDED, "Pegawai Contoh 01")], "cursor-1");
    await page.locator("#ssk-position-apply").click();
    const more = page.locator("[data-ssk-more-positions]");
    await expect(more).toHaveText("Muat lebih banyak");

    await answer(page, "GET", 503, {
      success: false,
      error: { code: "SERVICE_UNAVAILABLE", message: "Busy." }
    });
    await more.click();
    await expect(page.locator("#ssk-position-more")).toContainText(
      "Data tidak dapat dimuat."
    );
    await expect(rowOf(page, RECORDED)).toBeVisible();

    await answerPage(page, [entry(NOT_RECORDED, "Pegawai Contoh 02")], null);
    await more.click();
    await expect(page.locator("#ssk-positions-table tbody tr")).toHaveCount(2);
    await expect(button(page, NOT_RECORDED)).toBeFocused();
    await expect(more).toHaveCount(0);
    const last = (await requests(page, "GET")).at(-1)!;
    expect(new URLSearchParams(last.query).get("cursor")).toBe("cursor-1");
  });

  test("a list that cannot be read says why", async ({ page }) => {
    await open(page);
    const words = page.locator("#ssk-position-body");

    await force(page, "GET", "MFA_ENROLMENT_REQUIRED");
    await page.locator("#ssk-position-apply").click();
    await expect(words).toContainText("autentikasi dua faktor");

    await force(page, "GET", "ACCESS_DENIED");
    await page.locator("#ssk-position-apply").click();
    await expect(words.getByRole("alert")).toBeVisible();
    await expect(page.locator("[data-ssk-retry-positions]")).toHaveCount(0);
  });

  test("Escape closes the form and gives the focus back to the row", async ({
    page
  }) => {
    await open(page);
    await button(page, MOVED).click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(button(page, MOVED)).toBeFocused();
    expect(await requests(page, "POST")).toHaveLength(0);
  });
});

for (const width of [1280, 360]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test("axe finds no serious or critical violation and nothing scrolls sideways", async ({
      page
    }) => {
      const scan = async () =>
        (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze()
        ).violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        );
      const overflow = () =>
        page.evaluate(() => {
          const form = document.querySelector("#ssk-position-dialog")!;
          const sideways = (node: Element) =>
            node.scrollWidth - node.clientWidth;

          return Math.max(sideways(document.documentElement), sideways(form));
        });

      await open(page);
      expect(await scan()).toEqual([]);
      expect(await overflow()).toBeLessThanOrEqual(0);

      // The form with every message showing: the summary, three errors and the hints.
      await button(page, RECORDED).click();
      await page.locator("#ssk-position-positionTitle").fill("");
      await page.locator("#ssk-position-travelClass").selectOption("");
      await page.locator("#ssk-position-effectiveFrom").fill("");
      await page.locator("#ssk-position-save").click();
      await expect(page.locator("#ssk-position-summary")).toBeVisible();
      expect(await scan()).toEqual([]);
      expect(await overflow()).toBeLessThanOrEqual(0);
    });
  });
}
