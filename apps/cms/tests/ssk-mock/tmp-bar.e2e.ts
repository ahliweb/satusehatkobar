import { test } from "@playwright/test";
import { startHarness } from "./harness";
let harness: Awaited<ReturnType<typeof startHarness>>;
test.beforeAll(async () => { harness = await startHarness(); });
test.afterAll(() => harness.stop());
for (const [w, h] of [[1280, 720], [360, 740]] as const) {
  test(`error links under the bar ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    const report = async (name: string, summary: string) => {
      const links = page.locator(`${summary} a`);
      const n = await links.count();
      for (let i = 0; i < n; i += 1) {
        const link = links.nth(i);
        const id = (await link.getAttribute("href"))!.slice(1);
        await link.click();
        const seen = await page.evaluate((target) => {
          const node = document.getElementById(target)!;
          const box = node.getBoundingClientRect();
          const label = document.querySelector(`label[for='${target}']`)?.getBoundingClientRect();
          const bar = document.querySelector(".admin-topbar")!.getBoundingClientRect();
          return { top: Math.round(box.top), bottom: Math.round(box.bottom), label: label ? Math.round(label.top) : null, bar: bar.bottom, focus: document.activeElement?.id, scroll: Math.round(scrollY), max: document.documentElement.scrollHeight - innerHeight };
        }, id);
        console.log(`PROBE ${w} ${name} ${id} ${JSON.stringify(seen)}`);
      }
    };
    await page.goto(`${harness.origin}/`);
    await page.locator("#ssk-holder-submit").click();
    await report("officials", "#ssk-holder-summary");
    await page.goto(`${harness.origin}/agendas?today=2027-03-01`);
    await page.locator("#ssk-agenda-submit").click();
    await report("agenda", "#ssk-agenda-summary");
    await page.goto(`${harness.origin}/templates?today=2027-03-01`);
    await page.locator("#ssk-template-submit").click();
    await report("template", "#ssk-template-summary");
  });
}
