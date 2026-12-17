/**
 * Writes SSK audit rows through the platform audit log, with the structural
 * allowlist of `domain/ssk-audit.ts` in front of it (REQ-036, TST-033-1,
 * TST-036-2). Rows carry identifiers and codes only: never a name, an employee
 * number, a title or free text.
 */
import { recordAuditEvent } from "../../logging/application/audit-log";
import {
  assertSafeAuditAttributes,
  SSK_AUDIT_ACTIONS,
  SSK_AUDIT_MESSAGES,
  type SskAuditAttributes
} from "../domain/ssk-audit";
import { SSK_MODULE_KEY } from "../domain/ssk-permissions";

type Context = {
  tenantId: string;
  actorTenantUserId: string;
  correlationId?: string;
};

/**
 * A read that found nothing in the actor's scope. The caller answers 404; this
 * row is the trace of the attempt. It names the requested id (the actor typed it,
 * so it is not new information) and the permission, and nothing about the row, which
 * the actor is not allowed to know exists.
 */
export async function recordDutyOrderReadDenied(
  tx: Bun.SQL,
  context: Context,
  dutyOrderId: string,
  attributes: SskAuditAttributes
): Promise<void> {
  await recordAuditEvent(tx, {
    tenantId: context.tenantId,
    actorTenantUserId: context.actorTenantUserId,
    moduleKey: SSK_MODULE_KEY,
    action: SSK_AUDIT_ACTIONS.dutyOrderReadDenied,
    resourceType: "ssk_duty_order",
    resourceId: dutyOrderId,
    severity: "warning",
    message: SSK_AUDIT_MESSAGES.dutyOrderReadDenied,
    attributes: assertSafeAuditAttributes({
      permissionKey: "ssk.duty_orders.read",
      reason: "not_in_scope",
      ...attributes
    }),
    correlationId: context.correlationId
  });
}
