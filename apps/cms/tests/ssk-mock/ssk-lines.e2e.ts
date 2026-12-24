/**
 * Rule 18 of docs/ssk/ux.md (issue #277, REQ-081) in a real browser, against the mock
 * generated from the contract (`harness.ts`): a text of several lines is read with the
 * lines its writer gave it. On paper that is proved in `ssk-letter-print.e2e.ts`.
 *
 *   TST-081-11  a task of several lines is read, on screen and on paper, as it was written.
 *
 * NFR-05: a word that is wider than the screen, such as a link, is broken; the page does
 * not scroll sideways for it.
 */
import { expect, test, type Page } from "@playwright/test";

import { TEXTS_OF_SEVERAL_LINES } from "../../src/modules/ssk/domain/text-input";
import { startHarness } from "./harness";

const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const WRITTEN = "1. Persiapan\n2. Pelaksanaan\n3. Laporan";
const WIDE = `https://contoh.test/${"undangan".repeat(12)}`;
/** The fields of an answer that repeat such a text, the two reasons of a letter too. */
const REPEATED = new Set([
  ...TEXTS_OF_SEVERAL_LINES,
  "revokeReason",
  "voidReason"
]);

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());

/** An answer of the mock in which every such text reads as given. */
function withText(value: unknown, text: string): unknown {
  if (Array.isArray(value)) return value.map((one) => withText(one, text));
  if (typeof value !== "object" || value === null) return value;

  const changed = Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      REPEATED.has(key) ? text : withText(inner, text)
    ])
  );

  // The reason of a letter shows once the letter is revoked.
  return "revokeReason" in changed
    ? { ...changed, status: "revoked" }
    : changed;
}

/** Opens a screen 360 px wide on answers whose texts read as given. */
async function openWith(page: Page, path: string, text: string) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route("**/api/v1/ssk/**", async (route) => {
    const response = await route.fetch();

    await route.fulfill({
      response,
      json: withText(await response.json(), text)
    });
  });
  await page.goto(harness.origin + path);
}

/** By how much the page scrolls sideways, in pixels. */
const sideways = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
  );

const DUTY_ORDER = ["#ssk-duty-task", "#ssk-duty-basis"];

for (const [name, path, places] of [
  ["an agenda", `/agenda?id=${ID(201)}`, ["#ssk-agenda-description"]],
  [
    "a duty order with its timeline",
    `/duty-order?id=${ID(501)}`,
    [...DUTY_ORDER, "#ssk-duty-events-table"]
  ],
  [
    "the review of an approval",
    `/approvals?task=${ID(601)}`,
    [...DUTY_ORDER, "#ssk-duty-events-table"]
  ],
  ["the number book", "/documents", ["#ssk-doc-ledger-table"]],
  [
    "the letters of a duty order",
    `/document-order?id=${ID(501)}`,
    ["[data-ssk-revoke-reason]"]
  ]
] as const) {
  test(`TST-081-11: ${name} is read with the lines its writer gave it, on a narrow screen too`, async ({
    page
  }) => {
    await openWith(page, path, WRITTEN);

    for (const place of places) {
      const text = page.locator(place).getByText("1. Persiapan").first();

      await expect(text).toBeVisible();
      expect(await text.innerText()).toContain(WRITTEN);
    }

    expect(await sideways(page)).toBe(0);
  });

  test(`${name}: a word wider than a narrow screen is broken, and the page stays`, async ({
    page
  }) => {
    await openWith(page, path, WIDE);

    for (const place of places) {
      await expect(page.locator(place).getByText(WIDE).first()).toBeVisible();
    }

    expect(await sideways(page)).toBe(0);
  });
}
