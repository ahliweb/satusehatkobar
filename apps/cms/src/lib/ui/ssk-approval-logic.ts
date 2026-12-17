/**
 * The pure rules of the approval screens (issue S1/14): when a reason is acceptable
 * and from which statuses a duty order can still be cancelled. The server decides
 * both again (the contract's `ReasonRequired` and ALG-002); these only keep the
 * screen from sending what it already knows will be refused. The browser side of
 * each TST scenario is in `tests/ssk-mock/ssk-approval-decision.e2e.ts`.
 */
import type { SskDutyOrderStatus } from "./ssk-api-client";

/** The statuses from which a duty order can still be cancelled (ALG-002). */
export const CANCELLABLE_STATUSES: readonly SskDutyOrderStatus[] = [
  "draft",
  "in_review",
  "returned",
  "approved"
];

export function isCancellable(status: SskDutyOrderStatus): boolean {
  return CANCELLABLE_STATUSES.includes(status);
}

/** An issued or signed duty order is revoked by an official, never cancelled. */
export function isIssued(status: SskDutyOrderStatus): boolean {
  return status === "issued" || status === "signed";
}

/** A reason is 10 to 1000 characters once trimmed (contract: `ReasonRequired`). */
export function reasonIsValid(value: string): boolean {
  const length = value.trim().length;

  return length >= 10 && length <= 1000;
}
