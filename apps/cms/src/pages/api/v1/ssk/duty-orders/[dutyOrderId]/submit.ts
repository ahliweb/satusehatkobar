import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  findAssignmentConflicts,
  submitDutyOrder
} from "../../../../../../modules/ssk/application/duty-order-draft";
import {
  accessDenied,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { readRoundSteps } from "../../../../../../modules/ssk/application/duty-order-approval";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import {
  recordDutyOrderReadDenied,
  recordMasterDataAudit
} from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  validateSubmit,
  type SubmitInput
} from "../../../../../../modules/ssk/domain/duty-order-validation";
import { roleLabel } from "../../../../../../modules/ssk/domain/ssk-labels";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  dutyOrderId: string;
  idempotencyKey: string;
  input: SubmitInput;
};

/** What the idempotency table keeps of a submission: no name, only the round and its fingerprint. */
type StoredSubmission = { round: number; contentSha256: string };

/**
 * `POST /api/v1/ssk/duty-orders/{dutyOrderId}/submit` (`sskDutyOrderSubmit`) -
 * submits a draft, or resubmits a returned order (ALG-002). Everything is checked
 * before anything is written: the fields a submission lacks are `400
 * VALIDATION_ERROR` on each field (REQ-006, REQ-051); an executor on another
 * submitted order that has a cost, on the same days, is `409 MEMBER_CONFLICT` naming
 * the tracking codes (REQ-010, ALG-005); no approval flow in force for the level is
 * `409 POLICY_NOT_PUBLISHED`. A submission writes ONE round holding the frozen
 * content and its SHA-256 and moves the order to `in_review`; a conflict that is
 * only a warning travels in `warnings`. The steps of the round are formed with it
 * by the database from the flow in force (ALG-003, `sql/9016`) and returned in
 * `steps`; a step that has to run and has nobody who may decide it is `409
 * NO_ELIGIBLE_APPROVER` naming the step (TST-015, TST-040).
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    if (!dutyOrderId) {
      return badId("dutyOrderId");
    }

    const write = await prepareWrite(request, validateSubmit);

    return write instanceof Response ? write : { dutyOrderId, ...write };
  },
  authorize: SSK_GUARDS.dutySubmissions.create,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("duty-order-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.duty_submissions.create"
    });
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };

    return runIdempotent<StoredSubmission>(tx, {
      tenantId,
      scope: `ssk.duty_order.submit:${prepared.dutyOrderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        // The warnings name people, so they are rebuilt from the current state
        // instead of being kept.
        const rows = (await tx`
          SELECT to_char(d.starts_on, 'YYYY-MM-DD') AS starts_on,
                 to_char(d.ends_on, 'YYYY-MM-DD') AS ends_on, d.has_cost,
                 array(SELECT m.employment_id FROM awcms_ssk_duty_order_members m
                       WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id)
                   AS employment_ids
          FROM awcms_ssk_duty_orders d
          WHERE d.tenant_id = ${tenantId} AND d.id = ${prepared.dutyOrderId}::uuid
        `) as {
          starts_on: string;
          ends_on: string;
          has_cost: boolean;
          employment_ids: string[];
        }[];
        const order = rows[0];

        if (!order) {
          return accessDenied();
        }

        const conflicts = await findAssignmentConflicts(tx, tenantId, {
          employmentIds: order.employment_ids,
          startsOn: order.starts_on,
          endsOn: order.ends_on,
          hasCost: false,
          ignoreDutyOrderId: prepared.dutyOrderId
        });

        return replayJson(status, {
          status: "in_review",
          round: stored.round,
          contentSha256: stored.contentSha256,
          steps: await readRoundSteps(
            tx,
            ctx,
            prepared.dutyOrderId,
            stored.round
          ),
          warnings: conflicts
        });
      },
      produce: async () => {
        const result = await submitDutyOrder(
          tx,
          ctx,
          prepared.dutyOrderId,
          prepared.input.rowVersion
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "dutyOrderSubmitted",
              resourceId: prepared.dutyOrderId,
              attributes: {
                operationId: "sskDutyOrderSubmit",
                permissionKey: "ssk.duty_submissions.create",
                status: "in_review",
                round: result.submission.round,
                count: result.submission.warnings.length
              }
            });

            return {
              status: 200,
              data: result.submission,
              stored: {
                round: result.submission.round,
                contentSha256: result.submission.contentSha256
              }
            };
          case "not_found":
            await recordDutyOrderReadDenied(tx, audit, prepared.dutyOrderId, {
              operationId: "sskDutyOrderSubmit",
              permissionKey: "ssk.duty_submissions.create"
            });

            return dutyOrderNotFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The duty order changed since it was read; reload and try again."
            );
          case "state_conflict":
            return fail(
              409,
              "STATE_CONFLICT",
              "Only a draft or returned duty order can be submitted."
            );
          case "invalid":
            return validationFailed(result.fields);
          case "member_conflict":
            await recordMasterDataAudit(tx, audit, {
              action: "dutyOrderSubmitRefused",
              resourceId: prepared.dutyOrderId,
              severity: "warning",
              attributes: {
                operationId: "sskDutyOrderSubmit",
                permissionKey: "ssk.duty_submissions.create",
                reason: "member_conflict",
                count: result.trackingCodes.length
              }
            });

            return fail(
              409,
              "MEMBER_CONFLICT",
              "An executor is on another duty order with a cost on the same days.",
              {},
              { trackingCodes: result.trackingCodes }
            );
          case "policy_not_published":
            return fail(
              409,
              "POLICY_NOT_PUBLISHED",
              "No approval flow is in force for this organisation level."
            );
          case "no_eligible_approver":
            await recordMasterDataAudit(tx, audit, {
              action: "dutyOrderSubmitRefused",
              resourceId: prepared.dutyOrderId,
              severity: "warning",
              attributes: {
                operationId: "sskDutyOrderSubmit",
                permissionKey: "ssk.duty_submissions.create",
                reason: "no_eligible_approver",
                count: result.stepNo
              }
            });

            return fail(
              409,
              "NO_ELIGIBLE_APPROVER",
              "No officer can decide this step.",
              {},
              { stepNo: result.stepNo, roleLabel: roleLabel(result.roleKey) }
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
