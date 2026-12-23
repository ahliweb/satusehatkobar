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
  costLineOfMissing,
  serverMissingItem,
  checkDestinations,
  dayOfInstant,
  formatMoney,
  isDay,
  isEditable,
  missingForSubmission,
  normalizeDecimal,
  splitConflicts
} from "../src/lib/ui/ssk-duty-order-logic";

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
    expect(serverMissingItem("lines.1.fundingSource")).toBe(
      "line.1.fundingSource"
    );
    expect(serverMissingItem("lines.0.accountCode")).toBe("line.0.accountCode");
    expect(serverMissingItem("taskText")).toBe("task");
    expect(serverMissingItem("endsOn")).toBe("period");
    expect(serverMissingItem("lines.0.quantity")).toBeNull();
    expect(costLineOfMissing("line.1.fundingSource")).toEqual({
      index: 1,
      field: "fundingSource"
    });
    expect(costLineOfMissing("departFrom")).toBeNull();
  });
});
