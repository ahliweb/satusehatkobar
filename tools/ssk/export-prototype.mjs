/**
 * Writes the prototype's hand-out material next to it:
 *
 *   design/prototype/screens/*.png  the screens, taken by the prototype check
 *   design/prototype/samples/duty-and-travel-letters.pdf  the printed forms
 *
 *   bun run ssk:prototype:export
 *
 * Every name and number in both comes from the prototype's synthetic data.
 * Needs a browser (CHROME_PATH when Playwright has none installed) and
 * `pdfunite` from poppler-utils.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const prototype = join(root, "design/prototype");
const screens = join(prototype, "screens");
const samples = join(prototype, "samples");

/** Sheets in print order: paper duty letter, electronic duty letter, travel letter. */
const SHEETS = ["ST-6VJKM/ST-6VJKM-st-all", "ST-8CWMU/ST-8CWMU-st-all", "ST-8CWMU/ST-8CWMU-spd-P10"];

rmSync(screens, { recursive: true, force: true });
execFileSync("bun", [join(root, "tools/ssk/check-prototype.mjs"), "--shots", screens], { cwd: root, stdio: "inherit" });

const { chromium } = createRequire(join(root, "apps/storefront/package.json"))("@playwright/test");
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const work = mkdtempSync(join(tmpdir(), "ssk-samples-"));
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(prototype, "index.html")).href);
  await page.selectOption("[data-change=persona]", "P6");
  const parts = [];
  for (const [index, sheet] of SHEETS.entries()) {
    await page.evaluate((hash) => { location.hash = hash; }, `/cetak/${sheet}`);
    await page.locator(".paper").first().waitFor();
    const path = join(work, `${index}.pdf`);
    await page.pdf({ path, preferCSSPageSize: true, printBackground: true });
    parts.push(path);
  }
  mkdirSync(samples, { recursive: true });
  execFileSync("pdfunite", [...parts, join(samples, "duty-and-travel-letters.pdf")]);
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`Wrote ${screens} and ${samples}`);
