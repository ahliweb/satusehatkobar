import { ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  parseListParams,
  prepareWrite,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal,
  type ListParams
} from "../../../../../modules/ssk/application/master-data-support";
import {
  createDocumentTemplate,
  listDocumentTemplates,
  readDocumentTemplate
} from "../../../../../modules/ssk/application/document-template-directory";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";
import {
  validateTemplateWrite,
  type TemplateWriteInput
} from "../../../../../modules/ssk/domain/version-validation";

/**
 * `GET /api/v1/ssk/document-templates` (`sskTemplateList`) - the letter templates in the
 * caller's `ssk.document_templates.read` scope, newest first, each with its blocks and
 * `draftedByMe` (whether the caller wrote the draft, so a screen can say why the
 * caller cannot publish it, SOD-06). A template is the same form for the whole tenant, so any scope of the read permission reaches every version. Keyset paginated.
 */
export const GET = defineTenantRoute<ListParams>({
  workClass: "interactive",
  prepare: ({ url }) => parseListParams(url),
  authorize: SSK_GUARDS.documentTemplates.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.document_templates.read"
    });

    return ok(
      await listDocumentTemplates(
        tx,
        ctx,
        { search: prepared.search, limit: prepared.limit },
        prepared.cursor
      )
    );
  }
});

type CreatePrepared = {
  idempotencyKey: string;
  input: TemplateWriteInput;
};

/**
 * `POST /api/v1/ssk/document-templates` (`sskTemplateCreate`) - drafts the next version
 * of the letter templates (REQ-029). The version number is the highest one of the same
 * letter type plus one and is never reused. The draft takes no effect until
 * another administrator publishes it. `Idempotency-Key` is required; a replay answers
 * with the first result.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateTemplateWrite),
  authorize: SSK_GUARDS.documentTemplates.configure,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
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
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.document_templates.configure"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: "ssk.document_template.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const row = await readDocumentTemplate(tx, tenantId, actor, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await createDocumentTemplate(tx, ctx, prepared.input);

        if (result.outcome !== "ok") {
          return accessDenied();
        }

        await recordMasterDataAudit(tx, audit, {
          action: "documentTemplateCreated",
          resourceId: result.template.id,
          attributes: {
            operationId: "sskTemplateCreate",
            permissionKey: "ssk.document_templates.configure",
            documentType: result.template.documentType,
            version: result.template.version,
            status: "draft"
          }
        });

        return {
          status: 201,
          data: result.template,
          stored: { id: result.template.id }
        };
      }
    });
  }
});
