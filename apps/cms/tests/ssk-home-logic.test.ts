/**
 * What the home screen lists and in which order (REQ-082, UI-01). Pure: no browser. What
 * the reader sees of it is in `tests/ssk-mock/ssk-home.e2e.ts`. Synthetic data only.
 */
import { describe, expect, test } from "bun:test";

import {
  SSK_AGENDA_STATUSES,
  SSK_DUTY_ORDER_STATUSES,
  type SskAgenda,
  type SskApprovalTask,
  type SskDutyOrderItem
} from "../src/lib/ui/ssk-api-client";
import { whatWaits } from "../src/lib/ui/ssk-home-logic";

const order = (over: Partial<SskDutyOrderItem> = {}): SskDutyOrderItem => ({
  id: "order",
  trackingCode: "ST-7K3QF",
  title: "Supervisi Contoh",
  unitName: "Bidang Contoh A",
  startsOn: "2027-02-08",
  endsOn: "2027-02-09",
  memberCount: 1,
  hasCost: false,
  status: "returned",
  activeRoleLabel: null,
  lastDecisionAt: "2027-02-01T03:00:00.000Z",
  ...over
});

const task = (over: Partial<SskApprovalTask> = {}): SskApprovalTask => ({
  id: "task",
  dutyOrder: order({ status: "in_review", lastDecisionAt: null }),
  stepNo: 2,
  roleLabel: "Sekretaris Dinas",
  openedAt: "2027-02-01T03:00:00.000Z",
  isLate: false,
  contentSha256: "0".repeat(64),
  hasOverlapWarning: false,
  ...over
});

const agenda = (over: Partial<SskAgenda> = {}): SskAgenda => ({
  id: "agenda",
  unit: {
    id: "unit",
    name: "Bidang Contoh A",
    orgLevel: "dinas",
    letterCode: "BID-A"
  },
  title: "Agenda Contoh",
  description: null,
  startsAt: "2027-02-08T01:00:00Z",
  endsAt: "2027-02-08T09:00:00Z",
  locationText: "Puskesmas Contoh 1",
  regionCode: null,
  status: "proposed",
  statusSince: "2027-02-01T03:00:00Z",
  lastReason: null,
  activeDutyOrders: 0,
  createdByMe: false,
  mayDecide: true,
  mayCreateDutyOrder: true,
  unitActive: true,
  rowVersion: 1,
  ...over
});

const none = { tasks: [], agendas: [], orders: [] };

describe("what waits for the reader of the home screen (REQ-082)", () => {
  test("a step says which office decides and whether it is late, and opens the step", () => {
    expect(whatWaits({ ...none, tasks: [task({ isLate: true })] })).toEqual([
      {
        kind: "step",
        id: "task",
        title: "Supervisi Contoh",
        code: "ST-7K3QF",
        role: "Sekretaris Dinas",
        since: "2027-02-01T03:00:00.000Z",
        late: true
      }
    ]);
  });

  test("an agenda waits as a proposal, or as one that was sent back", () => {
    const [proposal, returned] = whatWaits({
      ...none,
      agendas: [
        agenda(),
        agenda({ id: "back", status: "draft", createdByMe: true })
      ]
    });

    expect(proposal).toEqual({
      kind: "proposal",
      id: "agenda",
      title: "Agenda Contoh",
      code: "",
      role: "",
      since: "2027-02-01T03:00:00Z",
      late: false
    });
    expect(returned).toMatchObject({ kind: "returnedAgenda", id: "back" });
  });

  test("a duty order waits as one that was sent back, or as one to issue", () => {
    const [returned, approved] = whatWaits({
      ...none,
      orders: [order(), order({ id: "issue", status: "approved" })]
    });

    expect(returned).toEqual({
      kind: "returnedOrder",
      id: "order",
      title: "Supervisi Contoh",
      code: "ST-7K3QF",
      role: "",
      since: "2027-02-01T03:00:00.000Z",
      late: false
    });
    expect(approved).toMatchObject({ kind: "approvedOrder", id: "issue" });
  });

  test("a row in a state that nobody has to act on is not listed", () => {
    expect(
      whatWaits({
        tasks: [],
        agendas: SSK_AGENDA_STATUSES.map((status) => agenda({ status })),
        orders: SSK_DUTY_ORDER_STATUSES.map((status) => order({ status }))
      })
        .map((entry) => entry.kind)
        .sort()
    ).toEqual(["approvedOrder", "proposal", "returnedAgenda", "returnedOrder"]);
  });

  test("TST-082-6: the longest waiting comes first, whatever its kind and however its time is written", () => {
    expect(
      whatWaits({
        tasks: [task({ openedAt: "2027-02-01T03:00:00.500Z" })],
        agendas: [
          agenda({ id: "last", statusSince: "2027-02-01T03:00:01Z" }),
          // The same second as the step, written without its fraction.
          agenda({ id: "second", statusSince: "2027-02-01T03:00:00Z" })
        ],
        orders: [order({ id: "first", lastDecisionAt: "2027-01-31T23:00:00Z" })]
      }).map((entry) => entry.id)
    ).toEqual(["first", "second", "task", "last"]);
  });
});
