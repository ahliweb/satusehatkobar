/**
 * Rule 18 of docs/ssk/ux.md (issue #277, REQ-081) in a real browser, against the mock
 * generated from the contract (`harness.ts`): a text of several lines is read with the
 * lines its writer gave it. On paper that is proved in `ssk-letter-print.e2e.ts`.
 *
 *   TST-081-11  a task of several lines is read, on screen and on paper, as it was written.
 */
import { expect, test } from "@playwright/test";

import { TEXTS_OF_SEVERAL_LINES } from "../../src/modules/ssk/domain/text-input";
import { startHarness } from "./harness";

const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const WRITTEN = "1. Persiapan\n2. Pelaksanaan\n3. Laporan";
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

/** An answer of the mock in which every such text has three lines. */
function inLines(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inLines);
  if (typeof value !== "object" || value === null) return value;

  const changed = Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      REPEATED.has(key) ? WRITTEN : inLines(inner)
    ])
  );

  // The reason of a letter shows once the letter is revoked.
  return "revokeReason" in changed
    ? { ...changed, status: "revoked" }
    : changed;
}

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
    await page.setViewportSize({ width: 360, height: 740 });
    await page.route("**/api/v1/ssk/**", async (route) => {
      const response = await route.fetch();

      await route.fulfill({ response, json: inLines(await response.json()) });
    });
    await page.goto(harness.origin + path);

    for (const place of places) {
      const text = page.locator(place).getByText("1. Persiapan").first();

      await expect(text).toBeVisible();
      expect(await text.innerText()).toContain(WRITTEN);
    }

    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
    ).toBe(0);
  });
}
