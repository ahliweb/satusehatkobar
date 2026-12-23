/**
 * What an SSK audit row may carry (REQ-036; TST-036-2: the audit record of an
 * issuance holds no name and no employee number of an executor).
 *
 * The rule is structural, not a filter after the fact: an audit row is built from
 * a closed list of attributes whose values are identifiers or short codes. A
 * value that is anything else (a person's name has spaces and capital letters, an
 * employee number is a long run of digits) is refused with an error, so a caller
 * cannot pass one by accident and the row cannot be written.
 *
 * `recordAuditEvent` additionally redacts sensitive keys; this builder is the
 * first line, that redaction the second.
 */
export const SSK_AUDIT_ATTRIBUTE_KEYS = [
  "operationId",
  "permissionKey",
  "reason",
  "scope",
  "round",
  "decision",
  "documentType",
  "count",
  "roleKey",
  "capacity",
  "unitKind",
  "orgLevel",
  "status",
  "version"
] as const;

export type SskAuditAttributeKey = (typeof SSK_AUDIT_ATTRIBUTE_KEYS)[number];

export type SskAuditAttributes = Partial<
  Record<SskAuditAttributeKey, string | number>
>;

const KEY_SET: ReadonlySet<string> = new Set(SSK_AUDIT_ATTRIBUTE_KEYS);

/** A code: lower-case words joined by `_`, `.`, `:` or `-`, no spaces. */
const CODE_PATTERN = /^[a-z][a-zA-Z0-9_.:-]{0,63}$/;

/** Numbers are only counts and round numbers; a long number could be an employee number. */
const MAX_NUMBER = 100000;

export const SSK_AUDIT_MESSAGES = {
  dutyOrderReadDenied: "SSK duty order read refused: not found in scope",
  dutyOrderRead: "SSK duty order read",
  unitCreated: "SSK unit created",
  unitUpdated: "SSK unit updated",
  officeHolderAssigned: "SSK office holder assigned",
  officeHolderRevoked: "SSK office holder revoked",
  officeHolderStepUpRefused:
    "SSK office holder write refused: step-up required",
  staffPositionRecorded: "SSK staff position recorded",
  serviceAreasReplaced: "SSK unit work areas replaced",
  approvalPolicyCreated: "SSK approval flow draft created",
  approvalPolicyPublished: "SSK approval flow version published",
  approvalPolicyStepUpRefused:
    "SSK approval flow publication refused: step-up required",
  documentTemplateCreated: "SSK letter template draft created",
  documentTemplatePublished: "SSK letter template version published",
  documentTemplateStepUpRefused:
    "SSK letter template publication refused: step-up required",
  budgetCodeCreated: "SSK shared budget code created",
  budgetCodeUpdated: "SSK shared budget code updated",
  logoUploaded: "SSK letterhead logo uploaded",
  logoRetired: "SSK letterhead logo taken off",
  agendaCreated: "SSK agenda draft created",
  agendaUpdated: "SSK agenda draft updated",
  agendaProposed: "SSK agenda proposed",
  agendaConfirmed: "SSK agenda confirmed",
  agendaReturned: "SSK agenda returned as a draft",
  agendaCancelled: "SSK agenda cancelled",
  agendaDecisionRefused: "SSK agenda decision refused",
  dutyOrderCreated: "SSK duty order draft created",
  dutyOrderUpdated: "SSK duty order draft updated",
  dutyCostsReplaced: "SSK duty order cost lines replaced",
  dutyOrderSubmitted: "SSK duty order submitted",
  dutyOrderSubmitRefused: "SSK duty order submission refused",
  dutyOrderCancelled: "SSK duty order cancelled",
  dutyOrderCancelRefused: "SSK duty order cancellation refused",
  approvalDecided: "SSK approval step decided",
  approvalDecisionRefused: "SSK approval decision refused",
  documentPrinted: "SSK document print form opened",
  documentReadDenied: "SSK document read refused: not found in scope",
  documentIssued: "SSK documents issued with numbers",
  documentIssueRefused: "SSK document issue refused",
  documentRevoked: "SSK document revoked",
  documentRevokeRefused: "SSK document revocation refused",
  documentRevokeStepUpRefused:
    "SSK document revocation refused: step-up required",
  signedFileUploaded: "SSK signed scan uploaded and waiting for the scanner",
  signedFileUploadRefused: "SSK signed scan upload refused",
  signedFileDownloaded: "SSK signed scan downloaded",
  signedFileDownloadRefused: "SSK signed scan download refused",
  exportStarted: "SSK exit export started",
  exportFinished: "SSK exit export finished",
  exportFailed: "SSK exit export failed",
  bootstrapApplied: "SSK bootstrap applied",
  bootstrapRefused: "SSK bootstrap refused"
} as const;

export const SSK_AUDIT_ACTIONS = {
  dutyOrderReadDenied: "ssk.duty_order.read_denied",
  unitCreated: "ssk.unit.created",
  unitUpdated: "ssk.unit.updated",
  officeHolderAssigned: "ssk.office_holder.assigned",
  officeHolderRevoked: "ssk.office_holder.revoked",
  officeHolderStepUpRefused: "ssk.office_holder.step_up_refused",
  staffPositionRecorded: "ssk.staff_position.recorded",
  serviceAreasReplaced: "ssk.unit_service_areas.replaced",
  approvalPolicyCreated: "ssk.approval_policy.created",
  approvalPolicyPublished: "ssk.approval_policy.published",
  approvalPolicyStepUpRefused: "ssk.approval_policy.step_up_refused",
  documentTemplateCreated: "ssk.document_template.created",
  documentTemplatePublished: "ssk.document_template.published",
  documentTemplateStepUpRefused: "ssk.document_template.step_up_refused",
  budgetCodeCreated: "ssk.budget_code.created",
  budgetCodeUpdated: "ssk.budget_code.updated",
  logoUploaded: "ssk.logo.uploaded",
  logoRetired: "ssk.logo.retired",
  agendaCreated: "ssk.agenda.created",
  agendaUpdated: "ssk.agenda.updated",
  agendaProposed: "ssk.agenda.proposed",
  agendaConfirmed: "ssk.agenda.confirmed",
  agendaReturned: "ssk.agenda.returned",
  agendaCancelled: "ssk.agenda.cancelled",
  agendaDecisionRefused: "ssk.agenda.decision_refused",
  dutyOrderCreated: "ssk.duty_order.created",
  dutyOrderUpdated: "ssk.duty_order.updated",
  dutyCostsReplaced: "ssk.duty_order.costs_replaced",
  dutyOrderSubmitted: "ssk.duty_order.submitted",
  dutyOrderSubmitRefused: "ssk.duty_order.submit_refused",
  dutyOrderCancelled: "ssk.duty_order.cancelled",
  dutyOrderCancelRefused: "ssk.duty_order.cancel_refused",
  approvalDecided: "ssk.approval.decided",
  approvalDecisionRefused: "ssk.approval.decision_refused",
  documentPrinted: "ssk.document.printed",
  documentReadDenied: "ssk.document.read_denied",
  documentIssued: "ssk.document.issued",
  documentIssueRefused: "ssk.document.issue_refused",
  documentRevoked: "ssk.document.revoked",
  documentRevokeRefused: "ssk.document.revoke_refused",
  documentRevokeStepUpRefused: "ssk.document.revoke_step_up_refused",
  signedFileUploaded: "ssk.signed_file.uploaded",
  signedFileUploadRefused: "ssk.signed_file.upload_refused",
  signedFileDownloaded: "ssk.signed_file.downloaded",
  signedFileDownloadRefused: "ssk.signed_file.download_refused",
  exportStarted: "ssk.export.started",
  exportFinished: "ssk.export.finished",
  exportFailed: "ssk.export.failed",
  bootstrapApplied: "ssk.bootstrap.applied",
  bootstrapRefused: "ssk.bootstrap.refused"
} as const;

/** Returns the attributes unchanged, or throws naming the key (never the value). */
export function assertSafeAuditAttributes(
  attributes: SskAuditAttributes
): SskAuditAttributes {
  for (const [key, value] of Object.entries(attributes)) {
    if (!KEY_SET.has(key)) {
      throw new Error(`ssk audit: attribute "${key}" is not allowed`);
    }

    if (typeof value === "number") {
      if (!Number.isInteger(value) || value < 0 || value > MAX_NUMBER) {
        throw new Error(`ssk audit: attribute "${key}" is not a small count`);
      }
    } else if (typeof value !== "string" || !CODE_PATTERN.test(value)) {
      throw new Error(`ssk audit: attribute "${key}" is not a code`);
    }
  }

  return attributes;
}
