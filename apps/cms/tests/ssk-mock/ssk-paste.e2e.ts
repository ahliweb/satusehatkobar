/**
 * Rule 17 of docs/ssk/ux.md (issue #276, REQ-081) in a real browser, against the mock
 * generated from the contract (`harness.ts`): a pasted text is cleaned of what nobody can
 * see in front of the writer, who is told how many characters that were.
 *
 * The tests press the keys a person presses, on the clipboard of the browser. Which
 * characters are cleaned is proved in `tests/ssk-text-input.test.ts`, what the server does
 * with a text that comes in another way in `tests/integration/`.
 *
 *   TST-081-9   a pasted text is cleaned in front of the writer, with the number below the
 *               field.
 *   TST-081-10  an ordinary paste goes in without a notice.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";

const BUDGET_CODES = "/api/v1/ssk/budget-codes";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ context, request }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: harness.origin
  });
  await request.get(`${harness.origin}/__harness/reset`);
});

const said = (count: number) =>
  `${count} karakter tak terlihat di teks tempelan sudah dibersihkan.`;
/** What is said about a paste stands in the group of its field. */
const notice = (field: Locator) =>
  field.locator("xpath=..").getByRole("status");

/** Pastes into the field that has the keyboard. */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((given) => navigator.clipboard.writeText(given), text);
  await page.keyboard.press("ControlOrMeta+v");
}

async function openAdd(page: Page) {
  await page.goto(`${harness.origin}/budget-codes`);
  await page.locator("#ssk-budget-add").click();

  return {
    code: page.locator("#ssk-budget-code"),
    name: page.locator("#ssk-budget-name"),
    send: page.locator("#ssk-budget-add-submit")
  };
}

test("TST-081-9: a paste is cleaned where the writer stands, and the number is named below the field", async ({
  page
}) => {
  const { code, name, send } = await openAdd(page);

  await code.fill("CONTOH-C");
  await name.fill("Dana contoh");
  await name.evaluate((node: HTMLInputElement) => node.setSelectionRange(5, 5));
  await paste(page, "\u200bumum\u202e \ufeff");

  await expect(name).toHaveValue("Dana umum contoh");
  await expect(notice(name)).toHaveText(said(3));

  const [field, words] = await Promise.all([
    name.boundingBox(),
    notice(name).boundingBox()
  ]);

  expect(words!.y).toBeGreaterThanOrEqual(field!.y + field!.height);
  expect(
    (await new AxeBuilder({ page }).include("dialog[open]").analyze())
      .violations
  ).toEqual([]);

  // The writer goes on behind the words that went in, and has read the notice by then.
  await page.keyboard.type("dan ");
  await expect(name).toHaveValue("Dana umum dan contoh");
  await expect(notice(name)).toHaveCount(0);

  await send.click();
  await expect
    .poll(async () => {
      const log = (await (
        await page.request.get(`${harness.origin}/__harness/log`)
      ).json()) as HarnessRequest[];

      return log.find(
        (entry) => entry.method === "POST" && entry.path === BUDGET_CODES
      )?.body;
    })
    .toMatchObject({ name: "Dana umum dan contoh" });
});

test("undo takes a cleaned paste back", async ({ page }) => {
  const { name } = await openAdd(page);

  await name.fill("Dana contoh");
  await name.press("End");
  await paste(page, " \u200bumum");
  await expect(name).toHaveValue("Dana contoh umum");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(name).toHaveValue("Dana contoh");
});

test("a text of several lines keeps its line breaks and tabs", async ({
  page
}) => {
  await page.goto(`${harness.origin}/agendas`);
  const description = page.locator("#ssk-agenda-description");

  await description.focus();
  await paste(page, "1.\tPersiapan\u2028\u200b2.\tPelaksanaan\r\n3.\tLaporan");
  await expect(description).toHaveValue(
    "1.\tPersiapan\n2.\tPelaksanaan\n3.\tLaporan"
  );
  await expect(notice(description)).toHaveText(said(2));
});

test("a row of a spreadsheet goes into a field of one line with spaces between its cells", async ({
  page
}) => {
  const { name } = await openAdd(page);

  await name.focus();
  await paste(page, "Dana\tcontoh\u2028umum\n");
  await expect(name).toHaveValue("Dana contoh umum");
  await expect(notice(name)).toHaveText(said(2));
});

test("TST-081-10: an ordinary paste goes in as the browser does it, without a notice", async ({
  page
}) => {
  await page.goto(`${harness.origin}/agendas`);
  const title = page.locator("#ssk-agenda-title");

  await title.focus();
  await paste(page, "Rapat\r\nkoordinasi \u{1f469}\u200d\u{1f467}\n");
  await expect(title).toHaveValue("Rapat koordinasi \u{1f469}\u200d\u{1f467}");
  await expect(notice(title)).toHaveCount(0);
});

test("a paste of nothing but hidden characters leaves the text and its selection alone", async ({
  page
}) => {
  const { name } = await openAdd(page);

  await name.fill("Dana contoh");
  await name.evaluate((node: HTMLInputElement) =>
    node.setSelectionRange(5, 11)
  );
  await paste(page, "\u200b\u200b");
  await expect(notice(name)).toHaveText(said(2));
  await paste(page, "\u200b");
  await expect(notice(name)).toHaveText(said(1));
  await expect(name).toHaveValue("Dana contoh");
  await page.keyboard.type("umum");
  await expect(name).toHaveValue("Dana umum");
});

test("a cleaned paste keeps to the length the field allows", async ({
  page
}) => {
  const { code } = await openAdd(page);

  await code.focus();
  await paste(page, `\u200b${"A".repeat(90)}`);
  await expect(code).toHaveValue("A".repeat(80));
  await expect(notice(code)).toHaveText(said(1));
});

test("the notice goes with the next paste and when the form is sent", async ({
  page
}) => {
  const { code, name, send } = await openAdd(page);

  await name.focus();
  await paste(page, "Dana\u200b");
  await expect(notice(name)).toHaveText(said(1));
  await paste(page, " contoh");
  await expect(name).toHaveValue("Dana contoh");
  await expect(notice(name)).toHaveCount(0);

  await paste(page, "\u200b lain");
  await expect(notice(name)).toHaveText(said(1));
  await send.click();
  await expect(code).toHaveAttribute("aria-invalid", "true");
  await expect(notice(name)).toHaveCount(0);
});

test("TST-081-1: when the server refuses a text, the field says at which place", async ({
  page
}) => {
  const { code, name, send } = await openAdd(page);
  const message =
    "Ada karakter yang tidak terlihat pada posisi ke-5. Ketik ulang bagian itu.";

  await code.fill("CONTOH-C");
  // Not a paste: another program put it in.
  await name.fill("Dana\u200b contoh");
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method: "POST",
      path: BUDGET_CODES,
      response: {
        status: 400,
        body: {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Request is invalid.",
            details: {
              fields: [
                {
                  field: "name",
                  code: "HIDDEN_CHARACTER",
                  position: 4,
                  message
                }
              ]
            }
          },
          meta: { correlationId: "corr-mock" }
        }
      }
    }
  });
  await send.click();
  await expect(page.locator("#ssk-budget-name-error")).toHaveText(message);
  await expect(name).toHaveAttribute("aria-invalid", "true");
});

for (const path of [
  "/",
  "/staff-positions",
  "/templates",
  "/agendas",
  "/duty-orders",
  "/duty-order-new",
  "/documents"
]) {
  test(`every text field that ${path} opens with cleans a paste and says so`, async ({
    page
  }) => {
    await page.goto(`${harness.origin}${path}`);
    const fields = page.locator(
      "main :is(input[type=text], input[type=search], textarea):visible"
    );

    await expect(fields.first()).toBeVisible();

    for (const field of await fields.all()) {
      await field.focus();
      // The year of the ledger is filled in already, to its full length.
      await page.keyboard.press("ControlOrMeta+a");
      await paste(page, "2027\u200b");
      await expect(notice(field)).toHaveText(said(1));
      await expect(field).toHaveValue("2027");
    }
  });
}
