/**
 * Pure rules of the official decision (issue S1/16): the working-day limit of OD-07
 * that marks a step late, and the validation of a decision request (REQ-019).
 */
import { describe, expect, test } from "bun:test";

import {
  validateDecisionWrite,
  type DecisionWriteInput
} from "../src/modules/ssk/domain/approval-decision-validation";
import {
  addWorkDays,
  DEFAULT_MAX_WAIT_WORK_DAYS,
  isStepLate
} from "../src/modules/ssk/domain/approval-wait";

// 2026-12-17 is a Thursday; Jakarta is UTC+7, so 09:00 there is 02:00 UTC.
const THURSDAY_0900 = new Date("2026-12-17T02:00:00Z");
const HASH = "a".repeat(64);

describe("working days of a waiting step (OD-07)", () => {
  test("the default limit is two working days", () => {
    expect(DEFAULT_MAX_WAIT_WORK_DAYS).toBe(2);
  });

  test("two working days after Thursday 09:00 is Monday 09:00; weekends do not count", () => {
    expect(addWorkDays(THURSDAY_0900, 2).toISOString()).toBe(
      "2026-12-21T02:00:00.000Z"
    );
    expect(addWorkDays(THURSDAY_0900, 1).toISOString()).toBe(
      "2026-12-18T02:00:00.000Z"
    );
    expect(addWorkDays(THURSDAY_0900, 0).toISOString()).toBe(
      THURSDAY_0900.toISOString()
    );
  });

  test("a step opened on Thursday 09:00 is late at Monday 09:01 and not at 08:59", () => {
    expect(
      isStepLate(THURSDAY_0900, new Date("2026-12-21T01:59:00Z"), null)
    ).toBe(false);
    expect(
      isStepLate(THURSDAY_0900, new Date("2026-12-21T02:00:00Z"), null)
    ).toBe(false);
    expect(
      isStepLate(THURSDAY_0900, new Date("2026-12-21T02:01:00Z"), null)
    ).toBe(true);
  });

  test("a step opened on a Saturday waits the working days from Monday", () => {
    const saturday = new Date("2026-12-19T03:00:00Z");

    expect(addWorkDays(saturday, 2).toISOString()).toBe(
      "2026-12-22T03:00:00.000Z"
    );
  });

  test("the limit comes from the step of the flow when it has one", () => {
    const now = new Date("2026-12-18T03:00:00Z");

    expect(isStepLate(THURSDAY_0900, now, 1)).toBe(true);
    expect(isStepLate(THURSDAY_0900, now, 3)).toBe(false);
    expect(isStepLate(THURSDAY_0900, now, null)).toBe(false);
  });

  test("the day is counted in Jakarta, not in UTC", () => {
    // Friday 23:00 in Jakarta is Friday 16:00 UTC; a day later is Saturday for Jakarta.
    const fridayNight = new Date("2026-12-18T16:00:00Z");

    expect(addWorkDays(fridayNight, 1).toISOString()).toBe(
      "2026-12-21T16:00:00.000Z"
    );
  });
});

describe("validation of a decision request (REQ-019, TST-019-1)", () => {
  const ok = (value: unknown): DecisionWriteInput => {
    const result = validateDecisionWrite(value);

    if (!result.valid) {
      throw new Error(JSON.stringify(result.errors));
    }

    return result.value;
  };
  const fieldsOf = (value: unknown): string[] => {
    const result = validateDecisionWrite(value);

    return result.valid ? [] : result.errors.map((error) => error.field);
  };

  test("an approval needs no reason", () => {
    expect(ok({ decision: "approve", contentSha256: HASH })).toEqual({
      decision: "approve",
      reason: null,
      contentSha256: HASH
    });
  });

  test("a return and a rejection need a reason of 10 to 1000 characters, on the reason field", () => {
    for (const decision of ["return", "reject"]) {
      expect(fieldsOf({ decision, contentSha256: HASH })).toEqual(["reason"]);
      expect(
        fieldsOf({ decision, reason: "pendek", contentSha256: HASH })
      ).toEqual(["reason"]);
      expect(
        fieldsOf({ decision, reason: "x".repeat(1001), contentSha256: HASH })
      ).toEqual(["reason"]);
      expect(
        ok({
          decision,
          reason: "  Lengkapi dasar penugasan.  ",
          contentSha256: HASH
        }).reason
      ).toBe("Lengkapi dasar penugasan.");
    }
  });

  test("a reason that is given is checked even for an approval", () => {
    expect(
      fieldsOf({ decision: "approve", reason: "pendek", contentSha256: HASH })
    ).toEqual(["reason"]);
  });

  test("an unknown decision, an unknown field, a bad hash and a body that is not an object are refused", () => {
    expect(fieldsOf({ decision: "hold", contentSha256: HASH })).toEqual([
      "decision"
    ]);
    expect(
      fieldsOf({ decision: "approve", contentSha256: HASH, extra: 1 })
    ).toEqual(["extra"]);
    expect(fieldsOf({ decision: "approve", contentSha256: "ABC" })).toEqual([
      "contentSha256"
    ]);
    expect(fieldsOf({ decision: "approve" })).toEqual(["contentSha256"]);
    expect(fieldsOf(null)).toEqual(["body"]);
    expect(fieldsOf([])).toEqual(["body"]);
  });
});
