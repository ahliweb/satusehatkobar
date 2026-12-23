/**
 * Rule 13 of docs/ssk/ux.md for the dialogs that ask for a reason or a date (issue
 * S1/35): the reader may close such a dialog while its request runs. A refusal that
 * comes after that is told on the page and says what did not happen; and on a list,
 * where the dialog may have been opened for another row since, the answer about the
 * first row leaves that dialog alone.
 *
 * The answer is held back with a route, so the order of the events is certain.
 */
import { expect, test, type Page } from "@playwright/test";

import { startHarness, type HarnessRequest } from "./harness";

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

const AGENDAS = "/api/v1/ssk/agendas";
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

/** Holds the request to `path` back; the returned function lets it go. */
async function hold(page: Page, path: string): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });

  await page.route(`**${path}`, async (route) => {
    await released;
    await route.continue();
  });

  return release;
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
  /** What the page says once the change is made, and once it is refused. */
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
    done: "Versi diterbitkan.",
    refused: `Versi 2 (Dinas) tidak diterbitkan. ${RATE}`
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
    done: "Versi diterbitkan.",
    refused: `Versi 2 (Surat Tugas) tidak diterbitkan. ${RATE}`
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
      await expect(refusal(page)).toBeVisible();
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
      await expect(page.locator("#ssk-flash")).toHaveText(asked.done!);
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
  });
}
