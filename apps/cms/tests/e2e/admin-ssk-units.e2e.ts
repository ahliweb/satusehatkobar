/**
 * Stage 11.3 evidence of issue S1/04: the units, office holders and work areas
 * screen (`/admin/ssk-units`, UI-10) against the REAL server and database, for
 * REQ-030, REQ-031, REQ-038 and REQ-039 (TST-030-1 ... TST-039-2), and of its
 * sections for the rank and position of the employees (issue #249, REQ-078) and
 * for the logos of the letterhead (issue #251, REQ-080).
 *
 * Every scenario drives the page the way an administrator does (the pickers, the
 * forms, the dialogs) and then reads the database to prove what the screen
 * claims: the row exists with the derived level, the term has its exclusive end
 * instant, the refused write left nothing behind. The mock suite
 * (`tests/ssk-mock/`) proves the screen's side of the contract; this proves the
 * join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The administrator,
 * the office tree, the units and the villages are seeded straight into the
 * database by `support/e2e-ssk-fixture.ts`, and the session is set as a cookie
 * (no login form is driven).
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so
 *   the row level security policies are not exercised: they are proved as the
 *   runtime role by `tests/integration/ssk-master-data-db.integration.test.ts`.
 * - A second factor cannot be enrolled from a test, so the step-up is covered up
 *   to the platform's refusal: a lapsed proof opens the code dialog, a wrong code
 *   is refused by the real `POST /api/v1/auth/mfa/step-up`, and nothing is
 *   written. The accepted-code retry is proved against the harness stand-in in
 *   `tests/ssk-mock/ssk-master-data.e2e.ts`. In the other scenarios the session's
 *   proof is stamped fresh in the database, which is what a verified code does.
 * - The region logo is one per tenant, and the specs of the write wave share a
 *   tenant. Only `admin-ssk-documents.e2e.ts` changes it, so the scenarios here use
 *   the logo of one institution of their own world.
 *
 * The scenarios share one world and depend on each other (a unit registered in
 * one is the parent of the next), so the file runs serially.
 */
import { test, expect, type Page } from "@playwright/test";

import { pngImage } from "../support/ssk-logo-image";
import {
  seedSskWorld,
  staleStepUp,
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

async function openScreen(page: Page, actor: SskActor = world.admin) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-units");
  await expect(page.locator("#ssk-units-table")).toBeVisible();
}

/** Registers a unit through the form: search the office, choose it, fill, save. */
async function registerUnit(
  page: Page,
  office: { id: string; code: string },
  kind: string,
  level: string,
  letterCode: string
) {
  await page.locator("#ssk-unit-officeSearch").fill(office.code);
  const option = page.locator(
    `#ssk-unit-officeId option[value="${office.id}"]`
  );
  await expect(option).toHaveCount(1);
  await page.locator("#ssk-unit-officeId").selectOption(office.id);
  await page.locator("#ssk-unit-unitKind").selectOption(kind);
  await page.locator("#ssk-unit-orgLevel").selectOption(level);
  await page.locator("#ssk-unit-letterCode").fill(letterCode);
  await page.locator("#ssk-unit-submit").click();
}

const officeCode = (suffix: string) => `E2E-SSK-${world.run}-${suffix}`;

async function unitRow(letterCode: string) {
  const rows = (await world.sql`
    SELECT id, unit_kind, org_level, status, office_id, institution_office_id
    FROM awcms_ssk_units
    WHERE tenant_id = ${world.tenantId} AND letter_code = ${letterCode}
  `) as {
    id: string;
    unit_kind: string;
    org_level: string;
    status: string;
    office_id: string;
    institution_office_id: string;
  }[];

  return rows;
}

/** Chooses a picture for one place of the letterhead and saves it. */
async function saveLogo(page: Page, place: string, picture: Uint8Array) {
  await page.locator(`[data-ssk-logo-upload="${place}"]`).click();
  await page.locator("#ssk-logo-image").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(picture)
  });
  await page.locator("#ssk-logo-upload-submit").click();
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

/** Every logo a unit has had, oldest first. */
async function logosOf(unitId: string) {
  const rows = (await world.sql`
    SELECT media_type, width_px, height_px, encode(content, 'hex') AS content,
           created_by, retired_by
    FROM awcms_ssk_logos
    WHERE tenant_id = ${world.tenantId} AND unit_id = ${unitId}
    ORDER BY created_at
  `) as Record<string, unknown>[];

  return rows.map((row) => ({ ...row }));
}

test.describe("admin ssk units against the real server (issue S1/04)", () => {
  test.skip(
    !seeded,
    "requires a seeded tenant and DATABASE_URL, with the app running on that database"
  );
  test.setTimeout(120_000);

  test("REQ-030 TST-030-1: a health center registered under the district office can be chosen as a unit", async ({
    page
  }) => {
    await openScreen(page);
    const code = `PKM-X-${world.run}`;

    await registerUnit(
      page,
      { id: world.offices.newPkm, code: officeCode("NEWPKM") },
      "puskesmas",
      "puskesmas",
      code
    );

    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    const rows = await unitRow(code);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      unit_kind: "puskesmas",
      org_level: "puskesmas",
      status: "active",
      office_id: world.offices.newPkm,
      // A health center is the top of its own institution (ALG-007).
      institution_office_id: world.offices.newPkm
    });
    // The dinas administrator's own list does not show it: `lembaga` scope is one
    // institution and a health center is the top of its own (access.yaml), so
    // the new unit belongs to the scope of the health center's administrator.
    // And its office is no longer a candidate of the picker: the search for it
    // answers, and still does not offer it.
    const answered = page.waitForResponse((response) =>
      response.url().includes("/api/v1/ssk/offices?search=")
    );

    await page.locator("#ssk-unit-officeSearch").fill(officeCode("NEWPKM"));
    await answered;
    await expect(
      page.locator(`#ssk-unit-officeId option[value="${world.offices.newPkm}"]`)
    ).toHaveCount(0);
  });

  test("REQ-030 TST-030-2: a letter code that another unit uses is refused and nothing is stored", async ({
    page
  }) => {
    await openScreen(page);
    const code = `PKM-X-${world.run}`;
    const before = await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_units WHERE tenant_id = ${world.tenantId}
    `;

    await registerUnit(
      page,
      { id: world.offices.newPkm2, code: officeCode("NEWPKM2") },
      "puskesmas",
      "puskesmas",
      code
    );

    await expect(page.locator("#ssk-unit-letterCode-error")).toHaveText(
      "Kode surat ini sudah dipakai unit lain."
    );
    await expect(page.locator("#ssk-units-flash")).toBeHidden();
    const after = await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_units WHERE tenant_id = ${world.tenantId}
    `;

    expect(after[0].n).toBe(before[0].n);
  });

  test("REQ-038 TST-038-1: a village auxiliary health center under a health center keeps the health center level", async ({
    page
  }) => {
    await openScreen(page, world.adminPkm1);
    const code = `PUSTU-${world.run}`;

    await registerUnit(
      page,
      { id: world.offices.newPustu, code: officeCode("NEWPUSTU") },
      "pustu",
      "puskesmas",
      code
    );

    await expect(page.locator("#ssk-units-flash")).toHaveText(
      "Unit tersimpan."
    );
    const rows = await unitRow(code);

    expect(rows[0]).toMatchObject({
      unit_kind: "pustu",
      org_level: "puskesmas",
      office_id: world.offices.newPustu,
      institution_office_id: world.offices.pkm1
    });
    await expect(page.locator("#ssk-units-table")).toContainText(
      world.names.newPustu
    );
  });

  test("REQ-038 TST-038-2: a pustu under a technical unit is refused and the lawful parent kind is named", async ({
    page
  }) => {
    await openScreen(page, world.adminLab);
    const code = `PUSTU-L-${world.run}`;

    await registerUnit(
      page,
      { id: world.offices.labChild, code: officeCode("LABCHILD") },
      "pustu",
      "puskesmas",
      code
    );

    await expect(page.locator("#ssk-unit-unitKind-error")).toContainText(
      "Jenis induk yang sah:"
    );
    await expect(page.locator("#ssk-unit-summary")).toBeVisible();
    expect(await unitRow(code)).toHaveLength(0);
  });

  test("REQ-031 TST-031-1: an acting holder from the 3rd to the 7th is in force on those days and not on the 8th", async ({
    page
  }) => {
    await openScreen(page);
    await stepUp(world, world.admin);

    await page.locator("#ssk-holder-unitId").selectOption(world.units.bidang);
    await page.locator("#ssk-holder-roleKey").selectOption("unit_head");
    await page.locator("#ssk-holder-userSearch").fill(world.holder.displayName);
    await expect(
      page.locator(
        `#ssk-holder-tenantUserId option[value="${world.holder.tenantUserId}"]`
      )
    ).toHaveCount(1);
    await page
      .locator("#ssk-holder-tenantUserId")
      .selectOption(world.holder.tenantUserId);
    await page.locator("#ssk-holder-capacity").selectOption("acting_absent");
    await page
      .locator("#ssk-holder-decreeRef")
      .fill(`CONTOH-SK-${world.run}-02`);
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-01-03");
    await page.locator("#ssk-holder-effectiveTo").fill("2027-01-07");
    await page.locator("#ssk-holder-submit").click();

    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Pejabat ditetapkan."
    );
    // The register shows the holder the server stored, by name.
    await expect(page.locator("#ssk-holders-table")).toContainText(
      world.holder.displayName
    );

    // [3 Jan 00:00 WIB, 8 Jan 00:00 WIB): the end instant is exclusive.
    const inForce = async (instant: string) =>
      (
        (await world.sql`
          SELECT count(*)::int AS n
          FROM awcms_ssk_office_holders
          WHERE tenant_id = ${world.tenantId}
            AND unit_id = ${world.units.bidang}
            AND tenant_user_id = ${world.holder.tenantUserId}
            AND revoked_at IS NULL
            AND effective_from <= ${instant}::timestamptz
            AND (effective_to IS NULL OR effective_to > ${instant}::timestamptz)
        `) as { n: number }[]
      )[0]!.n;

    expect(await inForce("2027-01-02T16:59:59Z")).toBe(0);
    expect(await inForce("2027-01-02T17:00:00Z")).toBe(1);
    expect(await inForce("2027-01-07T16:59:59Z")).toBe(1);
    expect(await inForce("2027-01-07T17:00:00Z")).toBe(0);
  });

  test("REQ-031 TST-031-2: a second definitive holder for the same period is refused", async ({
    page
  }) => {
    await openScreen(page);
    await stepUp(world, world.admin);

    const assign = async (decree: string) => {
      await page.locator("#ssk-holder-unitId").selectOption(world.units.bidang);
      await page.locator("#ssk-holder-roleKey").selectOption("secretary");
      await page
        .locator("#ssk-holder-userSearch")
        .fill(world.holder.displayName);
      await expect(
        page.locator(
          `#ssk-holder-tenantUserId option[value="${world.holder.tenantUserId}"]`
        )
      ).toHaveCount(1);
      await page
        .locator("#ssk-holder-tenantUserId")
        .selectOption(world.holder.tenantUserId);
      await page.locator("#ssk-holder-capacity").selectOption("definitive");
      await page.locator("#ssk-holder-decreeRef").fill(decree);
      await page.locator("#ssk-holder-effectiveFrom").fill("2027-02-01");
      await page.locator("#ssk-holder-submit").click();
    };

    await assign(`CONTOH-SK-${world.run}-03`);
    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Pejabat ditetapkan."
    );

    // The same unit and office, the same period, another decree.
    await page.reload();
    await expect(page.locator("#ssk-units-table")).toBeVisible();
    await assign(`CONTOH-SK-${world.run}-04`);

    await expect(page.locator("#ssk-holder-capacity-error")).toHaveText(
      "Sudah ada pejabat definitif pada masa itu."
    );
    const definitive = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_office_holders
      WHERE tenant_id = ${world.tenantId} AND unit_id = ${world.units.bidang}
        AND role_key = 'secretary' AND capacity = 'definitive'
    `) as { n: number }[];

    expect(definitive[0]!.n).toBe(1);
  });

  test("REQ-031: a lapsed second-factor proof opens the code dialog, a wrong code is refused and nothing is written", async ({
    page
  }) => {
    await openScreen(page);
    await staleStepUp(world, world.admin);
    const before = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_office_holders WHERE tenant_id = ${world.tenantId}
    `) as { n: number }[];

    await page.locator("#ssk-holder-unitId").selectOption(world.units.bidang);
    await page.locator("#ssk-holder-userSearch").fill(world.holder.displayName);
    await expect(
      page.locator(
        `#ssk-holder-tenantUserId option[value="${world.holder.tenantUserId}"]`
      )
    ).toHaveCount(1);
    await page
      .locator("#ssk-holder-tenantUserId")
      .selectOption(world.holder.tenantUserId);
    await page
      .locator("#ssk-holder-decreeRef")
      .fill(`CONTOH-SK-${world.run}-05`);
    await page.locator("#ssk-holder-effectiveFrom").fill("2027-03-01");
    await page.locator("#ssk-holder-submit").click();

    const dialog = page.locator("#ssk-stepup-dialog");

    await expect(dialog).toBeVisible();
    await page.locator("#ssk-stepup-dialog-code").fill("000000");
    await page.locator("#ssk-stepup-dialog-confirm").click();

    // The seeded factor holds a placeholder secret, so no code can match it. The
    // platform answers `MFA_INVALID_CODE`; the screen says so in words.
    await expect(page.locator("#ssk-holder-summary")).toContainText(
      "Kode tidak diterima"
    );
    await expect(page.locator("#ssk-holders-flash")).toBeHidden();
    const after = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_office_holders WHERE tenant_id = ${world.tenantId}
    `) as { n: number }[];

    expect(after[0]!.n).toBe(before[0]!.n);
    // The refusal was audited with identifiers only.
    const refused = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_audit_events
      WHERE tenant_id = ${world.tenantId} AND action = 'ssk.office_holder.step_up_refused'
        AND resource_id = ${world.units.bidang}
    `) as { n: number }[];

    expect(refused[0]!.n).toBeGreaterThanOrEqual(1);
  });

  test("REQ-031 TST-031-3: ending a term asks for a reason, stores it and shows the term as ended early, on which day and why", async ({
    page
  }) => {
    await openScreen(page);
    await stepUp(world, world.admin);

    const row = page
      .locator("#ssk-holders-table tbody tr")
      .filter({ hasText: `CONTOH-SK-${world.run}-03` });

    await row.getByRole("button", { name: /Akhiri masa jabatan/ }).click();
    await page
      .locator("#ssk-revoke-reason")
      .fill("Pejabat dipindahkan ke unit lain.");
    await page.locator("#ssk-revoke-submit").click();

    await expect(page.locator("#ssk-holders-flash")).toHaveText(
      "Masa jabatan diakhiri."
    );
    const rows = (await world.sql`
      SELECT revoked_at, revoke_reason FROM awcms_ssk_office_holders
      WHERE tenant_id = ${world.tenantId} AND decree_ref = ${`CONTOH-SK-${world.run}-03`}
    `) as { revoked_at: Date | null; revoke_reason: string | null }[];

    expect(rows[0]!.revoked_at).not.toBeNull();
    expect(rows[0]!.revoke_reason).toBe("Pejabat dipindahkan ke unit lain.");
    const ended = page
      .locator("#ssk-holders-table tbody tr")
      .filter({ hasText: `CONTOH-SK-${world.run}-03` });

    await expect(ended).toContainText("Diakhiri lebih awal");
    await expect(ended.locator("[data-ssk-ended]")).toHaveText(
      /^Diakhiri pada \d{1,2} [A-Z][a-z]+ \d{4}\. Alasan: Pejabat dipindahkan ke unit lain\.$/
    );
  });

  test("REQ-039 TST-039-1: three villages for a health center, then one of them for its pustu", async ({
    page
  }) => {
    await openScreen(page, world.adminPkm1);
    const [v1, v2, v3, v4] = world.villages;

    // The health center's work area: three villages.
    await page
      .getByRole("button", { name: `Wilayah kerja: ${world.names.pkm1}` })
      .click();
    await expect(page.locator("#ssk-areas-form")).toBeVisible();
    await page.locator("#ssk-areas-villageCodes").fill([v1, v2, v3].join("\n"));
    await page.locator("#ssk-areas-submit").click();
    await expect(page.locator("#ssk-areas-flash")).toHaveText(
      "Wilayah kerja tersimpan."
    );
    await expect(page.locator("#ssk-areas-table tbody tr")).toHaveCount(3);

    // The pustu serves one village of the three.
    const pustu = (await unitRow(`PUSTU-${world.run}`))[0]!;

    await page.locator("#ssk-areas-unit").selectOption(pustu.id);
    await expect(page.locator("#ssk-areas-form")).toBeVisible();
    await page.locator("#ssk-areas-villageCodes").fill(v1);
    await page.locator("#ssk-areas-submit").click();
    await expect(page.locator("#ssk-areas-table tbody tr")).toHaveCount(1);
    const stored = (await world.sql`
      SELECT village_code FROM awcms_ssk_unit_service_areas
      WHERE tenant_id = ${world.tenantId} AND unit_id = ${pustu.id}
    `) as { village_code: string }[];

    expect(stored.map((row) => row.village_code)).toEqual([v1]);

    // A village that is not the parent's is outside the parent's area (REQ-039).
    await page.locator("#ssk-areas-villageCodes").fill(`${v1}\n${v4}`);
    await page.locator("#ssk-areas-submit").click();
    await expect(page.locator("#ssk-areas-villageCodes-error")).toContainText(
      `Desa ${v4} di luar wilayah kerja puskesmas induk.`
    );
  });

  test("REQ-039 TST-039-2: a village of one health center cannot join another and its owner is named", async ({
    page
  }) => {
    await openScreen(page, world.adminPkm2);
    const [v1] = world.villages;

    await page
      .getByRole("button", { name: `Wilayah kerja: ${world.names.pkm2}` })
      .click();
    await expect(page.locator("#ssk-areas-form")).toBeVisible();
    await page.locator("#ssk-areas-villageCodes").fill(v1);
    await page.locator("#ssk-areas-submit").click();

    await expect(page.locator("#ssk-areas-villageCodes-error")).toHaveText(
      `Desa ${v1} sudah menjadi wilayah kerja ${world.names.pkm1}.`
    );
    const taken = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_unit_service_areas
      WHERE tenant_id = ${world.tenantId} AND unit_id = ${world.units.pkm2}
    `) as { n: number }[];

    expect(taken[0]!.n).toBe(0);
  });

  test("REQ-078 TST-078-1, TST-078-3, TST-078-4: a health center records the rank of its employee and corrects it, and the dinas does not see that employee", async ({
    page
  }) => {
    await openScreen(page, world.adminPkm1);
    const employee = world.reader;
    const row = page
      .locator("#ssk-positions-table tbody tr")
      .filter({ hasText: employee.displayName });

    await page.locator("#ssk-position-search").fill(employee.displayName);
    await page.locator("#ssk-position-apply").click();
    await expect(page.locator("#ssk-positions-table tbody tr")).toHaveCount(1);
    await expect(row).toContainText("Belum diisi");

    await row
      .getByRole("button", { name: `Isi: ${employee.displayName}` })
      .click();
    await page.locator("#ssk-position-positionTitle").fill("Perawat Contoh");
    await page.locator("#ssk-position-rankGrade").fill("Penata Muda, III/a");
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await expect(page.locator("#ssk-position-flash")).toHaveText(
      `Jabatan ${employee.displayName} tersimpan.`
    );
    await expect(row).toContainText("Penata Muda, III/a");

    // The same first day again: a correction, not a second position.
    await row
      .getByRole("button", { name: `Perbarui: ${employee.displayName}` })
      .click();
    await page
      .locator("#ssk-position-rankGrade")
      .fill("Penata Muda Tingkat I, III/b");
    await page.locator("#ssk-position-save").click();
    await expect(row).toContainText("Penata Muda Tingkat I, III/b");

    const stored = (await world.sql`
      SELECT sp.rank_grade, sp.position_title, sp.travel_class, sp.unit_id,
             sp.effective_from = (now() AT TIME ZONE 'Asia/Jakarta')::date AS from_today,
             sp.effective_to, sp.created_by, sp.voided_by
      FROM awcms_ssk_staff_positions sp
      JOIN awcms_hr_employments e
        ON e.tenant_id = sp.tenant_id AND e.id = sp.employment_id
      WHERE sp.tenant_id = ${world.tenantId}
        AND e.tenant_user_id = ${employee.tenantUserId}
      ORDER BY sp.created_at
    `) as Record<string, unknown>[];
    const common = {
      position_title: "Perawat Contoh",
      travel_class: "C",
      unit_id: world.units.pkm1,
      from_today: true,
      effective_to: null,
      created_by: world.adminPkm1.tenantUserId
    };

    expect(stored.map((record) => ({ ...record }))).toEqual([
      {
        ...common,
        rank_grade: "Penata Muda, III/a",
        voided_by: world.adminPkm1.tenantUserId
      },
      {
        ...common,
        rank_grade: "Penata Muda Tingkat I, III/b",
        voided_by: null
      }
    ]);

    // Another institution: the administrator of the dinas finds nobody by that name.
    await openScreen(page, world.admin);
    await page.locator("#ssk-position-search").fill(employee.displayName);
    await page.locator("#ssk-position-apply").click();
    await expect(page.locator("#ssk-position-body")).toContainText(
      "Tidak ada pegawai yang cocok."
    );
  });

  test("REQ-080: a health center puts its own logo on the letterhead, replaces it and takes it off, and both pictures are kept", async ({
    page
  }) => {
    const place = world.units.pkm1;
    const name = `Logo ${world.names.pkm1}`;
    const flash = page.locator("#ssk-logo-flash");
    const row = page.locator("#ssk-logo-table tbody tr").filter({
      has: page.locator(`[data-ssk-logo-upload="${place}"]`)
    });
    const first = pngImage(40, 48, [20, 90, 160]);
    const second = pngImage(56, 48, [160, 60, 20]);

    await openScreen(page, world.adminPkm1);
    await expect(row).toContainText("Belum ada");

    await saveLogo(page, place, first);
    await expect(flash).toHaveText(
      `${name} disimpan. Surat yang terbit mulai sekarang memuatnya.`
    );
    // Drawn from the route of the server, under the content policy of the page.
    await expect(row.getByRole("img", { name })).toHaveJSProperty(
      "naturalWidth",
      40
    );

    await saveLogo(page, place, second);
    await expect(row.getByRole("img", { name })).toHaveJSProperty(
      "naturalWidth",
      56
    );

    await page.locator(`[data-ssk-logo-remove="${place}"]`).click();
    await page.locator("#ssk-logo-remove-submit").click();
    await expect(flash).toHaveText(`${name} dilepas dari kop.`);
    await expect(row).toContainText("Belum ada");

    const by = {
      media_type: "image/png",
      created_by: world.adminPkm1.tenantUserId,
      retired_by: world.adminPkm1.tenantUserId
    };

    expect(await logosOf(place)).toEqual([
      { ...by, width_px: 40, height_px: 48, content: hex(first) },
      { ...by, width_px: 56, height_px: 48, content: hex(second) }
    ]);
  });

  test("REQ-080 TST-080-3, TST-080-4: a health center cannot change the region logo or that of another institution, and a script named as a picture is not stored", async ({
    page
  }) => {
    const own = world.units.pkm2;
    const picture = pngImage(32, 32);
    // A hidden button protects nothing: the same session calls the API itself.
    const send = async (place: string, content: Uint8Array | string) => {
      const response = await page.request.post(
        `/api/v1/ssk/logos?place=${place}`,
        {
          headers: {
            "content-type": "image/png",
            "idempotency-key": `e2e-logo-${crypto.randomUUID()}`
          },
          data: Buffer.from(content)
        }
      );
      const body = (await response.json()) as { error?: { code: string } };

      return [response.status(), body.error?.code ?? "stored"];
    };

    await openScreen(page, world.adminPkm2);
    await expect(
      page.locator("#ssk-logo-table tbody tr").first()
    ).toContainText("Diatur admin dinas");
    await expect(page.locator("[data-ssk-logo-upload]")).toHaveCount(1);

    expect(await send("region", picture)).toEqual([403, "ACCESS_DENIED"]);
    expect(await send(world.units.lab, picture)).toEqual([404, "NOT_FOUND"]);
    expect(
      await send(own, '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')
    ).toEqual([415, "UNSUPPORTED_FILE"]);
    // The same request with a picture, for the place this session may change.
    expect(await send(own, picture)).toEqual([201, "stored"]);

    const stored = (await world.sql`
      SELECT unit_id, encode(content, 'hex') AS content FROM awcms_ssk_logos
      WHERE tenant_id = ${world.tenantId}
        AND created_by = ${world.adminPkm2.tenantUserId}
    `) as Record<string, unknown>[];

    expect(stored.map((row) => ({ ...row }))).toEqual([
      { unit_id: own, content: hex(picture) }
    ]);
  });

  test("a reader gets the list and no write control, and no register without ssk.office_holders.read", async ({
    page
  }) => {
    await openScreen(page, world.reader);

    await expect(page.locator("#ssk-staff-position-root")).toHaveCount(0);
    await expect(page.locator("#ssk-logo-root")).toHaveCount(0);
    await expect(page.locator("#ssk-unit-form")).toHaveCount(0);
    await expect(page.locator("#ssk-areas-form")).toHaveCount(0);
    await expect(page.locator("#ssk-holder-form")).toHaveCount(0);
    await expect(page.locator("#ssk-holders")).toHaveCount(0);
    await expect(page.locator("[data-ssk-edit-unit]")).toHaveCount(0);
    await expect(page.locator("#ssk-units-table")).toContainText(
      world.names.pkm1
    );
  });

  test("a user without ssk.units.read is shown the denial and no data", async ({
    page
  }) => {
    await signIn(page, world.outsider);
    const response = await page.goto("/admin/ssk-units");

    expect(response?.status()).toBe(200);
    await expect(page.locator("#ssk-units-denied")).toBeVisible();
    await expect(page.locator("#ssk-master-data-root")).toHaveCount(0);
  });
});
