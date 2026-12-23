/**
 * What the suites of this folder share: an answer that is held back until the test
 * lets it go, and the question whether a reader sees a node without scrolling.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** Holds the writes to `path` back, or the reads; the returned function lets them go. */
export async function hold(
  page: Page,
  path: string,
  kind: "writes" | "reads" = "writes"
): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(`**${path}`, async (route) => {
    const read = route.request().method() === "GET";

    if (read === (kind === "reads")) await released;
    await route.continue();
  });

  return release;
}

/**
 * Rule 14 of docs/ssk/ux.md: the node lies between the sticky top bar of the admin and
 * the lower edge of the window.
 */
export async function expectInView(node: Locator): Promise<void> {
  await expect(node).toBeVisible();
  await expect
    .poll(() =>
      node.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();
        const bar = document
          .querySelector(".admin-topbar")!
          .getBoundingClientRect().bottom;

        if (top < bar) return `${Math.round(bar - top)} px too high`;
        if (bottom > innerHeight) {
          return `${Math.round(bottom - innerHeight)} px too low`;
        }

        return "in view";
      })
    )
    .toBe("in view");
}
