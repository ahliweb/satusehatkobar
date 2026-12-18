/**
 * The pure half of the first-units bootstrap (`domain/bootstrap-plan.ts`, issue S1/26).
 * Synthetic data only: every name below is a placeholder and no code is a real one.
 */
import { describe, expect, test } from "bun:test";

import {
  BOOTSTRAP_MAX_UNITS,
  INSTITUTION_ADMIN_ROLE_CODE,
  institutionAdminPermissionKeys,
  officeTypeFor,
  orderParentsFirst,
  parseBootstrapPlan
} from "../src/modules/ssk/domain/bootstrap-plan";
import {
  SSK_ENFORCED_PERMISSION_KEYS,
  SSK_PERMISSIONS,
  SSK_ROLE_CODE_PREFIX
} from "../src/modules/ssk/domain/ssk-permissions";

const USER_A = "a1920000-0000-4000-8000-0000000000a1";
const USER_B = "a1920000-0000-4000-8000-0000000000b2";

function unit(
  key: string,
  kind: string,
  parent: string | null,
  extra: Record<string, unknown> = {}
) {
  return {
    key,
    kind,
    officeCode: `OFC-${key.toUpperCase()}`,
    name: `Unit Contoh ${key}`,
    letterCode: `LC-${key.toUpperCase()}`,
    parent,
    ...extra
  };
}

function plan(extra: Record<string, unknown> = {}) {
  return {
    tenantCode: "contoh-satu",
    recordedBy: USER_A,
    units: [
      unit("pkm1", "puskesmas", "dinas"),
      unit("dinas", "dinas", null),
      unit("uptd", "laboratorium_kesehatan", "dinas")
    ],
    ...extra
  };
}

function errorsOf(raw: unknown): readonly string[] {
  const result = parseBootstrapPlan(raw);

  return result.ok ? [] : result.errors;
}

describe("parseBootstrapPlan", () => {
  test("accepts a plan and puts parents before children", () => {
    const result = parseBootstrapPlan(
      plan({ institutionAdmin: { tenantUserId: USER_B } })
    );

    expect(result.ok).toBe(true);

    if (result.ok) {
      expect(result.plan.units.map((u) => u.key)).toEqual([
        "dinas",
        "pkm1",
        "uptd"
      ]);
      expect(result.plan.institutionAdmin).toEqual({ tenantUserId: USER_B });
    }
  });

  test("the administrator is optional", () => {
    const result = parseBootstrapPlan(plan());

    expect(result.ok && result.plan.institutionAdmin).toBe(null);
  });

  test.each([
    ["not an object", [1, 2]],
    ["a null body", null],
    ["a string", "plan"]
  ])("refuses %s", (_label, raw) => {
    expect(errorsOf(raw).length).toBe(1);
  });

  test("lists every shape problem at once, naming where and never the value", () => {
    const errors = errorsOf({
      tenantCode: "Bad Code!",
      recordedBy: "not-a-uuid",
      units: [
        {
          key: "A",
          kind: "dinas",
          officeCode: "x",
          name: "ab",
          letterCode: "c",
          parent: 5,
          extra: 1
        }
      ]
    });
    const joined = errors.join("\n");

    expect(errors.length).toBeGreaterThanOrEqual(6);
    expect(joined).toContain('"tenantCode" has the wrong shape');
    expect(joined).toContain('units[0]: unknown field "extra"');
    expect(joined).not.toContain("Bad Code!");
    expect(joined).not.toContain("not-a-uuid");
  });

  test("refuses an empty list and an oversized list", () => {
    expect(errorsOf(plan({ units: [] }))).toHaveLength(1);

    const many = Array.from({ length: BOOTSTRAP_MAX_UNITS + 1 }, (_, i) =>
      unit(`u${i}`, "dinas", null)
    );

    expect(errorsOf(plan({ units: many }))[0]).toContain("more than");
  });

  test("refuses a repeated key, office code or letter code", () => {
    const a = unit("dinas", "dinas", null);
    const b = unit("pkm1", "puskesmas", "dinas", {
      officeCode: a.officeCode,
      letterCode: a.letterCode
    });
    const c = unit("dinas", "sekretariat", "dinas");

    const errors = errorsOf(plan({ units: [a, b, c] })).join("\n");

    expect(errors).toContain("the officeCode");
    expect(errors).toContain("the letterCode");
    expect(errors).toContain('the key "dinas" is used twice');
  });

  test("refuses a parent that is not in the plan", () => {
    expect(
      errorsOf(plan({ units: [unit("pkm1", "puskesmas", "ghost")] })).join()
    ).toContain("parent that is not in the plan");
  });

  test("applies the hierarchy of ALG-007", () => {
    // A puskesmas under another puskesmas, a dinas under a dinas, an unknown kind.
    const badUnder = errorsOf(
      plan({
        units: [
          unit("dinas", "dinas", null),
          unit("pkm1", "puskesmas", "dinas"),
          unit("pkm2", "puskesmas", "pkm1")
        ]
      })
    ).join();
    const dinasUnderDinas = errorsOf(
      plan({
        units: [unit("a", "dinas", null), unit("b", "dinas", "a")]
      })
    ).join();
    const unknown = errorsOf(
      plan({ units: [unit("a", "kementerian", null)] })
    ).join();

    expect(badUnder).toContain("not allowed under that parent");
    expect(dinasUnderDinas).toContain("not allowed under that parent");
    expect(unknown).toContain("unknown kind");
  });

  test("a child kind needs a parent: a puskesmas with no parent is refused", () => {
    expect(
      errorsOf(plan({ units: [unit("pkm1", "puskesmas", null)] })).join()
    ).toContain("not allowed under that parent");
  });

  test("refuses an administrator that is not a uuid or carries extra fields", () => {
    expect(
      errorsOf(plan({ institutionAdmin: { tenantUserId: "x" } })).join()
    ).toContain("institutionAdmin");
    expect(
      errorsOf(
        plan({ institutionAdmin: { tenantUserId: USER_B, name: "x" } })
      ).join()
    ).toContain('unknown field "name"');
  });

  test("the letter code follows the pattern of the units API", () => {
    expect(
      errorsOf(
        plan({ units: [unit("a", "dinas", null, { letterCode: "abc" })] })
      ).join()
    ).toContain('"letterCode" has the wrong shape');
  });
});

describe("orderParentsFirst", () => {
  test("returns null for a cycle", () => {
    const a = { ...unit("a", "dinas", "b") };
    const b = { ...unit("b", "dinas", "a") };

    expect(orderParentsFirst([a, b])).toBeNull();
  });

  test("keeps the order of units at one depth", () => {
    const ordered = orderParentsFirst([
      unit("d", "dinas", null),
      unit("z", "puskesmas", "d"),
      unit("a", "puskesmas", "d")
    ]);

    expect(ordered?.map((u) => u.key)).toEqual(["d", "z", "a"]);
  });
});

describe("the first administrator", () => {
  test("the role code is the spec's prefix and role id", () => {
    expect(INSTITUTION_ADMIN_ROLE_CODE).toBe(
      `${SSK_ROLE_CODE_PREFIX}admin_lembaga`
    );
  });

  test("holds exactly the permissions the spec grants admin_lembaga, no more", () => {
    const keys = institutionAdminPermissionKeys();
    const expected = SSK_PERMISSIONS.filter(
      (p) =>
        "admin_lembaga" in p.grants &&
        SSK_ENFORCED_PERMISSION_KEYS.includes(p.key)
    ).map((p) => p.key);

    expect(keys).toEqual(expected);
    // Only keys the database catalogue holds: a key of a later slice is never granted early.
    for (const key of keys) {
      expect(SSK_ENFORCED_PERMISSION_KEYS).toContain(key);
    }
    expect(keys).toContain("ssk.units.manage");
    expect(keys.length).toBeGreaterThan(0);
    // It never gets a permission the spec withholds from it.
    for (const permission of SSK_PERMISSIONS) {
      if (!("admin_lembaga" in permission.grants)) {
        expect(keys).not.toContain(permission.key);
      }
    }
  });
});

describe("officeTypeFor", () => {
  test("the top unit is the head office, the rest are branches", () => {
    expect(officeTypeFor(unit("d", "dinas", null))).toBe("head_office");
    expect(officeTypeFor(unit("p", "puskesmas", "d"))).toBe("branch");
  });
});
