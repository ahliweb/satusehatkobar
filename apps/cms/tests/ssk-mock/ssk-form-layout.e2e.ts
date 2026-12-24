/**
 * The shape of the forms, buttons and dialogs of every Satu Sehat Kobar screen
 * (issue #265; rules 1, 6, 11 and 12 of `docs/ssk/ux.md`, NFR-05 and REQ-037).
 *
 * Every screen is opened in its main states against the contract mock, under the
 * content policy the platform sends (`harness.ts`), and measured in the browser at
 * 1280 px and at 360 px. A rule that is broken is reported with the words it was
 * broken on.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness } from "./harness";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());

const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TODAY = "?today=2027-03-01";
const ORDER = `/duty-order?id=${ID(201)}`;
const AGENDA = `/agenda?id=${ID(201)}`;
const LETTERS = `/document-order?id=${ID(201)}`;

type State = {
  name: string;
  path: string;
  /** Answers the record of the screen as a draft of the reader, which opens its forms. */
  draft?: string;
  act?: (page: Page) => Promise<unknown>;
  /** The main action of the screen (section 2 of `docs/ssk/ux.md`). */
  main?: string;
};

const step = (name: string) => (page: Page) =>
  page.locator(`[data-ssk-goto="${name}"]`).first().click();
const ORDER_API = "**/api/v1/ssk/duty-orders/*";
const AGENDA_API = "**/api/v1/ssk/agendas/*";

const STATES: State[] = [
  {
    name: "home",
    path: "/home",
    main: "#ssk-home-task-list > li:first-child a"
  },
  { name: "units", path: "/", main: "#ssk-holder-submit" },
  {
    name: "units, a unit being edited",
    path: "/",
    act: (page) => page.locator("[data-ssk-edit-unit]").first().click()
  },
  {
    name: "units, a work area",
    path: "/",
    act: (page) => page.locator("[data-ssk-areas]").first().click()
  },
  {
    name: "units, the end of a term",
    path: "/",
    act: (page) => page.locator("[data-ssk-revoke]").first().click()
  },
  {
    name: "units, refused forms",
    path: "/",
    act: async (page) => {
      await page.locator("#ssk-unit-submit").click();
      await page.locator("#ssk-holder-submit").click();
    }
  },
  { name: "staff positions", path: "/staff-positions" },
  {
    name: "staff positions, the form",
    path: "/staff-positions",
    act: (page) => page.locator("[data-ssk-position-edit]").first().click(),
    main: "#ssk-position-save"
  },
  { name: "budget codes", path: "/budget-codes", main: "#ssk-budget-add" },
  {
    name: "budget codes, a new entry",
    path: "/budget-codes",
    act: (page) => page.locator("#ssk-budget-add").click(),
    main: "#ssk-budget-add-submit"
  },
  {
    name: "budget codes, a new entry refused",
    path: "/budget-codes",
    act: async (page) => {
      await page.locator("#ssk-budget-add").click();
      await page.locator("#ssk-budget-add-submit").click();
    },
    main: "#ssk-budget-add-submit"
  },
  {
    name: "budget codes, a change",
    path: "/budget-codes",
    act: (page) => page.locator("[data-ssk-budget-edit]").first().click(),
    main: "#ssk-budget-edit-submit"
  },
  {
    name: "approval flow",
    path: `/policies${TODAY}`,
    main: "#ssk-policy-submit"
  },
  {
    name: "approval flow, a new version",
    path: `/policies${TODAY}`,
    act: (page) => page.locator("[data-ssk-draft-from-policy]").first().click()
  },
  {
    name: "letter templates, a new version",
    path: `/templates${TODAY}`,
    act: (page) =>
      page.locator("[data-ssk-draft-from-template]").first().click(),
    main: "#ssk-template-submit"
  },
  { name: "agendas", path: `/agendas${TODAY}`, main: "#ssk-agenda-submit" },
  { name: "agenda", path: AGENDA, main: "#ssk-agenda-create-duty-order" },
  {
    name: "agenda, being edited",
    path: AGENDA,
    draft: AGENDA_API,
    act: (page) => page.locator("#ssk-agenda-edit").click()
  },
  {
    name: "agenda, a reason",
    path: AGENDA,
    draft: AGENDA_API,
    act: (page) => page.locator("#ssk-agenda-cancel").click(),
    main: "#ssk-reason-submit"
  },
  { name: "duty orders", path: "/duty-orders", main: "#ssk-duty-create" },
  {
    name: "a new duty order",
    path: "/duty-order-new",
    main: "#ssk-dutynew-submit"
  },
  {
    name: "wizard, basics",
    path: ORDER,
    draft: ORDER_API,
    main: "#ssk-duty-save"
  },
  {
    name: "wizard, members",
    path: ORDER,
    draft: ORDER_API,
    act: async (page) => {
      await step("members")(page);
      await page.locator("#ssk-duty-staff-search").fill("Pegawai");
      await page.locator("#ssk-duty-staff-submit").click();
      await expect(page.locator("#ssk-duty-staff-table")).toBeVisible();
    },
    main: "#ssk-duty-save"
  },
  {
    name: "wizard, destinations",
    path: ORDER,
    draft: ORDER_API,
    act: step("destinations"),
    main: "#ssk-duty-save"
  },
  {
    name: "wizard, costs",
    path: ORDER,
    draft: ORDER_API,
    act: step("costs"),
    main: "#ssk-duty-save"
  },
  {
    name: "wizard, review",
    path: ORDER,
    draft: ORDER_API,
    act: step("review"),
    main: "#ssk-duty-submit"
  },
  {
    name: "wizard, review without an overlap",
    path: ORDER,
    draft: ORDER_API,
    act: async (page) => {
      await page.route("**/api/v1/ssk/duty-conflicts", async (route) => {
        const response = await route.fetch();
        const body = await response.json();

        body.data.conflicts = [];
        await route.fulfill({ response, json: body });
      });
      await step("review")(page);
    },
    main: "#ssk-duty-submit"
  },
  {
    name: "wizard, a reason",
    path: ORDER,
    draft: ORDER_API,
    act: (page) => page.locator("#ssk-duty-cancel-open").click(),
    main: "#ssk-cancel-submit"
  },
  { name: "a submitted duty order", path: ORDER },
  { name: "approvals", path: "/approvals" },
  {
    name: "a decision",
    path: `/approvals?task=${ID(601)}`,
    main: "#ssk-decide-send"
  },
  { name: "letters", path: "/documents" },
  { name: "letters of a duty order", path: LETTERS },
  {
    name: "letters of a duty order, an upload",
    path: LETTERS,
    act: (page) => page.locator("[data-ssk-upload]").first().click(),
    main: "#ssk-doc-upload-send"
  },
  {
    name: "letters of a duty order, a revocation",
    path: LETTERS,
    act: (page) => page.locator("[data-ssk-revoke]").first().click(),
    main: "#ssk-doc-revoke-send"
  },
  {
    name: "print preview",
    path: `/document-print?id=${ID(501)}`,
    main: "#ssk-print-now"
  }
];

async function open(page: Page, state: State, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(new Date("2027-03-01T03:00:00Z"));
  await page.addInitScript(() => {
    const refused: string[] = [];

    Object.assign(window, { refusedByPolicy: refused });
    document.addEventListener("securitypolicyviolation", (event) =>
      refused.push(`${event.effectiveDirective} ${event.blockedURI}`)
    );
  });
  if (state.draft) {
    await page.route(state.draft, async (route) => {
      const response = await route.fetch();
      const body = await response.json();

      if (body.data?.status) {
        Object.assign(body.data, { status: "draft", createdByMe: true });
      }
      await route.fulfill({ response, json: body });
    });
  }
  await page.goto(`${harness.origin}${state.path}`);
  await page.waitForLoadState("networkidle");
  await state.act?.(page);
  // The page was idle before the act, so its requests are awaited by what they draw.
  await expect(page.getByText("Memuat…", { exact: true })).toHaveCount(0);
}

/** What breaks a rule on the page as it is drawn now, one line per finding. */
function findings(mainAction: string | null): string[] {
  const out: string[] = [];
  const shown = (node: Element): boolean => {
    const box = node.getBoundingClientRect();

    return (
      box.width > 0 &&
      box.height > 0 &&
      getComputedStyle(node).visibility !== "hidden"
    );
  };
  const words = (node: Element): string =>
    (node.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  const all = <T extends Element>(selector: string): T[] =>
    Array.from(document.querySelectorAll<T>(selector)).filter(shown);
  const isChoice = (node: Element): node is HTMLInputElement =>
    node instanceof HTMLInputElement &&
    (node.type === "radio" || node.type === "checkbox");
  const probe = document.createElement("i");

  probe.style.setProperty("background-color", "var(--color-primary-strong)");
  document.body.append(probe);
  const solid = getComputedStyle(probe).backgroundColor;

  probe.remove();

  if (mainAction) {
    const main = document.querySelector(mainAction);

    if (!main || getComputedStyle(main).backgroundColor !== solid)
      out.push(`the main action does not look like one: ${mainAction}`);
  }
  for (const label of all<HTMLLabelElement>("label")) {
    const control = label.control;

    if (!control || !shown(control)) continue;
    const range = document.createRange();

    range.selectNodeContents(label);
    const name = range.getBoundingClientRect();
    const box = control.getBoundingClientRect();

    if (isChoice(control)) {
      const middle = (name.top + name.bottom - box.top - box.bottom) / 2;
      const gap = name.left - box.right;

      if (gap < 0 || gap > 16 || Math.abs(middle) > 6)
        out.push(`choice away from its name: ${words(label)}`);
    } else if (
      Math.abs(name.left - box.left) > 2 ||
      box.top - name.bottom < -1 ||
      box.top - name.bottom > 16
    ) {
      out.push(`label not above its field: ${words(label)}`);
    }
  }
  for (const note of all("[id$='-hint'], [id$='-error']")) {
    const control = document.querySelector(`[aria-describedby~="${note.id}"]`);

    if (words(note) === "") out.push(`empty box: ${note.id}`);
    if (!control || !shown(control)) continue;
    const text = note.getBoundingClientRect();
    const box = control.getBoundingClientRect();

    if (
      Math.abs(text.left - box.left) > 2 ||
      text.top < box.bottom - 1 ||
      text.top - box.bottom > 80
    )
      out.push(`note not under its field: ${note.id}`);
  }
  for (const form of all("form, dialog[open]")) {
    const main = Array.from(form.querySelectorAll("button")).filter(
      (button) =>
        shown(button) && getComputedStyle(button).backgroundColor === solid
    );

    if (main.length > 1)
      out.push(`several main buttons: ${main.map(words).join(", ")}`);
    const last = Array.from(form.querySelectorAll("button"))
      .filter(shown)
      .pop();

    if (form instanceof HTMLDialogElement && last && !main.includes(last))
      out.push(`dialog whose last button is not the main one: ${words(last)}`);
  }
  for (const grid of all<HTMLTableElement>("table")) {
    const columns = grid.tHead?.rows[0]?.cells.length ?? 0;

    for (const row of Array.from(grid.tBodies[0]?.rows ?? [])) {
      const cells = Array.from(row.cells).reduce(
        (sum, cell) => sum + cell.colSpan,
        0
      );

      if (columns > 0 && cells !== columns)
        out.push(`${cells} cells under ${columns} headers: ${grid.id}`);
    }
  }
  for (const item of all("ol > li")) {
    if (
      getComputedStyle(item).listStyleType !== "none" &&
      /^\d+\.\s/.test(words(item))
    )
      out.push(`numbered twice: ${words(item)}`);
  }
  const boxes = all(
    ".data-table-scroll, .admin-card, .state-notice, .empty-state, button, a.module-toggle, a.btn-primary, a.btn-secondary"
  );

  for (const [index, upper] of boxes.entries()) {
    for (const lower of boxes.slice(index + 1)) {
      if (
        upper.contains(lower) ||
        lower.contains(upper) ||
        upper.closest("dialog") !== lower.closest("dialog")
      )
        continue;
      const a = upper.getBoundingClientRect();
      const b = lower.getBoundingClientRect();
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const gap = Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom);

      if (across > 0 && gap < 4)
        out.push(`boxes that touch: ${words(upper)} / ${words(lower)}`);
    }
  }
  for (const link of all("a.module-toggle, a.btn-primary, a.btn-secondary")) {
    const range = document.createRange();

    range.selectNodeContents(link);
    const text = range.getBoundingClientRect();
    const box = link.getBoundingClientRect();
    const middle = (text.top + text.bottom - box.top - box.bottom) / 2;

    if (link.getClientRects().length > 1 || Math.abs(middle) > 3)
      out.push(`link not drawn as one button: ${words(link)}`);
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

  while (texts.nextNode()) {
    const code = /\b[a-z]+(?:_[a-z]+)+\b/.exec(texts.currentNode.textContent!);

    if (code && shown(texts.currentNode.parentElement!))
      out.push(`a code in place of a word: ${code[0]}`);
  }
  for (const head of all("thead th")) {
    const cell = head
      .closest("table")!
      .querySelector(
        `tbody tr td:nth-child(${(head as HTMLTableCellElement).cellIndex + 1})`
      );
    const side = (node: Element): string =>
      getComputedStyle(node).textAlign.replace("start", "left");

    // On a narrow screen a table is drawn as cards, without its headings.
    if (
      cell &&
      getComputedStyle(cell).display === "table-cell" &&
      side(head) !== side(cell)
    )
      out.push(`heading that is not above its column: ${words(head)}`);
  }
  for (const item of all("td li"))
    if (!["left", "start"].includes(getComputedStyle(item).textAlign))
      out.push(`list that does not start at the left: ${words(item)}`);
  for (const control of all("button, input, select, textarea")) {
    const { borderTopStyle, borderTopLeftRadius } = getComputedStyle(control);
    const plain =
      isChoice(control) ||
      (control instanceof HTMLInputElement && control.type === "file");

    if (
      !plain &&
      (borderTopStyle === "outset" ||
        borderTopStyle === "inset" ||
        borderTopLeftRadius === "0px")
    )
      out.push(`control without the admin's style: ${control.id}`);
  }
  for (const dialog of all<HTMLDialogElement>("dialog[open]")) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);

    if (dialog.getBoundingClientRect().width > 36 * rem + 1)
      out.push(`dialog wider than 36 rem: ${dialog.id}`);
  }
  const { scrollWidth, clientWidth } = document.documentElement;

  if (scrollWidth > clientWidth)
    out.push(`the page scrolls sideways by ${scrollWidth - clientWidth} px`);
  for (const refused of (window as unknown as { refusedByPolicy: string[] })
    .refusedByPolicy)
    out.push(`refused by the content policy: ${refused}`);

  return [...new Set(out)];
}

for (const state of STATES) {
  test(`NFR-05: ${state.name} keeps the shape of the design`, async ({
    page
  }) => {
    await open(page, state, 1280);
    const wide = await page.evaluate(findings, state.main ?? null);

    await page.setViewportSize({ width: 360, height: 800 });
    const narrow = await page.evaluate(findings, state.main ?? null);

    expect({ wide, narrow }).toEqual({ wide: [], narrow: [] });
  });
}

const stateNamed = (name: string): State =>
  STATES.find((state) => state.name === name)!;

test("NFR-05: the links of an error summary can be read and hit", async ({
  page
}) => {
  await open(page, stateNamed("units, refused forms"), 1280);
  await expect(page.locator("#ssk-unit-summary a")).not.toHaveCount(0);
  await expect(page.locator("#ssk-holder-summary a")).not.toHaveCount(0);

  const { violations } = await new AxeBuilder({ page })
    .include("#ssk-unit-summary")
    .include("#ssk-holder-summary")
    .withRules(["color-contrast", "target-size"])
    .analyze();

  expect(
    violations.flatMap(({ id, nodes }) =>
      nodes.map((node) => `${id}: ${node.html}`)
    )
  ).toEqual([]);
});

test("NFR-05: the wizard shows its five steps in one row on a wide screen", async ({
  page
}) => {
  await open(page, stateNamed("wizard, destinations"), 1280);
  const steps = page.locator("#ssk-duty-steps li");

  await expect(steps).toHaveText([
    "1. Dasar dan jangka waktu",
    "2. Pelaksana",
    "3. Tujuan",
    "4. Biaya",
    "5. Periksa dan ajukan"
  ]);
  const tops = await steps.evaluateAll((items) =>
    items.map((item) => Math.round(item.getBoundingClientRect().top))
  );

  expect(new Set(tops).size).toBe(1);
});

test("NFR-05: each column of the executors holds what its header says", async ({
  page
}) => {
  await open(page, stateNamed("wizard, members"), 1280);
  const grid = page.locator("#ssk-duty-members-table");
  const headers = await grid.locator("thead th").allTextContents();
  const cell = (row: number, header: string) =>
    grid
      .locator("tbody tr")
      .nth(row)
      .locator("td")
      .nth(headers.indexOf(header));

  await expect(cell(0, "Ketua tim")).toHaveText("Ketua tim");
  await expect(cell(0, "Tindakan")).toHaveText("Hapus");
  await expect(cell(1, "Ketua tim")).toHaveText("Jadikan ketua");
  await expect(cell(1, "Tindakan")).toHaveText("Hapus");
});

test("NFR-05: the employee search is read out with its hint", async ({
  page
}) => {
  await open(page, stateNamed("wizard, members"), 1280);
  await expect(
    page.locator("#ssk-duty-staff-search")
  ).toHaveAccessibleDescription(
    /NIP hanya tampil dengan empat karakter terakhir/
  );
});

test("NFR-05: an office held and a unit carry the words of the design", async ({
  page
}) => {
  await open(page, stateNamed("units"), 1280);
  const heads = page.locator("#ssk-holders-table thead th");

  await expect(heads.nth(0)).toHaveText("Jabatan");
  await expect(heads.nth(1)).toHaveText("Unit");
  await expect(page.locator('[for="ssk-holder-roleKey"]')).toHaveText(
    "Jabatan"
  );
  await expect(page.locator('[for="ssk-holder-unitId"]')).toHaveText("Unit");
  await expect(page.locator('[for="ssk-areas-unit"]')).toHaveText("Unit");

  await open(page, stateNamed("approval flow"), 1280);
  await expect(page.locator('[for="ssk-policy-last-roleKey"]')).toHaveText(
    "Jabatan"
  );
  await expect(page.locator('[for="ssk-policy-last-unitSource"]')).toHaveText(
    "Unit"
  );

  await open(page, stateNamed("letters"), 1280);
  await expect(
    page.locator("#ssk-doc-orders-table thead th").nth(2)
  ).toHaveText("Unit penyelenggara");
});
