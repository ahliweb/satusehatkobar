/**
 * The title of a table on a narrow screen (issue #253, REQ-037). Below 768 px a
 * list becomes a stack of cards (rule 7 of `docs/ssk/ux.md`), and its title must use
 * the width that is there instead of folding at every word.
 *
 * Every screen with a list is opened against the contract mock (`harness.ts`).
 */
import { expect, test, type Page } from "@playwright/test";

import { startHarness } from "./harness";

const SCREENS = [
  "/",
  "/staff-positions",
  "/budget-codes",
  "/policies",
  "/templates",
  "/agendas",
  "/duty-orders",
  "/approvals",
  "/documents"
] as const;

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());

async function open(page: Page, path: string, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.clock.setFixedTime(new Date("2027-03-01T03:00:00Z"));
  await page.goto(`${harness.origin}${path}`);
  await expect(page.locator("table caption").first()).toBeVisible();
}

/** The number of text lines of every table title on the page. */
const linesOf = (page: Page) =>
  page.locator("table caption").evaluateAll((captions) =>
    captions.map((caption) => {
      const style = getComputedStyle(caption);
      const text =
        caption.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom);

      return Math.round(text / parseFloat(style.lineHeight));
    })
  );

for (const path of SCREENS) {
  test(`REQ-037: the table titles of ${path} take at most two lines at 360 px`, async ({
    page
  }) => {
    await open(page, path, 360);

    for (const lines of await linesOf(page)) {
      expect(lines).toBeLessThanOrEqual(2);
    }

    const sideways = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );

    expect(sideways).toBeLessThanOrEqual(0);
  });
}

test("REQ-037: on a wide screen a title is as wide as its table", async ({
  page
}) => {
  await open(page, "/", 1280);

  const widths = await page.locator("table caption").evaluateAll((captions) =>
    captions.map((caption) => ({
      title: Math.round(caption.getBoundingClientRect().width),
      table: Math.round(caption.closest("table")!.getBoundingClientRect().width)
    }))
  );

  expect(widths.length).toBeGreaterThan(0);

  for (const { title, table } of widths) {
    expect(title).toBe(table);
  }
});
