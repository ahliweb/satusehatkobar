/**
 * Shared plumbing for the `/api/v1/ssk/*` route files: parameter parsing and the
 * one way a duty order read is opened (permission already allowed by the route
 * guard, then the actor context).
 */
import { fail } from "../../_shared/api-response";
import {
  enterSskActorContext,
  type SskActorContext
} from "./ssk-actor-context";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asUuid(value: string | undefined | null): string | null {
  return value && UUID_PATTERN.test(value) ? value.toLowerCase() : null;
}

export function badId(field: string): Response {
  return fail(400, "VALIDATION_ERROR", `${field} must be a UUID.`);
}

/** The uniform answer for a duty order that is missing or outside the actor's scope. */
export function dutyOrderNotFound(): Response {
  return fail(404, "NOT_FOUND", "Duty order not found.");
}

/** `dutyOrderId` is the one order the request is about, or `null` when it reads a list. */
export function openDutyOrderReadContext(
  tx: Bun.SQL,
  tenantId: string,
  tenantUserId: string,
  dutyOrderId: string | null
): Promise<SskActorContext> {
  return enterSskActorContext(tx, {
    tenantId,
    tenantUserId,
    permissionKey: "ssk.duty_orders.read",
    about: dutyOrderId === null ? undefined : { dutyOrderId }
  });
}
