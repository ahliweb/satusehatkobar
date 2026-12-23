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

/** A real press at the place of a control, whether or not it answers. */
export async function pressAt(page: Page, node: Locator): Promise<void> {
  await node.scrollIntoViewIfNeeded();
  const box = (await node.boundingBox())!;

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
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
        // Rounded, because a page scrolls by whole pixels only.
        const above = Math.round(bar - top);
        const below = Math.round(bottom - innerHeight);

        if (above > 0) return `${above} px too high`;

        return below > 0 ? `${below} px too low` : "in view";
      })
    )
    .toBe("in view");
}
