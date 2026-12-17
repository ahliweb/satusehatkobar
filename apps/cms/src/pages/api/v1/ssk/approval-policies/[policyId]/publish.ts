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
  publishApprovalPolicy,
  readApprovalPolicy
} from "../../../../../../modules/ssk/application/approval-policy-directory";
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
  policyId: string;
  idempotencyKey: string;
  input: PublishInput;
};

/**
 * `POST /api/v1/ssk/approval-policies/{policyId}/publish` (`sskApprovalPolicyPublish`) -
 * publishes a draft with a first day of effect (REQ-032). The person who
 * drafted it cannot publish it: `403 SELF_DECISION` (SOD-05). A published
 * version never changes; one that is not a draft, or is below a version already
 * published, is `409 STATE_CONFLICT`, and one whose last step is not the single final approver always taken is `409 FINAL_STEP_INVALID`. The first day of effect is not before
 * today (WIB) and not before the previous version's, `400 VALIDATION_ERROR` on
 * `effectiveFrom`. It needs a fresh step-up: without one the answer is `403
 * STEP_UP_REQUIRED`, nothing is written, and the refusal is audited. A version
 * outside the caller's scope answers `404 NOT_FOUND`.
 *
 * Publishing version N retires the older drafts of the same organization level. A letter
 * already issued or in approval keeps the version it started with.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const policyId = asUuid(params.policyId);

    if (!policyId) {
      return badId("policyId");
    }

    const write = await prepareWrite(request, validatePublish);

    return write instanceof Response ? write : { policyId, ...write };
  },
  authorize: SSK_GUARDS.approvalPolicies.publish,
  handler: async ({ tx, tenantId, auth, tokenHash, prepared, locals, now }) => {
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
    const refusedStepUp = await stepUpRefusal(tx, tenantId, tokenHash, now);

    if (refusedStepUp) {
      await recordMasterDataAudit(tx, audit, {
        action: "approvalPolicyStepUpRefused",
        resourceId: prepared.policyId,
        severity: "warning",
        attributes: {
          operationId: "sskApprovalPolicyPublish",
          permissionKey: "ssk.approval_policies.publish",
          reason: "step_up_required"
        }
      });

      return refusedStepUp;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.approval_policies.publish"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.approval_policy.publish:${prepared.policyId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        id: prepared.policyId,
        effectiveFrom: prepared.input.effectiveFrom
      },
      replay: async (status, stored) => {
        const row = await readApprovalPolicy(tx, tenantId, actor, stored.id);

        return row ? replayJson(status, row) : notFound();
      },
      produce: async () => {
        const result = await publishApprovalPolicy(
          tx,
          ctx,
          prepared.policyId,
          prepared.input.effectiveFrom,
          wibCalendarDay(now)
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "approvalPolicyPublished",
              resourceId: result.policy.id,
              attributes: {
                operationId: "sskApprovalPolicyPublish",
                permissionKey: "ssk.approval_policies.publish",
                orgLevel: result.policy.orgLevel,
                version: result.policy.version,
                status: "published"
              }
            });

            return {
              status: 200,
              data: result.policy,
              stored: { id: result.policy.id }
            };
          case "self_decision":
            return fail(
              403,
              "SELF_DECISION",
              "The person who drafted a version does not publish it."
            );
          case "final_step_invalid":
            return fail(
              409,
              "FINAL_STEP_INVALID",
              "The last step must be the final approver, always taken."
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
