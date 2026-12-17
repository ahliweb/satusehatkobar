/**
 * The pure rules of the approval screens (issue S1/14): the reason a return, a
 * rejection or a cancellation needs, and the statuses a duty order can still be
 * cancelled from. The browser side of each TST scenario is in
 * `tests/ssk-mock/ssk-approval-decision.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  isCancellable,
  isIssued,
  reasonIsValid
} from "../src/lib/ui/ssk-approval-logic";
import { SSK_DUTY_ORDER_STATUSES } from "../src/lib/ui/ssk-api-client";

describe("reasonIsValid", () => {
  test("accepts 10 to 1000 characters once trimmed", () => {
    expect(reasonIsValid("a".repeat(10))).toBe(true);
    expect(reasonIsValid("a".repeat(1000))).toBe(true);
    expect(reasonIsValid(`  ${"a".repeat(10)}  `)).toBe(true);
  });

  test("refuses nothing, spaces, nine characters and 1001 characters", () => {
    expect(reasonIsValid("")).toBe(false);
    expect(reasonIsValid("          ")).toBe(false);
    expect(reasonIsValid("a".repeat(9))).toBe(false);
    expect(reasonIsValid(`  ${"a".repeat(9)}  `)).toBe(false);
    expect(reasonIsValid("a".repeat(1001))).toBe(false);
  });
});

describe("cancel", () => {
  test("TST-012-1: a draft, a duty order in review, a returned one and an approved one can be cancelled", () => {
    for (const status of [
      "draft",
      "in_review",
      "returned",
      "approved"
    ] as const)
      expect(isCancellable(status)).toBe(true);
  });

  test("TST-012-2: an issued or signed one cannot, and is told apart as issued", () => {
    for (const status of ["issued", "signed"] as const) {
      expect(isCancellable(status)).toBe(false);
      expect(isIssued(status)).toBe(true);
    }
  });

  test("every other status is neither cancellable nor issued", () => {
    for (const status of SSK_DUTY_ORDER_STATUSES) {
      if (isCancellable(status) || isIssued(status)) continue;
      expect(["rejected", "cancelled", "revoked"]).toContain(status);
    }
  });
});
