import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  stepUpRefusal,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import {
  publishDocumentTemplate,
  readDocumentTemplate
} from "../../../../../../modules/ssk/application/document-template-directory";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";
import {
  VERSION_MESSAGES,
  validatePublish,
  wibCalendarDay,
  type PublishInput
} from "../../../../../../modules/ssk/domain/version-validation";

type Prepared = {
  templateId: string;
  idempotencyKey: string;
  input: PublishInput;
};

/**
 * `POST /api/v1/ssk/document-templates/{templateId}/publish` (`sskTemplatePublish`) -
 * publishes a draft with a first day of effect (REQ-029). The person who
 * drafted it cannot publish it: `403 SELF_DECISION` (SOD-06). A published
 * version never changes; one that is not a draft, or is below a version already
 * published, is `409 STATE_CONFLICT`. The first day of effect is not before
 * today (WIB) and not before the previous version's, `400 VALIDATION_ERROR` on
 * `effectiveFrom`. It needs a fresh step-up: without one the answer is `403
 * STEP_UP_REQUIRED`, nothing is written, and the refusal is audited. A version
 * outside the caller's scope answers `404 NOT_FOUND`.
 *
 * Publishing version N retires the older drafts of the same letter type. A letter
 * already issued or in approval keeps the version it started with.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const templateId = asUuid(params.templateId);

    if (!templateId) {
      return badId("templateId");
    }

    const write = await prepareWrite(request, validatePublish);

    return write instanceof Response ? write : { templateId, ...write };
  },
  authorize: SSK_GUARDS.documentTemplates.publish,
  handler: async ({ tx, tenantId, auth, tokenHash, prepared, locals, now }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("template-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };
    const refusedStepUp = await stepUpRefusal(tx, tenantId, tokenHash, now);

    if (refusedStepUp) {
      await recordMasterDataAudit(tx, audit, {
        action: "documentTemplateStepUpRefused",
        resourceId: prepared.templateId,
        severity: "warning",
        attributes: {
          operationId: "sskTemplatePublish",
          permissionKey: "ssk.document_templates.publish",
          reason: "step_up_required"
        }
      });

      return refusedStepUp;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.document_templates.publish"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.document_template.publish:${prepared.templateId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        id: prepared.templateId,
        effectiveFrom: prepared.input.effectiveFrom
      },
      replay: async (status, stored) => {
        const row = await readDocumentTemplate(tx, tenantId, actor, stored.id);

        return row ? replayJson(status, row) : notFound();
      },
      produce: async () => {
        const result = await publishDocumentTemplate(
          tx,
          ctx,
          prepared.templateId,
          prepared.input.effectiveFrom,
          wibCalendarDay(now)
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "documentTemplatePublished",
              resourceId: result.template.id,
              attributes: {
                operationId: "sskTemplatePublish",
                permissionKey: "ssk.document_templates.publish",
                documentType: result.template.documentType,
                version: result.template.version,
                status: "published"
              }
            });

            return {
              status: 200,
              data: result.template,
              stored: { id: result.template.id }
            };
          case "self_decision":
            return fail(
              403,
              "SELF_DECISION",
              "The person who drafted a version does not publish it."
            );
          case "state_conflict":
            return fail(
              409,
              "STATE_CONFLICT",
              "Only a draft above every published version can be published."
            );
          case "effective_before_today":
            return validationFailed([
              {
                field: "effectiveFrom",
                message: VERSION_MESSAGES.dateNotBeforeToday
              }
            ]);
          case "effective_before_previous":
            return validationFailed([
              {
                field: "effectiveFrom",
                message: VERSION_MESSAGES.dateBeforePrevious
              }
            ]);
          case "scope_denied":
            return accessDenied();
          default:
            return notFound();
        }
      }
    });
  }
});
