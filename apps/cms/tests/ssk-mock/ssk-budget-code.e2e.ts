/**
 * Screen UI-25 "Sumber dana dan rekening" (issue #260, REQ-079) in a real browser,
 * against the mock generated from the contract (`harness.ts`).
 *
 * The mock keeps no state and checks no session, so a test proves the screen's side
 * of a scenario: what it sends, and what it says about the answer. That the server
 * and the database enforce the rule is proved in `tests/integration/`.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";

const PATH = "/api/v1/ssk/budget-codes";
const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// The first entry of the `sskBudgetCodeList` example.
const FIRST = ID(701);

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

async function force(
  page: Page,
  method: string,
  code: string,
  path: string = PATH
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, code }
  });
}

async function answerList(page: Page, items: unknown[], canManage: boolean) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method: "GET",
      path: PATH,
      response: {
        status: 200,
        body: {
          success: true,
          data: { items, canManage },
          meta: { correlationId: "corr-mock" }
        }
      }
    }
  });
}

async function requests(page: Page, method: string): Promise<HarnessRequest[]> {
  const log = (await (
    await page.request.get(`${harness.origin}/__harness/log`)
  ).json()) as HarnessRequest[];

  return log.filter(
    (entry) => entry.method === method && entry.path.startsWith(PATH)
  );
}

const funding = (page: Page) => page.locator("#ssk-budget-funding-table");
const account = (page: Page) => page.locator("#ssk-budget-account-table");
const addDialog = (page: Page) => page.locator("#ssk-budget-add-dialog");
const editDialog = (page: Page) => page.locator("#ssk-budget-edit-dialog");
const editButton = (page: Page, id: string) =>
  page.locator(`[data-ssk-budget-edit="${id}"]`);

async function open(page: Page, query = "") {
  await page.goto(`${harness.origin}/budget-codes${query}`);
  await expect(funding(page)).toBeVisible();
}

async function fillAdd(page: Page, code: string, name: string) {
  await page.locator("#ssk-budget-add").click();
  await page.locator("#ssk-budget-code").fill(code);
  await page.locator("#ssk-budget-name").fill(name);
}

test.describe("UI-25: the two lists (REQ-079)", () => {
  test("funding sources and account codes each have a captioned table, inactive entries included", async ({
    page
  }) => {
    await open(page);
    await expect(funding(page).locator("caption")).toHaveText("Sumber dana");
    await expect(account(page).locator("caption")).toHaveText("Kode rekening");
    await expect(funding(page).locator("thead th")).toHaveText([
      "Kode",
      "Keterangan",
      "Status",
      "Tindakan"
    ]);
    // The order is the one of the answer.
    await expect(funding(page).locator("tbody tr td:first-child")).toHaveText([
      "CONTOH-A",
      "CONTOH-B",
      "CONTOH-LAMA"
    ]);
    await expect(funding(page).locator("tbody tr").nth(0)).toContainText(
      "Aktif"
    );
    await expect(funding(page).locator("tbody tr").nth(2)).toContainText(
      "Tidak aktif"
    );
    await expect(account(page).locator("tbody tr")).toHaveCount(2);
    await expect(page.locator(".btn-primary:visible")).toHaveText([
      "Tambah butir"
    ]);
    await expect(page.locator("#ssk-budget-filled-by")).toHaveCount(0);
  });

  test("TST-079-2: who may not fill the list is told who does, and gets no control", async ({
    page
  }) => {
    await answerList(
      page,
      [
        {
          id: FIRST,
          kind: "funding_source",
          code: "CONTOH-A",
          name: "Sumber dana contoh A",
          status: "active",
          rowVersion: 1
        }
      ],
      false
    );
    // The permission alone is not enough: the administrator of another institution holds it.
    await open(page);
    await expect(page.locator("#ssk-budget-filled-by")).toHaveText(
      "Daftar ini diisi admin lembaga dinas. Bila lembaga Anda membutuhkan sumber dana lain, mintalah admin itu menambahkannya."
    );
    await expect(page.locator("#ssk-budget-add")).toHaveCount(0);
    await expect(page.locator("[data-ssk-budget-edit]")).toHaveCount(0);
    await expect(funding(page).locator("thead th")).toHaveText([
      "Kode",
      "Keterangan",
      "Status"
    ]);
  });

  test("an administrator of the dinas whose account has not been given the permission is told so", async ({
    page
  }) => {
    await open(page, "?manage=0");
    await expect(page.locator("#ssk-budget-no-grant")).toHaveText(
      "Peran Anda mengisi daftar ini, tetapi akun Anda belum diberi izinnya. Minta admin tenant memberikannya."
    );
    await expect(page.locator("#ssk-budget-add")).toHaveCount(0);
    await expect(page.locator("[data-ssk-budget-edit]")).toHaveCount(0);
  });

  test("an administrator of the dinas without a second factor is told so", async ({
    page
  }) => {
    await open(page, "?factor=missing");
    await expect(page.locator("#ssk-budget-second-factor")).toBeVisible();
    await expect(page.locator("#ssk-budget-no-grant")).toHaveCount(0);
    await expect(page.locator("#ssk-budget-add")).toHaveCount(0);
  });

  test("an administrator of another institution is not told to enrol", async ({
    page
  }) => {
    await answerList(page, [], false);
    await page.goto(`${harness.origin}/budget-codes?factor=missing`);
    await expect(page.locator("#ssk-budget-filled-by")).toBeVisible();
    await expect(page.locator("#ssk-budget-second-factor")).toBeHidden();
  });

  test("an empty list invites who fills it to add the first entry", async ({
    page
  }) => {
    await answerList(page, [], true);
    await page.goto(`${harness.origin}/budget-codes`);
    await expect(page.locator("#ssk-budget-funding")).toContainText(
      "Belum ada sumber dana. Tambahkan yang pertama."
    );
    await expect(page.locator("#ssk-budget-account")).toContainText(
      "Belum ada kode rekening. Tambahkan yang pertama."
    );
  });

  test("an empty list is only stated to who does not fill it", async ({
    page
  }) => {
    await answerList(page, [], false);
    await page.goto(`${harness.origin}/budget-codes`);
    await expect(page.locator("#ssk-budget-funding")).toContainText(
      "Belum ada sumber dana."
    );
    await expect(page.locator("#ssk-budget-account")).toContainText(
      "Belum ada kode rekening."
    );
    await expect(page.locator("#ssk-budget-lists")).not.toContainText(
      "Tambahkan yang pertama"
    );
  });

  test("a list that cannot be read says so and can be read again", async ({
    page
  }) => {
    await page.request.post(`${harness.origin}/__harness/force`, {
      data: {
        method: "GET",
        path: PATH,
        response: { status: 500, body: "<h1>500</h1>", html: true }
      }
    });
    await page.goto(`${harness.origin}/budget-codes`);
    await expect(page.getByRole("alert")).toHaveText(
      "Data tidak dapat dimuat."
    );
    await expect(page.locator("#ssk-budget-add")).toHaveCount(0);
    await page.locator("[data-ssk-budget-retry]").click();
    await expect(funding(page)).toBeVisible();
  });
});

test.describe("UI-25: adding and changing an entry", () => {
  test("TST-079-1: an entry is added from the dialog and the list is read again", async ({
    page
  }) => {
    await open(page);
    await page.locator("#ssk-budget-add").click();
    await expect(addDialog(page)).toBeVisible();
    await expect(
      addDialog(page).getByRole("radio", { name: "Sumber dana" })
    ).toBeChecked();
    await page.locator("#ssk-budget-code").fill("CONTOH-C");
    await page.locator("#ssk-budget-name").fill("Sumber dana contoh C");
    await page.locator("#ssk-budget-add-submit").click();

    await expect(addDialog(page)).toBeHidden();
    await expect(page.locator("#ssk-budget-flash")).toHaveText(
      "Butir CONTOH-C tersimpan."
    );
    await expect(page.locator("#ssk-budget-add")).toBeFocused();
    await expect.poll(async () => (await requests(page, "GET")).length).toBe(2);

    const [post] = await requests(page, "POST");

    expect(post!.body).toEqual({
      kind: "funding_source",
      code: "CONTOH-C",
      name: "Sumber dana contoh C"
    });
    expect(post!.idempotencyKey).toBeTruthy();
  });

  test("an account code is sent as one, and is at most 40 characters", async ({
    page
  }) => {
    await open(page);
    await fillAdd(page, "9".repeat(41), "Perjalanan dinas (contoh)");
    await addDialog(page).getByRole("radio", { name: "Kode rekening" }).check();
    await page.locator("#ssk-budget-add-submit").click();
    await expect(page.locator("#ssk-budget-code-error")).toHaveText(
      "Kode rekening paling panjang 40 karakter."
    );
    expect(await requests(page, "POST")).toHaveLength(0);

    await page.locator("#ssk-budget-code").fill("9.9.99.03");
    await page.locator("#ssk-budget-add-submit").click();
    await expect(addDialog(page)).toBeHidden();
    const [post] = await requests(page, "POST");

    expect(post!.body).toMatchObject({
      kind: "account_code",
      code: "9.9.99.03"
    });
  });

  test("empty fields are marked and nothing is sent", async ({ page }) => {
    await open(page);
    await page.locator("#ssk-budget-add").click();
    await page.locator("#ssk-budget-add-submit").click();
    await expect(page.locator("#ssk-budget-add-summary")).toBeFocused();
    await expect(page.locator("#ssk-budget-code-error")).toHaveText(
      "Isi kodenya."
    );
    await expect(page.locator("#ssk-budget-name-error")).toHaveText(
      "Isi keterangannya."
    );
    await expect(page.locator("#ssk-budget-code")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(await requests(page, "POST")).toHaveLength(0);
  });

  test("TST-079-7: a code already on the list is refused at the code field", async ({
    page
  }) => {
    await open(page);
    await fillAdd(page, "contoh-a", "Sumber dana contoh A");
    await force(page, "POST", "DUPLICATE_CODE");
    await page.locator("#ssk-budget-add-submit").click();
    await expect(page.locator("#ssk-budget-code-error")).toHaveText(
      "Kode ini sudah ada di daftar."
    );
    await expect(addDialog(page)).toBeVisible();
    await expect(page.locator("#ssk-budget-code")).toHaveValue("contoh-a");
  });

  for (const [code, words] of [
    ["STATE_CONFLICT", "Daftar jenis ini sudah memuat 500 butir."],
    ["ACCESS_DENIED", "Hanya admin lembaga dinas yang mengisi daftar ini."],
    ["MFA_ENROLMENT_REQUIRED", "autentikasi dua faktor"],
    ["RATE_LIMITED", "Terlalu banyak permintaan."],
    ["IDEMPOTENCY_CONFLICT", "Muat ulang lalu coba lagi."]
  ] as const) {
    test(`a refused new entry (${code}) is worded in the summary of the dialog`, async ({
      page
    }) => {
      await open(page);
      await fillAdd(page, "CONTOH-C", "Sumber dana contoh C");
      await force(page, "POST", code);
      await page.locator("#ssk-budget-add-submit").click();
      await expect(page.locator("#ssk-budget-add-summary")).toContainText(
        words
      );
      await expect(addDialog(page)).toBeVisible();
    });
  }

  test("TST-079-4: an entry is changed or switched off; its code cannot be", async ({
    page
  }) => {
    await open(page);
    await editButton(page, FIRST).click();
    await expect(editDialog(page)).toBeVisible();
    await expect(page.locator("#ssk-budget-edit-code")).toHaveText("CONTOH-A");
    await expect(editDialog(page).locator("input")).toHaveCount(1);
    await expect(page.locator("#ssk-budgetedit-name")).toHaveValue(
      "Sumber dana contoh A"
    );
    await expect(page.locator("#ssk-budgetedit-name")).toBeFocused();
    await expect(page.locator("#ssk-budgetedit-status")).toHaveValue("active");
    await page.locator("#ssk-budgetedit-status").selectOption("inactive");
    await page.locator("#ssk-budget-edit-submit").click();

    await expect(editDialog(page)).toBeHidden();
    await expect(page.locator("#ssk-budget-flash")).toHaveText(
      "Butir CONTOH-A tersimpan."
    );
    await expect(editButton(page, FIRST)).toBeFocused();

    const [patch] = await requests(page, "PATCH");

    expect(patch!.path).toBe(`${PATH}/${FIRST}`);
    expect(patch!.body).toEqual({
      name: "Sumber dana contoh A",
      status: "inactive",
      rowVersion: 1
    });
  });

  test("a change of an entry that another administrator changed meanwhile shows the entry as it is now, and can be sent again", async ({
    page
  }) => {
    await open(page);
    await editButton(page, FIRST).click();
    await page.locator("#ssk-budgetedit-name").fill("Keterangan saya");
    await force(page, "PATCH", "STALE_VERSION", `${PATH}/${FIRST}`);
    await answerList(
      page,
      [
        {
          id: FIRST,
          kind: "funding_source",
          code: "CONTOH-A",
          name: "Keterangan admin lain",
          status: "inactive",
          rowVersion: 4
        }
      ],
      true
    );
    await page.locator("#ssk-budget-edit-submit").click();
    await expect(page.locator("#ssk-budget-edit-summary")).toContainText(
      "Butir ini berubah sejak Anda membukanya. Isinya sudah dimuat ulang; periksa lalu coba lagi."
    );
    await expect(page.locator("#ssk-budget-edit-summary")).toBeFocused();
    await expect(page.locator("#ssk-budgetedit-name")).toHaveValue(
      "Keterangan admin lain"
    );
    await expect(page.locator("#ssk-budgetedit-status")).toHaveValue(
      "inactive"
    );

    await page.locator("#ssk-budgetedit-name").fill("Keterangan saya");
    await page.locator("#ssk-budget-edit-submit").click();
    await expect(editDialog(page)).toBeHidden();
    expect((await requests(page, "PATCH")).at(-1)!.body).toEqual({
      name: "Keterangan saya",
      status: "inactive",
      rowVersion: 4
    });
  });

  test("TST-079-8: switching on an entry whose code is active in another letter case is refused at the status field", async ({
    page
  }) => {
    await open(page);
    await editButton(page, ID(703)).click();
    await page.locator("#ssk-budgetedit-status").selectOption("active");
    await force(page, "PATCH", "DUPLICATE_CODE", `${PATH}/${ID(703)}`);
    await page.locator("#ssk-budget-edit-submit").click();
    await expect(page.locator("#ssk-budgetedit-status-error")).toHaveText(
      "Kode yang sama sedang aktif dengan huruf besar kecil yang berbeda. Nonaktifkan butir itu lebih dulu."
    );
    await expect(page.locator("#ssk-budgetedit-status")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(editDialog(page)).toBeVisible();
  });

  test("an emptied explanation is marked and nothing is sent", async ({
    page
  }) => {
    await open(page);
    await editButton(page, FIRST).click();
    await page.locator("#ssk-budgetedit-name").fill("  ");
    await page.locator("#ssk-budget-edit-submit").click();
    await expect(page.locator("#ssk-budgetedit-name-error")).toHaveText(
      "Isi keterangannya."
    );
    expect(await requests(page, "PATCH")).toHaveLength(0);
  });

  test("Escape and Batal close a dialog and give the focus back", async ({
    page
  }) => {
    await open(page);
    await page.locator("#ssk-budget-add").focus();
    await page.keyboard.press("Enter");
    await expect(addDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(addDialog(page)).toBeHidden();
    await expect(page.locator("#ssk-budget-add")).toBeFocused();

    await editButton(page, FIRST).focus();
    await page.keyboard.press("Enter");
    await editDialog(page).getByRole("button", { name: "Batal" }).click();
    await expect(editDialog(page)).toBeHidden();
    await expect(editButton(page, FIRST)).toBeFocused();
  });

  test("a double submit sends one request", async ({ page }) => {
    await open(page);
    await fillAdd(page, "CONTOH-C", "Sumber dana contoh C");
    await page.locator("#ssk-budget-add-submit").dblclick();
    await expect(addDialog(page)).toBeHidden();
    expect(await requests(page, "POST")).toHaveLength(1);
  });
});

for (const width of [1280, 360]) {
  test(`NFR-05: axe and no sideways scroll at ${width} px, list and dialogs`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);

    const check = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();

      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        )
      ).toBeLessThanOrEqual(0);
    };

    await check();
    await page.locator("#ssk-budget-add").click();
    await page.locator("#ssk-budget-add-submit").click();
    await check();
    await page.keyboard.press("Escape");
    await editButton(page, FIRST).click();
    await check();
  });
}
