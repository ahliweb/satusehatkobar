/**
 * Evidence of UI-01 (the home screen): the screen side of REQ-022 (TST-022-1,
 * TST-022-2) and of every scenario of REQ-082 runs in a real browser against the mock
 * generated from the contract, through the harness page `/home`.
 *
 * Which rows wait for the reader is the answer of the server, proved by the integration
 * suites of the agendas, the decisions and the documents. Here the harness answers the
 * three lists with the rows that a test gives it, and the test reads what the screen
 * makes of them: the order, the words, the one link of each row, and what it says when a
 * list is missing.
 *
 * Also here: axe with no `serious` or `critical` violation and no horizontal scroll at
 * 360 px.
 */
import AxeBuilder from "@axe-core/playwright";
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
const AGENDA = ID(201);
const ORDER = ID(501);
const TASK = ID(601);
const PATHS = {
  tasks: "/api/v1/ssk/approval-tasks",
  agendas: "/api/v1/ssk/agendas",
  orders: "/api/v1/ssk/duty-orders"
};
const NOTHING = "Tidak ada yang menunggu Anda.";

type List = keyof typeof PATHS;
type Row = Record<string, unknown>;

const order = (over: Row = {}): Row => ({
  id: ORDER,
  trackingCode: "ST-7K3QF",
  title: "Supervisi imunisasi di Puskesmas Contoh 1",
  unitName: "Bidang Contoh A",
  startsOn: "2027-02-12",
  endsOn: "2027-02-14",
  memberCount: 1,
  hasCost: true,
  status: "returned",
  activeRoleLabel: null,
  lastDecisionAt: "2027-02-01T03:12:00.250Z",
  ...over
});

const task = (over: Row = {}): Row => ({
  id: TASK,
  dutyOrder: order({
    status: "in_review",
    activeRoleLabel: "Sekretaris Dinas",
    lastDecisionAt: null
  }),
  stepNo: 2,
  roleLabel: "Sekretaris Dinas",
  openedAt: "2027-02-01T03:12:00.250Z",
  isLate: false,
  contentSha256: "3f".repeat(32),
  hasOverlapWarning: false,
  ...over
});

const agenda = (over: Row = {}): Row => ({
  id: AGENDA,
  unit: {
    id: ID(101),
    name: "Bidang Contoh A",
    orgLevel: "dinas",
    letterCode: "BID-A"
  },
  title: "Pertemuan kader Contoh",
  description: null,
  startsAt: "2027-02-08T01:00:00Z",
  endsAt: "2027-02-08T09:00:00Z",
  locationText: "Puskesmas Contoh 1",
  regionCode: null,
  status: "proposed",
  statusSince: "2027-01-21T06:45:00Z",
  lastReason: null,
  activeDutyOrders: 0,
  createdByMe: false,
  mayDecide: true,
  mayCreateDutyOrder: true,
  unitActive: true,
  rowVersion: 3,
  ...over
});

async function force(page: Page, list: List, status: number, body: unknown) {
  await page.request.post(`${harness.origin}/__harness/force`, {
    data: { method: "GET", path: PATHS[list], response: { status, body } }
  });
}

const rows = (page: Page, list: List, items: Row[], more = false) =>
  force(page, list, 200, {
    success: true,
    data: { items, nextCursor: more ? "halaman-berikut" : null },
    meta: { correlationId: "corr-mock" }
  });

const refusal = (
  page: Page,
  list: List,
  status = 500,
  code = "INTERNAL_ERROR"
) =>
  force(page, list, status, {
    success: false,
    error: { code, message: "Pesan server yang tidak ditampilkan." },
    meta: { correlationId: "corr-mock" }
  });

/** The home screen with these rows; a list that is not named has none. */
async function openHome(
  page: Page,
  lists: Partial<Record<List, Row[]>> = {},
  query = ""
) {
  for (const list of Object.keys(PATHS) as List[]) {
    await rows(page, list, lists[list] ?? []);
  }

  await page.goto(`${harness.origin}/home${query}`);
}

async function requests(page: Page, list: List): Promise<HarnessRequest[]> {
  const log = (await (
    await page.request.get(`${harness.origin}/__harness/log`)
  ).json()) as HarnessRequest[];

  return log.filter((entry) => entry.path === PATHS[list]);
}

const waiting = (page: Page) => page.locator("#ssk-home-task-list > li");

test.describe("UI-01: what waits for the reader", () => {
  const KINDS: {
    name: string;
    lists: Partial<Record<List, Row[]>>;
    title: string;
    line: string;
    action: string;
    href: string;
  }[] = [
    {
      name: "TST-022-1: a step of the reader's office, with the tracking code",
      lists: { tasks: [task()] },
      title: "Supervisi imunisasi di Puskesmas Contoh 1",
      line: "ST-7K3QF, menunggu keputusan Anda sebagai Sekretaris Dinas sejak 1 Februari 2027, 10.12 WIB",
      action: "Tinjau",
      href: `/approvals?task=${TASK}`
    },
    {
      name: "TST-082-1: a duty order that was sent back",
      lists: { orders: [order()] },
      title: "Supervisi imunisasi di Puskesmas Contoh 1",
      line: "ST-7K3QF, dikembalikan kepada Anda pada 1 Februari 2027, 10.12 WIB",
      action: "Perbaiki",
      href: `/duty-order?id=${ORDER}`
    },
    {
      name: "TST-082-2: an agenda that was sent back",
      lists: { agendas: [agenda({ status: "draft", createdByMe: true })] },
      title: "Pertemuan kader Contoh",
      line: "Agenda, dikembalikan kepada Anda pada 21 Januari 2027, 13.45 WIB",
      action: "Perbaiki",
      href: `/agenda?id=${AGENDA}`
    },
    {
      name: "TST-082-3: a proposed agenda of the reader's unit",
      lists: { agendas: [agenda()] },
      title: "Pertemuan kader Contoh",
      line: "Agenda, menunggu konfirmasi Anda sejak 21 Januari 2027, 13.45 WIB",
      action: "Periksa",
      href: `/agenda?id=${AGENDA}`
    },
    {
      name: "TST-082-4: an approved duty order for the letter office",
      lists: { orders: [order({ status: "approved" })] },
      title: "Supervisi imunisasi di Puskesmas Contoh 1",
      line: "ST-7K3QF, disetujui pada 1 Februari 2027, 10.12 WIB, siap diterbitkan",
      action: "Terbitkan",
      href: `/document-order?id=${ORDER}`
    }
  ];

  for (const { name, lists, title, line, action, href } of KINDS) {
    test(`${name}: what waits, since when, and one link`, async ({ page }) => {
      await openHome(page, lists);

      await expect(waiting(page)).toHaveCount(1);
      await expect(page.locator("#ssk-home-count")).toHaveText("1 menunggu");
      await expect(waiting(page)).toContainText(title);
      await expect(waiting(page).locator("p")).toHaveText(line);

      const link = waiting(page).getByRole("link");

      await expect(link).toHaveCount(1);
      await expect(link).toHaveText(action);
      // Several rows can offer the same action, so its name says for which one.
      await expect(link).toHaveAccessibleName(`${action} ${title}`);
      await expect(link).toHaveAttribute("href", href);
      // The queue holds steps, so it is offered beside a step only.
      await expect(page.locator("#ssk-home-open-queue")).toHaveCount(
        "tasks" in lists ? 1 : 0
      );
    });
  }

  test("a step that waits too long is marked, and the queue stays one press away", async ({
    page
  }) => {
    await openHome(page, {
      tasks: [task({ isLate: true }), task({ id: ID(602) })]
    });

    await expect(waiting(page).first()).toContainText("Terlambat");
    await expect(waiting(page).last()).not.toContainText("Terlambat");

    const queue = page.locator("#ssk-home-open-queue");

    await expect(queue).toHaveAttribute("href", "/approvals");
    // It is apart from the last row, not part of it.
    const row = (await waiting(page).last().boundingBox())!;

    expect(
      (await queue.boundingBox())!.y - (row.y + row.height)
    ).toBeGreaterThanOrEqual(8);
  });

  test("TST-082-5: the two lists are asked for what waits for the reader, not for all that he may read", async ({
    page
  }) => {
    await openHome(page);
    await expect(page.locator("#ssk-home-body")).toContainText(NOTHING);

    for (const list of ["agendas", "orders"] as const) {
      const [asked, ...rest] = await requests(page, list);

      expect(rest).toEqual([]);
      expect(Object.fromEntries(new URLSearchParams(asked!.query))).toEqual({
        awaitingMe: "true",
        limit: "50"
      });
    }
  });

  test("TST-082-6: the longest waiting is on top, whatever its kind, and only its link is a main button", async ({
    page
  }) => {
    await openHome(page, {
      tasks: [task({ openedAt: "2027-02-03T01:00:00.000Z" })],
      agendas: [
        agenda({ title: "Agenda pertama", statusSince: "2027-01-20T01:00:00Z" })
      ],
      orders: [
        order({
          title: "ST kedua",
          lastDecisionAt: "2027-02-01T01:00:00.000Z"
        }),
        order({
          id: ID(502),
          title: "ST terakhir",
          status: "approved",
          lastDecisionAt: "2027-02-05T01:00:00.000Z"
        })
      ]
    });

    await expect(waiting(page).locator("strong")).toHaveText([
      "Agenda pertama",
      "ST kedua",
      "Supervisi imunisasi di Puskesmas Contoh 1",
      "ST terakhir"
    ]);
    await expect(page.locator("#ssk-home-count")).toHaveText("4 menunggu");
    await expect(page.locator("#ssk-home-body .btn-primary")).toHaveCount(1);
    await expect(waiting(page).first().getByRole("link")).toHaveClass(
      "btn-primary"
    );
  });

  test("TST-082-8: a list that has more rows than were read is counted as more than", async ({
    page
  }) => {
    await rows(page, "tasks", []);
    await rows(page, "agendas", [agenda()], true);
    await rows(page, "orders", [order()]);
    await page.goto(`${harness.origin}/home`);

    await expect(page.locator("#ssk-home-count")).toHaveText(
      "Lebih dari 2 menunggu"
    );
  });

  test("TST-022-2, TST-082-9: when every list was read and nothing waits, the screen says so", async ({
    page
  }) => {
    await openHome(page);

    await expect(page.locator("#ssk-home-body")).toHaveText(
      new RegExp(`${NOTHING}$`)
    );
    await expect(page.locator("#ssk-home-task-list")).toHaveCount(0);
    await expect(page.locator("#ssk-home-body [role=alert]")).toHaveCount(0);
  });
});

test.describe("UI-01: a list that is missing", () => {
  const PARTS: {
    list: List;
    others: Partial<Record<List, Row[]>>;
    says: string;
  }[] = [
    {
      list: "tasks",
      others: { agendas: [agenda()], orders: [order()] },
      says: "ST yang menunggu keputusan Anda tidak dapat dimuat."
    },
    {
      list: "agendas",
      others: { tasks: [task()], orders: [order()] },
      says: "Agenda yang menunggu Anda tidak dapat dimuat."
    },
    {
      list: "orders",
      others: { tasks: [task()], agendas: [agenda()] },
      says: "ST yang perlu diperbaiki atau diterbitkan tidak dapat dimuat."
    }
  ];

  for (const { list, others, says } of PARTS) {
    test(`TST-082-7: without the ${list} the rest is shown, the part is named and can be read again`, async ({
      page
    }) => {
      await refusal(page, list);
      await openHome(page, others);

      const problem = page.locator("#ssk-home-body [role=alert]");

      await expect(problem).toHaveText(says);
      await expect(waiting(page)).toHaveCount(2);

      // The next answer of the list was forced by openHome: it has no rows.
      for (const other of Object.keys(others) as List[]) {
        await rows(page, other, others[other]!);
      }

      await page.locator("[data-ssk-retry-home]").click();
      await expect(problem).toHaveCount(0);
      await expect(waiting(page)).toHaveCount(2);
    });

    test(`TST-082-7: without the ${list} the screen does not say that nothing waits`, async ({
      page
    }) => {
      await refusal(page, list);
      await openHome(page);

      await expect(page.locator("#ssk-home-body [role=alert]")).toHaveText(
        says
      );
      await expect(page.locator("#ssk-home-body")).not.toContainText(NOTHING);
    });
  }

  test("TST-082-7: two missing lists are both named in one message, with one button", async ({
    page
  }) => {
    // The button stays beside a refusal: the other list can still be read.
    await refusal(page, "agendas", 403, "ACCESS_DENIED");
    await refusal(page, "orders");
    await openHome(page, { tasks: [task()] });

    await expect(page.locator("#ssk-home-body [role=alert]")).toHaveText(
      `${PARTS[1]!.says} ${PARTS[2]!.says}`
    );
    await expect(page.locator("[data-ssk-retry-home]")).toHaveCount(1);
    await expect(waiting(page)).toHaveCount(1);
  });

  test("when no list can be read, one message and one button say so", async ({
    page
  }) => {
    for (const list of Object.keys(PATHS) as List[]) await refusal(page, list);
    await openHome(page, { orders: [order()] });

    await expect(page.locator("#ssk-home-body [role=alert]")).toHaveText(
      "Tugas Anda tidak dapat dimuat saat ini. Silakan coba lagi nanti."
    );
    await expect(page.locator("#ssk-home-body")).not.toContainText(NOTHING);
    await page.locator("[data-ssk-retry-home]").click();
    await expect(waiting(page)).toHaveCount(1);
  });

  test("after the list is read again the keyboard goes on at the heading of what waits", async ({
    page
  }) => {
    for (let n = 0; n < 2; n += 1) await refusal(page, "tasks");
    await openHome(page, { tasks: [task()] });

    const retry = page.locator("[data-ssk-retry-home]");

    // Refused once more: the reader is still at the button.
    await retry.press("Enter");
    await expect
      .poll(async () => (await requests(page, "tasks")).length)
      .toBe(2);
    await expect(retry).toBeFocused();

    await retry.press("Enter");
    await expect(retry).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Menunggu Anda" })
    ).toBeFocused();
  });

  test("a reader who is refused every list is told so, without a button that cannot help", async ({
    page
  }) => {
    for (const list of Object.keys(PATHS) as List[])
      await refusal(page, list, 403, "ACCESS_DENIED");
    await openHome(page);

    await expect(page.locator("#ssk-home-body [role=alert]")).toHaveText(
      "Anda tidak berwenang melihat halaman ini."
    );
    await expect(page.locator("[data-ssk-retry-home]")).toHaveCount(0);
  });

  test("TST-077-1: a task list refused for want of a second factor says how to see it", async ({
    page
  }) => {
    await refusal(page, "tasks", 403, "MFA_ENROLMENT_REQUIRED");
    await openHome(page);

    await expect(page.locator("#ssk-home-body [role=alert]")).toHaveText(
      "Bagian layar ini yang mewajibkan autentikasi dua faktor disembunyikan sampai Anda menyiapkannya di Akun saya dan membuka kembali layar ini."
    );
    await expect(page.locator("#ssk-home-body")).not.toContainText(NOTHING);
  });

  test("a list that the reader may not see is not asked for", async ({
    page
  }) => {
    await openHome(page, {}, "?without=tasks,agendas");

    await expect(page.locator("#ssk-home-body")).toContainText(NOTHING);
    expect(await requests(page, "tasks")).toEqual([]);
    expect(await requests(page, "agendas")).toEqual([]);
    expect(await requests(page, "orders")).toHaveLength(1);
  });

  test("REQ-077: an official whose tasks are withheld for want of a second factor is not told that nothing waits", async ({
    page
  }) => {
    const query = "?without=tasks&with=secondFactorMissing";
    const hidden = page.locator("#ssk-home-tasks-hidden");
    const says = "ST yang menunggu keputusan Anda tidak ditampilkan.";

    await openHome(page, {}, query);
    await expect(hidden).toHaveText(says);
    await expect(page.locator("#ssk-home-body")).not.toContainText(NOTHING);
    expect(await requests(page, "tasks")).toEqual([]);

    // What he may see is shown beside it.
    await openHome(page, { agendas: [agenda()] }, query);
    await expect(hidden).toHaveText(says);
    await expect(waiting(page)).toHaveCount(1);
  });
});

test.describe("UI-01: accessibility and narrow screens", () => {
  const LONG = `Pendampingan ${"pencatatanimunisasi".repeat(5)}`;

  test("every kind of row with a missing part: axe, and no sideways scroll at 360 px", async ({
    page
  }) => {
    await rows(page, "tasks", [task({ isLate: true })]);
    await rows(page, "agendas", [
      agenda(),
      agenda({ id: ID(202), title: LONG, status: "draft" })
    ]);
    await refusal(page, "orders");
    await page.goto(`${harness.origin}/home`);
    await expect(waiting(page)).toHaveCount(3);

    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();

    expect(
      violations.filter(
        ({ impact }) => impact === "serious" || impact === "critical"
      )
    ).toEqual([]);

    await page.setViewportSize({ width: 360, height: 800 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
    ).toBe(0);
    // Nothing is cut off either: the title breaks inside its row.
    for (const row of await waiting(page).all()) {
      expect(
        await row.evaluate((node) => node.scrollWidth - node.clientWidth)
      ).toBe(0);
    }
  });
});
