/**
 * The pure half of what a round keeps (issue S1/15): the snapshot is split into a
 * masked snapshot, the full employee numbers and the costs, and put back together
 * with the hash the round recorded. The database half (the same split in SQL, the
 * CHECK that refuses a full snapshot, the policies on the parts) is proved against
 * PostgreSQL in `tests/integration/ssk-submission-db.integration.test.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  changedSections,
  contentSha256,
  identitiesWithBudgetCodes,
  maskEmployeeNumber,
  reconstructRoundSnapshot,
  splitSnapshot,
  type CanonicalValue
} from "../src/modules/ssk/domain/duty-order-snapshot";

const FULL: CanonicalValue = {
  v: 1,
  order: { title: "Supervisi Contoh", startsOn: "2027-02-12" },
  members: [
    {
      sortNo: 1,
      employmentId: "e1",
      name: "Pegawai Contoh 01",
      employeeNumber: "990000000000000011"
    },
    {
      sortNo: 2,
      employmentId: "e2",
      name: "Pegawai Contoh 02",
      employeeNumber: "99000012"
    },
    {
      sortNo: 3,
      employmentId: "e3",
      name: "Pegawai Contoh 03",
      employeeNumber: null
    }
  ],
  destinations: [{ sortNo: 1, placeText: "Puskesmas Contoh" }],
  costs: {
    lines: [{ component: "transport", amount: "250000.00" }],
    total: "250000.00"
  }
};

describe("ssk round snapshot parts (S1/15)", () => {
  test("a number keeps its last four characters; a short one is hidden whole; an empty one is null", () => {
    expect(maskEmployeeNumber("990000000000000011")).toBe(
      `${"•".repeat(14)}0011`
    );
    expect(maskEmployeeNumber("99000012")).toBe("••••••••");
    expect(maskEmployeeNumber("  ")).toBeNull();
    expect(maskEmployeeNumber(null)).toBeNull();
  });

  test("the masked snapshot holds no full number and no amount", () => {
    const { masked } = splitSnapshot(FULL);
    const text = JSON.stringify(masked);

    expect(text).not.toContain("employeeNumber");
    expect(text).not.toContain("9900000000");
    expect(text).not.toContain('"costs"');
    expect(text).not.toContain("250000");
    expect(text).toContain("nipMasked");
  });

  test("the identities part keeps the numbers by sort number, and the costs part the lines", () => {
    const parts = splitSnapshot(FULL);

    expect(parts.identities).toEqual([
      { sortNo: 1, employeeNumber: "990000000000000011" },
      { sortNo: 2, employeeNumber: "99000012" },
      { sortNo: 3, employeeNumber: null }
    ]);
    expect(parts.costs).toEqual((FULL as { costs: CanonicalValue }).costs);
  });

  test("a snapshot without costs splits into an empty costs part", () => {
    const { costs: _costs, ...withoutCosts } = FULL as Record<
      string,
      CanonicalValue
    >;

    expect(splitSnapshot(withoutCosts).costs).toEqual({
      lines: [],
      total: "0.00"
    });
  });

  test("REQ-034: the stored identities name what each journey is charged to, and no amount", () => {
    const line = (over: Record<string, CanonicalValue>): CanonicalValue => ({
      memberSortNo: null,
      component: "transport",
      fundingSource: "Sumber Contoh",
      accountCode: "CONTOH.5.1.02.04",
      unitPrice: "250000.00",
      amount: "250000.00",
      ...over
    });
    const full: CanonicalValue = {
      ...(FULL as Record<string, CanonicalValue>),
      costs: {
        lines: [
          line({}),
          line({ memberSortNo: 1, accountCode: "CONTOH.5.1.02.05" }),
          // The same account again: named once.
          line({ memberSortNo: 1 }),
          line({ memberSortNo: 2, accountCode: null })
        ],
        total: "1000000.00"
      }
    };
    const parts = splitSnapshot(full);
    const stored = identitiesWithBudgetCodes(parts);

    expect(stored).toEqual([
      {
        sortNo: 1,
        employeeNumber: "990000000000000011",
        budgetCodes: ["CONTOH.5.1.02.04", "CONTOH.5.1.02.05"]
      },
      {
        sortNo: 2,
        employeeNumber: "99000012",
        // A line without an account names its funding source.
        budgetCodes: ["CONTOH.5.1.02.04", "Sumber Contoh"]
      },
      {
        sortNo: 3,
        employeeNumber: null,
        budgetCodes: ["CONTOH.5.1.02.04"]
      }
    ]);
    expect(JSON.stringify(stored)).not.toContain("000.00");
    // A copy adds nothing to the content: the fingerprint of the round still fits.
    expect(
      contentSha256(reconstructRoundSnapshot({ ...parts, identities: stored }))
    ).toBe(contentSha256(full));
  });

  test("the three pieces put the snapshot back with the hash it had", () => {
    expect(contentSha256(reconstructRoundSnapshot(splitSnapshot(FULL)))).toBe(
      contentSha256(FULL)
    );
  });

  test("the sections that changed are named, and nothing else", () => {
    const before = splitSnapshot(FULL);
    const edited = splitSnapshot({
      ...(FULL as Record<string, CanonicalValue>),
      order: { title: "Supervisi Contoh, diperbaiki", startsOn: "2027-02-12" },
      costs: { lines: [], total: "0.00" }
    });
    const moved = splitSnapshot({
      ...(FULL as Record<string, CanonicalValue>),
      destinations: [{ sortNo: 1, placeText: "Puskesmas Lain" }]
    });

    expect(changedSections(null, before)).toEqual([]);
    expect(changedSections(before, before)).toEqual([]);
    expect(changedSections(before, edited)).toEqual(["basics", "costs"]);
    expect(changedSections(before, moved)).toEqual(["destinations"]);
  });

  test("TST-020-2: a fact that the earlier round did not record is no change; a changed or added executor still is", () => {
    // `FULL` is a round of an earlier release: it records no institution.
    const before = splitSnapshot(FULL);
    const members = (FULL as { members: Record<string, CanonicalValue>[] })
      .members;
    const resubmitted = (next: Record<string, CanonicalValue>[]) =>
      splitSnapshot({
        ...(FULL as Record<string, CanonicalValue>),
        members: next.map((member) => ({
          ...member,
          institutionName: "Puskesmas Contoh"
        }))
      });

    expect(changedSections(before, resubmitted(members))).toEqual([]);
    expect(
      changedSections(
        before,
        resubmitted([
          { ...members[0]!, name: "Pegawai Contoh 04" },
          ...members.slice(1)
        ])
      )
    ).toEqual(["members"]);
    expect(changedSections(before, resubmitted(members.slice(1)))).toEqual([
      "members"
    ]);

    // Once a round records the institution, a change of it is a change.
    const recorded = resubmitted(members);
    const elsewhere = splitSnapshot({
      ...(FULL as Record<string, CanonicalValue>),
      members: members.map((member) => ({
        ...member,
        institutionName: "Puskesmas Lain"
      }))
    });

    expect(changedSections(recorded, elsewhere)).toEqual(["members"]);
  });
});
