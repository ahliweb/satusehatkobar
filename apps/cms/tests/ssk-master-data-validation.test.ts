/**
 * Request validation of the master data operations (issue S1/03): pure functions,
 * no database. Every schema of the contract is `additionalProperties: false`.
 */
import { describe, expect, test } from "bun:test";

import {
  MASTER_DATA_MESSAGES,
  parseInstant,
  validateOfficeHolderWrite,
  validateReason,
  validateServiceAreasWrite,
  validateUnitWrite
} from "../src/modules/ssk/domain/master-data-validation";

const UUID = "00000000-0000-4000-8000-000000000111";
const UUID2 = "00000000-0000-4000-8000-000000000112";

function fieldsOf(result: {
  valid: boolean;
  errors?: { field: string }[];
}): string[] {
  return (result.errors ?? []).map((error) => error.field).sort();
}

describe("validateUnitWrite", () => {
  const good = {
    officeId: UUID,
    unitKind: "bidang",
    orgLevel: "dinas",
    letterCode: "BID-A"
  };

  test("a valid create", () => {
    const result = validateUnitWrite(good, "create");

    expect(result.valid).toBe(true);
  });

  test("the level must match the kind (it is derived, not chosen)", () => {
    const result = validateUnitWrite(
      { ...good, orgLevel: "puskesmas" },
      "create"
    );

    expect(result).toMatchObject({
      valid: false,
      errors: [
        { field: "orgLevel", message: MASTER_DATA_MESSAGES.orgLevelMismatch }
      ]
    });
  });

  test("letter code: capitals, digits, hyphen, 2 to 20 characters", () => {
    for (const code of ["A", "bid-a", "BID A", "X".repeat(21), "BID_A", ""]) {
      expect(
        fieldsOf(
          validateUnitWrite({ ...good, letterCode: code }, "create") as never
        )
      ).toEqual(["letterCode"]);
    }

    for (const code of ["AB", "PKM-1", "X".repeat(20), "A-1-B"]) {
      expect(
        validateUnitWrite({ ...good, letterCode: code }, "create").valid
      ).toBe(true);
    }
  });

  test("an update must carry the row version; a create does not need it", () => {
    expect(fieldsOf(validateUnitWrite(good, "update") as never)).toEqual([
      "rowVersion"
    ]);
    expect(validateUnitWrite({ ...good, rowVersion: 3 }, "update").valid).toBe(
      true
    );
    expect(
      fieldsOf(validateUnitWrite({ ...good, rowVersion: 0 }, "update") as never)
    ).toEqual(["rowVersion"]);
    expect(
      fieldsOf(
        validateUnitWrite({ ...good, rowVersion: 1.5 }, "update") as never
      )
    ).toEqual(["rowVersion"]);
  });

  test("an unknown field, a bad id, a bad kind and a bad status are each reported by name", () => {
    expect(
      fieldsOf(
        validateUnitWrite(
          {
            officeId: "x",
            unitKind: "kerajaan",
            orgLevel: "dinas",
            letterCode: "AB",
            status: "gone",
            extra: 1
          },
          "create"
        ) as never
      )
    ).toEqual(["extra", "officeId", "status", "unitKind"]);
  });

  test("letterhead fields: trimmed, empty becomes null, too long is refused, null clears", () => {
    const result = validateUnitWrite(
      {
        ...good,
        letterheadAddress: "  Alamat Contoh  ",
        letterheadContact: "  "
      },
      "create"
    );

    expect(result).toMatchObject({
      valid: true,
      value: { letterheadAddress: "Alamat Contoh", letterheadContact: null }
    });
    expect(
      fieldsOf(
        validateUnitWrite(
          { ...good, letterheadAddress: "x".repeat(241) },
          "create"
        ) as never
      )
    ).toEqual(["letterheadAddress"]);
  });

  test("a body that is not an object is refused", () => {
    for (const body of [null, [], "x", 3]) {
      expect(fieldsOf(validateUnitWrite(body, "create") as never)).toEqual([
        "body"
      ]);
    }
  });
});

describe("validateOfficeHolderWrite", () => {
  const good = {
    unitId: UUID,
    roleKey: "unit_head",
    tenantUserId: UUID2,
    capacity: "definitive",
    decreeRef: "SK Contoh 01/2027",
    effectiveFrom: "2027-01-01T00:00:00+07:00"
  };

  test("a valid definitive appointment, open ended", () => {
    expect(validateOfficeHolderWrite(good)).toMatchObject({
      valid: true,
      value: { effectiveTo: null, decreeRef: "SK Contoh 01/2027" }
    });
  });

  test("Plt and Plh need an end date", () => {
    for (const capacity of ["acting_vacant", "acting_absent"]) {
      expect(
        fieldsOf(validateOfficeHolderWrite({ ...good, capacity }) as never)
      ).toEqual(["effectiveTo"]);
      expect(
        validateOfficeHolderWrite({
          ...good,
          capacity,
          effectiveTo: "2027-02-01T00:00:00+07:00"
        }).valid
      ).toBe(true);
    }
  });

  test("effectiveTo must be strictly after effectiveFrom (the end is exclusive)", () => {
    for (const to of [
      "2027-01-01T00:00:00+07:00",
      "2026-12-31T00:00:00+07:00"
    ]) {
      expect(
        fieldsOf(
          validateOfficeHolderWrite({ ...good, effectiveTo: to }) as never
        )
      ).toEqual(["effectiveTo"]);
    }

    expect(
      validateOfficeHolderWrite({
        ...good,
        effectiveTo: "2027-01-01T00:00:01+07:00"
      }).valid
    ).toBe(true);
  });

  test("the decree is 3 to 120 characters after trimming", () => {
    for (const decree of ["x", "  ab  ", "y".repeat(121)]) {
      expect(
        fieldsOf(
          validateOfficeHolderWrite({ ...good, decreeRef: decree }) as never
        )
      ).toEqual(["decreeRef"]);
    }

    expect(
      validateOfficeHolderWrite({ ...good, decreeRef: "  abc  " })
    ).toMatchObject({
      valid: true,
      value: { decreeRef: "abc" }
    });
  });

  test("dates need an offset: a bare local date or time is refused", () => {
    for (const from of [
      "2027-01-01",
      "2027-01-01T00:00:00",
      "tomorrow",
      5,
      null
    ]) {
      expect(
        fieldsOf(
          validateOfficeHolderWrite({ ...good, effectiveFrom: from }) as never
        )
      ).toEqual(["effectiveFrom"]);
    }
  });

  test("role, capacity and ids are checked, and an unknown field is refused", () => {
    expect(
      fieldsOf(
        validateOfficeHolderWrite({
          ...good,
          unitId: "x",
          tenantUserId: undefined,
          roleKey: "king",
          capacity: "regent",
          extra: true
        }) as never
      )
    ).toEqual(["capacity", "extra", "roleKey", "tenantUserId", "unitId"]);
  });
});

describe("validateReason", () => {
  test("10 to 1000 characters after trimming", () => {
    expect(validateReason({ reason: "Mutasi ke unit lain" })).toMatchObject({
      valid: true
    });
    expect(fieldsOf(validateReason({ reason: "singkat" }) as never)).toEqual([
      "reason"
    ]);
    expect(
      fieldsOf(validateReason({ reason: " ".repeat(20) }) as never)
    ).toEqual(["reason"]);
    expect(
      fieldsOf(validateReason({ reason: "x".repeat(1001) }) as never)
    ).toEqual(["reason"]);
    expect(
      fieldsOf(
        validateReason({ reason: "Alasan yang cukup", more: 1 }) as never
      )
    ).toEqual(["more"]);
  });
});

describe("validateServiceAreasWrite", () => {
  test("village codes: the four-part pattern, no duplicates, at most 100, with the index in the field", () => {
    expect(
      validateServiceAreasWrite({
        villageCodes: ["99.01.01.2001"],
        rowVersion: 1
      }).valid
    ).toBe(true);
    expect(
      validateServiceAreasWrite({ villageCodes: [], rowVersion: 1 }).valid
    ).toBe(true);
    expect(
      fieldsOf(
        validateServiceAreasWrite({
          villageCodes: ["99.01.01.2001", "x", "99.01.01.2001"],
          rowVersion: 1
        }) as never
      )
    ).toEqual(["villageCodes.1", "villageCodes.2"]);

    const tooMany = Array.from(
      { length: 101 },
      (_, i) => `99.01.01.${String(2000 + i)}`
    );

    expect(
      fieldsOf(
        validateServiceAreasWrite({
          villageCodes: tooMany,
          rowVersion: 1
        }) as never
      )
    ).toEqual(["villageCodes"]);
  });

  test("the row version is required", () => {
    expect(
      fieldsOf(validateServiceAreasWrite({ villageCodes: [] }) as never)
    ).toEqual(["rowVersion"]);
    expect(
      fieldsOf(
        validateServiceAreasWrite({
          villageCodes: [],
          rowVersion: "1"
        }) as never
      )
    ).toEqual(["rowVersion"]);
  });
});

describe("parseInstant", () => {
  test("RFC 3339 with an offset only, and only a real instant", () => {
    expect(parseInstant("2027-03-08T00:00:00+07:00")?.toISOString()).toBe(
      "2027-03-07T17:00:00.000Z"
    );
    expect(parseInstant("2027-03-08T00:00:00Z")).toBeInstanceOf(Date);
    expect(parseInstant("2027-13-08T00:00:00Z")).toBeNull();
    expect(parseInstant("2027-03-08")).toBeNull();
    expect(parseInstant(undefined)).toBeNull();
  });
});
