/**
 * The pure rules of the agenda screens (issue S1/08): time zone arithmetic, the
 * month grid, which controls an agenda offers a reader, and the form checks.
 * The browser side of each TST scenario is in `tests/ssk-mock/ssk-agenda.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  agendaDays,
  agendasOnDay,
  checkAgendaForm,
  checkReason,
  countByDay,
  formatWibPeriod,
  instantToWibLocal,
  isMonth,
  monthBounds,
  monthOf,
  monthWeeks,
  planAgendaActions,
  shiftMonth,
  wibDayOf,
  wibLocalToInstant,
  type SskAgendaCapabilities
} from "../src/lib/ui/ssk-agenda-logic";
import type { SskAgenda, SskAgendaStatus } from "../src/lib/ui/ssk-api-client";

const ALL: SskAgendaCapabilities = {
  create: true,
  update: true,
  approve: true,
  cancel: true,
  createDutyOrder: true
};

describe("WIB time", () => {
  test("a datetime-local value is read as WIB and written as UTC", () => {
    expect(wibLocalToInstant("2027-02-08T08:00")).toBe("2027-02-08T01:00:00Z");
    expect(instantToWibLocal("2027-02-08T01:00:00Z")).toBe("2027-02-08T08:00");
  });

  test("a day that does not exist is refused instead of rolling over", () => {
    expect(wibLocalToInstant("2027-02-30T08:00")).toBeNull();
    expect(wibLocalToInstant("2027-02-08T25:00")).toBeNull();
    expect(wibLocalToInstant("")).toBeNull();
  });

  test("an agenda that starts after 17:00 UTC belongs to the next WIB day", () => {
    expect(wibDayOf("2027-02-08T18:00:00Z")).toBe("2027-02-09");
  });

  test("a period is written with the month as a word", () => {
    expect(
      formatWibPeriod("2027-02-08T01:00:00Z", "2027-02-08T05:00:00Z")
    ).toContain("Februari");
  });
});

describe("the month", () => {
  test("bounds, shifting and validation", () => {
    expect(monthBounds("2027-02")).toEqual({
      from: "2027-02-01",
      to: "2027-02-28"
    });
    expect(monthBounds("2028-02").to).toBe("2028-02-29");
    expect(shiftMonth("2027-12", 1)).toBe("2028-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthOf("2027-02-08")).toBe("2027-02");
    expect(isMonth("2027-13")).toBe(false);
    expect(isMonth("2027-02")).toBe(true);
  });

  test("the grid has whole weeks, Monday first", () => {
    const weeks = monthWeeks("2027-02");

    expect(weeks.every((week) => week.length === 7)).toBe(true);
    // 1 February 2027 is a Monday.
    expect(weeks[0]![0]!.day).toBe("2027-02-01");
    expect(weeks.flat().filter((cell) => cell.day).length).toBe(28);
  });

  test("an agenda counts on every day it touches", () => {
    const agenda = {
      startsAt: "2027-02-08T01:00:00Z",
      endsAt: "2027-02-10T08:00:00Z"
    };

    expect(agendaDays(agenda)).toEqual([
      "2027-02-08",
      "2027-02-09",
      "2027-02-10"
    ]);
    expect(countByDay([agenda, agenda]).get("2027-02-09")).toBe(2);
    expect(agendasOnDay([agenda], "2027-02-11")).toEqual([]);
  });
});

/** An agenda as its reader gets it: an officer and an employee of its unit, unless told otherwise. */
const seen = (
  status: SskAgendaStatus,
  createdByMe: boolean,
  over: Partial<
    Pick<SskAgenda, "mayDecide" | "mayCreateDutyOrder" | "unitActive">
  > = {}
) => ({
  status,
  createdByMe,
  mayDecide: true,
  mayCreateDutyOrder: true,
  unitActive: true,
  ...over
});

describe("what an agenda offers (ALG-001)", () => {
  test("a creator edits and proposes a draft, and may cancel it", () => {
    const plan = planAgendaActions(seen("draft", true), ALL);

    expect(plan.offered).toEqual(["edit", "propose", "cancel"]);
  });

  test("someone else's draft offers nothing to edit", () => {
    const plan = planAgendaActions(seen("draft", false), ALL);

    expect(plan.offered).toEqual(["cancel"]);
  });

  test("TST-002-1: an officer confirms or returns a proposal made by someone else", () => {
    const plan = planAgendaActions(seen("proposed", false), ALL);

    expect(plan.offered).toContain("confirm");
    expect(plan.offered).toContain("return");
    expect(plan.refused).toEqual([]);
  });

  test("TST-002-2: the creator who is also an officer cannot confirm, and the refusal says why", () => {
    // Taking one's own proposal back is no decision on it: that stays possible.
    expect(planAgendaActions(seen("proposed", true), ALL)).toEqual({
      offered: ["return", "cancel"],
      refused: [{ action: "confirm", reason: "selfConfirm" }]
    });
  });

  test("a confirmed agenda offers the duty order only to a reader who may create one", () => {
    expect(
      planAgendaActions(seen("confirmed", false), {
        ...ALL,
        createDutyOrder: false
      }).offered
    ).not.toContain("createDutyOrder");
  });

  test("a confirmed agenda offers the duty order, and a cancelled one nothing", () => {
    expect(planAgendaActions(seen("confirmed", false), ALL).offered).toContain(
      "createDutyOrder"
    );
    expect(planAgendaActions(seen("cancelled", true), ALL).offered).toEqual([]);
    expect(planAgendaActions(seen("completed", true), ALL).offered).toEqual([]);
  });

  test("TST-002-6: an official without an office in the unit is offered no decision, and told who decides", () => {
    const elsewhere = { mayDecide: false };

    expect(planAgendaActions(seen("proposed", false, elsewhere), ALL)).toEqual({
      offered: [],
      refused: [{ action: "confirm", reason: "notOfficer" }]
    });
    // A draft and a confirmed agenda wait for no decision, so nothing is said about one.
    for (const status of ["draft", "confirmed"] as const) {
      const plan = planAgendaActions(seen(status, false, elsewhere), ALL);

      expect(plan.offered).not.toContain("cancel");
      expect(plan.refused).toEqual([]);
    }
  });

  test("a creator cancels their own agenda also where they hold no office", () => {
    expect(
      planAgendaActions(seen("proposed", true, { mayDecide: false }), ALL)
    ).toEqual({
      offered: ["cancel"],
      refused: [{ action: "confirm", reason: "notOfficer" }]
    });
  });

  test("TST-005-5: a confirmed agenda of another unit offers no duty order, and says who creates it", () => {
    expect(
      planAgendaActions(
        seen("confirmed", false, { mayCreateDutyOrder: false }),
        ALL
      )
    ).toEqual({
      offered: ["cancel"],
      refused: [{ action: "createDutyOrder", reason: "otherUnit" }]
    });
  });

  test("TST-005-6: a confirmed agenda of a unit that is no longer active offers no duty order, whoever reads it", () => {
    for (const mayCreateDutyOrder of [true, false]) {
      expect(
        planAgendaActions(
          seen("confirmed", false, { mayCreateDutyOrder, unitActive: false }),
          ALL
        )
      ).toEqual({
        offered: ["cancel"],
        refused: [{ action: "createDutyOrder", reason: "unitInactive" }]
      });
    }
    // Nothing else depends on it: the server takes a decision for such a unit.
    for (const status of ["draft", "proposed"] as const) {
      expect(
        planAgendaActions(seen(status, true, { unitActive: false }), ALL)
      ).toEqual(planAgendaActions(seen(status, true), ALL));
    }
  });

  test("a reader without the permission is told nothing about the action", () => {
    const elsewhere = {
      mayDecide: false,
      mayCreateDutyOrder: false,
      unitActive: false
    };

    for (const status of ["proposed", "confirmed"] as const) {
      expect(
        planAgendaActions(seen(status, false, elsewhere), {
          ...ALL,
          approve: false,
          createDutyOrder: false
        }).refused
      ).toEqual([]);
    }
  });

  test("without a permission the control is not offered", () => {
    const none = {
      create: false,
      update: false,
      approve: false,
      cancel: false,
      createDutyOrder: false
    };

    expect(planAgendaActions(seen("draft", true), none).offered).toEqual([]);
  });
});

describe("the form", () => {
  const valid = {
    unitId: "00000000-0000-4000-8000-000000000101",
    title: "Supervisi imunisasi",
    description: "",
    startsAt: "2027-02-08T08:00",
    endsAt: "2027-02-08T15:00",
    locationText: "Puskesmas Contoh 1"
  };

  test("a valid form becomes the contract body", () => {
    const checked = checkAgendaForm(valid);

    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.body.startsAt).toBe("2027-02-08T01:00:00Z");
      expect(checked.body.description).toBeNull();
    }
  });

  test("TST-001-2: an end before the start is refused and marks the end field", () => {
    const checked = checkAgendaForm({ ...valid, endsAt: "2027-02-08T07:00" });

    expect(checked).toEqual({
      ok: false,
      errors: { endsAt: "endBeforeStart" }
    });
  });

  test("an end equal to the start is refused too", () => {
    const checked = checkAgendaForm({ ...valid, endsAt: valid.startsAt });

    expect(checked.ok).toBe(false);
  });

  test("required fields and lengths", () => {
    const checked = checkAgendaForm({
      ...valid,
      unitId: "",
      title: "ab",
      locationText: "",
      startsAt: ""
    });

    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      expect(checked.errors).toEqual({
        unitId: "required",
        title: "titleLength",
        locationText: "required",
        startsAt: "required"
      });
    }
  });

  test("a reason has 10 to 1000 characters once trimmed", () => {
    expect(checkReason("")).toBe("required");
    expect(checkReason("  pendek  ")).toBe("length");
    expect(checkReason("alasan yang cukup")).toBe("ok");
    expect(checkReason("a".repeat(1001))).toBe("length");
  });
});
