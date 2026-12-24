/**
 * The pure rules of the approval screens (issue S1/14): the reason a return, a
 * rejection or a cancellation needs, the statuses a duty order can still be
 * cancelled from, and who holds it now, since when and why it came back or ended
 * (REQ-013). The browser side of each TST scenario is in
 * `tests/ssk-mock/ssk-approval-decision.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import {
  endingEvent,
  heldSince,
  holderOf,
  isCancellable,
  isIssued,
  reasonIsValid
} from "../src/lib/ui/ssk-approval-logic";
import {
  SSK_DUTY_ORDER_STATUSES,
  type SskTimelineEvent
} from "../src/lib/ui/ssk-api-client";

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

describe("who holds a duty order now (REQ-013)", () => {
  const event = (
    kind: SskTimelineEvent["kind"],
    at: string,
    reason: string | null = null
  ): SskTimelineEvent => ({
    at,
    kind,
    round: kind === "decision" ? 1 : null,
    actorLabel: "Sekretaris Dinas",
    summary: kind,
    reason
  });
  const events = [
    event("created", "2027-02-01T01:00:00Z"),
    event("decision", "2027-02-01T03:00:00Z"),
    event("submitted", "2027-02-01T04:00:00Z"),
    event("decision", "2027-02-01T05:00:00Z", "Alasan yang terakhir."),
    event("issued", "2027-02-01T06:00:00Z"),
    event("cancelled", "2027-02-01T07:00:00Z", "Alasan pembatalan."),
    event("revoked", "2027-02-01T08:00:00Z", "Alasan pencabutan.")
  ];

  test("TST-013-4: the official of the open step, the letter operator or the author; nobody once it was issued or ended", () => {
    expect(
      Object.fromEntries(
        SSK_DUTY_ORDER_STATUSES.map((status) => [status, holderOf(status)])
      )
    ).toEqual({
      draft: "author",
      in_review: "official",
      returned: "author",
      approved: "operator",
      issued: null,
      signed: null,
      rejected: null,
      cancelled: null,
      revoked: null
    });
  });

  test("TST-013-4: an official holds it since the step opened, the operator since the last decision", () => {
    const activeStep = {
      stepNo: 2,
      roleLabel: "Sekretaris Dinas",
      openedAt: "2027-02-01T03:12:00Z"
    };

    expect(heldSince({ status: "in_review", activeStep }, events)).toBe(
      "2027-02-01T03:12:00Z"
    );
    expect(heldSince({ status: "approved", activeStep: null }, events)).toBe(
      "2027-02-01T05:00:00Z"
    );
    expect(heldSince({ status: "approved", activeStep: null }, [])).toBeNull();
    for (const status of ["draft", "returned", "issued", "revoked"] as const) {
      expect(heldSince({ status, activeStep: null }, events)).toBeNull();
    }
  });

  test("TST-013-3: the last decision explains a return and a rejection, its own event a cancellation and a revocation", () => {
    const reasonAt = Object.fromEntries(
      SSK_DUTY_ORDER_STATUSES.map((status) => [
        status,
        endingEvent(status, events)?.reason ?? null
      ])
    );

    expect(reasonAt).toEqual({
      draft: null,
      in_review: null,
      returned: "Alasan yang terakhir.",
      approved: null,
      issued: null,
      signed: null,
      rejected: "Alasan yang terakhir.",
      cancelled: "Alasan pembatalan.",
      revoked: "Alasan pencabutan."
    });
    expect(endingEvent("returned", [])).toBeUndefined();
  });
});
