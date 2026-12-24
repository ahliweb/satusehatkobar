/**
 * Stage 11.3 evidence of issue #260: the shared list of funding sources and account
 * codes (`/admin/ssk-budget-codes`, UI-25) against the REAL server and database, for
 * REQ-079 (TST-079-1, TST-079-2, TST-079-7). That an entry reaches the cost step of the
 * wizard, and what a code that is switched off does to a draft, is proved in
 * `admin-ssk-duty-orders.e2e.ts`. Its short form also carries the rule for texts
 * (REQ-081, issue #276) through the page, the server and the database.
 *
 * Every scenario drives the page the way an administrator does and then reads the
 * database to prove what the screen claims. The mock suite
 * (`tests/ssk-mock/ssk-budget-code.e2e.ts`) proves the screen's side of the contract;
 * this proves the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The administrators and
 * their offices are seeded by `support/e2e-ssk-fixture.ts`, and the session is set as a
 * cookie (no login form is driven). Every code carries the run id.
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so the
 *   row level security policies are not exercised: they are proved as the runtime role
 *   by `tests/integration/ssk-budget-code-db.integration.test.ts`.
 * - A list without a funding source (TST-079-6): the specs of one run share a tenant,
 *   so another spec's entries may be on the list. The mock suite covers it.
 */
import { test, expect, type Page } from "@playwright/test";

import {
  seedSskWorld,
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

async function openScreen(page: Page, actor: SskActor) {
  const url = process.env.E2E_BASE_URL ?? "http://localhost:4321";

  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url, httpOnly: true },
    { name: "awcms_tenant_id", value: world.tenantId, url, httpOnly: true }
  ]);
  await page.goto("/admin/ssk-budget-codes");
  await expect(page.locator("#ssk-budget-funding")).toBeVisible();
}

async function addEntry(
  page: Page,
  entry: { kind: "funding" | "account"; code: string; name: string }
) {
  await page.locator("#ssk-budget-add").click();
  await page.locator(`#ssk-budget-kind-${entry.kind}`).check();
  await page.locator("#ssk-budget-code").fill(entry.code);
  await page.locator("#ssk-budget-name").fill(entry.name);
  await page.locator("#ssk-budget-add-submit").click();
}

const rowOf = (page: Page, list: "funding" | "account", code: string) =>
  page.locator(`#ssk-budget-${list}-table tbody tr`).filter({ hasText: code });

/** Every stored entry with this code, in whatever letter case. */
async function stored(code: string) {
  const rows = (await world.sql`
    SELECT kind, code, name, status, row_version, created_by
    FROM awcms_ssk_budget_codes
    WHERE tenant_id = ${world.tenantId} AND lower(code) = lower(${code})
  `) as Record<string, unknown>[];

  return rows.map((row) => ({ ...row }));
}

test.describe("admin ssk shared budget codes against the real server (issue #260)", () => {
  test.skip(
    !seeded,
    "requires a seeded tenant and DATABASE_URL, with the app running on that database"
  );
  test.setTimeout(120_000);

  test("REQ-079 TST-079-1, TST-079-7: the administrator of the dinas adds a funding source once, and the same code in other letters is refused", async ({
    page
  }) => {
    const code = `DANA CONTOH ${world.run}`;
    const entry = {
      kind: "funding_source",
      code,
      name: "Sumber dana contoh",
      status: "active",
      row_version: 1,
      created_by: world.admin.tenantUserId
    };

    await openScreen(page, world.admin);
    await addEntry(page, { kind: "funding", code, name: entry.name });
    await expect(page.locator("#ssk-budget-flash")).toHaveText(
      `Butir ${code} tersimpan.`
    );
    await expect(rowOf(page, "funding", code)).toContainText("Aktif");
    expect(await stored(code)).toEqual([entry]);

    await addEntry(page, {
      kind: "funding",
      code: code.toLowerCase(),
      name: "Ejaan lain"
    });
    await expect(page.locator("#ssk-budget-code-error")).toHaveText(
      "Kode ini sudah ada di daftar."
    );
    expect(await stored(code)).toEqual([entry]);
  });

  test("REQ-079: an account code is renamed and switched off, and its code stays", async ({
    page
  }) => {
    const code = `9.9.99.${world.run}`;

    await openScreen(page, world.admin);
    await addEntry(page, { kind: "account", code, name: "Rekening contoh" });
    await rowOf(page, "account", code)
      .getByRole("button", { name: `Ubah: ${code}` })
      .click();
    await expect(page.locator("#ssk-budget-edit-code")).toHaveText(code);
    await page.locator("#ssk-budgetedit-name").fill("Rekening contoh baru");
    await page.locator("#ssk-budgetedit-status").selectOption("inactive");
    await page.locator("#ssk-budget-edit-submit").click();

    await expect(rowOf(page, "account", code)).toContainText("Tidak aktif");
    expect(await stored(code)).toEqual([
      {
        kind: "account_code",
        code,
        name: "Rekening contoh baru",
        status: "inactive",
        row_version: 2,
        created_by: world.admin.tenantUserId
      }
    ]);
  });

  test("REQ-081 TST-081-1, TST-081-6, TST-081-9: a hidden character is refused at its field, a paste is cleaned on the page, and one form is stored", async ({
    context,
    page
  }) => {
    const code = `DANA TEMPEL ${world.run}`;
    const name = page.locator("#ssk-budget-name");

    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openScreen(page, world.admin);
    // Not a paste, so nothing on the page takes the character out.
    await addEntry(page, { kind: "funding", code, name: "Dana\u200b contoh" });
    await expect(page.locator("#ssk-budget-name-error")).toHaveText(
      "Ada karakter yang tidak terlihat pada posisi ke-5. Ketik ulang bagian itu."
    );
    expect(await stored(code)).toEqual([]);

    await page.evaluate(() =>
      navigator.clipboard.writeText("Dana\u200b Cafe\u0301 \u202econtoh")
    );
    await name.selectText();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(name.locator("xpath=..").getByRole("status")).toHaveText(
      "2 karakter tak terlihat di teks tempelan sudah dibersihkan."
    );
    await page.locator("#ssk-budget-add-submit").click();
    await expect(page.locator("#ssk-budget-flash")).toHaveText(
      `Butir ${code} tersimpan.`
    );
    expect((await stored(code)).map((row) => row.name)).toEqual([
      "Dana Caf\u00e9 contoh"
    ]);
  });

  test("REQ-079 TST-079-2: the administrator of a health center reads the list, is told who fills it, and the server refuses a write", async ({
    page
  }) => {
    const code = `DANA PUSKESMAS ${world.run}`;

    await openScreen(page, world.adminPkm1);
    await expect(
      rowOf(page, "funding", `DANA CONTOH ${world.run}`)
    ).toBeVisible();
    await expect(page.locator("#ssk-budget-filled-by")).toContainText(
      "Daftar ini diisi admin lembaga dinas."
    );
    await expect(page.locator("#ssk-budget-add")).toHaveCount(0);
    await expect(page.locator("[data-ssk-budget-edit]")).toHaveCount(0);

    // A hidden button protects nothing: the same session calls the API itself.
    const refused = await page.request.post("/api/v1/ssk/budget-codes", {
      headers: { "Idempotency-Key": `e2e-budget-${world.run}` },
      data: { kind: "funding_source", code, name: "Dari puskesmas" }
    });

    expect(refused.status()).toBe(403);
    expect(await stored(code)).toEqual([]);
  });
});
