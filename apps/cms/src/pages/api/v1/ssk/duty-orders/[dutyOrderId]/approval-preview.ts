import { fail, ok } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import { previewApprovalSteps } from "../../../../../../modules/ssk/application/duty-order-approval";
import { getDutyOrder } from "../../../../../../modules/ssk/application/duty-order-directory";
import { readMembersWithoutPosition } from "../../../../../../modules/ssk/application/duty-order-parts";
import { recordDutyOrderReadDenied } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId,
  dutyOrderNotFound,
  openDutyOrderReadContext
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { roleLabel } from "../../../../../../modules/ssk/domain/ssk-labels";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = { dutyOrderId: string };

/**
 * `GET /api/v1/ssk/duty-orders/{dutyOrderId}/approval-preview`
 * (`sskApprovalPreview`): the steps a submission would form today, with the skipped
 * ones and why, before anything is written (REQ-014, REQ-015, REQ-018, REQ-040). The
 * rule is the database's `awcms_ssk_approval_plan`, the one the submission runs. No
 * flow in force for the level is `409 POLICY_NOT_PUBLISHED`; a step that has to run
 * and has nobody who may decide it is `409 NO_ELIGIBLE_APPROVER` naming the step.
 * The scope is checked on the duty order first; outside it the answer is 404.
 *
 * The answer also names the executors whose rank and travel class nobody has recorded
 * for today, because their letters would print dots (REQ-078). It is a warning: the
 * submission does not refuse them (OD-28).
 */
export const GET = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const dutyOrderId = asUuid(params.dutyOrderId);

    return dutyOrderId ? { dutyOrderId } : badId("dutyOrderId");
  },
  authorize: SSK_GUARDS.dutyOrders.read,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const ctx = await openDutyOrderReadContext(
      tx,
      tenantId,
      auth.context.tenantUserId,
      prepared.dutyOrderId
    );
    const dutyOrder = await getDutyOrder(tx, ctx, prepared.dutyOrderId);

    if (!dutyOrder) {
      await recordDutyOrderReadDenied(
        tx,
        {
          tenantId,
          actorTenantUserId: auth.context.tenantUserId,
          correlationId: locals.correlationId
        },
        prepared.dutyOrderId,
        { operationId: "sskApprovalPreview" }
      );

      return dutyOrderNotFound();
    }

    const preview = await previewApprovalSteps(
      tx,
      ctx,
      prepared.dutyOrderId,
      dutyOrder.unit.orgLevel
    );

    switch (preview.outcome) {
      case "ok":
        return ok({
          steps: preview.steps,
          membersWithoutPosition: await readMembersWithoutPosition(
            tx,
            tenantId,
            prepared.dutyOrderId
          )
        });
      case "policy_not_published":
        return fail(
          409,
          "POLICY_NOT_PUBLISHED",
          "No approval flow is in force for this organisation level."
        );
      default:
        return fail(
          409,
          "NO_ELIGIBLE_APPROVER",
          "No officer can decide this step.",
          {},
          { stepNo: preview.stepNo, roleLabel: roleLabel(preview.roleKey) }
        );
    }
  }
});
