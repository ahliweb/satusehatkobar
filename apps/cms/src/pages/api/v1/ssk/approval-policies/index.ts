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
  createApprovalPolicy,
  listApprovalPolicies,
  readApprovalPolicy
} from "../../../../../modules/ssk/application/approval-policy-directory";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";
import {
  validatePolicyWrite,
  type PolicyWriteInput
} from "../../../../../modules/ssk/domain/version-validation";

/**
 * `GET /api/v1/ssk/approval-policies` (`sskApprovalPolicyList`) - the approval flow of an organization level in the
 * caller's `ssk.approval_policies.read` scope, newest first, each with its steps and
 * `draftedByMe` (whether the caller wrote the draft, so a screen can say why the
 * caller cannot publish it, SOD-05). A flow belongs to an organization level, so the list holds the levels of the units the scope reaches. Keyset paginated.
 */
export const GET = defineTenantRoute<ListParams>({
  workClass: "interactive",
  prepare: ({ url }) => parseListParams(url),
  authorize: SSK_GUARDS.approvalPolicies.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.approval_policies.read"
    });

    return ok(
      await listApprovalPolicies(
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
  input: PolicyWriteInput;
};

/**
 * `POST /api/v1/ssk/approval-policies` (`sskApprovalPolicyCreate`) - drafts the next version
 * of the approval flow of an organization level (REQ-032). The version number is the highest one of the same
 * organization level plus one and is never reused. The draft takes no effect until
 * another administrator publishes it. `Idempotency-Key` is required; a replay answers
 * with the first result.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validatePolicyWrite),
  authorize: SSK_GUARDS.approvalPolicies.configure,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("policy-write", tenantId, actor);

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
      permissionKey: "ssk.approval_policies.configure"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: "ssk.approval_policy.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const row = await readApprovalPolicy(tx, tenantId, actor, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await createApprovalPolicy(tx, ctx, prepared.input);

        if (result.outcome !== "ok") {
          return accessDenied();
        }

        await recordMasterDataAudit(tx, audit, {
          action: "approvalPolicyCreated",
          resourceId: result.policy.id,
          attributes: {
            operationId: "sskApprovalPolicyCreate",
            permissionKey: "ssk.approval_policies.configure",
            orgLevel: result.policy.orgLevel,
            version: result.policy.version,
            status: "draft"
          }
        });

        return {
          status: 201,
          data: result.policy,
          stored: { id: result.policy.id }
        };
      }
    });
  }
});
