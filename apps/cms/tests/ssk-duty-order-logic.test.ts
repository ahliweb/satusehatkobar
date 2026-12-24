/**
 * The pure rules of the duty order draft screens (issue S1/11): the checks of the
 * basics, destinations and costs steps, and what a submission still misses. The
 * browser side of each TST scenario is in `tests/ssk-mock/ssk-duty-order.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  checkBasics,
  activeBudgetCodes,
  budgetCodeState,
  checkCosts,
  controlOf,
  costLineOfMissing,
  serverMissingItem,
  checkDestinations,
  dayOfInstant,
  draftOf,
  formatMoney,
  isDay,
  isEditable,
  longerThanAgenda,
  missingForSubmission,
  missingItems,
  normalizeDecimal,
  plainDecimal,
  splitConflicts,
  stepOfMissing,
  storedAmount,
  unsavedSteps,
  type CostRow,
  type DraftStep,
  type WizardDraft
} from "../src/lib/ui/ssk-duty-order-logic";
import type { SskCosts, SskDutyOrder } from "../src/lib/ui/ssk-api-client";

const basics = {
  title: "Supervisi imunisasi",
  taskText: "Melaksanakan supervisi.",
  basisText: "",
  startsOn: "2027-02-12",
  endsOn: "2027-02-14"
};

describe("isDay and the editable statuses", () => {
  test("a real calendar day only", () => {
    expect(isDay("2027-02-28")).toBe(true);
    expect(isDay("2027-02-30")).toBe(false);
    expect(isDay("2027-2-3")).toBe(false);
    expect(isDay("")).toBe(false);
  });

  test("content changes only while a draft or returned (ALG-002)", () => {
    expect(isEditable("draft")).toBe(true);
    expect(isEditable("returned")).toBe(true);
    for (const status of [
      "in_review",
      "approved",
      "issued",
      "cancelled"
    ] as const) {
      expect(isEditable(status)).toBe(false);
    }
  });
});

describe("checkBasics", () => {
  test("a complete form becomes the body, an empty basis becomes null", () => {
    const checked = checkBasics(basics);

    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.body.basisText).toBeNull();
  });

  test("marks each field that is wrong", () => {
    const checked = checkBasics({
      title: " ",
      taskText: "ab",
      basisText: "x".repeat(1001),
      startsOn: "2027-02-30",
      endsOn: "2027-02-01"
    });

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.errors).toEqual({
        title: "required",
        taskText: "taskLength",
        basisText: "basisLength",
        startsOn: "date"
      });
    }
  });

  test("an end before the start marks the end", () => {
    const checked = checkBasics({ ...basics, endsOn: "2027-02-01" });

    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.errors.endsOn).toBe("endBeforeStart");
  });
});

describe("checkDestinations (TST-008-1, TST-008-2)", () => {
  const range = { startsOn: "2027-02-12", endsOn: "2027-02-14" };

  test("two destinations on the 12th and 13th are accepted in order", () => {
    const checked = checkDestinations(
      [
        {
          placeText: "Puskesmas Contoh 1",
          arriveOn: "2027-02-12",
          leaveOn: "2027-02-12"
        },
        {
          placeText: "Puskesmas Contoh 2",
          arriveOn: "2027-02-13",
          leaveOn: "2027-02-13"
        }
      ],
      range
    );

    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.destinations.map((entry) => entry.placeText)).toEqual([
        "Puskesmas Contoh 1",
        "Puskesmas Contoh 2"
      ]);
    }
  });

  test("a destination on the 15th marks that row", () => {
    const checked = checkDestinations(
      [
        {
          placeText: "Puskesmas Contoh 1",
          arriveOn: "2027-02-12",
          leaveOn: "2027-02-12"
        },
        {
          placeText: "Puskesmas Contoh 2",
          arriveOn: "2027-02-15",
          leaveOn: "2027-02-15"
        }
      ],
      range
    );

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(Object.keys(checked.errors)).toEqual(["1"]);
      expect(checked.errors[1]).toEqual({
        arriveOn: "outsideRange",
        leaveOn: "outsideRange"
      });
    }
  });

  test("leaving before arriving and a missing list are refused", () => {
    const reversed = checkDestinations(
      [
        {
          placeText: "Puskesmas Contoh 1",
          arriveOn: "2027-02-13",
          leaveOn: "2027-02-12"
        }
      ],
      range
    );

    expect(reversed.ok).toBe(false);
    if (!reversed.ok)
      expect(reversed.errors[0]?.leaveOn).toBe("leaveBeforeArrive");
    const none = checkDestinations([], range);

    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.empty).toBe(true);
  });
});

describe("normalizeDecimal", () => {
  test("reads whole numbers and one or two places, with a point or a comma", () => {
    expect(normalizeDecimal("3")).toBe("3.00");
    expect(normalizeDecimal("100000")).toBe("100000.00");
    expect(normalizeDecimal("100000,5")).toBe("100000.50");
    expect(normalizeDecimal(" 250000.25 ")).toBe("250000.25");
  });

  test("refuses what could be misread", () => {
    for (const bad of [
      "",
      "1.000.000",
      "100.000,00",
      "-1",
      "1e3",
      "abc",
      "1.234"
    ]) {
      expect(normalizeDecimal(bad)).toBeNull();
    }
  });
});

describe("plainDecimal", () => {
  test("a stored number reads as a person writes it, and is read back as the same number", () => {
    for (const [stored, written] of [
      ["2.00", "2"],
      ["150000.00", "150000"],
      ["100.00", "100"],
      ["0.00", "0"],
      ["1.50", "1,50"],
      ["100000.05", "100000,05"]
    ] as const) {
      expect(plainDecimal(stored)).toBe(written);
      expect(normalizeDecimal(written)).toBe(stored);
    }
  });
});

describe("checkCosts (TST-009-1, TST-051-1, TST-051-2)", () => {
  const row = {
    component: "daily_allowance" as const,
    memberId: "",
    fundingSource: "CONTOH-A",
    accountCode: "",
    quantity: "3",
    unitLabel: "hari",
    unitPrice: "100000"
  };

  test("sends the decimals as two-place strings and never an amount", () => {
    const checked = checkCosts({
      rows: [
        row,
        {
          ...row,
          component: "transport",
          quantity: "1",
          unitLabel: "kali",
          unitPrice: "250000"
        }
      ],
      departFrom: "Kantor Dinas Contoh",
      transportMode: "Kendaraan dinas"
    });

    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.lines[0]).toEqual({
        memberId: null,
        component: "daily_allowance",
        fundingSource: "CONTOH-A",
        accountCode: null,
        quantity: "3.00",
        unitLabel: "hari",
        unitPrice: "100000.00"
      });
      expect(JSON.stringify(checked.lines)).not.toContain("amount");
    }
  });

  test("an order with lines and no departure place is refused and marked", () => {
    const checked = checkCosts({
      rows: [row],
      departFrom: " ",
      transportMode: "Kendaraan dinas"
    });

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.errors.departFrom).toBe("required");
      expect(checked.errors.transportMode).toBeUndefined();
    }
  });

  test("an order without lines asks for neither field and sends null", () => {
    const checked = checkCosts({ rows: [], departFrom: "", transportMode: "" });

    expect(checked).toEqual({
      ok: true,
      lines: [],
      departFrom: null,
      transportMode: null
    });
  });

  test("marks a bad quantity, a zero quantity and a bad price", () => {
    const checked = checkCosts({
      rows: [
        { ...row, quantity: "0" },
        { ...row, quantity: "x", unitPrice: "1.000" }
      ],
      departFrom: "A",
      transportMode: "B"
    });

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.errors.rows[0]?.quantity).toBe("quantityPositive");
      expect(checked.errors.rows[1]).toEqual({
        quantity: "decimal",
        unitPrice: "decimal"
      });
    }
  });
});

describe("missingForSubmission (TST-006-2, TST-051-1)", () => {
  const complete = {
    agendaId: null,
    title: "Supervisi imunisasi",
    taskText: "Melaksanakan supervisi.",
    basisText: "Surat permintaan CONTOH/001",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: [{}] as never,
    destinations: [{}] as never,
    hasCost: false
  };

  test("a complete order misses nothing", () => {
    expect(missingForSubmission(complete, null)).toEqual([]);
  });

  test("an order without an agenda needs its basis; one with an agenda does not", () => {
    expect(missingForSubmission({ ...complete, basisText: " " }, null)).toEqual(
      ["basis"]
    );
    expect(
      missingForSubmission(
        {
          ...complete,
          agendaId: "00000000-0000-4000-8000-000000000201",
          basisText: null
        },
        null
      )
    ).toEqual([]);
  });

  test("an order with cost needs the two SPD fields; one without does not ask", () => {
    const withCost = { ...complete, hasCost: true };

    expect(
      missingForSubmission(withCost, { departFrom: null, transportMode: "x" })
    ).toEqual(["departFrom"]);
    expect(
      missingForSubmission(withCost, { departFrom: "", transportMode: "" })
    ).toEqual(["departFrom", "transportMode"]);
    expect(
      missingForSubmission(complete, { departFrom: null, transportMode: null })
    ).toEqual([]);
  });

  test("members and destinations are required", () => {
    expect(
      missingForSubmission(
        { ...complete, members: [] as never, destinations: [] as never },
        null
      )
    ).toEqual(["members", "destinations"]);
  });
});

const person = (n: number, isLead = false) => ({
  id: `member-${n}`,
  employmentId: `employment-${n}`,
  name: `Pegawai Contoh 0${n}`,
  nipMasked: null,
  rankGrade: null,
  positionTitle: "Pelaksana Contoh",
  unitName: "Bidang Contoh A",
  isLead
});
const saved: { order: SskDutyOrder; costs: SskCosts } = {
  order: {
    id: "order-1",
    trackingCode: "ST-7K3QF",
    unit: {
      id: "unit-1",
      name: "Bidang Contoh A",
      orgLevel: "dinas",
      letterCode: "BID-A"
    },
    agendaId: null,
    agendaPeriod: null,
    title: "Supervisi contoh",
    taskText: "Baris pertama.\r\nBaris kedua.",
    basisText: "Undangan CONTOH/01/2027.",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: [person(1, true), person(2)],
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-13"
      }
    ],
    hasCost: true,
    status: "draft",
    currentRound: 0,
    activeStep: null,
    createdByMe: true,
    rowVersion: 2
  },
  costs: {
    lines: [
      {
        id: "line-1",
        memberId: null,
        component: "transport",
        fundingSource: "CONTOH-A",
        accountCode: null,
        quantity: "3.00",
        unitLabel: "kali",
        unitPrice: "250000.50",
        amount: "750001.50"
      }
    ],
    total: "750001.50",
    departFrom: "Kantor Dinas Contoh",
    transportMode: "Kendaraan dinas",
    rowVersion: 2
  }
};
/** What the forms hold after `edit` was typed over what is saved. */
function typed(edit: (draft: WizardDraft) => void = () => {}): WizardDraft {
  const draft = draftOf(saved.order, saved.costs);

  edit(draft);

  return draft;
}

test("the forms start from the saved numbers as a person writes them", () => {
  expect(typed().costs.rows[0]).toMatchObject({
    quantity: "3",
    unitPrice: "250000,50"
  });
});

describe("the amount of a line that is being changed (TST-009-2)", () => {
  const [line] = saved.costs.lines;
  const amountOf = (change: Partial<CostRow> = {}): string | null =>
    storedAmount({ ...typed().costs.rows[0]!, ...change }, line);

  test("is the server's while the form says what was saved, however it is written", () => {
    expect(amountOf()).toBe("750001.50");
    for (const same of [
      { quantity: "3,00" },
      { quantity: " 3.0 " },
      { unitPrice: "250000.50" },
      { unitPrice: "250000,5" },
      { unitLabel: " kali " }
    ]) {
      expect({ same, amount: amountOf(same) }).toEqual({
        same,
        amount: "750001.50"
      });
    }
  });

  test("is not known once any of its fields says something else", () => {
    for (const change of [
      { component: "lodging" },
      { memberId: "member-1" },
      { fundingSource: "CONTOH-B" },
      { accountCode: "CONTOH-1" },
      { quantity: "4" },
      { quantity: "" },
      { unitLabel: "hari" },
      { unitPrice: "250000" },
      { unitPrice: "banyak" }
    ] satisfies Partial<CostRow>[]) {
      expect({ change, amount: amountOf(change) }).toEqual({
        change,
        amount: null
      });
    }
  });

  test("is not known for a line that was never saved", () => {
    expect(storedAmount(typed().costs.rows[0]!, undefined)).toBeNull();
  });
});

describe("a step with a change that was not saved (TST-011-3)", () => {
  const unsaved = (draft: WizardDraft): DraftStep[] =>
    unsavedSteps(draftOf(saved.order, saved.costs), draft);

  test("what was only looked at is no change", () => {
    expect(unsaved(typed())).toEqual([]);
    expect(
      unsaved(
        typed((draft) => {
          draft.basics.title = " Supervisi contoh ";
          draft.basics.taskText = "Baris pertama.\nBaris kedua.";
          draft.costs.rows[0]!.quantity = "3";
          draft.costs.rows[0]!.unitPrice = "250000,5";
        })
      )
    ).toEqual([]);
  });

  test("every other change is one, in the order of the steps", () => {
    const edits: [DraftStep, (draft: WizardDraft) => void][] = [
      ["basics", (draft) => (draft.basics.basisText = "")],
      [
        "basics",
        (draft) => (draft.basics.taskText = "Baris pertama. Baris kedua.")
      ],
      ["members", (draft) => draft.members.pop()],
      ["members", (draft) => draft.members.reverse()],
      ["members", (draft) => (draft.members[1]!.isLead = true)],
      [
        "destinations",
        (draft) => (draft.destinations[0]!.leaveOn = "2027-02-14")
      ],
      ["costs", (draft) => (draft.costs.rows[0]!.quantity = "4")],
      ["costs", (draft) => (draft.costs.rows = [])],
      ["costs", (draft) => (draft.costs.departFrom = "Puskesmas Contoh 1")]
    ];

    for (const [step, edit] of edits) {
      expect(unsaved(typed(edit))).toEqual([step]);
    }
    expect(
      unsaved(
        typed((draft) => {
          draft.costs.rows = [];
          draft.members.pop();
        })
      )
    ).toEqual(["members", "costs"]);
  });

  test("the two SPD fields count only while there is a cost line", () => {
    const none = draftOf(saved.order, null);

    expect(
      unsavedSteps(none, {
        ...none,
        costs: { ...none.costs, departFrom: "Kantor Dinas Contoh" }
      })
    ).toEqual([]);
  });
});

describe("what keeps an order from being submitted", () => {
  const gone = { ...saved.order, basisText: null, destinations: [] };

  test("what is missing and what the server refused, once each, in the order of the steps", () => {
    expect(
      missingItems(
        gone,
        saved.costs,
        ["line.0.fundingSource", "member.employment-2", "basis"],
        draftOf(gone, saved.costs)
      )
    ).toEqual([
      "basis",
      "member.employment-2",
      "destinations",
      "line.0.fundingSource"
    ]);
  });

  test("a step with an unsaved change is named instead of what it misses", () => {
    const draft = draftOf(gone, saved.costs);

    draft.basics.basisText = "Undangan CONTOH/02/2027.";
    expect(missingItems(gone, saved.costs, ["basis"], draft)).toEqual([
      "unsaved.basics",
      "destinations"
    ]);
  });

  test("an executor who was refused and is not in the order is no obstacle", () => {
    expect(
      missingItems(saved.order, saved.costs, ["member.employment-9"], typed())
    ).toEqual([]);
  });

  test("costs that could not be read are not judged", () => {
    expect(
      missingItems(saved.order, null, [], draftOf(saved.order, null))
    ).toEqual([]);
  });

  test("each obstacle leads to its step", () => {
    expect(
      (
        [
          "title",
          "period",
          "members",
          "member.employment-2",
          "destinations",
          "transportMode",
          "line.3.accountCode",
          "unsaved.destinations"
        ] as const
      ).map(stepOfMissing)
    ).toEqual([
      "basics",
      "basics",
      "members",
      "members",
      "destinations",
      "costs",
      "costs",
      "destinations"
    ]);
  });

  test("a refused field is the control of its step", () => {
    expect(
      [
        "title",
        "members.1.employmentId",
        "destinations.0.leaveOn",
        "lines.2.unitPrice",
        "departFrom"
      ].map(controlOf)
    ).toEqual([
      "ssk-duty-title",
      "ssk-duty-member-1-remove",
      "ssk-duty-dest-0-leaveOn",
      "ssk-duty-line-2-unitPrice",
      "ssk-duty-departFrom"
    ]);
  });

  test("TST-007-4: a refused executor is named by the order the server judged", () => {
    const { members } = saved.order;

    expect(serverMissingItem("members.1.employmentId", members)).toBe(
      "member.employment-2"
    );
    expect(serverMissingItem("members.7.employmentId", members)).toBe(
      "members"
    );
    expect(serverMissingItem("members", members)).toBe("members");
  });
});

describe("conflicts and days", () => {
  test("splits the refusing conflicts from the warnings", () => {
    const split = splitConflicts([
      { severity: "block" as const },
      { severity: "warn" as const }
    ]);

    expect(split.blocking).toHaveLength(1);
    expect(split.warnings).toHaveLength(1);
  });

  test("the WIB day of an instant", () => {
    expect(dayOfInstant("2027-02-08T20:00:00Z")).toBe("2027-02-09");
    expect(dayOfInstant("2027-02-08T01:00:00Z")).toBe("2027-02-08");
    expect(dayOfInstant("nope")).toBe("");
  });
});

describe("an order that lasts longer than its agenda (TST-005-4)", () => {
  const agenda = { startsOn: "2027-02-08", endsOn: "2027-02-09" };
  const daysOf = (
    startsOn: string,
    endsOn: string,
    agendaPeriod: SskDutyOrder["agendaPeriod"] = agenda
  ) => longerThanAgenda({ startsOn, endsOn, agendaPeriod });

  test("gives the days of both, the first and the last included", () => {
    expect(daysOf("2027-02-08", "2027-02-11")).toEqual({ agenda: 2, order: 4 });
    expect(daysOf("2027-02-08", "2027-02-10")).toEqual({ agenda: 2, order: 3 });
    // Over the end of a month, in a year with 29 February.
    expect(
      daysOf("2028-02-28", "2028-03-02", {
        startsOn: "2028-02-28",
        endsOn: "2028-02-28"
      })
    ).toEqual({ agenda: 1, order: 4 });
  });

  test("the length counts, not the days themselves", () => {
    expect(daysOf("2027-02-08", "2027-02-09")).toBeNull();
    expect(daysOf("2027-02-09", "2027-02-09")).toBeNull();
    // Other days, as many as the agenda has: the dates are in the detail (TST-005-3).
    expect(daysOf("2027-02-15", "2027-02-16")).toBeNull();
    expect(daysOf("2027-02-15", "2027-02-17")).toEqual({ agenda: 2, order: 3 });
  });

  test("an order without an agenda has nothing to be compared with", () => {
    expect(daysOf("2027-02-08", "2027-03-08", null)).toBeNull();
  });
});

describe("formatMoney", () => {
  test("groups the whole part by text and keeps both decimals", () => {
    expect(formatMoney("550000.00")).toBe("Rp 550.000,00");
    expect(formatMoney("0.33")).toBe("Rp 0,33");
    expect(formatMoney("1234567890123.45")).toBe("Rp 1.234.567.890.123,45");
  });

  test("returns what is not an amount untouched", () => {
    expect(formatMoney("abc")).toBe("abc");
  });
});

describe("the shared list on a cost line (REQ-079)", () => {
  const entry = (
    kind: "funding_source" | "account_code",
    code: string,
    status: "active" | "inactive" = "active"
  ) => ({
    id: `${kind}-${code}`,
    kind,
    code,
    name: `Butir ${code}`,
    status,
    rowVersion: 1
  });
  const codes = [
    entry("funding_source", "CONTOH-A"),
    entry("funding_source", "CONTOH-LAMA", "inactive"),
    entry("account_code", "9.9.99.01")
  ];
  const row = {
    component: "daily_allowance" as const,
    memberId: "",
    fundingSource: "CONTOH-A",
    accountCode: "",
    quantity: "1",
    unitLabel: "hari",
    unitPrice: "1"
  };
  const check = (over: Partial<typeof row>) =>
    checkCosts({
      rows: [{ ...row, ...over }],
      departFrom: "A",
      transportMode: "B",
      codes
    });

  test("TST-079-4: only active entries of the kind are offered", () => {
    expect(
      activeBudgetCodes(codes, "funding_source").map((item) => item.code)
    ).toEqual(["CONTOH-A"]);
  });

  test("TST-079-3: a code is active, inactive or unknown, per kind and as written", () => {
    expect(budgetCodeState(codes, "funding_source", "CONTOH-A")).toBe("active");
    expect(budgetCodeState(codes, "funding_source", "CONTOH-LAMA")).toBe(
      "inactive"
    );
    expect(budgetCodeState(codes, "funding_source", "contoh-a")).toBe(
      "unknown"
    );
    expect(budgetCodeState(codes, "account_code", "CONTOH-A")).toBe("unknown");
  });

  test("TST-079-3: a line with a code outside the list is not sent", () => {
    const checked = check({
      fundingSource: "CONTOH-LAMA",
      accountCode: "9.9"
    });

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.errors.rows[0]).toEqual({
        fundingSource: "notListed",
        accountCode: "notListed"
      });
    }
  });

  test("TST-079-3: the account code stays optional", () => {
    expect(check({}).ok).toBe(true);
    expect(check({ accountCode: "9.9.99.01" }).ok).toBe(true);
  });

  test("TST-079-5: a refused cost line is named by its number", () => {
    expect(serverMissingItem("lines.1.fundingSource", [])).toBe(
      "line.1.fundingSource"
    );
    expect(serverMissingItem("lines.0.accountCode", [])).toBe(
      "line.0.accountCode"
    );
    expect(serverMissingItem("taskText", [])).toBe("task");
    expect(serverMissingItem("endsOn", [])).toBe("period");
    expect(serverMissingItem("lines.0.quantity", [])).toBeNull();
    expect(costLineOfMissing("line.1.fundingSource")).toEqual({
      index: 1,
      field: "fundingSource"
    });
    expect(costLineOfMissing("departFrom")).toBeNull();
  });
});
