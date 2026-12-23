/**
 * Rules 6 and 14 of docs/ssk/ux.md (issue S1/35): what the reader is led to is seen
 * without scrolling and does not end up behind the sticky top bar of the admin, on a
 * wide window and on a telephone.
 *
 * - every link of an error summary leads to a field whose label can be read;
 * - on the units page, the message shows in the section the reader works in;
 * - in a long list, a changed row stays where the reader left it, and a refusal that
 *   comes after the form was closed is seen from there.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";

import { startHarness } from "./harness";
import { expectInView, hold } from "./helpers";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

const topOf = (node: Locator): Promise<number> =>
  node.evaluate((element) => element.getBoundingClientRect().top);
const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const WINDOWS = [
  { width: 1280, height: 720 },
  { width: 360, height: 740 }
];

const FORMS = [
  { name: "a unit", path: "/", form: "ssk-unit" },
  { name: "an official", path: "/", form: "ssk-holder" },
  { name: "an agenda", path: "/agendas", form: "ssk-agenda" },
  { name: "a duty order", path: "/duty-order-new", form: "ssk-dutynew" },
  { name: "a letter template", path: "/templates", form: "ssk-template" }
];

async function answerNext(
  page: Page,
  method: string,
  path: string,
  status: number,
  body: Record<string, unknown>
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method,
      path,
      response: {
        status,
        body: { ...body, meta: { correlationId: "corr-mock" } }
      }
    }
  });
}

const POSITIONS = "/api/v1/ssk/staff-positions";
const CODES = "/api/v1/ssk/budget-codes";
const ROWS = 40;
/** A row that is out of sight while the reader is at the top or at the end. */
const ROW = 30;

const LISTS = [
  {
    name: "the positions of employees",
    path: "/staff-positions",
    api: POSITIONS,
    data: {
      items: Array.from({ length: ROWS }, (_, n) => ({
        employmentId: ID(300 + n),
        name: `Pegawai Contoh ${n}`,
        nipMasked: null,
        unitId: ID(101),
        unitName: "Bidang Contoh A",
        jobTitle: "Analis Contoh",
        current: null,
        upcoming: null
      })),
      nextCursor: null
    },
    row: `[data-ssk-position-edit="${ID(300 + ROW)}"]`,
    fill: (page: Page) =>
      page.locator("#ssk-position-travelClass").selectOption("C"),
    send: "#ssk-position-save",
    saves: { method: "POST", path: POSITIONS },
    saved: {
      employmentId: ID(300 + ROW),
      name: `Pegawai Contoh ${ROW}`,
      nipMasked: null,
      unitId: ID(101),
      unitName: "Bidang Contoh A",
      jobTitle: "Analis Contoh",
      current: {
        unitId: ID(101),
        unitName: "Bidang Contoh A",
        rankGrade: null,
        positionTitle: "Analis Contoh",
        travelClass: "C",
        effectiveFrom: "2027-03-01"
      },
      upcoming: null
    },
    flash: "#ssk-position-flash",
    problem: "#ssk-position-problem"
  },
  {
    name: "funding sources",
    path: "/budget-codes",
    api: CODES,
    data: {
      items: Array.from({ length: ROWS }, (_, n) => ({
        id: ID(700 + n),
        kind: "funding_source",
        code: `CONTOH-${n}`,
        name: `Sumber dana contoh ${n}`,
        status: "active",
        rowVersion: 1
      })),
      canManage: true
    },
    row: `[data-ssk-budget-edit="${ID(700 + ROW)}"]`,
    fill: (page: Page) =>
      page.locator("#ssk-budgetedit-name").fill("Keterangan contoh baru"),
    send: "#ssk-budget-edit-submit",
    saves: { method: "PATCH", path: `${CODES}/${ID(700 + ROW)}` },
    saved: {
      id: ID(700 + ROW),
      kind: "funding_source",
      code: `CONTOH-${ROW}`,
      name: "Keterangan contoh baru",
      status: "active",
      rowVersion: 2
    },
    flash: "#ssk-budget-flash",
    problem: "#ssk-budget-problem"
  }
];

for (const viewport of WINDOWS) {
  test.describe(`rule 14 at ${viewport.width} px`, () => {
    test.use({ viewport });

    for (const { name, path, form } of FORMS) {
      test(`every link of the error summary of ${name} leads to a field with its label`, async ({
        page
      }) => {
        await page.goto(harness.origin + path);
        await page.locator(`#${form}-submit`).click();
        const links = page
          .locator(`form:has(#${form}-submit) [role="alert"]`)
          .getByRole("link");

        await expect(links.first()).toBeVisible();
        for (const link of await links.all()) {
          const id = (await link.getAttribute("href"))!.slice(1);

          await link.click();
          await expect(page.locator(`#${id}`)).toBeFocused();
          // A list of groups has a heading instead of a label.
          await expectInView(page.locator(`label[for="${id}"], #${id}-legend`));
        }
      });
    }

    test("the message about a work area shows in its section", async ({
      page
    }) => {
      await page.goto(`${harness.origin}/`);
      await page.locator("[data-ssk-areas]").first().click();
      await page.locator("#ssk-areas-submit").click();

      await expect(page.locator("#ssk-areas-flash")).toHaveText(
        "Wilayah kerja tersimpan."
      );
      await expectInView(page.locator("#ssk-areas-flash"));
      await expectInView(page.locator("#ssk-areas-heading"));
    });

    for (const list of LISTS) {
      const open = async (page: Page) => {
        await page.clock.setFixedTime(new Date("2027-03-01T03:00:00Z"));
        for (const _ of [1, 2]) {
          await answerNext(page, "GET", list.api, 200, {
            success: true,
            data: list.data
          });
        }
        await page.goto(harness.origin + list.path);
        // Near the upper edge, where a page that jumped away and back would not leave it.
        await page
          .locator(list.row)
          .evaluate((row) =>
            scrollBy(0, row.getBoundingClientRect().top - 150)
          );
        await page.locator(list.row).click();
        await list.fill(page);
      };

      test(`a changed row in a long list of ${list.name} stays in view with the focus`, async ({
        page
      }) => {
        await open(page);
        const before = await topOf(page.locator(list.row));

        await answerNext(page, list.saves.method, list.saves.path, 200, {
          success: true,
          data: list.saved
        });
        await page.locator(list.send).click();

        await expect(page.locator(list.flash)).toContainText("tersimpan");
        await expect(page.locator(list.row)).toBeFocused();
        await expectInView(page.locator(list.row));
        // The line that says so may push the list down, but the page does not jump.
        expect(
          Math.abs((await topOf(page.locator(list.row))) - before)
        ).toBeLessThan(100);
      });

      test(`a late refusal in a long list of ${list.name} is seen`, async ({
        page
      }) => {
        await open(page);
        const release = await hold(page, list.saves.path);

        await answerNext(page, list.saves.method, list.saves.path, 429, {
          success: false,
          error: { code: "RATE_LIMITED", message: "Pesan server." }
        });
        await page.locator(list.send).click();
        await page.keyboard.press("Escape");
        release();

        await expect(page.locator(list.problem)).toContainText(
          "tidak tersimpan"
        );
        await expectInView(page.locator(list.problem));
      });
    }
  });
}
