/**
 * What the duty order screens say about a refusal that is not tied to a field.
 * The codes are the contract's; the screen words them itself and never shows the
 * server's text.
 */
import type { SskApiFailure } from "./ssk-api-client";
import type { SayDutyOrder } from "./ssk-duty-order-text";

export function dutyOrderFailureText(
  failure: SskApiFailure,
  say: SayDutyOrder
): string {
  switch (failure.code) {
    case "ACCESS_DENIED":
      return say("errAccessDenied");
    case "MFA_ENROLMENT_REQUIRED":
      return say("errSecondFactor");
    case "RATE_LIMITED":
      return say("errRate");
    case "NOT_FOUND":
      return say("errNotFound");
    case "STATE_CONFLICT":
      return say("errStateConflict");
    case "IDEMPOTENCY_CONFLICT":
      return say("errIdempotency");
    case "STALE_VERSION":
      return say("errStale");
    case "POLICY_NOT_PUBLISHED":
      return say("errPolicyNotPublished");
    case "NO_ELIGIBLE_APPROVER":
      return say("errNoApprover");
    case "MEMBER_CONFLICT": {
      const codes = failure.details?.trackingCodes;
      const list = Array.isArray(codes)
        ? codes.filter((code): code is string => typeof code === "string")
        : [];

      return list.length > 0
        ? say("errMemberConflict", { codes: list.join(", ") })
        : say("errMemberConflictNoCode");
    }
    case "VALIDATION_ERROR":
      return say("errValidation");
    default:
      return say("errGeneric");
  }
}
