/**
 * Stage 11.3 evidence of issue S1/07: the approval flow screen
 * (`/admin/ssk-approval-policies`, UI-11) and the letter template screen
 * (`/admin/ssk-document-templates`, UI-12) against the REAL server and database,
 * for REQ-029 and REQ-032 (TST-029-1, TST-029-2, TST-032-1, TST-032-2).
 *
 * Every scenario drives the page the way an administrator does (the form, the
 * buttons, the publish dialog) and then reads the database to prove what the
 * screen claims: who drafted and who published a version, which version a letter
 * already in review still names, and that a published version cannot be changed.
 * The mock suite (`tests/ssk-mock/`) proves the screen's side of the contract;
 * this proves the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The two
 * administrators of the dinas, the office tree and the units are seeded straight
 * into the database by `support/e2e-ssk-fixture.ts`, and the session is set as a
 * cookie (no login form is driven).
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so
 *   the row level security policies are not exercised: they are proved as the
 *   runtime role by `tests/integration/ssk-approval-template-db.integration.test.ts`.
 *   The immutability and separation of duties below are trigger rules that hold
 *   for every role, which is why they can be tried from here.
 * - A second factor cannot be enrolled from a test, so the session's step-up
 *   proof is stamped fresh in the database, which is what a verified code does.
 *   The refusal of a lapsed proof and the code dialog are proved by the units
 *   spec and the mock suite.
 * - No duty letter can be submitted yet (the duty order screens are a later
 *   slice), so the letter that "stays on version 1" is a duty order and a round
 *   written straight into the database, the same way the integration test does.
 *
 * The scenarios share one world and a version number sequence, so the file runs
 * serially. Every publication date is computed from what the database already
 * holds, because a version cannot take effect before the one it follows and the
 * suite is never reset between runs.
 */
import { test, expect, type Page } from "@playwright/test";

import { seedPublishedPolicy } from "../integration/ssk-version-fixtures";
import {
  seedSskWorld,
  stepUp,
  type SskActor,
  type SskWorld
} from "./support/e2e-ssk-fixture";

const tenantId = process.env.E2E_TENANT_ID;
const databaseUrl = process.env.DATABASE_URL;
const seeded = Boolean(tenantId && databaseUrl);

// This spec authenticates as somebody other than the owner, so it must NOT
// inherit the shared owner session the `write` project supplies.
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let world: SskWorld;

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);
});

test.afterAll(async () => {
  await world?.sql.end();
});

async function signIn(page: Page, actor: SskActor) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:4321";

  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url, httpOnly: true },
    { name: "awcms_tenant_id", value: world.tenantId, url, httpOnly: true }
  ]);
}

async function openPolicies(page: Page, actor: SskActor) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-approval-policies");
  // The table is absent while there is no version yet; the form is always there
  // for an administrator, and renders after the first read has answered.
  await expect(page.locator("#ssk-policy-form")).toBeVisible();
  await expect(page.locator("#ssk-policies-body")).not.toBeEmpty();
}

async function openTemplates(page: Page, actor: SskActor) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-document-templates");
  await expect(page.locator("#ssk-template-form")).toBeVisible();
  await expect(page.locator("#ssk-templates-body")).not.toBeEmpty();
}

// ---- dates -----------------------------------------------------------------

/** Today on the Western Indonesia calendar, the day the server counts from. */
function wibToday(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

/** The first day a new published version may take effect, given the ones already in force. */
async function firstFreeDay(
  table: "awcms_ssk_approval_policies" | "awcms_ssk_document_templates",
  groupColumn: "org_level" | "document_type",
  group: string
): Promise<string> {
  const rows = (await world.sql.unsafe(
    `SELECT max(effective_from)::text AS day FROM ${table}
     WHERE tenant_id = $1 AND ${groupColumn} = $2 AND status = 'published'`,
    [world.tenantId, group]
  )) as { day: string | null }[];
  const latest = rows[0]?.day;

  return latest && latest >= wibToday() ? addDays(latest, 1) : wibToday();
}

// ---- database reads ----------------------------------------------------------

type Version = {
  id: string;
  version: number;
  status: string;
  effective_from: string | null;
  created_by: string;
  published_by: string | null;
};

async function versionOf(
  table: "awcms_ssk_approval_policies" | "awcms_ssk_document_templates",
  id: string
): Promise<Version> {
  const rows = (await world.sql.unsafe(
    `SELECT id, version, status, effective_from::text AS effective_from,
            created_by, published_by
     FROM ${table} WHERE tenant_id = $1 AND id = $2`,
    [world.tenantId, id]
  )) as Version[];

  return rows[0]!;
}

async function stepCount(policyId: string): Promise<number> {
  const rows = (await world.sql`
    SELECT count(*)::int AS n FROM awcms_ssk_approval_policy_steps
    WHERE tenant_id = ${world.tenantId} AND policy_id = ${policyId}
  `) as { n: number }[];

  return rows[0]!.n;
}

/** The template that applies to a letter dated `day`: the published version with the latest first day not after it. */
async function templateInForce(
  documentType: string,
  day: string
): Promise<string | undefined> {
  const rows = (await world.sql`
    SELECT id FROM awcms_ssk_document_templates
    WHERE tenant_id = ${world.tenantId} AND document_type = ${documentType}
      AND status = 'published' AND effective_from <= ${day}::date
    ORDER BY effective_from DESC, version DESC
    LIMIT 1
  `) as { id: string }[];

  return rows[0]?.id;
}

async function policyInForce(
  orgLevel: string,
  day: string
): Promise<string | undefined> {
  const rows = (await world.sql`
    SELECT id FROM awcms_ssk_approval_policies
    WHERE tenant_id = ${world.tenantId} AND org_level = ${orgLevel}
      AND status = 'published' AND effective_from <= ${day}::date
    ORDER BY effective_from DESC, version DESC
    LIMIT 1
  `) as { id: string }[];

  return rows[0]?.id;
}

/** Drafts a template through the form and returns its id, found by the legal basis typed. */
async function draftTemplate(page: Page, legalBasis: string): Promise<string> {
  await page.locator("#ssk-template-documentType").selectOption("st");
  await page.locator("#ssk-template-legalBasis").fill(legalBasis);
  await page.locator("#ssk-template-add-block").click();
  await page.locator("#ssk-template-block-0-kind").selectOption("heading");
  await page.locator("#ssk-template-block-0-text").fill("SURAT TUGAS CONTOH");
  await page.locator("#ssk-template-add-block").click();
  await page.locator("#ssk-template-block-1-kind").selectOption("field");
  await page
    .locator("#ssk-template-block-1-placeholder")
    .selectOption("document.number");
  await page.locator("#ssk-template-submit").click();
  await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");

  const rows = (await world.sql`
    SELECT id FROM awcms_ssk_document_templates
    WHERE tenant_id = ${world.tenantId} AND legal_basis = ${legalBasis}
  `) as { id: string }[];

  expect(rows).toHaveLength(1);

  return rows[0]!.id;
}

async function publishFromDialog(page: Page, button: string, day: string) {
  await page.locator(button).click();
  await expect(page.locator("#ssk-publish-dialog")).toBeVisible();
  await page.locator("#ssk-publish-effectiveFrom").fill(day);
  await page.locator("#ssk-publish-submit").click();
  await expect(page.locator("#ssk-flash")).toHaveText("Versi diterbitkan.");
}

/** Sends a publish request from the page, the way the screen does, with its own key. */
async function postPublish(
  page: Page,
  path: string,
  day: string
): Promise<{ status: number; code: string | null }> {
  return page.evaluate(
    async ({ url, effectiveFrom, key }) => {
      const response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ effectiveFrom })
      });
      const body = (await response.json().catch(() => null)) as {
        error?: { code?: string };
      } | null;

      return { status: response.status, code: body?.error?.code ?? null };
    },
    { url: path, effectiveFrom: day, key: crypto.randomUUID() }
  );
}

test.describe("admin ssk approval flows and templates against the real server (issue S1/07)", () => {
  test.skip(
    !seeded,
    "requires a seeded tenant and DATABASE_URL, with the app running on that database"
  );
  test.setTimeout(120_000);

  test("REQ-029 TST-029-1: a template drafted by one administrator and published by another applies from its first day", async ({
    page
  }) => {
    const legalBasis = `Perbup 7/2025 Contoh ${world.run} A`;

    await openTemplates(page, world.admin);
    const id = await draftTemplate(page, legalBasis);
    const draft = await versionOf("awcms_ssk_document_templates", id);

    expect(draft).toMatchObject({
      status: "draft",
      effective_from: null,
      created_by: world.admin.tenantUserId,
      published_by: null
    });

    const day = addDays(
      await firstFreeDay("awcms_ssk_document_templates", "document_type", "st"),
      30
    );

    // The second administrator sees the draft, with a publish control that works.
    await stepUp(world, world.adminB);
    await openTemplates(page, world.adminB);
    await expect(
      page.locator(`[data-ssk-publish-template="${id}"]`)
    ).toBeEnabled();
    await publishFromDialog(page, `[data-ssk-publish-template="${id}"]`, day);

    const published = await versionOf("awcms_ssk_document_templates", id);

    expect(published).toMatchObject({
      status: "published",
      effective_from: day,
      created_by: world.admin.tenantUserId,
      published_by: world.adminB.tenantUserId
    });
    // From its first day a letter takes this version; on the day before, it does not.
    expect(await templateInForce("st", day)).toBe(id);
    expect(await templateInForce("st", addDays(day, -1))).not.toBe(id);
    expect(await templateInForce("st", addDays(day, 90))).toBe(id);
    // The screen shows it as taking effect later, with no way to change it.
    await expect(
      page
        .locator("#ssk-templates-table tbody tr")
        .filter({ hasText: legalBasis })
    ).toContainText("Berlaku nanti");
    await expect(
      page.locator(`[data-ssk-publish-template="${id}"]`)
    ).toHaveCount(0);
  });

  test("REQ-029 TST-029-2: the administrator who drafted a template cannot publish it, on the screen or at the server", async ({
    page
  }) => {
    const legalBasis = `Perbup 7/2025 Contoh ${world.run} B`;

    await openTemplates(page, world.admin);
    const id = await draftTemplate(page, legalBasis);

    // The screen says why the button does not work.
    const publish = page.locator(`[data-ssk-publish-template="${id}"]`);

    await expect(publish).toBeDisabled();
    await expect(page.locator(`#ssk-self-${id}`)).toHaveText(
      "Anda yang menyusun versi ini, jadi orang lain yang harus menerbitkannya."
    );

    // The server refuses the same attempt made directly, with a fresh proof.
    await stepUp(world, world.admin);
    const day = addDays(
      await firstFreeDay("awcms_ssk_document_templates", "document_type", "st"),
      60
    );
    const refused = await postPublish(
      page,
      `/api/v1/ssk/document-templates/${id}/publish`,
      day
    );

    expect(refused).toEqual({ status: 403, code: "SELF_DECISION" });
    // And so does the database, with no application in between.
    await expect(
      world.sql`
        UPDATE awcms_ssk_document_templates
        SET status = 'published', effective_from = ${day}::date,
            published_by = created_by, published_at = now()
        WHERE tenant_id = ${world.tenantId} AND id = ${id}
      `
    ).rejects.toThrow();

    expect(await versionOf("awcms_ssk_document_templates", id)).toMatchObject({
      status: "draft",
      effective_from: null,
      published_by: null
    });
  });

  test("REQ-032 TST-032-1: a letter in review stays on version 1 when version 2 is published", async ({
    page
  }) => {
    const v1Day = await firstFreeDay(
      "awcms_ssk_approval_policies",
      "org_level",
      "dinas"
    );
    const v1 = await seedPublishedPolicy(world.sql, {
      tenantId: world.tenantId,
      drafter: world.admin.tenantUserId,
      publisher: world.adminB.tenantUserId,
      orgLevel: "dinas",
      effectiveFrom: v1Day
    });
    const v1Row = await versionOf("awcms_ssk_approval_policies", v1);

    // A letter already submitted under version 1: a duty order and its round.
    const [order] = (await world.sql`
      INSERT INTO awcms_ssk_duty_orders
        (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
         starts_on, ends_on, status, current_round, created_by)
      VALUES (${world.tenantId}, ${`CONTOH/E2E/${world.run}/1`}, ${world.units.dinas},
              'Tugas Contoh', 'Uraian Contoh', 'Dasar Contoh',
              ${addDays(v1Day, 60)}::date, ${addDays(v1Day, 61)}::date,
              'in_review', 1, ${world.holder.tenantUserId})
      RETURNING id
    `) as { id: string }[];
    const [round] = (await world.sql`
      INSERT INTO awcms_ssk_duty_order_rounds
        (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
      VALUES (${world.tenantId}, ${order!.id}, 1, ${v1}, '{}'::jsonb,
              ${"a".repeat(64)}, ${world.holder.tenantUserId})
      RETURNING id
    `) as { id: string }[];

    // Administrator A drafts version 2 from version 1 and adds a first step.
    await openPolicies(page, world.admin);
    await page.locator(`[data-ssk-draft-from-policy="${v1}"]`).click();
    await expect(page.locator("#ssk-policy-orgLevel")).toHaveValue("dinas");
    await page.locator("#ssk-policy-add-step").click();
    await page.locator("#ssk-policy-step-0-roleKey").selectOption("admin_head");
    await page.locator("#ssk-policy-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");

    const drafts = (await world.sql`
      SELECT id FROM awcms_ssk_approval_policies
      WHERE tenant_id = ${world.tenantId} AND org_level = 'dinas'
        AND status = 'draft' AND version > ${v1Row.version}
        AND created_by = ${world.admin.tenantUserId}
      ORDER BY version DESC
      LIMIT 1
    `) as { id: string }[];
    const v2 = drafts[0]!.id;

    expect(await stepCount(v2)).toBe(2);

    // Administrator B publishes it for a later day.
    const v2Day = addDays(v1Day, 30);

    await stepUp(world, world.adminB);
    await openPolicies(page, world.adminB);
    await publishFromDialog(page, `[data-ssk-publish-policy="${v2}"]`, v2Day);

    const v2Row = await versionOf("awcms_ssk_approval_policies", v2);

    expect(v2Row).toMatchObject({
      status: "published",
      effective_from: v2Day,
      created_by: world.admin.tenantUserId,
      published_by: world.adminB.tenantUserId
    });
    expect(v2Row.version).toBeGreaterThan(v1Row.version);
    // The letter in review still names version 1, and version 1 is as it was.
    const pinned = (await world.sql`
      SELECT policy_id FROM awcms_ssk_duty_order_rounds WHERE id = ${round!.id}
    `) as { policy_id: string }[];

    expect(pinned[0]!.policy_id).toBe(v1);
    expect(await versionOf("awcms_ssk_approval_policies", v1)).toEqual(v1Row);
    expect(await stepCount(v1)).toBe(1);
    // A letter submitted from the new version's first day resolves to version 2;
    // one submitted the day before it still resolves to version 1.
    expect(await policyInForce("dinas", v2Day)).toBe(v2);
    expect(await policyInForce("dinas", addDays(v2Day, -1))).toBe(v1);
    await expect(
      page
        .locator("#ssk-policies-table tbody tr")
        .filter({ has: page.locator(`[data-ssk-draft-from-policy="${v2}"]`) })
    ).toContainText("Berlaku nanti");
  });

  test("REQ-032 TST-032-2: a published version cannot be changed, and a new version is offered instead", async ({
    page
  }) => {
    const published = (await world.sql`
      SELECT id, version FROM awcms_ssk_approval_policies
      WHERE tenant_id = ${world.tenantId} AND org_level = 'dinas'
        AND status = 'published'
      ORDER BY version
      LIMIT 1
    `) as { id: string; version: number }[];
    const v1 = published[0]!.id;
    const before = await versionOf("awcms_ssk_approval_policies", v1);

    await openPolicies(page, world.admin);
    // The row of a published version has no publish control and no edit control,
    // only the way to draft a new version from it.
    await expect(page.locator(`[data-ssk-publish-policy="${v1}"]`)).toHaveCount(
      0
    );
    await expect(
      page.locator(`[data-ssk-draft-from-policy="${v1}"]`)
    ).toHaveCount(1);
    await expect(page.locator("#ssk-policies-intro")).toContainText(
      "Versi yang sudah terbit tidak dapat diubah"
    );

    // The server refuses a second publication of the same version.
    await stepUp(world, world.adminB);
    await signIn(page, world.adminB);
    await page.goto("/admin/ssk-approval-policies");
    const again = await postPublish(
      page,
      `/api/v1/ssk/approval-policies/${v1}/publish`,
      addDays(wibToday(), 400)
    );

    expect(again).toEqual({ status: 409, code: "STATE_CONFLICT" });
    // The database refuses to change the version or its steps, whoever asks.
    await expect(
      world.sql`
        UPDATE awcms_ssk_approval_policies
        SET effective_from = effective_from + 1
        WHERE tenant_id = ${world.tenantId} AND id = ${v1}
      `
    ).rejects.toThrow(/VERSION_IMMUTABLE/);
    await expect(
      world.sql`
        UPDATE awcms_ssk_approval_policy_steps
        SET role_key = 'admin_head'
        WHERE tenant_id = ${world.tenantId} AND policy_id = ${v1}
      `
    ).rejects.toThrow();
    await expect(
      world.sql`
        INSERT INTO awcms_ssk_approval_policy_steps
          (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
        VALUES (${world.tenantId}, ${v1}, 9, 'admin_head', 'own_unit', 'always', false)
      `
    ).rejects.toThrow(/VERSION_IMMUTABLE/);
    expect(await versionOf("awcms_ssk_approval_policies", v1)).toEqual(before);
    expect(await stepCount(v1)).toBe(1);

    // The way to change the flow is a new version, which is a new row.
    await openPolicies(page, world.admin);
    await page.locator(`[data-ssk-draft-from-policy="${v1}"]`).click();
    await page.locator("#ssk-policy-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf tersimpan.");
    const latest = (await world.sql`
      SELECT id, version, status FROM awcms_ssk_approval_policies
      WHERE tenant_id = ${world.tenantId} AND org_level = 'dinas'
      ORDER BY version DESC
      LIMIT 1
    `) as { id: string; version: number; status: string }[];

    expect(latest[0]!.id).not.toBe(v1);
    expect(latest[0]!.status).toBe("draft");
    expect(latest[0]!.version).toBeGreaterThan(before.version);
    expect(await versionOf("awcms_ssk_approval_policies", v1)).toEqual(before);
  });

  test("a user without the read key of the screen is shown the denial and no data", async ({
    page
  }) => {
    await signIn(page, world.reader);
    await page.goto("/admin/ssk-approval-policies");
    // The reader holds `ssk.units.read` only: not the key of this screen.
    await expect(page.locator("#ssk-policies-denied")).toBeVisible();
    await expect(page.locator("#ssk-policies-table")).toHaveCount(0);

    await page.goto("/admin/ssk-document-templates");
    await expect(page.locator("#ssk-templates-denied")).toBeVisible();

    await signIn(page, world.outsider);
    await page.goto("/admin/ssk-approval-policies");
    await expect(page.locator("#ssk-policies-denied")).toBeVisible();
  });
});
