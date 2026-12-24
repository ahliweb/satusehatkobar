/**
 * Rule 13 of docs/ssk/ux.md for the dialogs that ask for a reason or a date (issue
 * S1/35): the reader may close such a dialog while its request runs. A refusal that
 * comes after that is told on the page and says what did not happen; and on a list,
 * where the dialog may have been opened for another row since, the answer about the
 * first row leaves that dialog alone. The panels below the letters of a duty order,
 * which are part of the page, follow the same rule. The forms that a success empties or
 * takes away stand still instead: the answer finds the form with what was sent, and
 * nothing can be typed that the success would throw away.
 *
 * The answer is held back with a route, so the order of the events is certain.
 */
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";
import { expectCleanPastes, expectInView, hold, pressAt } from "./helpers";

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
const REASON = "Alasan contoh yang cukup panjang.";
const DAY = "2027-04-01";
const RATE = "Terlalu banyak permintaan. Coba lagi sebentar.";

const UNIT = {
  id: ID(101),
  name: "Bidang Contoh A",
  orgLevel: "dinas",
  letterCode: "BID-A"
};
const AGENDA = {
  id: ID(201),
  unit: UNIT,
  title: "Supervisi imunisasi di Puskesmas Contoh 1",
  description: null,
  startsAt: "2027-02-08T01:00:00Z",
  endsAt: "2027-02-09T08:00:00Z",
  locationText: "Puskesmas Contoh 1",
  regionCode: null,
  status: "proposed",
  activeDutyOrders: 0,
  createdByMe: false,
  mayDecide: true,
  mayCreateDutyOrder: true,
  unitActive: true,
  rowVersion: 3
};
const ORDER = {
  id: ID(501),
  trackingCode: "ST-7K3QF",
  unit: UNIT,
  agendaId: AGENDA.id,
  title: AGENDA.title,
  taskText: "Melaksanakan supervisi pencatatan imunisasi.",
  basisText: null,
  startsOn: "2027-02-12",
  endsOn: "2027-02-14",
  members: [],
  destinations: [],
  hasCost: false,
  status: "draft",
  currentRound: 0,
  activeStep: null,
  createdByMe: true,
  rowVersion: 2
};
const POLICY = {
  id: ID(852),
  orgLevel: "dinas",
  version: 2,
  status: "draft",
  effectiveFrom: null,
  draftedByMe: false,
  steps: [
    {
      stepNo: 1,
      roleKey: "final_approver",
      unitSource: "institution",
      condition: "always",
      isFinal: true,
      maxWaitWorkDays: null
    }
  ]
};
const TEMPLATE = {
  id: ID(872),
  documentType: "st",
  version: 2,
  status: "draft",
  legalBasis: "Perbup 7/2025, Lampiran I",
  signerTitle: null,
  effectiveFrom: null,
  draftedByMe: false,
  blocks: [{ kind: "heading", text: "SURAT TUGAS" }]
};
const HOLDER = {
  id: ID(701),
  unitId: UNIT.id,
  unitName: UNIT.name,
  roleKey: "unit_head",
  roleLabel: "Kepala Bidang Contoh A",
  tenantUserId: ID(905),
  holderName: "Pejabat Contoh 01",
  capacity: "definitive",
  decreeRef: "CONTOH-SK-01",
  effectiveFrom: "2027-01-01T00:00:00Z",
  effectiveTo: null,
  revokedAt: null
};

const TASK = {
  id: ID(601),
  dutyOrder: {
    id: ORDER.id,
    trackingCode: ORDER.trackingCode,
    title: ORDER.title,
    unitName: UNIT.name,
    startsOn: ORDER.startsOn,
    endsOn: ORDER.endsOn,
    memberCount: 0,
    hasCost: false,
    status: "in_review",
    activeRoleLabel: null
  },
  stepNo: 1,
  roleLabel: "Kepala Bidang Contoh A",
  openedAt: "2027-02-01T03:12:00Z",
  isLate: false,
  contentSha256: "a".repeat(64),
  hasOverlapWarning: false
};

const AGENDAS = "/api/v1/ssk/agendas";
const TASKS = "/api/v1/ssk/approval-tasks";
const ORDERS = "/api/v1/ssk/duty-orders";
const POLICIES = "/api/v1/ssk/approval-policies";
const TEMPLATES = "/api/v1/ssk/document-templates";
const HOLDERS = "/api/v1/ssk/office-holders";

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

const answerWith = (page: Page, path: string, data: unknown) =>
  answerNext(page, "GET", path, 200, { success: true, data });

/** A list with two rows, for the first read and for the one after a change. */
async function answerList(page: Page, path: string, items: unknown[]) {
  for (const _ of [1, 2]) {
    await answerWith(page, path, { items, nextCursor: null });
  }
}

type Asked = {
  name: string;
  /** Opens the page; a list shows two rows. */
  open: (page: Page) => Promise<unknown>;
  /** The button that opens the dialog, and the one of another row of a list. */
  button: string;
  other?: string;
  /** The ids of the dialog start with this. */
  dialog: string;
  field: string;
  value: string;
  path: string;
  /** What the page says once the change is made, where, and once it is refused. */
  flash?: string;
  done?: string;
  refused: string;
};

const DIALOGS: Asked[] = [
  {
    name: "returning an agenda",
    open: async (page) => {
      await answerWith(page, `${AGENDAS}/${AGENDA.id}`, AGENDA);
      await page.goto(`${harness.origin}/agenda?id=${AGENDA.id}`);
    },
    button: "#ssk-agenda-return",
    dialog: "ssk-reason",
    field: "reason",
    value: REASON,
    path: `${AGENDAS}/${AGENDA.id}/return`,
    refused: `Agenda tidak dikembalikan. ${RATE}`
  },
  {
    name: "cancelling an agenda",
    open: async (page) => {
      await answerWith(page, `${AGENDAS}/${AGENDA.id}`, AGENDA);
      await page.goto(`${harness.origin}/agenda?id=${AGENDA.id}`);
    },
    button: "#ssk-agenda-cancel",
    dialog: "ssk-reason",
    field: "reason",
    value: REASON,
    path: `${AGENDAS}/${AGENDA.id}/cancel`,
    refused: `Agenda tidak dibatalkan. ${RATE}`
  },
  {
    name: "cancelling a duty order",
    open: async (page) => {
      await answerWith(page, `${ORDERS}/${ORDER.id}`, ORDER);
      await page.goto(`${harness.origin}/duty-order?id=${ORDER.id}`);
    },
    button: "#ssk-duty-cancel-open",
    dialog: "ssk-cancel",
    field: "reason",
    value: REASON,
    path: `${ORDERS}/${ORDER.id}/cancel`,
    refused: `ST tidak dibatalkan. ${RATE}`
  },
  {
    name: "publishing an approval flow",
    open: async (page) => {
      await answerList(page, POLICIES, [
        POLICY,
        { ...POLICY, id: ID(853), orgLevel: "puskesmas" }
      ]);
      await page.goto(`${harness.origin}/policies?today=2027-02-01`);
    },
    button: `[data-ssk-publish-policy="${POLICY.id}"]`,
    other: `[data-ssk-publish-policy="${ID(853)}"]`,
    dialog: "ssk-publish",
    field: "effectiveFrom",
    value: DAY,
    path: `${POLICIES}/${POLICY.id}/publish`,
    flash: "#ssk-flash",
    done: "Versi diterbitkan.",
    refused: `Versi 2 (Dinas kesehatan) tidak diterbitkan. ${RATE}`
  },
  {
    name: "publishing a letter template",
    open: async (page) => {
      await answerList(page, TEMPLATES, [
        TEMPLATE,
        { ...TEMPLATE, id: ID(873), documentType: "spd" }
      ]);
      await page.goto(`${harness.origin}/templates?today=2027-02-01`);
    },
    button: `[data-ssk-publish-template="${TEMPLATE.id}"]`,
    other: `[data-ssk-publish-template="${ID(873)}"]`,
    dialog: "ssk-publish",
    field: "effectiveFrom",
    value: DAY,
    path: `${TEMPLATES}/${TEMPLATE.id}/publish`,
    flash: "#ssk-flash",
    done: "Versi diterbitkan.",
    refused: `Versi 2 (Surat Tugas (ST)) tidak diterbitkan. ${RATE}`
  },
  {
    name: "ending the term of an official",
    open: async (page) => {
      await answerList(page, HOLDERS, [
        HOLDER,
        { ...HOLDER, id: ID(702), holderName: "Pejabat Contoh 02" }
      ]);
      await page.goto(`${harness.origin}/`);
    },
    button: `[data-ssk-revoke="${HOLDER.id}"]`,
    other: `[data-ssk-revoke="${ID(702)}"]`,
    dialog: "ssk-revoke",
    field: "reason",
    value: REASON,
    path: `${HOLDERS}/${HOLDER.id}/revoke`,
    flash: "#ssk-holders-flash",
    done: "Masa jabatan diakhiri.",
    refused: `Masa jabatan Pejabat Contoh 01 tidak diakhiri. ${RATE}`
  }
];

/** Sends the request of the dialog, holds its answer back and closes the dialog. */
async function sendAndClose(page: Page, asked: Asked) {
  const release = await hold(page, asked.path);

  await asked.open(page);
  await page.locator(asked.button).click();
  await page.locator(`#${asked.dialog}-${asked.field}`).fill(asked.value);
  await page.locator(`#${asked.dialog}-submit`).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(`#${asked.dialog}-dialog`)).toBeHidden();

  return release;
}

const refuse = (page: Page, path: string) =>
  answerNext(page, "POST", path, 429, {
    success: false,
    error: { code: "RATE_LIMITED", message: "Pesan server." }
  });

for (const asked of DIALOGS) {
  test.describe(`${asked.name}, answered after the dialog was closed`, () => {
    const dialog = `#${asked.dialog}-dialog`;
    const submit = `#${asked.dialog}-submit`;
    const field = `#${asked.dialog}-${asked.field}`;
    const refusal = (page: Page) =>
      page.getByRole("alert").filter({ hasText: asked.refused });

    test("a refusal is told on the page until the dialog opens again", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await refuse(page, asked.path);
      release();
      await expectInView(refusal(page));
      await expect(page.locator(dialog)).toBeHidden();

      await page.locator(asked.button).click();
      await expect(refusal(page)).toBeHidden();
    });

    test("a refusal shows in the dialog when it was opened again for the same record", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await page.locator(asked.button).click();
      await refuse(page, asked.path);
      release();
      await expect(page.locator(`#${asked.dialog}-summary`)).toContainText(
        RATE
      );
      await page.keyboard.press("Escape");
      await expect(refusal(page)).toBeHidden();
    });

    if (asked.other === undefined) return;
    const other = asked.other;

    test("a refusal waits until the dialog of another row is closed", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await page.locator(other).click();
      await page.locator(field).fill(asked.value);
      await refuse(page, asked.path);
      release();
      await expect(page.locator(submit)).toBeEnabled();
      await expect(page.locator(`#${asked.dialog}-summary`)).toBeHidden();
      await expect(page.locator(field)).toHaveValue(asked.value);
      await expect(refusal(page)).toBeHidden();

      await page.keyboard.press("Escape");
      await expect(refusal(page)).toBeVisible();
    });

    test("a change that was made leaves the dialog of another row open and usable", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await page.locator(other).click();
      await page.locator(field).fill(asked.value);
      release();
      await expect(page.locator(submit)).toBeEnabled();
      await expect(page.locator(dialog)).toBeVisible();
      await expect(page.locator(field)).toHaveValue(asked.value);

      await page.locator(submit).click();
      await expect(page.locator(dialog)).toBeHidden();
      await expect
        .poll(async () => {
          const log = await page.request.get(`${harness.origin}/__harness/log`);

          return ((await log.json()) as HarnessRequest[]).filter(
            ({ method }) => method === "POST"
          ).length;
        })
        .toBe(2);
    });

    test("a change that was made is told once the dialog of another row is closed", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await page.locator(other).click();
      release();
      await expect(page.locator(submit)).toBeEnabled();
      // Below an open dialog nobody sees it, and a screen reader is not told.
      await expect(page.locator(asked.flash!)).toBeHidden();

      await page.keyboard.press("Escape");
      await expect(page.locator(asked.flash!)).toHaveText(asked.done!);
      await expect(page.locator(asked.flash!)).toBeVisible();
    });

    test("a refusal stands beside what the dialog of another row did", async ({
      page
    }) => {
      const release = await sendAndClose(page, asked);

      await page.locator(other).click();
      await page.locator(field).fill(asked.value);
      await refuse(page, asked.path);
      release();
      await expect(page.locator(submit)).toBeEnabled();
      await page.locator(submit).click();
      await expect(refusal(page)).toBeVisible();
      await expect(page.locator(asked.flash!)).toHaveText(asked.done!);
    });
  });
}

test("the page ends with what was done last, not with an earlier answer that waited for the dialog", async ({
  page
}) => {
  const release = await hold(page, `${AGENDAS}/${AGENDA.id}/confirm`);

  await answerWith(page, `${AGENDAS}/${AGENDA.id}`, AGENDA);
  await page.goto(`${harness.origin}/agenda?id=${AGENDA.id}`);
  await page.locator("#ssk-agenda-confirm").click();
  await page.locator("#ssk-agenda-cancel").click();
  await page.locator("#ssk-reason-reason").fill(REASON);
  release();
  // The agenda is confirmed below the open dialog, and then cancelled.
  await expect(page.locator("#ssk-agenda-confirm")).toHaveCount(0);
  await page.locator("#ssk-reason-submit").click();
  await expect(page.locator("#ssk-reason-dialog")).toBeHidden();
  await expect(page.locator("#ssk-reason-submit")).toBeEnabled();
  await expect(page.locator("#ssk-flash")).toHaveText("Agenda dibatalkan.");
});

/* ---------------------------------------------------- the panels below the letters (not dialogs) */

const LETTERS = "/api/v1/ssk/documents";
const LETTER = {
  id: ID(601),
  dutyOrderId: ORDER.id,
  memberId: null,
  documentType: "st",
  number: "CONTOH/094/001/2027",
  datedOn: "2027-02-10",
  templateVersion: 1,
  status: "issued",
  revokeReason: null,
  signedFile: null,
  replacement: null
};

async function openLetters(page: Page) {
  await answerWith(page, `${ORDERS}/${ORDER.id}`, {
    ...ORDER,
    status: "issued"
  });
  for (const _ of [1, 2]) {
    await answerWith(page, `${ORDERS}/${ORDER.id}/documents`, {
      documents: [
        LETTER,
        { ...LETTER, id: ID(602), number: "CONTOH/094/002/2027" }
      ]
    });
  }
  await page.goto(`${harness.origin}/document-order?id=${ORDER.id}`);
  await expect(page.locator("#ssk-doc-table")).toBeVisible();
}

const PANELS = [
  {
    name: "revoking a letter",
    open: (id: string) => `[data-ssk-revoke="${id}"]`,
    form: "ssk-doc-revoke",
    send: "#ssk-doc-revoke-send",
    path: `${LETTERS}/${LETTER.id}/revoke`,
    fill: (page: Page) => page.locator("#ssk-doc-reason").fill(REASON),
    refusal: "#ssk-doc-revoke-summary",
    kept: { field: "#ssk-doc-reason", value: REASON },
    refused: `Surat ${LETTER.number} tidak dicabut. ${RATE}`,
    done: "Surat dicabut"
  },
  {
    name: "uploading a signed file",
    open: (id: string) => `[data-ssk-upload="${id}"]`,
    form: "ssk-doc-upload",
    send: "#ssk-doc-upload-send",
    path: `${LETTERS}/${LETTER.id}/signed-files`,
    // Whatever is wrong with the file is told at its field.
    refusal: "#ssk-doc-file-error",
    kept: { field: "#ssk-doc-file", value: "C:\\fakepath\\contoh.pdf" },
    fill: (page: Page) =>
      page.locator("#ssk-doc-file").setInputFiles({
        name: "contoh.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.7\n%%EOF\n")
      }),
    refused: `Berkas untuk ${LETTER.number} tidak tersimpan. ${RATE}`,
    done: "sedang diperiksa"
  }
];

for (const panel of PANELS) {
  test.describe(`${panel.name}, answered after its panel was closed`, () => {
    test("a refusal is told on the page, and the panel of another letter stays as it is", async ({
      page
    }) => {
      const release = await hold(page, panel.path);

      await openLetters(page);
      await page.locator(panel.open(LETTER.id)).click();
      await panel.fill(page);
      await page.locator(panel.send).click();
      await page.locator(`[data-ssk-revoke="${ID(602)}"]`).click();
      await page.locator("#ssk-doc-reason").fill("Isian untuk surat lain.");
      await refuse(page, panel.path);
      release();

      await expect(
        page.getByRole("alert").filter({ hasText: panel.refused })
      ).toBeVisible();
      await expect(page.locator("#ssk-doc-reason")).toHaveValue(
        "Isian untuk surat lain."
      );
    });

    test("a change that was made leaves the panel of another letter as it is", async ({
      page
    }) => {
      const release = await hold(page, panel.path);

      await openLetters(page);
      await page.locator(panel.open(LETTER.id)).click();
      await panel.fill(page);
      await page.locator(panel.send).click();
      await page.locator(`[data-ssk-revoke="${ID(602)}"]`).click();
      await page.locator("#ssk-doc-reason").fill("Isian untuk surat lain.");
      release();

      await expect(page.locator("#ssk-doc-flash")).toContainText(panel.done);
      await expect(page.locator("#ssk-doc-reason")).toHaveValue(
        "Isian untuk surat lain."
      );
    });
  });
}

/* ---------------------------------------------------- the forms of the units page */

const UNITS = "/api/v1/ssk/units";
const HEALTH_CENTER = ID(102);

const at = (path: string) => (page: Page) =>
  page.goto(`${harness.origin}${path}`);

const WORK_AREA = {
  name: "a work area",
  open: at("/"),
  method: "PUT",
  path: `${UNITS}/${HEALTH_CENTER}/service-areas`,
  form: "ssk-areas",
  fill: async (page: Page) => {
    await page.locator(`[data-ssk-areas="${HEALTH_CENTER}"]`).click();
    await expect(page.locator("#ssk-areas-form")).toBeVisible();
  },
  goOn: (page: Page) => page.locator("#ssk-areas-unit").press("ArrowUp"),
  kept: { field: "#ssk-areas-unit", value: HEALTH_CENTER }
};

type Sent = {
  name: string;
  open: (page: Page) => Promise<unknown>;
  method: string;
  path: string;
  /** The ids of the form start with this. */
  form: string;
  /** The button and the place of the refusal, where the form names them differently. */
  send?: string;
  refusal?: string;
  fill: (page: Page) => Promise<void>;
  /** What the reader does while the request runs. */
  goOn: (page: Page) => Promise<void>;
  kept: { field: string; value: string };
};

const FORMS: Sent[] = [
  {
    name: "a unit",
    open: at("/"),
    method: "PATCH",
    path: `${UNITS}/${UNIT.id}`,
    form: "ssk-unit",
    fill: async (page: Page) => {
      await page.locator(`[data-ssk-edit-unit="${UNIT.id}"]`).click();
      await page.locator("#ssk-unit-letterCode").fill("CONTOH-1");
    },
    goOn: (page: Page) =>
      pressAt(page, page.locator(`[data-ssk-edit-unit="${HEALTH_CENTER}"]`)),
    kept: { field: "#ssk-unit-letterCode", value: "CONTOH-1" }
  },
  {
    name: "an official",
    open: at("/"),
    method: "POST",
    path: HOLDERS,
    form: "ssk-holder",
    fill: async (page: Page) => {
      await page.locator("#ssk-holder-unitId").selectOption(UNIT.id);
      await page.locator("#ssk-holder-userSearch").fill("Pegawai");
      await page.locator("#ssk-holder-tenantUserId").selectOption(ID(905));
      await page.locator("#ssk-holder-decreeRef").fill("CONTOH-SK-01");
      await page.locator("#ssk-holder-effectiveFrom").fill(DAY);
    },
    goOn: (page: Page) => page.locator("#ssk-holder-decreeRef").press("9"),
    kept: { field: "#ssk-holder-decreeRef", value: "CONTOH-SK-01" }
  },
  WORK_AREA,
  {
    ...WORK_AREA,
    name: "a work area, left from the list of units,",
    goOn: (page: Page) =>
      pressAt(page, page.locator(`[data-ssk-areas="${UNIT.id}"]`))
  },
  {
    name: "a new agenda",
    open: at("/agendas?today=2027-02-01"),
    method: "POST",
    path: AGENDAS,
    form: "ssk-agenda",
    fill: async (page) => {
      await page.locator("#ssk-agenda-unitId").selectOption({ index: 1 });
      await page.locator("#ssk-agenda-title").fill("Kegiatan contoh");
      await page.locator("#ssk-agenda-startsAt").fill("2027-02-08T08:00");
      await page.locator("#ssk-agenda-endsAt").fill("2027-02-08T12:00");
      await page.locator("#ssk-agenda-locationText").fill("Ruang contoh");
    },
    goOn: (page) => page.locator("#ssk-agenda-title").press("9"),
    kept: { field: "#ssk-agenda-title", value: "Kegiatan contoh" }
  },
  {
    name: "a draft of an agenda",
    open: async (page) => {
      await answerWith(page, `${AGENDAS}/${AGENDA.id}`, {
        ...AGENDA,
        status: "draft",
        createdByMe: true
      });
      await at(`/agenda?id=${AGENDA.id}`)(page);
    },
    method: "PATCH",
    path: `${AGENDAS}/${AGENDA.id}`,
    form: "ssk-agendaedit",
    fill: async (page) => {
      await page.locator("#ssk-agenda-edit").click();
      await page.locator("#ssk-agendaedit-title").fill("Kegiatan contoh");
    },
    goOn: (page) => page.locator("#ssk-agendaedit-title").press("9"),
    kept: { field: "#ssk-agendaedit-title", value: "Kegiatan contoh" }
  },
  {
    name: "an approval flow",
    open: at("/policies?today=2027-02-01"),
    method: "POST",
    path: POLICIES,
    form: "ssk-policy",
    fill: (page) => page.locator("#ssk-policy-last-wait").fill("3"),
    goOn: (page) => page.locator("#ssk-policy-last-wait").press("9"),
    kept: { field: "#ssk-policy-last-wait", value: "3" }
  },
  {
    name: "an approval flow, left for a copy of another version,",
    open: async (page) => {
      await answerWith(page, POLICIES, { items: [POLICY], nextCursor: null });
      await at("/policies?today=2027-02-01")(page);
    },
    method: "POST",
    path: POLICIES,
    form: "ssk-policy",
    fill: (page) => page.locator("#ssk-policy-last-wait").fill("3"),
    goOn: (page) => pressAt(page, page.locator(`[data-ssk-draft-from-policy]`)),
    kept: { field: "#ssk-policy-last-wait", value: "3" }
  },
  {
    name: "a letter template",
    open: at("/templates?today=2027-02-01"),
    method: "POST",
    path: TEMPLATES,
    form: "ssk-template",
    fill: async (page) => {
      await page.locator("#ssk-template-legalBasis").fill("Dasar contoh");
      await page.locator("#ssk-template-add-block").click();
      await page.locator("#ssk-template-block-0-text").fill("Teks contoh");
    },
    goOn: (page) => page.locator("#ssk-template-block-0-text").press("9"),
    kept: { field: "#ssk-template-block-0-text", value: "Teks contoh" }
  },
  {
    name: "a letter template, left for a copy of another version,",
    open: async (page) => {
      await answerWith(page, TEMPLATES, {
        items: [TEMPLATE],
        nextCursor: null
      });
      await at("/templates?today=2027-02-01")(page);
    },
    method: "POST",
    path: TEMPLATES,
    form: "ssk-template",
    fill: async (page) => {
      await page.locator("#ssk-template-legalBasis").fill("Dasar contoh");
      await page.locator("#ssk-template-add-block").click();
      await page.locator("#ssk-template-block-0-text").fill("Teks contoh");
    },
    goOn: (page) =>
      pressAt(page, page.locator(`[data-ssk-draft-from-template]`)),
    kept: { field: "#ssk-template-legalBasis", value: "Dasar contoh" }
  },
  {
    name: "a new duty order",
    open: at("/duty-order-new"),
    method: "POST",
    path: ORDERS,
    form: "ssk-dutynew",
    fill: async (page) => {
      await page.locator("#ssk-dutynew-unitId").selectOption({ index: 1 });
      await page.locator("#ssk-dutynew-title").fill("Kegiatan contoh");
    },
    goOn: (page) => page.locator("#ssk-dutynew-title").press("9"),
    kept: { field: "#ssk-dutynew-title", value: "Kegiatan contoh" }
  },
  {
    name: "a decision",
    open: async (page) => {
      await answerWith(page, TASKS, { items: [TASK], nextCursor: null });
      await answerWith(page, `${ORDERS}/${ORDER.id}`, {
        ...ORDER,
        status: "in_review"
      });
      await at(`/approvals?task=${TASK.id}`)(page);
    },
    method: "POST",
    path: `${TASKS}/${TASK.id}/decisions`,
    form: "ssk-decide",
    send: "#ssk-decide-send",
    refusal: "#ssk-approval-problem",
    fill: async (page) => {
      await page.locator("#ssk-decide-return").check();
      await page.locator("#ssk-decide-reason").fill(REASON);
    },
    goOn: (page) => page.locator("#ssk-decide-reason").press("9"),
    kept: { field: "#ssk-decide-reason", value: REASON }
  },
  {
    name: "letters that are issued",
    open: async (page) => {
      await answerWith(page, `${ORDERS}/${ORDER.id}`, {
        ...ORDER,
        status: "approved"
      });
      await answerWith(page, `${ORDERS}/${ORDER.id}/documents`, {
        documents: []
      });
      await at(`/document-order?id=${ORDER.id}`)(page);
    },
    method: "POST",
    path: `${ORDERS}/${ORDER.id}/documents`,
    form: "ssk-doc-issue",
    send: "#ssk-doc-issue-send",
    refusal: "#ssk-doc-problem",
    fill: (page) => page.locator("#ssk-doc-dated").fill(DAY),
    goOn: (page) => page.locator("#ssk-doc-dated").press("ArrowUp"),
    kept: { field: "#ssk-doc-dated", value: DAY }
  },
  ...PANELS.map((panel) => ({
    name: panel.name,
    open: async (page: Page) => {
      await openLetters(page);
      await page.locator(panel.open(LETTER.id)).click();
    },
    method: "POST",
    path: panel.path,
    form: panel.form,
    send: panel.send,
    refusal: panel.refusal,
    fill: panel.fill,
    // Leaving the panel would look as if nothing had been sent.
    goOn: (page: Page) => pressAt(page, page.locator("[data-ssk-close-panel]")),
    kept: panel.kept
  }))
];

const valueOf = (page: Page, field: string) =>
  page
    .locator(field)
    .evaluateAll(([node]) => (node as HTMLInputElement | undefined)?.value);

for (const sent of FORMS) {
  const { name, open, method, path, form, fill, goOn, kept } = sent;
  test(`the form of ${name} stands still while it is sent, so its refusal finds what was sent`, async ({
    page
  }) => {
    const release = await hold(page, path);

    await open(page);
    await fill(page);
    await page.locator(sent.send ?? `#${form}-submit`).click();
    await goOn(page);
    await answerNext(page, method, path, 429, {
      success: false,
      error: { code: "RATE_LIMITED", message: "Pesan server." }
    });
    release();

    // Nothing is marked, so nothing asks the reader to check what is.
    await expect(page.locator(sent.refusal ?? `#${form}-summary`)).toHaveText(
      RATE
    );
    expect(await valueOf(page, kept.field)).toBe(kept.value);
    // Afterwards the form answers again.
    await goOn(page);
    await expect.poll(() => valueOf(page, kept.field)).not.toBe(kept.value);
  });
}

/* ---------------------------------------------------- what is wrong with a reason */

/** Every form that asks for a reason. */
const REASONS = [
  ...DIALOGS.filter(({ field }) => field === "reason").map((asked) => ({
    name: asked.name,
    path: asked.path,
    field: `#${asked.dialog}-reason`,
    send: `#${asked.dialog}-submit`,
    fill: async (page: Page) => {
      await asked.open(page);
      await page.locator(asked.button).click();
      await page.locator(`#${asked.dialog}-reason`).fill(REASON);
    }
  })),
  ...FORMS.filter(({ kept }) => kept.value === REASON).map((sent) => ({
    name: sent.name,
    path: sent.path,
    field: sent.kept.field,
    send: sent.send!,
    fill: async (page: Page) => {
      await sent.open(page);
      await sent.fill(page);
    }
  }))
];

for (const { name, path, field, send, fill } of REASONS) {
  test(`TST-081-9: ${name}: a paste into the reason is cleaned`, async ({
    page
  }) => {
    await fill(page);
    await expectCleanPastes(page);
  });

  test(`TST-081-1: ${name}: the reason that is refused says at which place`, async ({
    page
  }) => {
    const message =
      "Ada karakter yang tidak terlihat pada posisi ke-5. Ketik ulang bagian itu.";

    await fill(page);
    await answerNext(page, "POST", path, 400, {
      success: false,
      error: {
        code: "VALIDATION_ERROR",
        message: "Pesan server.",
        details: {
          fields: [
            { field: "reason", code: "HIDDEN_CHARACTER", position: 4, message }
          ]
        }
      }
    });
    await page.locator(send).click();
    await expect(page.locator(`${field}-error`)).toHaveText(message);
    await expect(page.locator(field)).toHaveAttribute("aria-invalid", "true");
  });
}

test("a work area cannot be saved while that of another unit is read", async ({
  page
}) => {
  const release = await hold(
    page,
    `${UNITS}/${HEALTH_CENTER}/service-areas`,
    "reads"
  );
  const form = page.locator("#ssk-areas-form");

  await page.goto(`${harness.origin}/`);
  await page.locator(`[data-ssk-areas="${UNIT.id}"]`).click();
  await expect(form).toBeVisible();
  await page.locator(`[data-ssk-areas="${HEALTH_CENTER}"]`).click();
  await expect(page.locator("#ssk-areas-unit")).toHaveValue(HEALTH_CENTER);
  await expect(form).toBeHidden();
  release();
  await expect(form).toBeVisible();
});

test("the work area of the unit chosen last is shown, whichever answer comes last", async ({
  page
}) => {
  const areas = (id: string) => `${UNITS}/${id}/service-areas`;
  const release = await hold(page, areas(UNIT.id), "reads");
  const first = page.locator(`[data-ssk-areas="${UNIT.id}"]`);
  const shown = page.locator("#ssk-areas-villageCodes");

  await page.goto(`${harness.origin}/`);
  await answerWith(page, areas(HEALTH_CENTER), {
    unitId: HEALTH_CENTER,
    villages: [{ code: "99.01.01.2002", name: "Desa Contoh 2" }],
    rowVersion: 1
  });
  await first.click();
  await page.locator(`[data-ssk-areas="${HEALTH_CENTER}"]`).click();
  await expect(shown).toHaveValue("99.01.01.2002");
  await answerWith(page, areas(UNIT.id), {
    unitId: UNIT.id,
    villages: [{ code: "99.01.01.2009", name: "Desa Contoh 9" }],
    rowVersion: 1
  });
  release();

  // The button answers again once its request has been dealt with.
  await expect(first).toBeEnabled();
  await expect(page.locator("#ssk-areas-unit")).toHaveValue(HEALTH_CENTER);
  await expect(shown).toHaveValue("99.01.01.2002");
});
