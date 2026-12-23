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

/** The exit export (S1/24) runs as a job, not as a request; its rows are written by {@link recordExportAudit}. */
export type SskExportAuditAction =
  "exportStarted" | "exportFinished" | "exportFailed";

/** The first-units bootstrap (S1/26) is run by an operator with no acting user; its rows are written by {@link recordBootstrapAudit}. */
export type SskBootstrapAuditAction = "bootstrapApplied" | "bootstrapRefused";

export type SskMasterDataAuditAction = Exclude<
  keyof typeof SSK_AUDIT_ACTIONS,
  "dutyOrderReadDenied" | SskExportAuditAction | SskBootstrapAuditAction
>;

const MASTER_DATA_RESOURCE_TYPES: Record<SskMasterDataAuditAction, string> = {
  unitCreated: "ssk_unit",
  unitUpdated: "ssk_unit",
  officeHolderAssigned: "ssk_office_holder",
  officeHolderRevoked: "ssk_office_holder",
  officeHolderStepUpRefused: "ssk_unit",
  staffPositionRecorded: "ssk_staff_position",
  serviceAreasReplaced: "ssk_unit",
  approvalPolicyCreated: "ssk_approval_policy",
  approvalPolicyPublished: "ssk_approval_policy",
  approvalPolicyStepUpRefused: "ssk_approval_policy",
  documentTemplateCreated: "ssk_document_template",
  documentTemplatePublished: "ssk_document_template",
  documentTemplateStepUpRefused: "ssk_document_template",
  budgetCodeCreated: "ssk_budget_code",
  budgetCodeUpdated: "ssk_budget_code",
  logoUploaded: "ssk_logo",
  logoRetired: "ssk_logo",
  agendaCreated: "ssk_agenda",
  agendaUpdated: "ssk_agenda",
  agendaProposed: "ssk_agenda",
  agendaConfirmed: "ssk_agenda",
  agendaReturned: "ssk_agenda",
  agendaCancelled: "ssk_agenda",
  agendaDecisionRefused: "ssk_agenda",
  dutyOrderCreated: "ssk_duty_order",
  dutyOrderUpdated: "ssk_duty_order",
  dutyCostsReplaced: "ssk_duty_order",
  dutyOrderSubmitted: "ssk_duty_order",
  dutyOrderSubmitRefused: "ssk_duty_order",
  dutyOrderCancelled: "ssk_duty_order",
  dutyOrderCancelRefused: "ssk_duty_order",
  approvalDecided: "ssk_approval_step",
  approvalDecisionRefused: "ssk_approval_step",
  documentPrinted: "ssk_document",
  documentReadDenied: "ssk_document",
  documentIssued: "ssk_duty_order",
  documentIssueRefused: "ssk_duty_order",
  documentRevoked: "ssk_document",
  documentRevokeRefused: "ssk_document",
  documentRevokeStepUpRefused: "ssk_document",
  signedFileUploaded: "ssk_document_file",
  signedFileUploadRefused: "ssk_document",
  signedFileDownloaded: "ssk_document_file",
  signedFileDownloadRefused: "ssk_document_file"
};

/**
 * One audit row for a master data write (units, office holders, staff positions, work
 * areas, shared budget codes).
 *
 * The row names the resource by id and carries codes and counts only. The decree
 * number, the revocation reason and the names of people are free text or personal
 * data: they live on the record itself, where access is controlled, and never in
 * the audit attributes (THR-003 asks for the record, REQ-036 for no personal data
 * in the log).
 */
export async function recordMasterDataAudit(
  tx: Bun.SQL,
  context: Context,
  event: {
    action: SskMasterDataAuditAction;
    resourceId: string;
    attributes: SskAuditAttributes;
    severity?: "info" | "warning";
  }
): Promise<void> {
  await recordAuditEvent(tx, {
    tenantId: context.tenantId,
    actorTenantUserId: context.actorTenantUserId,
    moduleKey: SSK_MODULE_KEY,
    action: SSK_AUDIT_ACTIONS[event.action],
    resourceType: MASTER_DATA_RESOURCE_TYPES[event.action],
    resourceId: event.resourceId,
    severity: event.severity ?? "info",
    message: SSK_AUDIT_MESSAGES[event.action],
    attributes: assertSafeAuditAttributes(event.attributes),
    correlationId: context.correlationId
  });
}

/**
 * One audit row of the exit export (EXIT-001; S1/24, ADR-SSK-0016). The row names the
 * operator who ran it by user id, or nobody when the export was refused because that id is
 * not an active user of the tenant. It names the export by its id and carries codes and
 * counts only (`scope` says what the folder holds, `status` how the export ended, `count`
 * the tables written): no name, employee number or amount ever reaches it (REQ-036).
 */
export async function recordExportAudit(
  tx: Bun.SQL,
  context: {
    tenantId: string;
    operatorId: string | null;
    correlationId?: string;
  },
  event: {
    action: SskExportAuditAction;
    exportId: string;
    attributes: SskAuditAttributes;
  }
): Promise<void> {
  await recordAuditEvent(tx, {
    tenantId: context.tenantId,
    actorTenantUserId: context.operatorId ?? undefined,
    moduleKey: SSK_MODULE_KEY,
    action: SSK_AUDIT_ACTIONS[event.action],
    resourceType: "ssk_export",
    resourceId: event.exportId,
    severity: event.action === "exportFailed" ? "warning" : "info",
    message: SSK_AUDIT_MESSAGES[event.action],
    attributes: assertSafeAuditAttributes(event.attributes),
    correlationId: context.correlationId
  });
}

/**
 * One audit row of the first-units bootstrap (S1/26). An operator runs it, so the row has
 * no acting user and names the run by its own id. `count` is the rows written (applied) or
 * the conflicts found (refused), `reason` the first conflict code. Never an office name, a
 * letter code or a user id (REQ-036).
 */
export async function recordBootstrapAudit(
  tx: Bun.SQL,
  context: { tenantId: string; correlationId?: string },
  event: {
    action: SskBootstrapAuditAction;
    runId: string;
    attributes: SskAuditAttributes;
  }
): Promise<void> {
  await recordAuditEvent(tx, {
    tenantId: context.tenantId,
    moduleKey: SSK_MODULE_KEY,
    action: SSK_AUDIT_ACTIONS[event.action],
    resourceType: "ssk_bootstrap",
    resourceId: event.runId,
    severity: event.action === "bootstrapRefused" ? "warning" : "info",
    message: SSK_AUDIT_MESSAGES[event.action],
    attributes: assertSafeAuditAttributes(event.attributes),
    correlationId: context.correlationId
  });
}
