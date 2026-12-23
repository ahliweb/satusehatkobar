/**
 * The pure rules of the units screen (UI-10, issue S1/02): the order of the
 * hierarchy, the state of an office holder on a day, and the way a day picked
 * by an admin becomes the contract's UTC instants. The screen itself runs in a
 * browser against the contract mock: `tests/ssk-mock/ssk-master-data.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  holderState,
  orderUnits,
  wibDayAfter,
  wibDayStart
} from "../src/lib/ui/ssk-master-data-screen";
import type { SskOfficeHolder, SskUnit } from "../src/lib/ui/ssk-api-client";

const unit = (id: string, name: string, parent: string | null): SskUnit => ({
  id,
  officeId: id,
  parentUnitId: parent,
  name,
  unitKind: "bidang",
  orgLevel: "dinas",
  letterCode: name.toUpperCase().slice(0, 5),
  letterheadAddress: null,
  letterheadContact: null,
  status: "active",
  rowVersion: 1
});

const holder = (over: Partial<SskOfficeHolder>): SskOfficeHolder => ({
  id: "h",
  unitId: "u",
  unitName: "Unit",
  roleKey: "unit_head",
  roleLabel: "Atasan unit",
  tenantUserId: "t",
  holderName: "Pejabat Contoh 01",
  capacity: "definitive",
  decreeRef: "CONTOH-SK-01",
  effectiveFrom: "2027-01-01T00:00:00Z",
  effectiveTo: null,
  revokedAt: null,
  revokeReason: null,
  ...over
});

describe("orderUnits", () => {
  test("lists a parent before its children and siblings by name", () => {
    const ordered = orderUnits([
      unit("c", "Pustu B", "b"),
      unit("b", "Puskesmas", "a"),
      unit("d", "Pustu A", "b"),
      unit("a", "Dinas", null)
    ]);

    expect(ordered.map((row) => [row.unit.name, row.depth])).toEqual([
      ["Dinas", 0],
      ["Puskesmas", 1],
      ["Pustu A", 2],
      ["Pustu B", 2]
    ]);
  });

  test("shows a unit whose parent is not in the list as a top unit, and survives a cycle", () => {
    expect(orderUnits([unit("x", "Orphan", "missing")])[0]?.depth).toBe(0);
    expect(orderUnits([unit("a", "A", "b"), unit("b", "B", "a")])).toHaveLength(
      2
    );
  });
});

describe("holderState", () => {
  const today = new Date("2027-01-05T03:00:00Z");

  test("an open definitive term is in force", () => {
    expect(holderState(holder({}), today)).toBe("inForce");
  });

  test("a Plh from 3 to 7 January is in force on the 5th and ended on the 8th", () => {
    const plh = holder({
      capacity: "acting_absent",
      effectiveFrom: wibDayStart("2027-01-03"),
      effectiveTo: wibDayAfter("2027-01-07")
    });

    expect(holderState(plh, today)).toBe("inForce");
    expect(holderState(plh, new Date("2027-01-08T00:00:00Z"))).toBe("ended");
    expect(holderState(plh, new Date("2027-01-02T00:00:00Z"))).toBe(
      "notStarted"
    );
  });

  test("a revoked term is ended early whatever the dates say", () => {
    expect(
      holderState(holder({ revokedAt: "2027-01-04T00:00:00Z" }), today)
    ).toBe("revoked");
  });
});

describe("WIB days", () => {
  test("the start of a WIB day is 17:00 UTC the day before, in the contract's format", () => {
    expect(wibDayStart("2027-01-03")).toBe("2027-01-02T17:00:00Z");
  });

  test("the day after rolls over a month and a year", () => {
    expect(wibDayAfter("2027-01-07")).toBe("2027-01-07T17:00:00Z");
    expect(wibDayAfter("2026-12-31")).toBe("2026-12-31T17:00:00Z");
  });
});
