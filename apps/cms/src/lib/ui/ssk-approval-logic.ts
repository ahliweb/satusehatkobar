/**
 * The pure rules of the approval screens (issue S1/14): when a reason is acceptable,
 * from which statuses a duty order can still be cancelled, and who has to act on it
 * now, since when, and which event sent it back or ended it (REQ-013). The server
 * decides the first two again (the contract's `ReasonRequired` and ALG-002); these
 * only keep the screen from sending what it already knows will be refused. The
 * browser side of each TST scenario is in `tests/ssk-mock/ssk-approval-decision.e2e.ts`.
 */
import type {
  SskDutyOrder,
  SskDutyOrderStatus,
  SskTimelineEvent
} from "./ssk-api-client";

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

const HOLDER = {
  draft: "author",
  returned: "author",
  in_review: "official",
  approved: "operator"
} as const satisfies Partial<Record<SskDutyOrderStatus, string>>;

export type DutyOrderHolder = (typeof HOLDER)[keyof typeof HOLDER];

/** Who has to act on a duty order now; nobody once it was issued or has ended. */
export function holderOf(status: SskDutyOrderStatus): DutyOrderHolder | null {
  return (
    (HOLDER as Partial<Record<SskDutyOrderStatus, DutyOrderHolder>>)[status] ??
    null
  );
}

/** Since when the official or the letter operator has it; `null` when unknown. */
export function heldSince(
  order: Pick<SskDutyOrder, "status" | "activeStep">,
  events: readonly SskTimelineEvent[]
): string | null {
  if (order.status === "in_review") return order.activeStep?.openedAt ?? null;
  if (order.status !== "approved") return null;

  return events.findLast((event) => event.kind === "decision")?.at ?? null;
}

const ENDED_BY: Partial<Record<SskDutyOrderStatus, SskTimelineEvent["kind"]>> =
  {
    returned: "decision",
    rejected: "decision",
    cancelled: "cancelled",
    revoked: "revoked"
  };

/** The event that sent an order back or ended it: who, when and why. */
export function endingEvent(
  status: SskDutyOrderStatus,
  events: readonly SskTimelineEvent[]
): SskTimelineEvent | undefined {
  const kind = ENDED_BY[status];

  return kind && events.findLast((event) => event.kind === kind);
}

/** A reason is 10 to 1000 characters once trimmed (contract: `ReasonRequired`). */
export function reasonIsValid(value: string): boolean {
  const length = value.trim().length;

  return length >= 10 && length <= 1000;
}
