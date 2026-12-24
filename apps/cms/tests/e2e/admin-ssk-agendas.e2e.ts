/**
 * Stage 11.3 evidence of issue S1/10: the agenda list and calendar
 * (`/admin/ssk-agendas`, UI-02) and the agenda detail (`/admin/ssk-agendas/[id]`,
 * UI-03) against the REAL server and database, for REQ-001 to REQ-004
 * (TST-001-1 to TST-001-5, TST-002-1 to TST-002-6, TST-003-1, TST-003-2, TST-003-4,
 * TST-004-1 to TST-004-3), for REQ-005 the step from an agenda to its duty order
 * (TST-005-5, TST-005-6), for REQ-006 the units of the form without an agenda
 * (TST-006-3, TST-006-4), and for REQ-082 the agendas on the home screen
 * (`/admin/ssk-home`, UI-01: TST-082-2, TST-082-3).
 *
 * Every scenario drives the page the way an employee or an officer does (the form,
 * the search box, the action buttons, the reason dialog) and then reads the
 * database to prove what the screen claims: who wrote the agenda, which status it
 * is in, which history rows exist, and that a refusal left the row alone. The mock
 * suite (`tests/ssk-mock/`) proves the screen's side of the contract; this proves
 * the join.
 *
 * ## What it needs
 *
 * Env-gated like its neighbours: `E2E_TENANT_ID` and `DATABASE_URL`, with the app
 * running against that database and the migrations applied. The office tree, the
 * units, the people and their office-holder appointments are seeded straight into
 * the database by `support/e2e-ssk-fixture.ts` and this file, and the session is
 * set as a cookie (no login form is driven).
 *
 * ## What it does not prove
 *
 * - The app connects as the database superuser here (the suite's convention), so
 *   the row level security policies are not exercised: they are proved as the
 *   runtime role by `tests/integration/ssk-agenda-db.integration.test.ts`. The
 *   scope of the list is therefore the API's own predicate, which is what the
 *   "only the employee's unit" scenario relies on.
 * - No duty order screen exists yet, so the duty orders that block a cancellation
 *   are written straight into the database, as the integration tests do.
 * - A cancelled or completed agenda never changing, and the guard triggers for
 *   every way round the API, are the integration suite's subject.
 *
 * Each scenario seeds the agendas it needs, with titles that carry the run id, so
 * the file can run twice against one database and two specs never meet each
 * other's rows. The scenarios share one world, so the file runs serially.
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

/** What a pegawai holds in `docs/ssk/spec/access.yaml`, for the agenda and the unit pickers. */
const EMPLOYEE_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.agendas.create",
  "ssk.agendas.update",
  "ssk.agendas.cancel",
  // The home screen follows this key.
  "ssk.duty_orders.read",
  // The button that opens a duty order from a confirmed agenda follows this key (S1/13).
  "ssk.duty_orders.create"
] as const;
/** What a pejabat holds. */
const OFFICER_KEYS = [
  "ssk.units.read",
  "ssk.agendas.read",
  "ssk.agendas.approve",
  "ssk.agendas.cancel",
  "ssk.duty_orders.read"
] as const;
/** An auditor-like reader: sees agendas, writes none. */
const READER_KEYS = ["ssk.units.read", "ssk.agendas.read"] as const;

let world: SskWorld;
/** An employee of unit A (the first health center). */
let employeeA: SskActor;
/** An employee of unit B (the second health center). */
let employeeB: SskActor;
/** The head of unit A: a current office holder who did not write the agendas. */
let officerA: SskActor;
/** A secretary of unit A who is also an employee: writes agendas and may not confirm them. */
let officerWriter: SskActor;
/** Holds `ssk.agendas.read` and nothing that writes. */
let readerA: SskActor;

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);

  const pkm1 = world.offices.pkm1;
  const pkm2 = world.offices.pkm2;

  employeeA = await world.addActor({
    label: "agenda-emp-a",
    displayName: `Pegawai Contoh A ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: pkm1
  });
  employeeB = await world.addActor({
    label: "agenda-emp-b",
    displayName: `Pegawai Contoh B ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: pkm2
  });
  officerA = await world.addActor({
    label: "agenda-officer",
    displayName: `Pejabat Contoh A ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICER_KEYS }],
    officeId: pkm1
  });
  officerWriter = await world.addActor({
    label: "agenda-officer-writer",
    displayName: `Pejabat Penulis Contoh ${world.run}`,
    roles: [
      { roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS },
      { roleCode: "ssk_pejabat", keys: OFFICER_KEYS }
    ],
    officeId: pkm1
  });
  readerA = await world.addActor({
    label: "agenda-reader",
    displayName: `Pembaca Contoh ${world.run}`,
    roles: [{ roleCode: "ssk_auditor", keys: READER_KEYS }],
    officeId: pkm1
  });

  // Two current office holders of unit A. Only a current holder confirms an agenda.
  for (const [user, roleKey, decree] of [
    [officerA, "unit_head", "SK Contoh E2E 01"],
    [officerWriter, "secretary", "SK Contoh E2E 02"]
  ] as const) {
    await world.sql`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, created_by)
      VALUES (${world.tenantId}, ${world.units.pkm1}, ${roleKey}, ${user.tenantUserId},
              'definitive', ${decree}, '2026-01-01T00:00:00Z', ${world.admin.tenantUserId})
    `;
  }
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

async function openList(page: Page, actor: SskActor) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-agendas");
  await expect(page.locator("#ssk-agenda-filter")).toBeVisible();
  // The list has answered once the loading line is gone.
  await expect(page.locator("#ssk-agenda-body [role='status']")).toHaveCount(0);
}

async function openDetail(page: Page, actor: SskActor, agendaId: string) {
  await signIn(page, actor);
  await page.goto(`/admin/ssk-agendas/${agendaId}`);
  await expect(page.locator("#ssk-agenda-summary")).toBeVisible();
}

/** Opens an agenda that waits for the actor by its link on the home screen. */
async function openFromHome(
  page: Page,
  actor: SskActor,
  action: string,
  agenda: { id: string; title: string }
) {
  await signIn(page, actor);
  await page.goto("/admin/ssk-home");
  await page
    .getByRole("link", { name: `${action} ${agenda.title}`, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/ssk-agendas/${agenda.id}$`));
  await expect(page.locator("#ssk-agenda-summary")).toBeVisible();
}

// ---- dates -----------------------------------------------------------------

/** Today on the Western Indonesia calendar, the day the screen counts from. */
function wibToday(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** A wall-clock time of the current WIB month, for the screen's default view. */
function thisMonth(day: number, time: string): string {
  return `${wibToday().slice(0, 7)}-${String(day).padStart(2, "0")}T${time}`;
}

// ---- database ------------------------------------------------------------------

type AgendaRow = {
  id: string;
  unit_id: string;
  title: string;
  status: string;
  row_version: number;
  created_by: string;
};

type EventRow = {
  from_status: string | null;
  to_status: string;
  reason: string | null;
  created_by: string;
};

let sequence = 0;

/** Writes a draft the way a creator would have, straight into the table, and returns its id. */
async function seedDraft(input: {
  unitId: string;
  creator: SskActor;
  title: string;
  day: number;
}): Promise<string> {
  sequence += 1;
  const rows = (await world.sql`
    INSERT INTO awcms_ssk_agendas
      (tenant_id, unit_id, title, description, starts_at, ends_at, location_text,
       created_by)
    VALUES (${world.tenantId}, ${input.unitId}, ${input.title}, 'Uraian contoh',
            ${thisMonth(input.day, "09:00:00+07:00")}::timestamptz,
            ${thisMonth(input.day, "11:00:00+07:00")}::timestamptz,
            ${`Aula Contoh ${sequence}`}, ${input.creator.tenantUserId})
    RETURNING id
  `) as { id: string }[];

  return rows[0]!.id;
}

/** Moves an agenda along the state machine without an actor, the way a data fix would. */
async function advance(agendaId: string, status: "proposed" | "confirmed") {
  await world.sql`
    UPDATE awcms_ssk_agendas SET status = ${status}, row_version = row_version + 1
    WHERE tenant_id = ${world.tenantId} AND id = ${agendaId}
  `;
}

/** Makes the actor the acting head of unit A for a month, and returns the id of the term. */
async function seedActingHead(actor: SskActor, decree: string) {
  const rows = (await world.sql`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${world.tenantId}, ${world.units.pkm1}, 'unit_head', ${actor.tenantUserId},
            'acting_absent', ${decree}, now() - interval '1 day',
            now() + interval '30 days', ${world.admin.tenantUserId})
    RETURNING id
  `) as { id: string }[];

  return rows[0]!.id;
}

async function agendaOf(agendaId: string): Promise<AgendaRow> {
  const rows = (await world.sql`
    SELECT id, unit_id, title, status, row_version, created_by
    FROM awcms_ssk_agendas
    WHERE tenant_id = ${world.tenantId} AND id = ${agendaId}
  `) as AgendaRow[];

  return rows[0]!;
}

async function eventsOf(agendaId: string): Promise<EventRow[]> {
  const rows = (await world.sql`
    SELECT from_status, to_status, reason, created_by
    FROM awcms_ssk_agenda_events
    WHERE tenant_id = ${world.tenantId} AND agenda_id = ${agendaId}
    ORDER BY created_at, id
  `) as EventRow[];

  // Plain objects, so a deep comparison does not trip over the driver's result type.
  return rows.map((row) => ({ ...row }));
}

async function agendaIdByTitle(title: string): Promise<string | undefined> {
  const rows = (await world.sql`
    SELECT id FROM awcms_ssk_agendas
    WHERE tenant_id = ${world.tenantId} AND title = ${title}
  `) as { id: string }[];

  return rows[0]?.id;
}

/** A duty order of the agenda, written straight into the database (no duty order screen yet). */
async function seedDutyOrder(
  agendaId: string,
  unitId: string,
  creator: SskActor,
  trackingCode: string,
  status: string
) {
  await world.sql`
    INSERT INTO awcms_ssk_duty_orders
      (tenant_id, tracking_code, unit_id, agenda_id, title, task_text, starts_on, ends_on,
       status, created_by)
    VALUES (${world.tenantId}, ${trackingCode}, ${unitId}, ${agendaId}, 'ST Contoh',
            'Tugas contoh', ${thisMonth(10, "00:00").slice(0, 10)}::date,
            ${thisMonth(10, "00:00").slice(0, 10)}::date, ${status}, ${creator.tenantUserId})
  `;
}

/** Sends a request from the page, the way the screen does, with its own idempotency key. */
async function sendFromPage(
  page: Page,
  method: "GET" | "POST",
  path: string,
  body?: unknown
): Promise<{
  status: number;
  code: string | null;
  message: string | null;
  fields: string[];
}> {
  return page.evaluate(
    async ({ method, path, body, key }) => {
      const response = await fetch(path, {
        method,
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          ...(method === "POST" ? { "Idempotency-Key": key } : {})
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const parsed = (await response.json().catch(() => null)) as {
        error?: {
          code?: string;
          message?: string;
          details?: { fields?: { field?: string }[] };
        };
      } | null;

      return {
        status: response.status,
        code: parsed?.error?.code ?? null,
        message: parsed?.error?.message ?? null,
        fields: (parsed?.error?.details?.fields ?? []).map(
          (entry) => entry.field ?? ""
        )
      };
    },
    { method, path, body, key: crypto.randomUUID() }
  );
}

async function fillAgendaForm(
  page: Page,
  values: {
    title: string;
    starts: string;
    ends: string;
    place: string;
    description?: string;
  }
) {
  // The only unit of the employee is chosen already (TST-001-3).
  await expect(page.locator("#ssk-agenda-unitId option:checked")).toHaveText(
    world.names.pkm1
  );
  await page.locator("#ssk-agenda-title").fill(values.title);
  if (values.description)
    await page.locator("#ssk-agenda-description").fill(values.description);
  await page.locator("#ssk-agenda-startsAt").fill(values.starts);
  await page.locator("#ssk-agenda-endsAt").fill(values.ends);
  await page.locator("#ssk-agenda-locationText").fill(values.place);
}

async function searchFor(page: Page, term: string) {
  await page.locator("#ssk-agendafilter-search").fill(term);
  await page.locator("#ssk-agenda-search").click();
}

test.describe("admin ssk agendas against the real server (issue S1/10)", () => {
  test.skip(
    !seeded,
    "requires a seeded tenant and DATABASE_URL, with the app running on that database"
  );
  test.setTimeout(120_000);

  test("REQ-001 TST-001-1: an employee plans a draft and it appears in the list, stored as theirs", async ({
    page
  }) => {
    const title = `Rapat Koordinasi Contoh ${world.run} 1`;

    await openList(page, employeeA);
    await fillAgendaForm(page, {
      title,
      starts: thisMonth(12, "09:00"),
      ends: thisMonth(12, "11:00"),
      place: "Aula Dinas Contoh",
      description: "Pembahasan jadwal kegiatan triwulan."
    });
    await page.locator("#ssk-agenda-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda disimpan sebagai draf."
    );
    const row = page
      .locator("#ssk-agenda-table tbody tr")
      .filter({ hasText: title });

    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Draf");
    await expect(row).toContainText(world.names.pkm1);

    // The database holds what the screen shows: a draft, version 1, the employee's.
    const id = (await agendaIdByTitle(title))!;

    expect(id).toBeTruthy();
    expect(await agendaOf(id)).toMatchObject({
      unit_id: world.units.pkm1,
      status: "draft",
      row_version: 1,
      created_by: employeeA.tenantUserId
    });
    expect(await eventsOf(id)).toEqual([
      {
        from_status: null,
        to_status: "draft",
        reason: null,
        created_by: employeeA.tenantUserId
      }
    ]);
  });

  test("REQ-001 TST-001-2: an end before the start is refused, the end field is marked and nothing is stored", async ({
    page
  }) => {
    const title = `Rapat Terbalik Contoh ${world.run} 2`;

    await openList(page, employeeA);
    await fillAgendaForm(page, {
      title,
      starts: thisMonth(12, "11:00"),
      ends: thisMonth(12, "09:00"),
      place: "Aula Dinas Contoh"
    });
    await page.locator("#ssk-agenda-submit").click();

    // The screen marks the end field and says why, and sends nothing.
    await expect(page.locator("#ssk-agenda-endsAt")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
    await expect(page.locator("#ssk-agenda-endsAt-error")).toHaveText(
      "Waktu selesai harus setelah waktu mulai."
    );
    await expect(page.locator("#ssk-agenda-startsAt")).not.toHaveAttribute(
      "aria-invalid",
      "true"
    );
    expect(await agendaIdByTitle(title)).toBeUndefined();

    // The server refuses the same request made directly, and names the end field.
    const refused = await sendFromPage(page, "POST", "/api/v1/ssk/agendas", {
      unitId: world.units.pkm1,
      title,
      description: null,
      startsAt: `${thisMonth(12, "11:00")}:00+07:00`,
      endsAt: `${thisMonth(12, "09:00")}:00+07:00`,
      locationText: "Aula Dinas Contoh"
    });

    expect(refused.status).toBe(400);
    expect(refused.code).toBe("VALIDATION_ERROR");
    expect(refused.fields).toContain("endsAt");
    expect(await agendaIdByTitle(title)).toBeUndefined();
  });

  test("REQ-001, REQ-006 TST-001-3, TST-006-3: both forms offer an employee of a division that division alone, although they read the units of the whole dinas", async ({
    page
  }) => {
    const employee = await world.addActor({
      label: "agenda-emp-bidang",
      displayName: `Pegawai Bidang Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
      officeId: world.offices.bidang
    });

    await openList(page, employee);
    await expect(page.locator("#ssk-agenda-unitId option")).toHaveText([
      "Pilih unit",
      world.names.bidang
    ]);
    await expect(page.locator("#ssk-agenda-unitId")).toHaveValue(
      world.units.bidang
    );

    await page.goto("/admin/ssk-duty-orders/new");
    await expect(page.locator("#ssk-dutynew-unitId option")).toHaveText([
      "Pilih unit",
      world.names.bidang
    ]);
    await expect(page.locator("#ssk-dutynew-unitId")).toHaveValue(
      world.units.bidang
    );
  });

  test("REQ-001, REQ-006 TST-001-4, TST-006-4: an employee who works in no unit reads why and who arranges it, instead of the forms", async ({
    page
  }) => {
    const employee = await world.addActor({
      label: "agenda-emp-none",
      displayName: `Pegawai Tanpa Unit Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
      officeId: null
    });
    const arranged =
      "Minta bagian kepegawaian mencatat tempat kerja Anda. Bila sudah tercatat, minta admin lembaga Anda memeriksa pendaftaran unitnya.";

    await openList(page, employee);
    await expect(page.locator("#ssk-agenda-no-unit")).toHaveText(
      `Hari ini Anda tidak tercatat bekerja di unit yang aktif, jadi agenda belum dapat Anda rencanakan. ${arranged}`
    );
    await expect(page.locator("#ssk-agenda-form")).toHaveCount(0);

    await page.goto("/admin/ssk-duty-orders/new");
    await expect(page.locator("#ssk-dutynew-no-unit")).toHaveText(
      `Hari ini Anda tidak tercatat bekerja di unit yang aktif, jadi ST belum dapat Anda buat. ${arranged}`
    );
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);
  });

  test("REQ-001, REQ-005 TST-001-5, TST-005-6: once a unit is closed its draft keeps it, and no duty order is offered for its confirmed agenda", async ({
    page
  }) => {
    const name = world.names.newPustu;
    const units = (await world.sql`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${world.tenantId}, ${world.offices.newPustu}, ${world.offices.newPustu}, 'pustu',
              'puskesmas', ${`PST-${world.run}`}, ${world.admin.tenantUserId})
      RETURNING id
    `) as { id: string }[];
    const unitId = units[0]!.id;
    const employee = await world.addActor({
      label: "agenda-emp-pustu",
      displayName: `Pegawai Pustu Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
      officeId: world.offices.newPustu
    });
    const draft = await seedDraft({
      unitId,
      creator: employee,
      title: `Rapat Pustu Contoh ${world.run} 12`,
      day: 27
    });
    const confirmed = await seedDraft({
      unitId,
      creator: employee,
      title: `Rapat Pustu Contoh ${world.run} 13`,
      day: 28
    });

    await advance(confirmed, "proposed");
    await advance(confirmed, "confirmed");
    await world.sql`
      UPDATE awcms_ssk_units SET status = 'inactive', row_version = row_version + 1
      WHERE tenant_id = ${world.tenantId} AND id = ${unitId}
    `;

    await openDetail(page, employee, draft);
    await page.locator("#ssk-agenda-edit").click();
    await expect(
      page.locator("#ssk-agendaedit-unitId option:checked")
    ).toHaveText(name);
    await page
      .locator("#ssk-agendaedit-title")
      .fill(`Rapat Pustu Ubahan Contoh ${world.run} 12`);
    await page.locator("#ssk-agendaedit-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf disimpan.");
    expect(await agendaOf(draft)).toMatchObject({
      title: `Rapat Pustu Ubahan Contoh ${world.run} 12`,
      unit_id: unitId,
      status: "draft"
    });

    const closed = `${name} sudah tidak aktif, jadi ST baru untuk unit itu tidak dapat dibuat. Bila kegiatannya tetap berjalan, rencanakan di unit yang masih aktif.`;

    await openDetail(page, employee, confirmed);
    await expect(page.locator("#ssk-agenda-next-step")).toHaveText(closed);
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);
    await page.goto(`/admin/ssk-duty-orders/new?agendaId=${confirmed}`);
    await expect(page.locator("#ssk-dutynew-unit-inactive")).toHaveText(closed);
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);

    // The server refuses the same duty order made directly, and names the unit.
    const refused = await sendFromPage(
      page,
      "POST",
      "/api/v1/ssk/duty-orders",
      { unitId, agendaId: confirmed }
    );

    expect(refused).toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: ["unitId"]
    });
  });

  test("REQ-002 TST-002-1: an office holder of the unit confirms a proposal, and the employee, not the officer, is offered the duty order button", async ({
    page
  }) => {
    const title = `Rapat Konfirmasi Contoh ${world.run} 3`;
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 13
    });

    // The employee proposes it from the detail screen, which names the list it is part of.
    await openDetail(page, employeeA, id);
    await expect(page.locator(".admin-breadcrumb li").nth(1)).toHaveText(
      "Agenda"
    );
    await expect(page.locator("#ssk-agenda-confirm")).toHaveCount(0);
    await page.locator("#ssk-agenda-propose").click();
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda diajukan ke pejabat unit."
    );
    expect((await agendaOf(id)).status).toBe("proposed");

    // The head of the unit confirms it.
    await openDetail(page, officerA, id);
    await expect(page.locator("#ssk-agenda-confirm")).toBeEnabled();
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");

    // An officer does not hold `ssk.duty_orders.create` (docs/ssk/spec/access.yaml),
    // so the button is not offered to the one who just confirmed the agenda.
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);

    // The employee who holds the key sees the button, and it points at this agenda.
    await openDetail(page, employeeA, id);
    const create = page.locator("#ssk-agenda-create-duty-order");

    await expect(create).toBeVisible();
    await expect(create).toHaveText("Buat ST");
    await expect(create).toHaveAttribute("href", new RegExp(`${id}$`));

    expect(await agendaOf(id)).toMatchObject({
      status: "confirmed",
      row_version: 3
    });
    expect(await eventsOf(id)).toEqual([
      {
        from_status: null,
        to_status: "draft",
        reason: null,
        created_by: employeeA.tenantUserId
      },
      {
        from_status: "draft",
        to_status: "proposed",
        reason: null,
        created_by: employeeA.tenantUserId
      },
      {
        from_status: "proposed",
        to_status: "confirmed",
        reason: null,
        created_by: officerA.tenantUserId
      }
    ]);
  });

  test("REQ-002 TST-002-2: an officer who wrote the agenda cannot confirm it, on the screen or at the server", async ({
    page
  }) => {
    const title = `Rapat Pejabat Penulis Contoh ${world.run} 4`;
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: officerWriter,
      title,
      day: 14
    });

    await openDetail(page, officerWriter, id);
    await page.locator("#ssk-agenda-propose").click();
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda diajukan ke pejabat unit."
    );

    // The screen shows the button disabled and says why.
    await expect(page.locator("#ssk-agenda-confirm")).toBeDisabled();
    await expect(page.locator("#ssk-agenda-self-note")).toHaveText(
      "Anda membuat agenda ini, jadi pejabat lain di unit ini yang mengonfirmasinya."
    );

    // The server refuses the same attempt made directly, and names the way out.
    const version = (await agendaOf(id)).row_version;
    const refused = await sendFromPage(
      page,
      "POST",
      `/api/v1/ssk/agendas/${id}/confirm`,
      { rowVersion: version }
    );

    expect(refused.status).toBe(403);
    expect(refused.code).toBe("SELF_DECISION");
    expect(refused.message).toMatch(/another authorised officer/);
    expect(await agendaOf(id)).toMatchObject({
      status: "proposed",
      row_version: version
    });

    // The refusal was audited with identifiers only.
    const audited = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_audit_events
      WHERE tenant_id = ${world.tenantId} AND action = 'ssk.agenda.decision_refused'
        AND resource_id = ${id}
    `) as { n: number }[];

    expect(audited[0]!.n).toBeGreaterThanOrEqual(1);

    // Another officer of the unit can confirm it.
    await openDetail(page, officerA, id);
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");
    expect((await agendaOf(id)).status).toBe("confirmed");
  });

  test("REQ-002, REQ-082 TST-002-3, TST-002-4, TST-082-2, TST-082-3: the proposal waits on the officer's home screen, returned it waits on the employee's with the reason, and the officer still reads it when it comes back", async ({
    page
  }) => {
    const title = `Rapat Dikembalikan Contoh ${world.run} 8`;
    const reason = "Mohon lengkapi:\n1. tempat kegiatan\n2. pelaksana";
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 16
    });
    const notice = page.locator("#ssk-agenda-reason");

    await advance(id, "proposed");
    await openFromHome(page, officerA, "Periksa", { id, title });
    await expect(notice).toHaveCount(0);
    await page.locator("#ssk-agenda-return").click();
    await page.locator("#ssk-reason-reason").fill(reason);
    await page.locator("#ssk-reason-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda dikembalikan menjadi draf."
    );

    // The employee sees in the list which draft came back, and in the detail why.
    await openList(page, employeeA);
    await searchFor(page, title);
    await expect(
      page.locator("#ssk-agenda-table tbody tr").filter({ hasText: title })
    ).toContainText("Dikembalikan");
    await openFromHome(page, employeeA, "Perbaiki", { id, title });
    await expect(notice).toContainText("Dikembalikan pejabat unit pada");
    expect(await notice.innerText()).toContain(`Alasan: ${reason}`);

    // They change the draft and propose it again; the officer reads what was asked for.
    await page.locator("#ssk-agenda-edit").click();
    await page
      .locator("#ssk-agendaedit-locationText")
      .fill("Aula Contoh, lantai 2");
    await page.locator("#ssk-agendaedit-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Draf disimpan.");
    await page.locator("#ssk-agenda-propose").click();
    await expect(page.locator("#ssk-flash")).toHaveText(
      "Agenda diajukan ke pejabat unit."
    );

    await openDetail(page, officerA, id);
    expect(await notice.innerText()).toContain(`Alasan: ${reason}`);
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");
    await expect(notice).toHaveCount(0);
  });

  test("REQ-002, REQ-003 TST-002-5, TST-003-4: the acting head of unit A who works in unit B finds the proposal on the home screen and confirms it, and reads nothing of unit A once the term has ended early", async ({
    page
  }) => {
    const title = `Rapat Plh Contoh ${world.run} 9`;
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 24
    });
    const acting = await world.addActor({
      label: "agenda-acting",
      displayName: `Pejabat Plh Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_pejabat", keys: OFFICER_KEYS }],
      officeId: world.offices.pkm2
    });
    const term = await seedActingHead(acting, "SK Contoh E2E 03");

    await advance(id, "proposed");
    await openFromHome(page, acting, "Periksa", { id, title });
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");
    expect((await eventsOf(id)).at(-1)).toEqual({
      from_status: "proposed",
      to_status: "confirmed",
      reason: null,
      created_by: acting.tenantUserId
    });

    await openList(page, acting);
    await searchFor(page, title);
    await expect(
      page.locator("#ssk-agenda-table tbody tr").filter({ hasText: title })
    ).toContainText(world.names.pkm1);

    await world.sql`
      UPDATE awcms_ssk_office_holders
      SET revoked_at = now(), revoke_reason = 'Pejabat definitif kembali bertugas.'
      WHERE id = ${term}
    `;
    await page.goto(`/admin/ssk-agendas/${id}`);
    await expect(page.locator("#ssk-agenda-load-error")).toHaveText(
      "Data tidak ditemukan."
    );
  });

  test("REQ-002 TST-002-6: an official who works in unit A and holds no office there reads who decides, and gets no buttons", async ({
    page
  }) => {
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title: `Rapat Tanpa Jabatan Contoh ${world.run} 10`,
      day: 25
    });
    const official = await world.addActor({
      label: "agenda-no-office",
      displayName: `Pejabat Tanpa Jabatan Contoh ${world.run}`,
      roles: [{ roleCode: "ssk_pejabat", keys: OFFICER_KEYS }],
      officeId: world.offices.pkm1
    });

    await advance(id, "proposed");
    await openDetail(page, official, id);
    await expect(page.locator("#ssk-agenda-next-step")).toHaveText(
      `Hanya pejabat yang berwenang di ${world.names.pkm1} yang dapat memutuskan agenda ini.`
    );
    await expect(page.locator("#ssk-agenda-actions button")).toHaveCount(0);

    // The server refuses the same decision made directly.
    const refused = await sendFromPage(
      page,
      "POST",
      `/api/v1/ssk/agendas/${id}/confirm`,
      { rowVersion: (await agendaOf(id)).row_version }
    );

    expect(refused).toMatchObject({ status: 403, code: "NOT_OFFICE_HOLDER" });
    expect((await agendaOf(id)).status).toBe("proposed");
  });

  test("REQ-005 TST-005-5: an acting head who is an employee of unit B confirms an agenda of unit A, and its duty order is left to the employees of unit A", async ({
    page
  }) => {
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title: `Rapat Plh Pegawai Contoh ${world.run} 11`,
      day: 26
    });
    const acting = await world.addActor({
      label: "agenda-acting-writer",
      displayName: `Pejabat Plh Pegawai Contoh ${world.run}`,
      roles: [
        { roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS },
        { roleCode: "ssk_pejabat", keys: OFFICER_KEYS }
      ],
      officeId: world.offices.pkm2
    });
    const whose = `Anda tidak bekerja di ${world.names.pkm1}, jadi ST dari agenda ini dibuat pegawai unit itu.`;

    await seedActingHead(acting, "SK Contoh E2E 04");
    await advance(id, "proposed");
    await openDetail(page, acting, id);
    await page.locator("#ssk-agenda-confirm").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dikonfirmasi.");
    await expect(page.locator("#ssk-agenda-next-step")).toHaveText(whose);
    await expect(page.locator("#ssk-agenda-create-duty-order")).toHaveCount(0);

    // The link to the form, as a colleague may send it, says the same.
    await page.goto(`/admin/ssk-duty-orders/new?agendaId=${id}`);
    await expect(page.locator("#ssk-dutynew-other-unit")).toHaveText(whose);
    await expect(page.locator("#ssk-dutynew-form")).toHaveCount(0);

    // An employee of unit A goes from the agenda to the form.
    await openDetail(page, employeeA, id);
    await page.locator("#ssk-agenda-create-duty-order").click();
    await expect(page.locator("#ssk-dutynew-form")).toBeVisible();
    await expect(page.locator("#ssk-dutynew-unit-fixed")).toContainText(
      world.names.pkm1
    );
  });

  test("REQ-003 TST-003-1: an employee of unit A sees the three agendas of unit A and none of the two of unit B", async ({
    page
  }) => {
    const token = `Sebaran ${world.run}`;
    const titlesA = [1, 2, 3].map((n) => `Agenda A${n} Contoh ${token}`);
    const titlesB = [1, 2].map((n) => `Agenda B${n} Contoh ${token}`);

    for (const [index, title] of titlesA.entries()) {
      await seedDraft({
        unitId: world.units.pkm1,
        creator: employeeA,
        title,
        day: 15 + index
      });
    }
    for (const [index, title] of titlesB.entries()) {
      await seedDraft({
        unitId: world.units.pkm2,
        creator: employeeB,
        title,
        day: 18 + index
      });
    }

    const stored = (await world.sql`
      SELECT count(*)::int AS n FROM awcms_ssk_agendas
      WHERE tenant_id = ${world.tenantId} AND title LIKE ${`%${token}`}
    `) as { n: number }[];

    expect(stored[0]!.n).toBe(5);

    await openList(page, employeeA);
    await searchFor(page, token);
    const rows = page.locator("#ssk-agenda-table tbody tr");

    await expect(rows).toHaveCount(3);
    for (const title of titlesA) {
      await expect(rows.filter({ hasText: title })).toHaveCount(1);
    }
    for (const title of titlesB) {
      await expect(page.getByText(title)).toHaveCount(0);
    }
    for (const unit of await rows
      .locator("td:nth-child(2)")
      .allTextContents()) {
      expect(unit).toBe(world.names.pkm1);
    }

    // The same month for an employee of unit B shows the other two.
    await openList(page, employeeB);
    await searchFor(page, token);
    await expect(page.locator("#ssk-agenda-table tbody tr")).toHaveCount(2);
    await expect(page.getByText(titlesA[0]!)).toHaveCount(0);

    // An agenda of another unit is not found, the same answer as one that does not exist.
    const otherId = (await agendaIdByTitle(titlesB[0]!))!;

    await openList(page, employeeA);
    const hidden = await sendFromPage(
      page,
      "GET",
      `/api/v1/ssk/agendas/${otherId}`
    );

    expect(hidden.status).toBe(404);
    await signIn(page, employeeA);
    await page.goto(`/admin/ssk-agendas/${otherId}`);
    await expect(page.locator("#ssk-agenda-load-error")).toHaveText(
      "Data tidak ditemukan."
    );
  });

  test("REQ-003 TST-003-2: a keyword that matches nothing shows the no-results state with a way to clear it", async ({
    page
  }) => {
    const title = `Agenda Pencarian Contoh ${world.run} 5`;

    await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 20
    });

    await openList(page, employeeA);
    await searchFor(page, `tidak-ada-${world.run}-zzz`);

    await expect(page.locator("#ssk-agenda-body")).toContainText(
      "Tidak ada agenda yang cocok dengan pencarian Anda."
    );
    await expect(page.locator("#ssk-agenda-table")).toHaveCount(0);
    const clear = page.locator("#ssk-agenda-clear-search-empty");

    await expect(clear).toHaveText("Hapus pencarian");
    await clear.click();

    // Cleared: the list is back, and the seeded agenda is in it.
    await expect(page.locator("#ssk-agendafilter-search")).toHaveValue("");
    await expect(page.locator("#ssk-agenda-clear-search-empty")).toHaveCount(0);
    await searchFor(page, title);
    await expect(
      page.locator("#ssk-agenda-table tbody tr").filter({ hasText: title })
    ).toHaveCount(1);
  });

  test("REQ-004 TST-004-1, TST-004-3: a confirmed agenda with no duty order is cancelled with a reason, which is stored and which its author reads", async ({
    page
  }) => {
    const title = `Agenda Batal Contoh ${world.run} 6`;
    const reason = "Kegiatan dipindahkan ke bulan berikutnya.";
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 21
    });

    await advance(id, "proposed");
    await advance(id, "confirmed");

    await openDetail(page, officerA, id);
    await page.locator("#ssk-agenda-cancel").click();
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();

    // A reason that is too short is refused before anything is sent.
    await page.locator("#ssk-reason-reason").fill("Batal");
    await page.locator("#ssk-reason-submit").click();
    await expect(page.locator("#ssk-reason-reason-error")).toHaveText(
      "Isi alasan 10 sampai 1000 karakter."
    );
    expect((await agendaOf(id)).status).toBe("confirmed");

    await page.locator("#ssk-reason-reason").fill(reason);
    await page.locator("#ssk-reason-submit").click();

    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dibatalkan.");
    await expect(page.locator("#ssk-agenda-cancel")).toHaveCount(0);
    await expect(page.locator("#ssk-agenda-summary")).toContainText(
      "Dibatalkan"
    );

    expect((await agendaOf(id)).status).toBe("cancelled");
    const events = await eventsOf(id);

    expect(events.at(-1)).toEqual({
      from_status: "confirmed",
      to_status: "cancelled",
      reason,
      created_by: officerA.tenantUserId
    });

    await openDetail(page, employeeA, id);
    await expect(page.locator("#ssk-agenda-reason")).toContainText(
      "Dibatalkan pejabat unit pada"
    );
    await expect(page.locator("#ssk-agenda-reason")).toContainText(
      `Alasan: ${reason}`
    );
  });

  test("REQ-004 TST-004-2: an agenda with a duty order in review cannot be cancelled, and the refusal names its tracking code", async ({
    page
  }) => {
    const title = `Agenda Bersurat Contoh ${world.run} 7`;
    const code = `CONTOH/E2E/${world.run}/AG`;
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 22
    });

    await advance(id, "proposed");
    await advance(id, "confirmed");
    await seedDutyOrder(id, world.units.pkm1, employeeA, code, "in_review");

    await openDetail(page, officerA, id);
    await expect(page.locator("#ssk-agenda-orders")).toHaveText(
      "Surat Tugas aktif: 1"
    );
    await page.locator("#ssk-agenda-cancel").click();
    await page
      .locator("#ssk-reason-reason")
      .fill("Kegiatan ditiadakan karena anggaran.");
    await page.locator("#ssk-reason-submit").click();

    await expect(page.locator("#ssk-reason-summary")).toContainText(code);
    await expect(page.locator("#ssk-reason-summary")).toContainText(
      "Agenda ini masih memiliki Surat Tugas aktif"
    );
    await expect(page.locator("#ssk-reason-dialog")).toBeVisible();
    expect(await agendaOf(id)).toMatchObject({
      status: "confirmed",
      row_version: 3
    });

    // Once the letter is rejected it no longer blocks the agenda.
    await world.sql`
      UPDATE awcms_ssk_duty_orders SET status = 'rejected'
      WHERE tenant_id = ${world.tenantId} AND tracking_code = ${code}
    `;
    await page.locator("#ssk-reason-submit").click();
    await expect(page.locator("#ssk-flash")).toHaveText("Agenda dibatalkan.");
    expect((await agendaOf(id)).status).toBe("cancelled");
  });

  test("the controls follow the permissions: a reader sees no form, an outsider is turned away, an employee cannot confirm", async ({
    page
  }) => {
    const title = `Agenda Izin Contoh ${world.run} 8`;
    const id = await seedDraft({
      unitId: world.units.pkm1,
      creator: employeeA,
      title,
      day: 23
    });

    await advance(id, "proposed");

    // A reader holds `ssk.agendas.read` only: the list, no form to plan an agenda.
    await openList(page, readerA);
    await expect(page.locator("#ssk-agenda-form")).toHaveCount(0);
    await searchFor(page, title);
    await expect(
      page.locator("#ssk-agenda-table tbody tr").filter({ hasText: title })
    ).toHaveCount(1);
    await openDetail(page, readerA, id);
    await expect(page.locator("#ssk-agenda-actions button")).toHaveCount(0);

    // An employee who did not write it holds no `approve`: no confirm control, and the
    // server refuses the same request made directly.
    await openDetail(page, employeeA, id);
    await expect(page.locator("#ssk-agenda-confirm")).toHaveCount(0);
    const version = (await agendaOf(id)).row_version;
    const refused = await sendFromPage(
      page,
      "POST",
      `/api/v1/ssk/agendas/${id}/confirm`,
      { rowVersion: version }
    );

    expect(refused.status).toBe(403);
    expect((await agendaOf(id)).status).toBe("proposed");

    // Somebody with no `ssk.*` permission is turned away at the page and at the API.
    await signIn(page, world.outsider);
    await page.goto("/admin/ssk-agendas");
    await expect(page.locator("#ssk-agendas-denied")).toHaveText(
      "Anda tidak berwenang melihat agenda."
    );
    await expect(page.locator("#ssk-agenda-root")).toHaveCount(0);
    const denied = await sendFromPage(page, "GET", "/api/v1/ssk/agendas");

    expect(denied.status).toBe(403);
  });
});
