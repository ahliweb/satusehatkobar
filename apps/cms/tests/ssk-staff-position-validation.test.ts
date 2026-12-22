/**
 * Request validation of the staff positions (issue #249, REQ-078;
 * `domain/staff-position-validation.ts`), and its agreement with the contract
 * (`docs/ssk/kontrak/openapi.yaml`, schema `StaffPositionWrite`).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

import {
  POSITION_TITLE_MAX,
  RANK_GRADE_MAX,
  STAFF_POSITION_MESSAGES,
  TRAVEL_CLASSES,
  validateStaffPositionQuery,
  validateStaffPositionWrite,
  type StaffPositionWriteInput
} from "../src/modules/ssk/domain/staff-position-validation";

const EMPLOYMENT = "00000000-0000-4000-8000-000000000302";
const valid: StaffPositionWriteInput = {
  employmentId: EMPLOYMENT,
  rankGrade: "Penata Muda, III/a",
  positionTitle: "Analis Contoh",
  travelClass: "C",
  effectiveFrom: "2027-03-01"
};

function fieldsOf(raw: unknown): Record<string, string> {
  const result = validateStaffPositionWrite(raw);

  return result.valid
    ? {}
    : Object.fromEntries(
        result.errors.map((error) => [error.field, error.message])
      );
}

const query = (search: string) =>
  validateStaffPositionQuery(new URL(`https://ssk.example.test/x${search}`));

describe("validateStaffPositionWrite", () => {
  test("a complete entry passes, trimmed", () => {
    expect(
      validateStaffPositionWrite({
        ...valid,
        rankGrade: "  Penata Muda, III/a ",
        positionTitle: " Analis Contoh  "
      })
    ).toEqual({ valid: true, value: valid });
  });

  test("TST-078-5: the rank may be null or left out, the class may not", () => {
    const { rankGrade: _rank, ...withoutRank } = valid;
    const { travelClass: _class, ...withoutClass } = valid;

    for (const body of [withoutRank, { ...valid, rankGrade: null }]) {
      expect(validateStaffPositionWrite(body)).toEqual({
        valid: true,
        value: { ...valid, rankGrade: null }
      });
    }

    expect(Object.keys(fieldsOf(withoutClass))).toEqual(["travelClass"]);
    expect(fieldsOf({ ...valid, travelClass: "D" })).toEqual({
      travelClass: STAFF_POSITION_MESSAGES.travelClass
    });
  });

  test("an empty rank is not read as no rank", () => {
    expect(fieldsOf({ ...valid, rankGrade: "  " })).toEqual({
      rankGrade: STAFF_POSITION_MESSAGES.rank
    });
  });

  test("the lengths of the contract are the lengths accepted", () => {
    const schema = (
      parse(
        readFileSync(
          join(import.meta.dir, "../../../docs/ssk/kontrak/openapi.yaml"),
          "utf8"
        )
      ) as {
        components: {
          schemas: Record<
            string,
            {
              enum?: string[];
              properties: Record<string, { maxLength?: number }>;
            }
          >;
        };
      }
    ).components.schemas;

    expect(schema.StaffPositionWrite!.properties.rankGrade!.maxLength).toBe(
      RANK_GRADE_MAX
    );
    expect(schema.StaffPositionWrite!.properties.positionTitle!.maxLength).toBe(
      POSITION_TITLE_MAX
    );
    expect(schema.TravelClass!.enum).toEqual([...TRAVEL_CLASSES]);

    const longest = {
      ...valid,
      rankGrade: "r".repeat(RANK_GRADE_MAX),
      positionTitle: "p".repeat(POSITION_TITLE_MAX)
    };

    expect(fieldsOf(longest)).toEqual({});
    expect(
      fieldsOf({
        ...longest,
        rankGrade: `${longest.rankGrade}r`,
        positionTitle: `${longest.positionTitle}p`
      })
    ).toEqual({
      rankGrade: STAFF_POSITION_MESSAGES.rank,
      positionTitle: STAFF_POSITION_MESSAGES.title
    });
  });

  test("a day that is not on the calendar, a bad id and an unknown field are named", () => {
    expect(
      Object.keys(
        fieldsOf({
          ...valid,
          employmentId: "302",
          effectiveFrom: "2027-02-30",
          note: "x"
        })
      ).sort()
    ).toEqual(["effectiveFrom", "employmentId", "note"]);
    expect(Object.keys(fieldsOf(null))).toEqual(["body"]);
    expect(Object.keys(fieldsOf([valid]))).toEqual(["body"]);
  });
});

describe("validateStaffPositionQuery", () => {
  test("the defaults, and every parameter", () => {
    expect(query("")).toEqual({
      valid: true,
      value: { search: null, missing: false, cursor: null, limit: 25 }
    });
    expect(
      query("?search=%20Contoh%20&missing=true&cursor=abc&limit=50")
    ).toEqual({
      valid: true,
      value: { search: "Contoh", missing: true, cursor: "abc", limit: 50 }
    });
  });

  test("a value outside the contract is named", () => {
    for (const [search, field] of [
      ["?search=P", "search"],
      [`?search=${"a".repeat(101)}`, "search"],
      ["?missing=1", "missing"],
      ["?limit=7", "limit"],
      ["?limit=abc", "limit"],
      [`?cursor=${"a".repeat(401)}`, "cursor"]
    ] as const) {
      const result = query(search);

      expect(result.valid ? [] : result.errors.map((e) => e.field)).toEqual([
        field
      ]);
    }
  });
});
