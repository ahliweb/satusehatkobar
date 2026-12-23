/**
 * Stage 11.1 evidence of issue S1/05: every scenario of REQ-032 (approval flow,
 * TST-032-1 and TST-032-2) and REQ-029 (letter templates, TST-029-1 to
 * TST-029-3) runs in a real browser against the mock generated from the contract
 * (`tools/ssk/mock.ts`), through the harness pages `/policies` and `/templates`.
 *
 * The mock keeps no state, so what a test can prove is the screen's side of each
 * scenario: it shows the versions with the right standing on a day, offers only
 * "draft a new version" for a published one, sends the request the contract
 * declares, and says what an answer means. A list with several versions, or a
 * refusal such as `SELF_DECISION`, is reached by making the harness answer the
 * next matching request with the body the test gives it. What the server does
 * with each rule is proved in stage 11.2 and 11.3.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal
 * scroll at 360 px, on both screens.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";
import { expectInView } from "./helpers";

let harness: Awaited<ReturnType<typeof startHarness>>;

test.beforeAll(async () => {
  harness = await startHarness();
});
test.afterAll(() => harness.stop());
test.beforeEach(async ({ request }) => {
  await request.get(`${harness.origin}/__harness/reset`);
});

const ID = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

type StepFixture = {
  stepNo: number;
  roleKey: string;
  unitSource: string;
  condition: string;
  isFinal: boolean;
  maxWaitWorkDays: number | null;
};

const STEPS: StepFixture[] = [
  {
    stepNo: 1,
    roleKey: "unit_head",
    unitSource: "own_unit",
    condition: "always",
    isFinal: false,
    maxWaitWorkDays: null
  },
  {
    stepNo: 2,
    roleKey: "finance_verifier",
    unitSource: "institution",
    condition: "has_cost",
    isFinal: false,
    maxWaitWorkDays: 3
  },
  {
    stepNo: 3,
    roleKey: "final_approver",
    unitSource: "institution",
    condition: "always",
    isFinal: true,
    maxWaitWorkDays: null
  }
];

function policy(over: Record<string, unknown>) {
  return {
    id: ID(851),
    orgLevel: "dinas",
    version: 1,
    status: "published",
    effectiveFrom: "2027-01-01",
    draftedByMe: false,
    steps: STEPS,
    ...over
  };
}

function template(over: Record<string, unknown>) {
  return {
    id: ID(871),
    documentType: "st",
    version: 1,
    status: "published",
    legalBasis: "Perbup 7/2025, Lampiran I",
    signerTitle: null,
    effectiveFrom: "2027-01-01",
    draftedByMe: false,
    blocks: [
      { kind: "heading", text: "SURAT TUGAS" },
      { kind: "field", placeholder: "document.number" },
      { kind: "members" },
      { kind: "signature" }
    ],
    ...over
  };
}

/** Answers the next request of this method and path with a body of the test's own. */
async function forceBody(
  page: Page,
  method: string,
  path: string,
  status: number,
  body: unknown
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, response: { status, body } }
  });
}

async function forceList(page: Page, path: string, items: unknown[]) {
  await forceBody(page, "GET", path, 200, {
    success: true,
    data: { items, nextCursor: null },
    meta: { correlationId: "corr-mock" }
  });
}

async function forceCode(
  page: Page,
  method: string,
  path: string,
  code: string
) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method, path, code }
  });
}

async function requests(page: Page): Promise<HarnessRequest[]> {
  return (await page.request.get(`${harness.origin}/__harness/log`)).json();
}

const POLICIES = "/api/v1/ssk/approval-policies";
const TEMPLATES = "/api/v1/ssk/document-templates";
// A day after the first version of each fixture took effect, before the second.
const TODAY = "2027-02-01";

async function openPolicies(page: Page, query = `?today=${TODAY}`) {
  await page.goto(`${harness.origin}/policies${query}`);
  await expect(page.locator("#ssk-policies-table")).toBeVisible();
}

async function openTemplates(page: Page, query = `?today=${TODAY}`) {
  await page.goto(`${harness.origin}/templates${query}`);
  await expect(page.locator("#ssk-templates-table")).toBeVisible();
}

const row = (page: Page, table: string, text: string) =>
  page.locator(`#${table} tbody tr`).filter({ hasText: text });

const API_WRITES = ["POST", "PUT", "PATCH", "DELETE"];

test.describe("REQ-032 Kebijakan alur berversi", () => {
  test("TST-032-1 a version published for a later date leaves the one in force alone", async ({
    page
  }) => {
    const v1 = policy({});
    const draft = policy({
      id: ID(852),
      version: 2,
      status: "draft",
      effectiveFrom: null
    });
    await forceList(page, POLICIES, [v1, draft]);
    await forceList(page, POLICIES, [
      v1,
      { ...draft, status: "published", effectiveFrom: "2027-04-01" }
    ]);
    await openPolicies(page);

    // Before: version 1 is in force and version 2 is a draft.
    await expect(
      page
        .locator("#ssk-policies-table tbody tr")
        .filter({ hasText: /Berlaku(?! nanti)/ })
    ).toHaveCount(1);
    await expect(
      page.locator(`#ssk-policies-table tbody tr`).filter({ hasText: "Draf" })
    ).toHaveCount(1);

    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await expect(page.locator("#ssk-publish-dialog")).toBeVisible();
    // The dialog says what the date does to letters that are already running.
    await expect(page.locator("#ssk-publish-message")).toContainText(
      "tetap memakai versi awalnya"
    );
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Versi diterbitkan.");
    await expectInView(page.locator("#ssk-flash"));
    const log = await requests(page);
    const post = log.find(
      (entry) => entry.method === "POST" && entry.path.endsWith("/publish")
    )!;
    expect(post.path).toBe(`${POLICIES}/${ID(852)}/publish`);
    expect(post.body).toEqual({ effectiveFrom: "2027-04-01" });
    expect(post.idempotencyKey).toBeTruthy();

    // After: the list is read again. Version 2 takes effect later; version 1 is
    // still the one in force, so a letter submitted now keeps the old flow.
    const table = page.locator("#ssk-policies-table tbody");
    await expect(
      table.locator("tr").filter({ hasText: "Berlaku nanti" })
    ).toHaveCount(1);
    await expect(
      table.locator("tr").filter({ hasText: /Berlaku(?! nanti)/ })
    ).toHaveCount(1);
    await expect(page.locator("#ssk-policies-intro")).toContainText(
      "tetap memakai versi saat diajukan"
    );
  });

  test("TST-032-1 a date before today is refused at the field and nothing is sent", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page);
    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-01-15");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-publish-effectiveFrom-error")).toHaveText(
      "Pilih tanggal hari ini atau sesudahnya."
    );
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("TST-032-2 a published version has no edit; drafting from it saves a new draft", async ({
    page
  }) => {
    await forceList(page, POLICIES, [policy({})]);
    await openPolicies(page);

    // The only action on a published version is to draft a new one from it.
    const published = row(page, "ssk-policies-table", "Berlaku");
    await expect(published.getByRole("button")).toHaveCount(1);
    await expect(published.getByRole("button")).toContainText(
      "Susun versi baru dari ini"
    );
    await expect(page.locator("[data-ssk-publish-policy]")).toHaveCount(0);

    await published.getByRole("button").click();
    // The form now holds the steps of version 1: one regular step before the
    // last one for each of the first two, and the final approver last.
    await expect(page.locator("#ssk-policy-step-0-roleKey")).toHaveValue(
      "unit_head"
    );
    await expect(page.locator("#ssk-policy-step-1-condition")).toHaveValue(
      "has_cost"
    );
    await expect(page.locator("#ssk-policy-step-1-wait")).toHaveValue("3");
    await expect(page.locator("#ssk-policy-last-roleKey")).toHaveValue(
      "final_approver"
    );

    await page.locator("#ssk-policy-step-1-wait").fill("4");
    await page.locator("#ssk-policy-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
    await expectInView(page.locator("#ssk-flash"));

    const log = await requests(page);
    const writes = log.filter((entry) => API_WRITES.includes(entry.method));
    // One request, and it creates: nothing is changed or deleted in place.
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: "POST", path: POLICIES });
    expect(writes[0]!.body).toEqual({
      orgLevel: "dinas",
      steps: [
        { ...STEPS[0] },
        { ...STEPS[1], maxWaitWorkDays: 4 },
        { ...STEPS[2] }
      ]
    });
  });

  test("the steps of the form are numbered from 1 and the last one is the final approver", async ({
    page
  }) => {
    await openPolicies(page);
    await page.locator("#ssk-policy-orgLevel").selectOption("puskesmas");
    await page.locator("#ssk-policy-add-step").click();
    await page.locator("#ssk-policy-add-step").click();
    await page.locator("#ssk-policy-step-0-roleKey").selectOption("admin_head");
    await page
      .locator("#ssk-policy-step-1-roleKey")
      .selectOption("finance_verifier");
    await page.locator("#ssk-policy-step-1-condition").selectOption("has_cost");
    await page.locator("#ssk-policy-step-1-wait").fill("5");
    // Remove the first step: the second becomes step 1 and keeps what was typed.
    await page.getByRole("button", { name: "Hapus langkah 1" }).click();
    await expect(page.locator("#ssk-policy-step-0-roleKey")).toHaveValue(
      "finance_verifier"
    );
    await expect(page.locator("#ssk-policy-step-0-wait")).toHaveValue("5");
    await expect(page.locator("#ssk-policy-step-1-roleKey")).toHaveCount(0);
    await page.locator("#ssk-policy-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");

    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === POLICIES
    )!;
    expect(post.body).toEqual({
      orgLevel: "puskesmas",
      steps: [
        {
          stepNo: 1,
          roleKey: "finance_verifier",
          unitSource: "own_unit",
          condition: "has_cost",
          isFinal: false,
          maxWaitWorkDays: 5
        },
        {
          stepNo: 2,
          roleKey: "final_approver",
          unitSource: "institution",
          condition: "always",
          isFinal: true,
          maxWaitWorkDays: null
        }
      ]
    });
  });

  test("a waiting time that is not a whole number of days is refused at the field", async ({
    page
  }) => {
    await openPolicies(page);
    await page.locator("#ssk-policy-add-step").click();
    await page.locator("#ssk-policy-step-0-wait").fill("0");
    await page.locator("#ssk-policy-submit").click();

    await expect(page.locator("#ssk-policy-step-0-wait-error")).toHaveText(
      "Isi bilangan hari bulat, 1 atau lebih."
    );
    await expect(page.locator("#ssk-policy-summary")).toBeVisible();
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("a flow takes at most ten steps and the button says so by being disabled", async ({
    page
  }) => {
    await openPolicies(page);
    for (let i = 0; i < 9; i += 1) {
      await page.locator("#ssk-policy-add-step").click();
    }
    await expect(page.locator("#ssk-policy-add-step")).toBeDisabled();
    await expect(page.locator("#ssk-policy-last")).toContainText("Langkah 10");
  });

  test("a draft the reader wrote cannot be published by the reader, and the screen says why", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({
        id: ID(852),
        version: 2,
        status: "draft",
        effectiveFrom: null,
        draftedByMe: true
      })
    ]);
    await openPolicies(page);

    const publish = page.locator(`[data-ssk-publish-policy="${ID(852)}"]`);
    await expect(publish).toBeDisabled();
    await expect(publish).toHaveAccessibleDescription(
      "Anda yang menyusun versi ini, jadi orang lain yang harus menerbitkannya."
    );
  });

  test("the server's refusal of a self-published draft is shown in words", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page);
    await forceCode(
      page,
      "POST",
      `${POLICIES}/${ID(852)}/publish`,
      "SELF_DECISION"
    );
    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-publish-summary")).toContainText(
      "Anda yang menyusun versi ini, jadi Anda tidak dapat menerbitkannya."
    );
    await expect(page.locator("#ssk-publish-dialog")).toBeVisible();
  });

  test("REQ-077: publishing without a second factor points to My account", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page);
    await forceCode(
      page,
      "POST",
      `${POLICIES}/${ID(852)}/publish`,
      "MFA_ENROLMENT_REQUIRED"
    );
    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-publish-summary")).toContainText(
      "Tindakan ini mewajibkan autentikasi dua faktor. Siapkan di Akun saya, lalu coba lagi."
    );
    await expect(page.locator("#ssk-publish-dialog")).toBeVisible();
  });

  test("publishing asks for the authenticator code and repeats the same request with the same key", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page);
    await forceCode(
      page,
      "POST",
      `${POLICIES}/${ID(852)}/publish`,
      "STEP_UP_REQUIRED"
    );
    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    const dialog = page.locator("#ssk-policy-stepup-dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator("input[name='code']").fill("123456");
    await dialog.locator("[data-stepup-confirm]").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Versi diterbitkan.");
    await expectInView(page.locator("#ssk-flash"));
    const log = await requests(page);
    const posts = log.filter((entry) => entry.path.endsWith("/publish"));
    expect(posts).toHaveLength(2);
    expect(posts[0]!.idempotencyKey).toBe(posts[1]!.idempotencyKey);
    expect(log.some((entry) => entry.path === "/api/v1/auth/mfa/step-up")).toBe(
      true
    );
  });

  test("a final step that is not valid is explained", async ({ page }) => {
    await forceList(page, POLICIES, [
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page);
    await forceCode(
      page,
      "POST",
      `${POLICIES}/${ID(852)}/publish`,
      "FINAL_STEP_INVALID"
    );
    await page.locator(`[data-ssk-publish-policy="${ID(852)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-publish-summary")).toContainText(
      "Langkah terakhir harus pejabat akhir dan selalu berlaku."
    );
  });

  test("a caller without the write keys gets no publish or draft control", async ({
    page
  }) => {
    await forceList(page, POLICIES, [
      policy({}),
      policy({ id: ID(852), version: 2, status: "draft", effectiveFrom: null })
    ]);
    await openPolicies(page, `?today=${TODAY}&without=configure,publish`);

    await expect(page.locator("[data-ssk-publish-policy]")).toHaveCount(0);
    await expect(page.locator("[data-ssk-draft-from-policy]")).toHaveCount(0);
    await expect(page.locator("#ssk-policy-form")).toHaveCount(0);
  });

  test("a list that cannot be read says so and can be tried again", async ({
    page
  }) => {
    await forceBody(page, "GET", POLICIES, 500, {
      success: false,
      error: { code: "INTERNAL_ERROR", message: "x" },
      meta: { correlationId: "corr-mock" }
    });
    await page.goto(`${harness.origin}/policies?today=${TODAY}`);

    await expect(page.locator("#ssk-policies-body [role='alert']")).toHaveText(
      "Data tidak dapat dimuat."
    );
    await page.locator("[data-ssk-retry-policies]").click();
    await expect(page.locator("#ssk-policies-table")).toBeVisible();
  });

  test("a level with no version yet shows the empty state", async ({
    page
  }) => {
    await forceList(page, POLICIES, []);
    await page.goto(`${harness.origin}/policies?today=${TODAY}`);

    await expect(page.locator("#ssk-policies-body")).toContainText(
      "Belum ada versi alur persetujuan."
    );
  });
});

test.describe("REQ-029 Mengelola templat naskah", () => {
  test("TST-029-1 a draft written by someone else is published and later letters use it", async ({
    page
  }) => {
    const v1 = template({});
    const draft = template({
      id: ID(872),
      version: 2,
      status: "draft",
      effectiveFrom: null
    });
    await forceList(page, TEMPLATES, [v1, draft]);
    await forceList(page, TEMPLATES, [
      v1,
      { ...draft, status: "published", effectiveFrom: "2027-04-01" }
    ]);
    await openTemplates(page);

    await page.locator(`[data-ssk-publish-template="${ID(872)}"]`).click();
    await expect(page.locator("#ssk-publish-message")).toContainText(
      "surat baru memakai versi ini"
    );
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Versi diterbitkan.");
    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path.endsWith("/publish")
    )!;
    expect(post.path).toBe(`${TEMPLATES}/${ID(872)}/publish`);
    expect(post.body).toEqual({ effectiveFrom: "2027-04-01" });
    // Version 2 now takes effect on its date; version 1 stays in force until then.
    const table = page.locator("#ssk-templates-table tbody");
    await expect(
      table.locator("tr").filter({ hasText: "Berlaku nanti" })
    ).toHaveCount(1);
  });

  test("TST-029-2 the drafter cannot publish: the button is disabled and says why", async ({
    page
  }) => {
    await forceList(page, TEMPLATES, [
      template({
        id: ID(872),
        version: 2,
        status: "draft",
        effectiveFrom: null,
        draftedByMe: true
      })
    ]);
    await openTemplates(page);

    const publish = page.locator(`[data-ssk-publish-template="${ID(872)}"]`);
    await expect(publish).toBeDisabled();
    await expect(publish).toHaveAccessibleDescription(
      "Anda yang menyusun versi ini, jadi orang lain yang harus menerbitkannya."
    );
  });

  test("TST-029-2 the server's refusal is shown in words when the screen did not know", async ({
    page
  }) => {
    await forceList(page, TEMPLATES, [
      template({
        id: ID(872),
        version: 2,
        status: "draft",
        effectiveFrom: null
      })
    ]);
    await openTemplates(page);
    await forceCode(
      page,
      "POST",
      `${TEMPLATES}/${ID(872)}/publish`,
      "SELF_DECISION"
    );
    await page.locator(`[data-ssk-publish-template="${ID(872)}"]`).click();
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();

    await expect(page.locator("#ssk-publish-summary")).toContainText(
      "Anda yang menyusun versi ini, jadi Anda tidak dapat menerbitkannya."
    );
  });

  test("a published template has no edit; drafting from it saves a new draft", async ({
    page
  }) => {
    await forceList(page, TEMPLATES, [template({})]);
    await openTemplates(page);

    const published = row(page, "ssk-templates-table", "Berlaku");
    await expect(published.getByRole("button")).toHaveCount(1);
    await published.getByRole("button").click();
    await expect(page.locator("#ssk-template-block-0-kind")).toHaveValue(
      "heading"
    );
    await expect(page.locator("#ssk-template-block-0-text")).toHaveValue(
      "SURAT TUGAS"
    );
    await expect(page.locator("#ssk-template-block-1-placeholder")).toHaveValue(
      "document.number"
    );
    await page.locator("#ssk-template-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
    await expectInView(page.locator("#ssk-flash"));
    const writes = (await requests(page)).filter((entry) =>
      API_WRITES.includes(entry.method)
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: "POST", path: TEMPLATES });
    expect(writes[0]!.body).toEqual({
      documentType: "st",
      legalBasis: "Perbup 7/2025, Lampiran I",
      signerTitle: null,
      blocks: template({}).blocks
    });
  });

  test("a block takes only the values of its kind", async ({ page }) => {
    await openTemplates(page);
    await page.locator("#ssk-template-documentType").selectOption("spd");
    await page.locator("#ssk-template-legalBasis").fill("Perbup 2/2024");
    await page
      .locator("#ssk-template-signerTitle")
      .fill("Pejabat Penerbit Contoh");

    // Block 1: a heading with text. Block 2: a value. Block 3: a fixed section.
    await page.locator("#ssk-template-add-block").click();
    await page.locator("#ssk-template-block-0-kind").selectOption("heading");
    await page
      .locator("#ssk-template-block-0-text")
      .fill("SURAT PERJALANAN DINAS");
    await page.locator("#ssk-template-add-block").click();
    await page.locator("#ssk-template-block-1-kind").selectOption("field");
    await expect(page.locator("#ssk-template-block-1-text")).toBeHidden();
    await expect(
      page.locator("#ssk-template-block-1-placeholder")
    ).toBeVisible();
    await page
      .locator("#ssk-template-block-1-placeholder")
      .selectOption("signer.name");
    await page.locator("#ssk-template-add-block").click();
    await page.locator("#ssk-template-block-2-kind").selectOption("text");
    await page.locator("#ssk-template-block-2-text").fill("Paragraf contoh.");
    // Switching it to a section that carries no value drops what was typed.
    await page.locator("#ssk-template-block-2-kind").selectOption("signature");
    await expect(page.locator("#ssk-template-block-2-text")).toBeHidden();
    await page.locator("#ssk-template-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === TEMPLATES
    )!;
    expect(post.body).toEqual({
      documentType: "spd",
      legalBasis: "Perbup 2/2024",
      signerTitle: "Pejabat Penerbit Contoh",
      blocks: [
        { kind: "heading", text: "SURAT PERJALANAN DINAS" },
        { kind: "field", placeholder: "signer.name" },
        { kind: "signature" }
      ]
    });
  });

  for (const [type, kinds] of [
    ["st", ["letterhead", "duty_form", "initials", "signature"]],
    ["spd", ["letterhead", "travel_form", "initials", "signature", "itinerary"]]
  ] as const) {
    test(`TST-029-3 the standard structure of the ${type} fills an empty letter in one step`, async ({
      page
    }) => {
      const standard = page.getByRole("button", { name: "Pakai susunan baku" });

      await openTemplates(page);
      await page.locator("#ssk-template-documentType").selectOption(type);
      await page.locator("#ssk-template-legalBasis").fill("Perbup 7/2025");
      await standard.click();

      for (const [index, kind] of kinds.entries()) {
        await expect(
          page.locator(`#ssk-template-block-${index}-kind`)
        ).toHaveValue(kind);
      }
      await expect(page.locator("#ssk-template-block-0-kind")).toBeFocused();
      // It never replaces what is there: it is offered for an empty letter only.
      await expect(standard).toBeHidden();
      await page.locator("#ssk-template-submit").click();

      await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
      await expect(standard).toBeVisible();
      const post = (await requests(page)).find(
        (entry) => entry.method === "POST" && entry.path === TEMPLATES
      )!;
      expect(post.body).toMatchObject({
        documentType: type,
        blocks: kinds.map((kind) => ({ kind }))
      });
    });
  }

  test("REQ-049 the form of the other letter is refused at its kind and nothing is sent", async ({
    page
  }) => {
    await openTemplates(page);
    await page.locator("#ssk-template-legalBasis").fill("Perbup 7/2025");
    await page.getByRole("button", { name: "Pakai susunan baku" }).click();
    // The letter is changed after its structure was filled in.
    await page.locator("#ssk-template-documentType").selectOption("spd");
    await page.locator("#ssk-template-submit").click();

    await expect(page.locator("#ssk-template-block-1-kind-error")).toHaveText(
      "Blok ini milik jenis naskah yang lain."
    );
    await expect(page.locator("#ssk-template-summary")).toContainText("Blok 2");
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("THR-013 text with angle brackets is refused at the field and nothing is sent", async ({
    page
  }) => {
    await openTemplates(page);
    await page.locator("#ssk-template-legalBasis").fill("Perbup 7/2025");
    await page.locator("#ssk-template-add-block").click();
    await page.locator("#ssk-template-block-0-kind").selectOption("text");
    await page
      .locator("#ssk-template-block-0-text")
      .fill("<script>alert(1)</script>");
    await page.locator("#ssk-template-submit").click();

    await expect(
      page.locator("#ssk-template-block-0-text-error")
    ).toContainText("tanpa tanda kurung sudut");
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("a value block with no value chosen, and a signer title on a duty letter, are refused", async ({
    page
  }) => {
    await openTemplates(page);
    await page.locator("#ssk-template-legalBasis").fill("Perbup 7/2025");
    await page.locator("#ssk-template-signerTitle").fill("Pejabat Contoh");
    await page.locator("#ssk-template-add-block").click();
    await page.locator("#ssk-template-block-0-kind").selectOption("field");
    await page.locator("#ssk-template-submit").click();

    await expect(
      page.locator("#ssk-template-block-0-placeholder-error")
    ).toHaveText("Pilih nilai yang dipasang pada blok ini.");
    await expect(page.locator("#ssk-template-signerTitle-error")).toHaveText(
      "Hanya SPD yang punya sebutan penanda tangan."
    );
    expect(
      (await requests(page)).filter((entry) => entry.method === "POST")
    ).toHaveLength(0);
  });

  test("blocks can be moved and removed, and the order is the order sent", async ({
    page
  }) => {
    await openTemplates(page);
    await page.locator("#ssk-template-legalBasis").fill("Perbup 7/2025");
    for (const kind of ["members", "destinations", "signature"]) {
      await page.locator("#ssk-template-add-block").click();
      const index =
        (await page.locator("#ssk-template-blocks fieldset").count()) - 1;
      await page
        .locator(`#ssk-template-block-${index}-kind`)
        .selectOption(kind);
    }
    await page.getByRole("button", { name: "Naikkan blok 3" }).click();
    await page.getByRole("button", { name: "Hapus blok 1" }).click();
    await page.locator("#ssk-template-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
    const post = (await requests(page)).find(
      (entry) => entry.method === "POST" && entry.path === TEMPLATES
    )!;
    expect((post.body as { blocks: { kind: string }[] }).blocks).toEqual([
      { kind: "signature" },
      { kind: "destinations" }
    ]);
  });

  test("a caller without the write keys gets no publish or draft control", async ({
    page
  }) => {
    await forceList(page, TEMPLATES, [
      template({}),
      template({
        id: ID(872),
        version: 2,
        status: "draft",
        effectiveFrom: null
      })
    ]);
    await openTemplates(page, `?today=${TODAY}&without=configure,publish`);

    await expect(page.locator("[data-ssk-publish-template]")).toHaveCount(0);
    await expect(page.locator("[data-ssk-draft-from-template]")).toHaveCount(0);
    await expect(page.locator("#ssk-template-form")).toHaveCount(0);
  });
});

for (const [name, path, table] of [
  ["approval flow", "/policies", "ssk-policies-table"],
  ["letter templates", "/templates", "ssk-templates-table"]
] as const) {
  test.describe(`${name}: accessibility and narrow screens`, () => {
    test("axe finds no serious or critical violation", async ({ page }) => {
      await page.goto(`${harness.origin}${path}?today=${TODAY}`);
      await expect(page.locator(`#${table}`)).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect(
        results.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        )
      ).toEqual([]);
    });

    test("axe finds none with a form filled with steps or blocks", async ({
      page
    }) => {
      await page.goto(`${harness.origin}${path}?today=${TODAY}`);
      await expect(page.locator(`#${table}`)).toBeVisible();
      await page
        .locator("[data-ssk-draft-from-policy], [data-ssk-draft-from-template]")
        .first()
        .click();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect(
        results.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        )
      ).toEqual([]);
    });

    test("axe finds none in the publish dialog", async ({ page }) => {
      const items =
        path === "/policies"
          ? [
              policy({
                id: ID(852),
                version: 2,
                status: "draft",
                effectiveFrom: null
              })
            ]
          : [
              template({
                id: ID(872),
                version: 2,
                status: "draft",
                effectiveFrom: null
              })
            ];
      await forceList(page, path === "/policies" ? POLICIES : TEMPLATES, items);
      await page.goto(`${harness.origin}${path}?today=${TODAY}`);
      await page
        .locator("[data-ssk-publish-policy], [data-ssk-publish-template]")
        .first()
        .click();
      await expect(page.locator("#ssk-publish-dialog")).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect(
        results.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        )
      ).toEqual([]);
    });

    test("there is no horizontal scroll at 360 px, with the form filled", async ({
      page
    }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`${harness.origin}${path}?today=${TODAY}`);
      await expect(page.locator(`#${table}`)).toBeVisible();
      await page
        .locator("[data-ssk-draft-from-policy], [data-ssk-draft-from-template]")
        .first()
        .click();
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth
      );

      expect(overflow).toBe(false);
    });
  });
}
