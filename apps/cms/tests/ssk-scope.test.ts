/**
 * The pure SSK scope resolver (issue S1/01, docs/ssk/access-control.md section 7):
 * roles to scopes, scopes to unit ids, and the rule "unit means the unit and its
 * descendants inside one institution".
 */
import { describe, expect, test } from "bun:test";

import {
  canReadDutyOrder,
  institutionUnits,
  NO_VISIBILITY,
  parseSskRoleCode,
  resolveVisibility,
  scopesForPermission,
  sskRolesFromRoleCodes,
  unitAndDescendants,
  type SskUnitNode
} from "../src/modules/ssk/domain/scope";
import type { SskScopeId } from "../src/modules/ssk/domain/ssk-permissions";

// Two institutions. Institution A (office a0): a0 > a1 > a2, and a0 > a3.
// Institution B (office b0): b0 > b1. Nobody heads any of them.
const UNITS: SskUnitNode[] = [
  {
    id: "ua0",
    officeId: "a0",
    parentOfficeId: null,
    institutionOfficeId: "a0"
  },
  {
    id: "ua1",
    officeId: "a1",
    parentOfficeId: "a0",
    institutionOfficeId: "a0"
  },
  {
    id: "ua2",
    officeId: "a2",
    parentOfficeId: "a1",
    institutionOfficeId: "a0"
  },
  {
    id: "ua3",
    officeId: "a3",
    parentOfficeId: "a0",
    institutionOfficeId: "a0"
  },
  {
    id: "ub0",
    officeId: "b0",
    parentOfficeId: null,
    institutionOfficeId: "b0"
  },
  { id: "ub1", officeId: "b1", parentOfficeId: "b0", institutionOfficeId: "b0" }
].map((unit) => ({ ...unit, headed: false }));

describe("role codes", () => {
  test("ssk_<role> maps to the product role, anything else is ignored", () => {
    expect(parseSskRoleCode("ssk_pegawai")).toBe("pegawai");
    expect(parseSskRoleCode("ssk_auditor")).toBe("auditor");
    expect(parseSskRoleCode("ssk_unknown")).toBeNull();
    expect(parseSskRoleCode("pegawai")).toBeNull();
    expect(parseSskRoleCode("owner")).toBeNull();
    expect(
      sskRolesFromRoleCodes([
        "owner",
        "ssk_pegawai",
        "ssk_pegawai",
        "ssk_pejabat"
      ])
    ).toEqual(["pegawai", "pejabat"]);
  });
});

describe("scopes per permission", () => {
  test("duty_orders.read follows the access matrix", () => {
    expect(scopesForPermission("ssk.duty_orders.read", ["pegawai"])).toEqual([
      "milik"
    ]);
    expect(scopesForPermission("ssk.duty_orders.read", ["pejabat"])).toEqual([
      "langkah"
    ]);
    expect(scopesForPermission("ssk.duty_orders.read", ["auditor"])).toEqual([
      "semua"
    ]);
    expect(
      scopesForPermission("ssk.duty_orders.read", ["pegawai", "pejabat"]).sort()
    ).toEqual(["langkah", "milik"]);
  });

  test("a role the permission does not grant, or an unknown key, gets nothing (default deny)", () => {
    expect(scopesForPermission("ssk.duty_orders.read", ["tamu"])).toEqual([]);
    expect(scopesForPermission("ssk.duty_orders.read", [])).toEqual([]);
    expect(scopesForPermission("ssk.nothing.read", ["auditor"])).toEqual([]);
  });
});

describe("unit scope", () => {
  test("a unit reaches itself and its descendants", () => {
    expect(unitAndDescendants(UNITS, "ua1").sort()).toEqual(["ua1", "ua2"]);
    expect(unitAndDescendants(UNITS, "ua0").sort()).toEqual([
      "ua0",
      "ua1",
      "ua2",
      "ua3"
    ]);
  });

  test("a sibling and an ancestor are not reached", () => {
    const reached = unitAndDescendants(UNITS, "ua1");

    expect(reached).not.toContain("ua3");
    expect(reached).not.toContain("ua0");
  });

  test("another institution is never reached, even through a bad parent link", () => {
    // A corrupted row: a unit of institution B whose office hangs under A's tree.
    const corrupted: SskUnitNode[] = [
      ...UNITS,
      {
        id: "ub9",
        officeId: "b9",
        parentOfficeId: "a1",
        institutionOfficeId: "b0",
        headed: false
      }
    ];

    expect(unitAndDescendants(corrupted, "ua0")).not.toContain("ub9");
    expect(unitAndDescendants(corrupted, "ua0")).not.toContain("ub1");
  });

  test("an unknown unit reaches nothing, and a cycle terminates", () => {
    expect(unitAndDescendants(UNITS, "nope")).toEqual([]);

    const cyclic: SskUnitNode[] = [
      {
        id: "x",
        officeId: "ox",
        parentOfficeId: "oy",
        institutionOfficeId: "i",
        headed: false
      },
      {
        id: "y",
        officeId: "oy",
        parentOfficeId: "ox",
        institutionOfficeId: "i",
        headed: false
      }
    ];

    expect(unitAndDescendants(cyclic, "x").sort()).toEqual(["x", "y"]);
  });

  test("institution scope is every unit of the institution", () => {
    expect(institutionUnits(UNITS, "ua2").sort()).toEqual([
      "ua0",
      "ua1",
      "ua2",
      "ua3"
    ]);
    expect(institutionUnits(UNITS, "nope")).toEqual([]);
  });
});

describe("visibility", () => {
  test("no scope, no visibility", () => {
    expect(
      resolveVisibility({ scopes: [], actorUnitId: "ua1", units: UNITS })
    ).toEqual(NO_VISIBILITY);
  });

  test("unit and institution scopes without a known unit open no unit", () => {
    const visibility = resolveVisibility({
      scopes: ["unit", "lembaga"],
      actorUnitId: null,
      units: UNITS
    });

    expect(visibility.unitIds).toEqual([]);
    expect(visibility.all).toBe(false);
  });

  test("semua opens everything, milik and langkah only set their flags", () => {
    expect(
      resolveVisibility({ scopes: ["semua"], actorUnitId: null, units: UNITS })
    ).toEqual({ all: true, unitIds: [], own: false, step: false });
    expect(
      resolveVisibility({
        scopes: ["milik", "langkah"],
        actorUnitId: "ua1",
        units: UNITS
      })
    ).toEqual({ all: false, unitIds: [], own: true, step: true });
  });

  test("guest and partner scopes open no unit data", () => {
    expect(
      resolveVisibility({
        scopes: ["dituju", "titik", "wilayah"],
        actorUnitId: "ua1",
        units: UNITS
      })
    ).toEqual(NO_VISIBILITY);
  });

  test("scopes add up and never subtract", () => {
    const visibility = resolveVisibility({
      scopes: ["unit", "milik"],
      actorUnitId: "ua1",
      units: UNITS
    });

    expect([...visibility.unitIds].sort()).toEqual(["ua1", "ua2"]);
    expect(visibility.own).toBe(true);
  });
});

describe("the units a person heads (ALG-007 step 7, OD-31)", () => {
  // The head of two units: ua1, which has ua2 below it, and ua3.
  const units = UNITS.map((unit) => ({
    ...unit,
    headed: unit.id === "ua1" || unit.id === "ua3"
  }));
  const reached = (scope: SskScopeId, actorUnitId: string | null) =>
    [
      ...resolveVisibility({ scopes: [scope], actorUnitId, units }).unitIds
    ].sort();

  test("every headed unit is reached next to the own unit, without the units below it", () => {
    expect(reached("unit_and_headed", "ub0")).toEqual([
      "ua1",
      "ua3",
      "ub0",
      "ub1"
    ]);
  });

  test("they are reached without an employment, and the own unit keeps what is below it", () => {
    expect(reached("unit_and_headed", null)).toEqual(["ua1", "ua3"]);
    expect(reached("unit_and_headed", "ua1")).toEqual(["ua1", "ua2", "ua3"]);
  });

  test("no other scope reaches them", () => {
    expect(reached("unit", "ub1")).toEqual(["ub1"]);
    expect(reached("lembaga", "ub1")).toEqual(["ub0", "ub1"]);
    expect(reached("milik", "ub1")).toEqual([]);
    expect(reached("langkah", "ub1")).toEqual([]);
  });
});

describe("the per-row decision mirrors the policy", () => {
  const row = { id: "d1", unitId: "ua2", createdBy: "u1" };
  const none = new Set<string>();

  test("all, unit, own and probe ids each open a row; nothing else does", () => {
    expect(
      canReadDutyOrder({ ...NO_VISIBILITY, all: true }, "u9", row, none)
    ).toBe(true);
    expect(
      canReadDutyOrder({ ...NO_VISIBILITY, unitIds: ["ua2"] }, "u9", row, none)
    ).toBe(true);
    expect(
      canReadDutyOrder({ ...NO_VISIBILITY, own: true }, "u1", row, none)
    ).toBe(true);
    expect(canReadDutyOrder(NO_VISIBILITY, "u9", row, new Set(["d1"]))).toBe(
      true
    );

    expect(canReadDutyOrder(NO_VISIBILITY, "u1", row, none)).toBe(false);
    expect(
      canReadDutyOrder({ ...NO_VISIBILITY, own: true }, "u9", row, none)
    ).toBe(false);
    expect(
      canReadDutyOrder({ ...NO_VISIBILITY, unitIds: ["ua1"] }, "u9", row, none)
    ).toBe(false);
  });
});
