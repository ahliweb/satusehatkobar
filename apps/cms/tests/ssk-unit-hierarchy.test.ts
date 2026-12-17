/**
 * The hierarchy rules of ALG-007 as pure functions (issue S1/03): the parent kind
 * (REQ-038), the derived institution, cycles in the office tree, and the work area
 * rules for pustu and poskesdes (REQ-039).
 */
import { describe, expect, test } from "bun:test";

import {
  MAX_OFFICE_DEPTH,
  checkParentKind,
  deriveInstitutionOfficeId,
  officeAncestryIsCorrupt,
  villagesOutsideParent,
  villagesStillUsedByChildren
} from "../src/modules/ssk/domain/unit-hierarchy";
import { SSK_UNIT_KINDS } from "../src/modules/ssk/domain/organization";

describe("checkParentKind", () => {
  test("TST-038-1: a pustu under a puskesmas is allowed and takes the puskesmas level", () => {
    expect(checkParentKind("pustu", "puskesmas")).toEqual({
      ok: true,
      orgLevel: "puskesmas",
      isInstitution: false
    });
  });

  test("TST-038-2: a pustu under a laboratory is refused and the allowed parent is named", () => {
    expect(checkParentKind("pustu", "laboratorium_kesehatan")).toEqual({
      ok: false,
      code: "PARENT_NOT_ALLOWED",
      allowedParents: ["puskesmas"]
    });
  });

  test("a top kind takes no parent unit; any other kind needs one of the allowed kinds", () => {
    expect(checkParentKind("dinas", null)).toMatchObject({
      ok: true,
      isInstitution: true
    });
    expect(checkParentKind("dinas", "dinas")).toMatchObject({
      ok: false,
      allowedParents: []
    });
    expect(checkParentKind("bidang", null)).toMatchObject({
      ok: false,
      allowedParents: ["dinas"]
    });
    expect(checkParentKind("subbagian", "bidang")).toMatchObject({ ok: false });
    expect(checkParentKind("subbagian", "sekretariat")).toMatchObject({
      ok: true
    });
    expect(
      checkParentKind("subbagian_tu_uptd", "instalasi_farmasi")
    ).toMatchObject({ ok: true });
    expect(
      checkParentKind("subbagian_tu_uptd", "laboratorium_kesehatan")
    ).toMatchObject({ ok: true });
    expect(checkParentKind("subbagian_tu_uptd", "puskesmas")).toMatchObject({
      ok: false
    });
  });

  test("an unknown kind is its own refusal, not a parent error", () => {
    expect(checkParentKind("kerajaan", "dinas")).toEqual({
      ok: false,
      code: "UNKNOWN_KIND",
      allowedParents: []
    });
  });

  test("every kind of the table is accepted exactly under its listed parents", () => {
    for (const kind of SSK_UNIT_KINDS) {
      for (const other of SSK_UNIT_KINDS) {
        const allowed = (kind.parents as readonly string[]).includes(other.id);

        expect(checkParentKind(kind.id, other.id).ok).toBe(allowed);
      }
    }
  });
});

describe("deriveInstitutionOfficeId", () => {
  test("an institution is its own; a sub unit takes its parent's", () => {
    expect(
      deriveInstitutionOfficeId({
        officeId: "o1",
        isInstitution: true,
        parentInstitutionOfficeId: "o0"
      })
    ).toBe("o1");
    expect(
      deriveInstitutionOfficeId({
        officeId: "o2",
        isInstitution: false,
        parentInstitutionOfficeId: "o1"
      })
    ).toBe("o1");
  });
});

describe("officeAncestryIsCorrupt", () => {
  const tree = (edges: Record<string, string | null>) => (id: string) =>
    edges[id] ?? null;

  test("a healthy chain is not corrupt", () => {
    expect(
      officeAncestryIsCorrupt("c", tree({ c: "b", b: "a", a: null }))
    ).toBe(false);
    expect(officeAncestryIsCorrupt("a", tree({ a: null }))).toBe(false);
  });

  test("a cycle, a self parent and a chain that never ends are corrupt", () => {
    expect(officeAncestryIsCorrupt("a", tree({ a: "b", b: "a" }))).toBe(true);
    expect(officeAncestryIsCorrupt("a", tree({ a: "a" }))).toBe(true);
    expect(
      officeAncestryIsCorrupt("n0", (id) => `n${Number(id.slice(1)) + 1}`)
    ).toBe(true);
  });

  test("a chain just under the depth limit is fine", () => {
    const parentOf = (id: string) => {
      const index = Number(id.slice(1));

      return index < MAX_OFFICE_DEPTH - 1 ? `n${index + 1}` : null;
    };

    expect(officeAncestryIsCorrupt("n0", parentOf)).toBe(false);
  });
});

describe("work areas (REQ-039)", () => {
  test("villages outside the parent are the ones the parent does not serve", () => {
    expect(villagesOutsideParent(["v1", "v4"], ["v1", "v2", "v3"])).toEqual([
      "v4"
    ]);
    expect(villagesOutsideParent([], ["v1"])).toEqual([]);
    expect(villagesOutsideParent(["v1"], [])).toEqual(["v1"]);
  });

  test("removed villages still used by a child", () => {
    expect(villagesStillUsedByChildren(["v1", "v2"], ["v2", "v9"])).toEqual([
      "v2"
    ]);
    expect(villagesStillUsedByChildren(["v1"], [])).toEqual([]);
  });
});
