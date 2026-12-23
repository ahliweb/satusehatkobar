/**
 * What the screens show for the status of a duty order, and how they write a period.
 * Shared by the list (UI-04), the wizard and detail (UI-05, UI-06) and the letters
 * (UI-08) so that none imports the other's controller into its own bundle.
 */
import type { SskCostComponent, SskDutyOrderStatus } from "./ssk-api-client";
import type { SskDutyOrderTextKey } from "./ssk-duty-order-text";
import { formatCalendarDay, pill } from "./ssk-ui-kit";

export const DUTY_ORDER_STATUS_KEY = {
  draft: "statusDraft",
  in_review: "statusInReview",
  returned: "statusReturned",
  approved: "statusApproved",
  issued: "statusIssued",
  signed: "statusSigned",
  rejected: "statusRejected",
  cancelled: "statusCancelled",
  revoked: "statusRevoked"
} as const satisfies Record<SskDutyOrderStatus, SskDutyOrderTextKey>;
const STATUS_TONE: Record<SskDutyOrderStatus, string> = {
  draft: "neutral",
  in_review: "warning",
  returned: "warning",
  approved: "success",
  issued: "success",
  signed: "success",
  rejected: "danger",
  cancelled: "neutral",
  revoked: "danger"
};
const STATUS_GLYPH: Record<SskDutyOrderStatus, string> = {
  draft: "\u270E",
  in_review: "\u2026",
  returned: "\u21A9",
  approved: "\u2713",
  issued: "\u2713",
  signed: "\u2713",
  rejected: "\u2715",
  cancelled: "\u2715",
  revoked: "\u2715"
};

/** The status of a duty order, drawn the same on every screen that shows one. */
export function dutyOrderStatusPill(
  say: (key: (typeof DUTY_ORDER_STATUS_KEY)[SskDutyOrderStatus]) => string,
  status: SskDutyOrderStatus
): HTMLElement {
  return pill(
    say(DUTY_ORDER_STATUS_KEY[status]),
    STATUS_TONE[status],
    STATUS_GLYPH[status]
  );
}

export function formatPeriod(startsOn: string, endsOn: string): string {
  return startsOn === endsOn
    ? formatCalendarDay(startsOn)
    : `${formatCalendarDay(startsOn)} - ${formatCalendarDay(endsOn)}`;
}

/** The text of each cost component, for the table and the select. */
export const COMPONENT_KEY: Record<SskCostComponent, SskDutyOrderTextKey> = {
  daily_allowance: "componentDailyAllowance",
  transport: "componentTransport",
  lodging: "componentLodging",
  representation: "componentRepresentation",
  other: "componentOther"
};
