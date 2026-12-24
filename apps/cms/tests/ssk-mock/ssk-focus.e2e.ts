/**
 * Rule 15 of docs/ssk/ux.md (issue S1/36, #272): after an action the reader
 * goes on where the action was. The guard of the platform switches a button off while its
 * request runs, and a browser takes the focus from a button that is switched off, drawn
 * again or gone. So the focus has to come back: to the same control, else to the row it
 * belonged to, else to the heading of its section, else to the message of what was done.
 *
 * Every answer is held back until the browser has let go of the button. Without that, a
 * check that runs before the loss would pass on a screen that loses the focus.
 */
import { expect, test, type Page } from "@playwright/test";

import { startHarness } from "./harness";
import { expectInView, hold, pressAt } from "./helpers";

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
const API = "/api/v1/ssk";
const UNITS = `${API}/units`;
const HOLDERS = `${API}/office-holders`;
const POSITIONS = `${API}/staff-positions`;
const AGENDAS = `${API}/agendas`;
const ORDERS = `${API}/duty-orders`;
const TASKS = `${API}/approval-tasks`;
const POLICIES = `${API}/approval-policies`;
const TEMPLATES = `${API}/document-templates`;
const LEDGER = `${API}/document-numbers`;
const FEBRUARY = "?today=2027-02-01";
const REASON = "Alasan contoh yang cukup panjang.";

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
  basisText: "Dasar contoh",
  startsOn: "2027-02-12",
  endsOn: "2027-02-14",
  members: [
    {
      id: ID(401),
      employmentId: ID(301),
      name: "Pegawai Contoh 01",
      nipMasked: "••••••••••••••0001",
      rankGrade: "Penata, III/c",
      positionTitle: "Pengelola Program Contoh",
      unitName: UNIT.name,
      isLead: true
    }
  ],
  destinations: [
    {
      placeText: "Puskesmas Contoh 1",
      regionCode: null,
      arriveOn: "2027-02-12",
      leaveOn: "2027-02-13"
    }
  ],
  hasCost: false,
  status: "draft",
  currentRound: 0,
  activeStep: null,
  createdByMe: true,
  rowVersion: 2
};
const NO_COSTS = {
  lines: [],
  total: "0.00",
  departFrom: null,
  transportMode: null,
  rowVersion: 1
};
const ORDER_ITEM = {
  id: ORDER.id,
  trackingCode: ORDER.trackingCode,
  title: ORDER.title,
  unitName: UNIT.name,
  startsOn: ORDER.startsOn,
  endsOn: ORDER.endsOn,
  memberCount: 1,
  hasCost: false,
  status: "approved",
  activeRoleLabel: null
};
const TASK = {
  id: ID(601),
  dutyOrder: { ...ORDER_ITEM, status: "in_review" },
  stepNo: 1,
  roleLabel: "Kepala Bidang Contoh A",
  openedAt: "2027-02-01T03:12:00Z",
  isLate: false,
  contentSha256: "a".repeat(64),
  hasOverlapWarning: false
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
const LETTER = {
  id: ID(701),
  dutyOrderId: ORDER.id,
  documentType: "st",
  memberId: null,
  number: "CONTOH/014/BID-A/2027",
  datedOn: "2027-02-03",
  templateVersion: 1,
  status: "issued",
  contentSha256: "b".repeat(64),
  signedFile: null as unknown,
  replacement: null,
  revokeReason: null
};
const SIGNED = {
  id: ID(751),
  fileSha256: "c".repeat(64),
  byteSize: 2048,
  scanStatus: "pending",
  rejectionReason: null as string | null,
  uploadedAt: "2027-02-04T04:00:00Z"
};
const ENTRY = {
  documentId: LETTER.id,
  documentType: "st",
  formatted: LETTER.number,
  year: 2027,
  status: "issued",
  voidReason: null
};
const PERSON = {
  employmentId: ID(301),
  name: "Pegawai Contoh 01",
  nipMasked: null,
  unitId: UNIT.id,
  unitName: UNIT.name,
  jobTitle: null,
  current: null,
  upcoming: null
};

/** Answers the next request of this method to this path. */
async function answer(page: Page, method: string, path: string, data: unknown) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method,
      path,
      response: {
        status: 200,
        body: { success: true, data, meta: { correlationId: "corr-mock" } }
      }
    }
  });
}

const answerList = (
  page: Page,
  path: string,
  items: unknown[],
  nextCursor: string | null = null
) => answer(page, "GET", path, { items, nextCursor });

const visit = (page: Page, path: string) =>
  page.goto(`${harness.origin}${path}`);

/** The next reading of this path fails. */
const failOnce = (page: Page, path: string) =>
  page.request.post(`${harness.origin}/__harness/force`, {
    data: { method: "GET", path, code: "INTERNAL_ERROR" }
  });

/**
 * Presses a control with the keyboard. `path` is what it asks the server for: the answer
 * comes only once the browser has taken the focus away.
 */
async function press(
  page: Page,
  control: string,
  path?: string,
  kind: "writes" | "reads" = "writes"
) {
  const release = path ? await hold(page, path, kind) : null;
  const pressed = page.locator(control).first();

  // A control that is still hidden takes no focus, so another one would be pressed.
  await expect(pressed).toBeVisible();
  await pressed.press("Enter");
  if (!release) return;
  await expect(page.locator("body")).toBeFocused();
  release();
}

/**
 * From now on each answer is there before the browser draws again. Until then the button
 * that is switched off has the focus, which other browsers leave there for good.
 */
const answerAtOnce = (page: Page) =>
  page.evaluate(() => {
    window.fetch = (async (url, { method = "GET", headers, body } = {}) => {
      const request = new XMLHttpRequest();

      request.open(method, String(url), false);
      new Headers(headers).forEach((value, name) =>
        request.setRequestHeader(name, value)
      );
      request.send(body as string | null);
      const { status, responseText } = request;
      const json = async () => JSON.parse(responseText);

      return { ok: status < 400, status, json } as Response;
    }) as typeof fetch;
  });

type Case = {
  name: string;
  run: (page: Page) => Promise<unknown>;
  /** Where the keyboard goes on. */
  at: string;
};

const fillAgenda = async (page: Page) => {
  await page.locator("#ssk-agenda-unitId").selectOption(UNIT.id);
  await page.locator("#ssk-agenda-title").fill("Rapat contoh");
  await page.locator("#ssk-agenda-startsAt").fill("2027-02-08T08:00");
  await page.locator("#ssk-agenda-endsAt").fill("2027-02-08T10:00");
  await page.locator("#ssk-agenda-locationText").fill("Ruang rapat contoh");
};

const SAME_CONTROL: Case[] = [
  {
    name: "the next month of the agendas",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await press(page, "[data-ssk-shift='1']", `${AGENDAS}?**`, "reads");
    },
    at: "[data-ssk-shift='1']"
  },
  {
    name: "a day of the calendar",
    run: async (page) => {
      await answerList(page, AGENDAS, [AGENDA]);
      await visit(page, `/agendas${FEBRUARY}`);
      await press(page, "[data-ssk-day='2027-02-08']");
      await expect(page.locator("[data-ssk-clear-day]")).toBeVisible();
    },
    at: "[data-ssk-day='2027-02-08']"
  },
  {
    name: "a search among the agendas",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await press(page, "#ssk-agenda-search", `${AGENDAS}?**`, "reads");
    },
    at: "#ssk-agenda-search"
  },
  {
    name: "a new agenda",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await expect(page.locator("#ssk-agenda-unitId option")).not.toHaveCount(
        1
      );
      await fillAgenda(page);
      await press(page, "#ssk-agenda-submit", AGENDAS);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-agenda-submit"
  },
  {
    name: "a search among the duty orders",
    run: async (page) => {
      await visit(page, "/duty-orders");
      await page.locator("#ssk-duty-search").fill("Contoh");
      await press(page, "#ssk-duty-search-submit", `${ORDERS}?**`, "reads");
    },
    at: "#ssk-duty-search-submit"
  },
  {
    name: "a filter of the number book",
    run: async (page) => {
      await visit(page, "/documents");
      await press(page, "#ssk-doc-ledger-apply", `${LEDGER}?**`, "reads");
    },
    at: "#ssk-doc-ledger-apply"
  },
  {
    name: "a filter of the positions",
    run: async (page) => {
      await visit(page, "/staff-positions");
      await page.locator("#ssk-position-search").fill("Contoh");
      await press(
        page,
        "#ssk-position-filter button",
        `${POSITIONS}?**`,
        "reads"
      );
    },
    at: "#ssk-position-filter button"
  },
  {
    name: "a draft of an approval flow",
    run: async (page) => {
      await visit(page, `/policies${FEBRUARY}`);
      await press(page, "#ssk-policy-submit", POLICIES);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-policy-submit"
  },
  {
    name: "a draft of a template",
    run: async (page) => {
      await visit(page, `/templates${FEBRUARY}`);
      await page.locator("[data-ssk-standard-blocks]").click();
      await page.locator("#ssk-template-legalBasis").fill(TEMPLATE.legalBasis);
      await press(page, "#ssk-template-submit", TEMPLATES);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-template-submit"
  },
  {
    name: "a work area",
    run: async (page) => {
      await visit(page, "/");
      await press(page, "[data-ssk-areas]");
      await press(page, "#ssk-areas-submit", `${UNITS}/*/service-areas`);
      await expect(page.locator("#ssk-areas-flash")).toBeVisible();
    },
    at: "#ssk-areas-submit"
  },
  {
    name: "Enter in a field",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await expect(page.locator("#ssk-agenda-unitId option")).not.toHaveCount(
        1
      );
      await fillAgenda(page);
      await press(page, "#ssk-agenda-locationText", AGENDAS);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-agenda-locationText"
  },
  {
    name: "a press that does not move the focus, as in Safari",
    run: async (page) => {
      await visit(page, "/staff-positions");
      await page.locator("#ssk-position-filter button").dispatchEvent("click");
    },
    at: "#ssk-position-filter button"
  }
];

const ROW: Case[] = [
  {
    name: "leaving the form of a unit",
    run: async (page) => {
      await visit(page, "/");
      await press(page, "[data-ssk-edit-unit]");
      await expect(page.locator("#ssk-unit-unitKind")).toBeFocused();
      await press(page, "[data-ssk-cancel-edit]");
    },
    at: "[data-ssk-edit-unit]"
  },
  {
    name: "saving a unit",
    run: async (page) => {
      await visit(page, "/");
      await press(page, "[data-ssk-edit-unit]");
      await press(page, "#ssk-unit-submit", `${UNITS}/*`);
      await expect(page.locator("#ssk-units-flash")).toBeVisible();
    },
    at: "[data-ssk-edit-unit]"
  },
  {
    name: "saving a unit where the pressed button keeps the focus, as in Firefox",
    run: async (page) => {
      await visit(page, "/");
      await press(page, "[data-ssk-edit-unit]");
      await answerAtOnce(page);
      await press(page, "#ssk-unit-submit");
      await expect(page.locator("#ssk-units-flash")).toBeVisible();
    },
    at: "[data-ssk-edit-unit]"
  },
  {
    name: "saving a draft agenda",
    run: async (page) => {
      await openAgenda(page, { ...AGENDA, status: "draft", createdByMe: true });
      await press(page, "#ssk-agenda-edit");
      await press(page, "#ssk-agendaedit-submit", `${AGENDAS}/${AGENDA.id}`);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-agenda-edit"
  },
  {
    name: "publishing an approval flow",
    run: async (page) => {
      await answerList(page, POLICIES, [POLICY]);
      await visit(page, `/policies${FEBRUARY}`);
      await press(page, "[data-ssk-publish-policy]");
      await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
      const published = {
        ...POLICY,
        status: "published",
        effectiveFrom: "2027-04-01"
      };

      await answerList(page, POLICIES, [published]);
      await press(page, "#ssk-publish-submit", `${POLICIES}/*/publish`);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: `[data-ssk-draft-from-policy="${POLICY.id}"]`
  },
  {
    name: "publishing a template",
    run: async (page) => {
      await answerList(page, TEMPLATES, [TEMPLATE]);
      await visit(page, `/templates${FEBRUARY}`);
      await press(page, "[data-ssk-publish-template]");
      await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
      const published = {
        ...TEMPLATE,
        status: "published",
        effectiveFrom: "2027-04-01"
      };

      await answerList(page, TEMPLATES, [published]);
      await press(page, "#ssk-publish-submit", `${TEMPLATES}/*/publish`);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: `[data-ssk-draft-from-template="${TEMPLATE.id}"]`
  },
  {
    name: "a day that is no longer chosen",
    run: async (page) => {
      await answerList(page, AGENDAS, [AGENDA]);
      await visit(page, `/agendas${FEBRUARY}`);
      await press(page, "[data-ssk-day='2027-02-08']");
      await press(page, "[data-ssk-clear-day]");
      await expect(page.locator("[data-ssk-clear-day]")).toHaveCount(0);
    },
    at: "[data-ssk-day='2027-02-08']"
  },
  {
    name: "closing the panel of a letter",
    run: async (page) => {
      await openLetters(page);
      await press(page, "[data-ssk-revoke]");
      await expect(page.locator("#ssk-doc-reason")).toBeFocused();
      await press(page, "[data-ssk-close-panel]");
    },
    at: `[data-ssk-revoke="${LETTER.id}"]`
  },
  {
    name: "the signed file of a letter",
    run: async (page) => {
      await openLetters(page);
      await press(page, "[data-ssk-upload]");
      await page.locator("#ssk-doc-file").setInputFiles({
        name: "st.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.7\n%%EOF\n")
      });
      await answerLetters(page, { ...LETTER, signedFile: SIGNED });
      await press(
        page,
        "#ssk-doc-upload-send",
        `/documents/${LETTER.id}/signed-files`
      );
      await expect(page.locator("#ssk-doc-flash")).toBeVisible();
    },
    at: `[data-ssk-upload="${LETTER.id}"]`
  },
  {
    name: "revoking a letter",
    run: async (page) => {
      await openLetters(page);
      await press(page, "[data-ssk-revoke]");
      await page.locator("#ssk-doc-reason").fill(REASON);
      await answerLetters(page, {
        ...LETTER,
        status: "revoked",
        revokeReason: REASON
      });
      await press(
        page,
        "#ssk-doc-revoke-send",
        `/documents/${LETTER.id}/revoke`
      );
      await expect(page.locator("#ssk-doc-flash")).toBeVisible();
    },
    at: `[data-ssk-print="${LETTER.id}"]`
  }
];

const HEADING: Case[] = [
  {
    name: "a term that has ended",
    run: async (page) => {
      await visit(page, "/");
      await press(page, "[data-ssk-revoke]");
      await page.locator("#ssk-revoke-reason").fill(REASON);
      await answerList(page, HOLDERS, []);
      await press(page, "#ssk-revoke-submit", `${HOLDERS}/*/revoke`);
      await expect(page.locator("#ssk-holders-flash")).toBeVisible();
    },
    at: "#ssk-holders-heading"
  },
  {
    name: "an agenda that was confirmed",
    run: async (page) => {
      await openAgenda(page, AGENDA);
      await press(page, "#ssk-agenda-confirm", `/${AGENDA.id}/confirm`);
      await expect(page.locator("#ssk-flash")).toBeVisible();
    },
    at: "#ssk-agenda-summary-heading"
  },
  {
    name: "a list that could be read the second time",
    run: async (page) => {
      await failOnce(page, UNITS);
      await visit(page, "/");
      await press(page, "[data-ssk-retry-units]", `${UNITS}?**`, "reads");
      await expect(page.locator("#ssk-units-table")).toBeVisible();
    },
    at: "#ssk-units-heading"
  }
];

/** The button that clears a search goes with it, and the next one starts at the field. */
const SEARCH_FIELD: Case[] = [
  {
    name: "a search that is cleared",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await page.locator("#ssk-agendafilter-search").fill("Contoh");
      await page.locator("#ssk-agenda-search").click();
      // The search has been answered, so the next reading is that of the button.
      await expect(page.locator("#ssk-agenda-clear-search")).toBeVisible();
      await press(page, "#ssk-agenda-clear-search", `${AGENDAS}?**`, "reads");
      await expect(page.locator("#ssk-agenda-clear-search")).toBeHidden();
    },
    at: "#ssk-agendafilter-search"
  },
  {
    name: "a search without a result that is cleared",
    run: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await page.locator("#ssk-agendafilter-search").fill("Contoh");
      await answerList(page, AGENDAS, []);
      await page.locator("#ssk-agenda-search").click();
      await expect(
        page.locator("#ssk-agenda-clear-search-empty")
      ).toBeVisible();
      await press(
        page,
        "#ssk-agenda-clear-search-empty",
        `${AGENDAS}?**`,
        "reads"
      );
      await expect(page.locator("#ssk-agenda-table")).toBeVisible();
    },
    at: "#ssk-agendafilter-search"
  },
  {
    name: "a search for a duty order that is cleared",
    run: async (page) => {
      await visit(page, "/duty-orders");
      await page.locator("#ssk-duty-search").fill("Contoh");
      await expect(page.locator("#ssk-duty-table")).toBeVisible();
      await press(page, "#ssk-duty-clear", ORDERS, "reads");
      await expect(page.locator("#ssk-duty-table")).toBeVisible();
    },
    at: "#ssk-duty-search"
  },
  {
    name: "a search for a duty order without a result that is cleared",
    run: async (page) => {
      const empty = "#ssk-duty-list-body [data-ssk-clear]";

      await visit(page, "/duty-orders");
      await expect(page.locator("#ssk-duty-table")).toBeVisible();
      await page.locator("#ssk-duty-search").fill("Contoh");
      await answerList(page, ORDERS, []);
      await page.locator("#ssk-duty-search-submit").click();
      await expect(page.locator(empty)).toBeVisible();
      await press(page, empty, ORDERS, "reads");
      await expect(page.locator("#ssk-duty-table")).toBeVisible();
    },
    at: "#ssk-duty-search"
  }
];

const MESSAGE: Case[] = [
  {
    name: "a submitted duty order",
    run: async (page) => {
      await answer(page, "GET", `${ORDERS}/${ORDER.id}`, ORDER);
      await answer(page, "GET", `${ORDERS}/${ORDER.id}/costs`, NO_COSTS);
      await answer(page, "POST", `${API}/duty-conflicts`, { conflicts: [] });
      await visit(page, `/duty-order?id=${ORDER.id}`);
      await page.locator("#ssk-duty-step-review").click();
      await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
      await answer(page, "GET", `${ORDERS}/${ORDER.id}`, {
        ...ORDER,
        status: "in_review"
      });
      await press(page, "#ssk-duty-submit", `/${ORDER.id}/submit`);
    },
    at: "#ssk-flash"
  },
  {
    name: "a decision",
    run: async (page) => {
      await answerList(page, TASKS, [TASK]);
      await answer(page, "GET", `${ORDERS}/${ORDER.id}`, {
        ...ORDER,
        status: "in_review"
      });
      await visit(page, `/approvals?task=${TASK.id}`);
      await page.locator("#ssk-decide-approve").check();
      await press(page, "#ssk-decide-send", `/${TASK.id}/decisions`);
    },
    at: "#ssk-approval-flash"
  },
  {
    name: "letters that were issued",
    run: async (page) => {
      await openLetters(page, []);
      await press(page, "#ssk-doc-issue-send", `/${ORDER.id}/documents`);
    },
    at: "#ssk-doc-flash"
  }
];

/**
 * A list of which the reader asks for the rest, with a control in each row. `rest` is what
 * differs in the two rows that come then; a screen that sorts them shows the second first.
 * `again` is what the reader presses to have the list read from its first row again.
 */
const LISTS: {
  name: string;
  page: string;
  path: string;
  first: object;
  rest?: [object, object];
  again?: string[];
  more: string;
  row: string;
}[] = [
  {
    name: "units",
    page: "/",
    path: UNITS,
    first: {
      ...UNIT,
      officeId: ID(71),
      unitKind: "bidang",
      status: "active",
      rowVersion: 1
    },
    rest: [{ name: "Bidang Contoh C" }, { name: "Bidang Contoh B" }],
    again: ["[data-ssk-edit-unit]", "#ssk-unit-submit"],
    more: "[data-ssk-more-units]",
    row: "[data-ssk-edit-unit]"
  },
  {
    name: "agendas",
    page: `/agendas${FEBRUARY}`,
    path: AGENDAS,
    first: AGENDA,
    again: ["[data-ssk-shift='1']"],
    more: "[data-ssk-more-agendas]",
    row: "#ssk-agenda-table a"
  },
  {
    name: "duty orders",
    page: "/duty-orders",
    path: ORDERS,
    first: ORDER_ITEM,
    again: ["#ssk-duty-search-submit"],
    more: "[data-ssk-more]",
    row: "#ssk-duty-table a"
  },
  {
    name: "duty orders that wait for a decision",
    page: "/approvals",
    path: TASKS,
    first: TASK,
    more: "[data-ssk-more]",
    row: "[data-ssk-review]"
  },
  {
    name: "approval flows",
    page: `/policies${FEBRUARY}`,
    path: POLICIES,
    first: {
      ...POLICY,
      version: 3,
      status: "published",
      effectiveFrom: "2027-01-01"
    },
    rest: [{ version: 1 }, { version: 2 }],
    again: ["#ssk-policy-submit"],
    more: "[data-ssk-more-policies]",
    row: "[data-ssk-draft-from-policy]"
  },
  {
    name: "templates",
    page: `/templates${FEBRUARY}`,
    path: TEMPLATES,
    first: {
      ...TEMPLATE,
      version: 3,
      status: "published",
      effectiveFrom: "2027-01-01"
    },
    rest: [{ version: 1 }, { version: 2 }],
    again: ["[data-ssk-draft-from-template]", "#ssk-template-submit"],
    more: "[data-ssk-more-templates]",
    row: "[data-ssk-draft-from-template]"
  },
  {
    name: "duty orders with letters",
    page: "/documents",
    path: ORDERS,
    first: ORDER_ITEM,
    more: "[data-ssk-more-orders]",
    row: "[data-ssk-open-order]"
  },
  {
    name: "numbers",
    page: "/documents",
    path: LEDGER,
    first: ENTRY,
    again: ["#ssk-doc-ledger-apply"],
    more: "[data-ssk-more-entries]",
    row: "#ssk-doc-ledger-table a"
  }
];

async function openAgenda(page: Page, agenda: typeof AGENDA) {
  await answer(page, "GET", `${AGENDAS}/${AGENDA.id}`, agenda);
  await visit(page, `/agenda?id=${AGENDA.id}`);
}

const answerLetters = (page: Page, ...documents: unknown[]) =>
  answer(page, "GET", `${ORDERS}/${ORDER.id}/documents`, { documents });

async function openLetters(
  page: Page,
  documents: unknown[] = [LETTER],
  query = ""
) {
  await answer(page, "GET", `${ORDERS}/${ORDER.id}`, {
    ...ORDER,
    status: "approved"
  });
  await answerLetters(page, ...documents);
  await answerList(page, TEMPLATES, [
    { ...TEMPLATE, status: "published", effectiveFrom: "2026-01-01" }
  ]);
  await visit(page, `/document-order?id=${ORDER.id}${query}`);
}

for (const [kind, cases] of Object.entries({
  "the same control": SAME_CONTROL,
  "the row it was about": ROW,
  "the heading of the section": HEADING,
  "the search field": SEARCH_FIELD,
  "the message": MESSAGE
})) {
  test.describe(`the keyboard goes on at ${kind} after`, () => {
    for (const { name, run, at } of cases) {
      test(name, async ({ page }) => {
        await run(page);
        await expect(page.locator(at).first()).toBeFocused();
      });
    }
  });
}

test.describe("the keyboard goes on at the first new row of", () => {
  for (const list of LISTS) {
    test(list.name, async ({ page }) => {
      const others = [ID(991), ID(992)].map((id, n) => ({
        ...list.first,
        ...list.rest?.[n],
        id,
        documentId: id
      }));

      await answerList(page, list.path, [list.first], "next");
      await visit(page, list.page);
      await expect(page.locator(list.row)).toHaveCount(1);
      await answerList(page, list.path, others);
      await press(page, list.more, `${list.path}?**`, "reads");
      await expect(page.locator(list.row)).toHaveCount(3);
      await expect(page.locator(list.row).nth(1)).toBeFocused();
    });
  }
});

test.describe("the rows stay when the next ones cannot be read:", () => {
  for (const list of LISTS) {
    test(list.name, async ({ page }) => {
      const more = page.locator(list.more);

      await answerList(page, list.path, [list.first], "next");
      await visit(page, list.page);
      await expect(more).toHaveText("Muat lebih banyak");
      await failOnce(page, list.path);
      await press(page, list.more, `${list.path}?**`, "reads");
      await expect(more).toHaveText("Coba lagi");
      await expect(more).toBeFocused();
      await expect(
        page.getByRole("alert").filter({ visible: true })
      ).toHaveCount(1);
      await expect(page.locator(list.row)).toHaveCount(1);

      await answerList(page, list.path, [
        { ...list.first, id: ID(991), documentId: ID(991) }
      ]);
      await more.press("Enter");
      await expect(page.locator(list.row)).toHaveCount(2);
      await expect(more).toHaveCount(0);
      const asked = await (
        await page.request.get(`${harness.origin}/__harness/log`)
      ).json();

      // The same rows as before, not the first ones once more.
      expect(JSON.stringify(asked)).toContain("cursor=next");
    });
  }
});

test.describe("no further rows are offered when the first ones cannot be read again:", () => {
  for (const { name, page: at, path, first, again, more } of LISTS) {
    if (!again) continue;
    test(name, async ({ page }) => {
      await answerList(page, path, [first], "next");
      await visit(page, at);
      await expect(page.locator(more)).toBeVisible();
      await failOnce(page, path);
      for (const control of again) await press(page, control);
      await expect(
        page.getByRole("button", { name: "Coba lagi" })
      ).toBeVisible();
      await expect(page.locator(more)).toHaveCount(0);
    });
  }
});

test("Enter in a field of an unfinished form goes on at what is wrong with it", async ({
  page
}) => {
  await visit(page, `/agendas${FEBRUARY}`);
  await page.locator("#ssk-agenda-title").press("Enter");
  await expect(page.locator("#ssk-agenda-summary")).toBeFocused();
});

test("the page scrolls to where the keyboard goes on, whatever an older message says", async ({
  page
}) => {
  const row = page.locator("[data-ssk-edit-unit]").first();

  await page.setViewportSize({ width: 1280, height: 400 });
  await visit(page, "/");
  await press(page, "[data-ssk-areas]");
  await press(page, "#ssk-areas-submit");
  await expect(page.locator("#ssk-areas-flash")).toBeVisible();
  await row.press("Enter");
  await page.locator("[data-ssk-cancel-edit]").focus();
  await expect(row).not.toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(row).toBeFocused();
  await expectInView(row);
});

test.describe("a list that is drawn again under the reader", () => {
  const second = {
    ...PERSON,
    employmentId: ID(302),
    name: "Pegawai Contoh 02"
  };
  const rowOf = (person: typeof PERSON) =>
    `[data-ssk-position-edit="${person.employmentId}"]`;

  test("keeps the keyboard on the row that the reader has gone on to", async ({
    page
  }) => {
    await answerList(page, POSITIONS, [PERSON, second]);
    await visit(page, "/staff-positions");
    const release = await hold(page, POSITIONS);

    await press(page, rowOf(PERSON));
    await page.locator("#ssk-position-positionTitle").fill("Analis Contoh");
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await page.keyboard.press("Escape");
    await page.locator(rowOf(second)).focus();
    release();
    await expect(page.locator("#ssk-position-flash")).toBeVisible();
    await expect(page.locator(rowOf(second))).toBeFocused();
  });

  test("gives the keyboard back to the row whose dialog closes afterwards", async ({
    page
  }) => {
    await answerList(page, POSITIONS, [PERSON, second]);
    await visit(page, "/staff-positions");
    const release = await hold(page, POSITIONS);

    await press(page, rowOf(PERSON));
    await page.locator("#ssk-position-positionTitle").fill("Analis Contoh");
    await page.locator("#ssk-position-travelClass").selectOption("C");
    await page.locator("#ssk-position-save").click();
    await page.keyboard.press("Escape");
    await press(page, rowOf(second));
    release();
    await expect(page.locator("#ssk-position-save")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(page.locator(rowOf(second))).toBeFocused();
  });

  /** The reader is on a letter whose page keeps asking whether its file was checked. */
  async function openPendingLetter(page: Page) {
    const now = { status: "issued", signedFile: { ...SIGNED } };
    const letter = page.locator(`[data-ssk-print="${LETTER.id}"]`);
    const path = `**${ORDERS}/${ORDER.id}`;

    await page.route(`${path}/documents`, (route) =>
      route.fulfill({
        json: { success: true, data: { documents: [{ ...LETTER, ...now }] } }
      })
    );
    await page.route(path, (route) =>
      route.fulfill({
        json: { success: true, data: { ...ORDER, status: now.status } }
      })
    );
    await openLetters(page, [], "&poll=300");
    await letter.focus();

    return {
      letter,
      endCheck: async () => {
        now.signedFile.scanStatus = "clean";
        now.status = "signed";
        await expect(page.locator("[data-ssk-scan='clean']")).toBeVisible();
        await expect(page.locator("#ssk-doc-flash")).toBeVisible();
      },
      refuse: async () => {
        now.signedFile.scanStatus = "rejected";
        now.signedFile.rejectionReason = "encrypted";
        await expect(page.locator("#ssk-doc-problem")).toBeVisible();
      }
    };
  }

  test("keeps the keyboard on a letter while its file is being checked", async ({
    page
  }) => {
    const { letter, endCheck } = await openPendingLetter(page);

    await endCheck();
    await expect(letter).toBeFocused();
  });

  test("keeps the keyboard above the letters when the check signs their order", async ({
    page
  }) => {
    const { endCheck } = await openPendingLetter(page);
    const above = page.locator("#ssk-doc-order-link");

    await above.focus();
    await endCheck();
    await expect(page.locator("#ssk-doc-head")).toContainText("Ditandatangani");
    await expect(above).toBeFocused();
  });

  test("does not scroll back to a letter while its file is being checked", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 400 });
    const { letter, endCheck } = await openPendingLetter(page);

    // As with the scroll bar, of which the page is told nothing.
    await page.evaluate(() => scrollTo(0, 0));
    await expect(letter).not.toBeInViewport();
    await endCheck();
    await expect(letter).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test("leaves the reader who gives a reason below the letters there, when a check rejects a file", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 400 });
    const { refuse } = await openPendingLetter(page);

    await page.locator(`[data-ssk-revoke="${LETTER.id}"]`).click();
    const reason = page.locator("#ssk-doc-reason");

    await reason.fill("Tanggal pelaksa");
    await refuse();
    await expect(reason).toBeFocused();
    await expect(reason).toBeInViewport();
    await page.keyboard.type("naan salah tercetak.");
    await expect(reason).toHaveValue("Tanggal pelaksanaan salah tercetak.");
    // The result stands above, and was not brought to the reader.
    await expect(page.locator("#ssk-doc-problem")).not.toBeInViewport();
  });

  test("does not take up the keyboard that the reader has put down", async ({
    page
  }) => {
    const { letter, endCheck } = await openPendingLetter(page);

    await letter.blur();
    await endCheck();
    await expect(page.locator("body")).toBeFocused();
  });
});

/* ------------------------------------------------- the reader goes on before the answer */

type Late = {
  name: string;
  /** Goes as far as the press; the returned function lets the answer come. */
  send: (page: Page) => Promise<() => void>;
  /** What the reader goes on to, and what shows that the answer is there. */
  elsewhere: string;
  answered: string;
};

const pressAndHold = async (
  page: Page,
  control: string,
  path: string,
  kind: "writes" | "reads" = "writes"
) => {
  const release = await hold(page, path, kind);

  await page.locator(control).first().press("Enter");

  return release;
};

const refuseNext = (
  page: Page,
  method: string,
  path: string,
  status: number,
  code: string,
  details?: object
) =>
  page.request.post(`${harness.origin}/__harness/force`, {
    data: {
      method,
      path,
      response: {
        status,
        body: {
          success: false,
          error: { code, message: "Pesan server.", details },
          meta: { correlationId: "corr-mock" }
        }
      }
    }
  });

async function openWizard(page: Page, step = "basics") {
  await answer(page, "GET", `${ORDERS}/${ORDER.id}`, ORDER);
  await answer(page, "GET", `${ORDERS}/${ORDER.id}/costs`, NO_COSTS);
  await visit(page, `/duty-order?id=${ORDER.id}`);
  await page.locator(`#ssk-duty-step-${step}`).click();
  await expect(page.locator(`#ssk-duty-${step}-heading`)).toBeFocused();
}

/** Presses "Simpan" on the changed form of a unit. */
async function saveUnit(page: Page) {
  await visit(page, "/");
  await press(page, "[data-ssk-edit-unit]");
  const release = await pressAndHold(page, "#ssk-unit-submit", `${UNITS}/*`);

  await expect(page.locator("body")).toBeFocused();

  return release;
}

const DONE: Late[] = [
  {
    name: "a new agenda",
    send: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await expect(page.locator("#ssk-agenda-unitId option")).not.toHaveCount(
        1
      );
      await fillAgenda(page);

      return pressAndHold(page, "#ssk-agenda-submit", AGENDAS);
    },
    elsewhere: "#ssk-agenda-search",
    answered: "#ssk-flash"
  },
  {
    name: "a changed draft agenda",
    send: async (page) => {
      await openAgenda(page, { ...AGENDA, status: "draft", createdByMe: true });
      await press(page, "#ssk-agenda-edit");

      return pressAndHold(
        page,
        "#ssk-agendaedit-submit",
        `${AGENDAS}/${AGENDA.id}`
      );
    },
    elsewhere: "#ssk-agenda-back",
    answered: "#ssk-flash"
  },
  {
    name: "a search that is cleared",
    send: async (page) => {
      await visit(page, `/agendas${FEBRUARY}`);
      await page.locator("#ssk-agendafilter-search").fill("Contoh");
      await answerList(page, AGENDAS, []);
      await page.locator("#ssk-agenda-search").click();
      await answerList(page, AGENDAS, [AGENDA]);

      return pressAndHold(
        page,
        "#ssk-agenda-clear-search-empty",
        `${AGENDAS}?**`,
        "reads"
      );
    },
    elsewhere: "#ssk-agenda-title",
    answered: "#ssk-agenda-table"
  },
  {
    name: "a search for a duty order that is cleared",
    send: async (page) => {
      await visit(page, "/duty-orders");
      await expect(page.locator("#ssk-duty-table")).toBeVisible();

      return pressAndHold(page, "#ssk-duty-clear", ORDERS, "reads");
    },
    elsewhere: "#ssk-duty-status",
    answered: "#ssk-duty-table"
  },
  {
    name: "the next rows of a list",
    send: async (page) => {
      await answerList(page, ORDERS, [ORDER_ITEM], "next");
      await visit(page, "/duty-orders");
      await answerList(page, ORDERS, [{ ...ORDER_ITEM, id: ID(991) }]);

      return pressAndHold(page, "[data-ssk-more]", `${ORDERS}?**`, "reads");
    },
    elsewhere: "#ssk-duty-search",
    answered: `#ssk-duty-table a[href*="${ID(991)}"]`
  },
  {
    name: "the work area of a unit",
    send: async (page) => {
      await visit(page, "/");
      const release = await pressAndHold(
        page,
        "[data-ssk-areas]",
        `${UNITS}/*/service-areas`,
        "reads"
      );

      // It is taken there at once, not when the answer comes.
      await expect(page.locator("#ssk-areas-unit")).toBeFocused();
      await expectInView(page.locator("#ssk-areas-unit"));

      return release;
    },
    elsewhere: "#ssk-unit-letterCode",
    answered: "#ssk-areas-form"
  },
  {
    name: "a step of a duty order",
    send: async (page) => {
      await openWizard(page);

      return pressAndHold(page, "#ssk-duty-save", `${ORDERS}/${ORDER.id}`);
    },
    elsewhere: "#ssk-duty-back",
    answered: "#ssk-duty-members-heading"
  }
];

const REFUSED: Late[] = [
  {
    name: "a unit",
    send: async (page) => {
      await refuseNext(
        page,
        "PATCH",
        `${UNITS}/${UNIT.id}`,
        429,
        "RATE_LIMITED"
      );

      return saveUnit(page);
    },
    elsewhere: "#ssk-holder-decreeRef",
    answered: "#ssk-unit-summary"
  },
  {
    name: "a unit that somebody else changed",
    send: async (page) => {
      const unit = { ...UNIT, officeId: ID(71), unitKind: "bidang" };

      for (const rowVersion of [1, 9])
        await answerList(page, UNITS, [
          { ...unit, status: "active", rowVersion }
        ]);
      await refuseNext(
        page,
        "PATCH",
        `${UNITS}/${UNIT.id}`,
        409,
        "STALE_VERSION"
      );

      return saveUnit(page);
    },
    elsewhere: "#ssk-holder-decreeRef",
    answered: "#ssk-unit-summary"
  },
  {
    name: "a duty order that somebody else changed",
    send: async (page) => {
      await openWizard(page);
      await refuseNext(
        page,
        "PATCH",
        `${ORDERS}/${ORDER.id}`,
        409,
        "STALE_VERSION"
      );
      await answer(page, "GET", `${ORDERS}/${ORDER.id}`, ORDER);

      return pressAndHold(page, "#ssk-duty-save", `${ORDERS}/${ORDER.id}`);
    },
    elsewhere: "#ssk-duty-back",
    answered: "#ssk-duty-problem"
  },
  {
    name: "a duty order that is submitted",
    send: async (page) => {
      await answer(page, "POST", `${API}/duty-conflicts`, { conflicts: [] });
      await openWizard(page, "review");
      await expect(page.locator("#ssk-duty-submit")).toBeEnabled();
      await refuseNext(
        page,
        "POST",
        `${ORDERS}/${ORDER.id}/submit`,
        400,
        "VALIDATION_ERROR",
        { fields: [{ field: "basisText", message: "Dasar wajib diisi." }] }
      );

      return pressAndHold(page, "#ssk-duty-submit", `/${ORDER.id}/submit`);
    },
    elsewhere: "#ssk-duty-back",
    answered: "#ssk-duty-problem"
  }
];

for (const [kind, cases] of Object.entries({
  "what was done": DONE,
  "a refusal": REFUSED
})) {
  test.describe(`${kind} leaves the keyboard where the reader has gone on to, after`, () => {
    for (const { name, send, elsewhere, answered } of cases) {
      test(name, async ({ page }) => {
        const release = await send(page);

        await page.locator(elsewhere).focus();
        release();
        await expect(page.locator(answered)).toBeVisible();
        // A refusal is seen all the same (rule 13).
        if (cases === REFUSED) await expectInView(page.locator(answered));
        await expect(page.locator(elsewhere)).toBeFocused();
      });
    }
  });
}

const key = (name: string) => (page: Page) => page.keyboard.press(name);
/** A browser scrolls smoothly: this ends when the page has arrived. */
const scrolling =
  (act: (page: Page) => Promise<void>) => async (page: Page) => {
    const from = await page.evaluate(() => scrollY);
    let at = from;

    await act(page);
    await expect
      .poll(async () => {
        const before = at;

        at = await page.evaluate(() => scrollY);

        return at !== from && at === before;
      })
      .toBe(true);
  };

test.describe("in a low window, what was done", () => {
  const flash = "#ssk-units-flash";

  test.use({ viewport: { width: 1280, height: 400 } });

  for (const [how, goOn] of Object.entries({
    "with the wheel": scrolling((page) => page.mouse.wheel(0, 100)),
    "with a finger": (page: Page) =>
      page.evaluate(() =>
        document.body.dispatchEvent(new Event("touchmove", { bubbles: true }))
      ),
    "with an arrow": scrolling(key("ArrowDown")),
    "with Page Down": scrolling(key("PageDown")),
    "with End": scrolling(key("End")),
    "with the space bar": scrolling(key("Space")),
    "with Tab": key("Tab"),
    "to another field": (page: Page) =>
      page.locator("#ssk-holder-decreeRef").click(),
    "to another button": (page: Page) =>
      pressAt(page, page.locator("#ssk-holder-submit"))
  })) {
    test(`does not pull back a reader who goes on ${how}`, async ({ page }) => {
      const release = await saveUnit(page);

      await goOn(page);
      release();
      await expect(page.locator(flash)).toBeVisible();
      await expect(page.locator(flash)).not.toBeInViewport();
    });
  }

  for (const [what, act] of Object.entries({
    waits: async () => {},
    "presses Enter once more": key("Enter"),
    "presses the button once more": (page: Page) =>
      pressAt(page, page.locator("#ssk-unit-submit")),
    "presses beside it": (page: Page) =>
      page.locator("#ssk-holders-heading").click()
  })) {
    test(`is shown to a reader who ${what}`, async ({ page }) => {
      const release = await saveUnit(page);

      await act(page);
      release();
      await expectInView(page.locator(flash));
    });
  }

  test("is shown to a reader who types the code of the second factor", async ({
    page
  }) => {
    const code = page.locator("#ssk-stepup-dialog-code");
    const revoke = page.locator("[data-ssk-revoke]").first();

    await visit(page, "/");
    const term = await revoke.getAttribute("data-ssk-revoke");

    await refuseNext(
      page,
      "POST",
      `${HOLDERS}/${term}/revoke`,
      403,
      "STEP_UP_REQUIRED"
    );
    await revoke.click();
    await page.locator("#ssk-revoke-reason").fill(REASON);
    await page.locator("#ssk-revoke-submit").click();
    await code.pressSequentially("123456");
    await page.keyboard.press("Tab");
    await page.locator("#ssk-stepup-dialog-confirm").click();
    await expectInView(page.locator("#ssk-holders-flash"));
  });

  test("is shown to a reader who closes the dialog before the answer", async ({
    page
  }) => {
    await visit(page, "/");
    await page.locator("[data-ssk-revoke]").first().click();
    await page.locator("#ssk-revoke-reason").fill(REASON);
    const release = await hold(page, `${HOLDERS}/*/revoke`);

    await page.locator("#ssk-revoke-submit").click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#ssk-revoke-dialog")).toBeHidden();
    release();
    await expectInView(page.locator("#ssk-holders-flash"));
  });

  test("for one row leaves the reader at the row of the next dialog", async ({
    page
  }) => {
    const drafts = Array.from({ length: 20 }, (_, n) => ({
      ...POLICY,
      id: ID(880 + n),
      version: 20 - n
    }));
    const last = page.locator(`[data-ssk-publish-policy="${ID(899)}"]`);

    for (const _ of [1, 2]) await answerList(page, POLICIES, drafts);
    await visit(page, `/policies${FEBRUARY}`);
    const release = await hold(page, `${POLICIES}/*/publish`);

    await press(page, "[data-ssk-publish-policy]");
    await page.locator("#ssk-publish-effectiveFrom").fill("2027-04-01");
    await page.locator("#ssk-publish-submit").click();
    await page.keyboard.press("Escape");
    await last.press("Enter");
    release();
    await expect(page.locator("#ssk-publish-submit")).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(page.locator("#ssk-flash")).toBeVisible();
    await expect(last).toBeFocused();
    await expectInView(last);
  });
});

test("a refusal is shown to a reader who has scrolled on", async ({ page }) => {
  const revoke = page.locator("[data-ssk-revoke]").first();

  await page.setViewportSize({ width: 1280, height: 400 });
  await visit(page, "/");
  const path = `${HOLDERS}/${await revoke.getAttribute("data-ssk-revoke")}/revoke`;

  await revoke.click();
  await page.locator("#ssk-revoke-reason").fill(REASON);
  await refuseNext(page, "POST", path, 429, "RATE_LIMITED");
  const release = await hold(page, path);

  await page.locator("#ssk-revoke-submit").click();
  await page.keyboard.press("Escape");
  await scrolling(key("End"))(page);
  release();
  await expectInView(page.locator("#ssk-holders-problem"));
});

for (const [how, scrollUp] of Object.entries({
  "the wheel": (page: Page) => page.mouse.wheel(0, -9999),
  "the keys": (page: Page) => page.keyboard.press("Home"),
  // A headless browser does not scroll for a gesture, so the page does it itself.
  "a finger": (page: Page) =>
    page.evaluate(() => {
      document.body.dispatchEvent(new Event("touchmove", { bubbles: true }));
      scrollTo(0, 0);
    })
})) {
  test(`the keyboard comes back without a scroll to a reader who scrolled on with ${how}`, async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 400 });
    await visit(page, "/documents");
    const release = await pressAndHold(
      page,
      "#ssk-doc-ledger-apply",
      `${LEDGER}?**`,
      "reads"
    );

    await expect(page.locator("body")).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await scrollUp(page);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    release();
    await expect(page.locator("#ssk-doc-ledger-apply")).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}
