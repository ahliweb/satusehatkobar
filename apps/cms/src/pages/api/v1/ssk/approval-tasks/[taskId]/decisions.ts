import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { authorizeInTransaction } from "../../../../../../modules/identity-access/application/access-guard";
import { decideApprovalStep } from "../../../../../../modules/ssk/application/approval-tasks";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  validateDecisionWrite,
  type DecisionWriteInput
} from "../../../../../../modules/ssk/domain/approval-decision-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  taskId: string;
  idempotencyKey: string;
  input: DecisionWriteInput;
};

type Stored = { dutyOrderStatus: string; nextRoleLabel: string | null };

/**
 * `POST /api/v1/ssk/approval-tasks/{taskId}/decisions` (`sskApprovalDecide`) -
 * approves, returns or rejects the open step of an official (REQ-016 to REQ-019).
 * Gated by `ssk.duty_decisions.approve`; a rejection also needs
 * `ssk.duty_decisions.reject` (`403 ACCESS_DENIED`). A return or a rejection needs a
 * reason of 10 to 1000 characters (`400 VALIDATION_ERROR` on `reason`, TST-019-1).
 * `contentSha256` is the content the official was shown: a different one, a round
 * that a resubmission replaced or an order that is no longer in review is `409
 * STALE_ROUND`; a step already decided is `409 ALREADY_DECIDED` (two simultaneous
 * requests are settled by the row lock). `403 NOT_OFFICE_HOLDER` is a person who does
 * not hold the office of the step today (TST-017-2); `403 SELF_DECISION` the creator,
 * the submitter, an executor, or someone who already decided in the round (SOD-01 to
 * SOD-03, TST-018). A step the scope does not reach is `404 NOT_FOUND`. The answer is
 * the new status of the order and the role label of the step that opened, if any.
 * Every refusal is audited.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const taskId = asUuid(params.taskId);

    if (!taskId) {
      return badId("taskId");
    }

    const write = await prepareWrite(request, validateDecisionWrite);

    return write instanceof Response ? write : { taskId, ...write };
  },
  authorize: SSK_GUARDS.dutyDecisions.approve,
  handler: async ({ tx, tenantId, auth, prepared, locals, tokenHash, now }) => {
    const actor = auth.context.tenantUserId;
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };

    // A rejection is its own permission (contract, `sskApprovalDecide`).
    if (prepared.input.decision === "reject") {
      const reject = await authorizeInTransaction(
        tx,
        tenantId,
        tokenHash,
        now,
        SSK_GUARDS.dutyDecisions.reject
      );

      if (!reject.allowed) {
        return reject.denied;
      }
    }

    const limited = writeRateLimitRefusal("approval-decision", tenantId, actor);

    if (limited) {
      return limited;
    }

    const permissionKey =
      prepared.input.decision === "reject"
        ? "ssk.duty_decisions.reject"
        : "ssk.duty_decisions.approve";
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey,
      about: { approvalStepId: prepared.taskId }
    });
    const refused = async (reason: string): Promise<void> => {
      await recordMasterDataAudit(tx, audit, {
        action: "approvalDecisionRefused",
        resourceId: prepared.taskId,
        severity: "warning",
        attributes: {
          operationId: "sskApprovalDecide",
          permissionKey,
          decision: prepared.input.decision,
          reason
        }
      });
    };

    return runIdempotent<Stored>(tx, {
      tenantId,
      scope: `ssk.approval.decide:${prepared.taskId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { id: prepared.taskId, ...prepared.input },
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await decideApprovalStep(
          tx,
          ctx,
          prepared.taskId,
          prepared.input
        );

        switch (result.outcome) {
          case "ok": {
            await recordMasterDataAudit(tx, audit, {
              action: "approvalDecided",
              resourceId: prepared.taskId,
              attributes: {
                operationId: "sskApprovalDecide",
                permissionKey,
                decision: prepared.input.decision,
                roleKey: result.roleKey,
                capacity: result.capacity,
                round: result.round,
                status: result.dutyOrderStatus
              }
            });

            const data: Stored = {
              dutyOrderStatus: result.dutyOrderStatus,
              nextRoleLabel: result.nextRoleLabel
            };

            return { status: 200, data, stored: data };
          }
          case "not_found":
            await refused("not_in_scope");

            return fail(404, "NOT_FOUND", "Approval task not found.");
          case "stale_round":
            await refused("stale_round");

            return fail(
              409,
              "STALE_ROUND",
              "The content changed or the round is no longer under review; reload the task."
            );
          case "already_decided":
            await refused("already_decided");

            return fail(
              409,
              "ALREADY_DECIDED",
              "This step was already decided."
            );
          case "self_decision":
            await refused("self_decision");

            return fail(
              403,
              "SELF_DECISION",
              "You created, submitted or are assigned to this duty order, or already decided another step of it."
            );
          case "not_office_holder":
            await refused("not_office_holder");

            return fail(
              403,
              "NOT_OFFICE_HOLDER",
              "You do not hold the office of this step today."
            );
          case "reason_required":
            await refused("reason_required");

            return validationFailed([
              {
                field: "reason",
                message: "A reason of 10 to 1000 characters is required."
              }
            ]);
          default:
            return accessDenied();
        }
      }
    });
  }
});
