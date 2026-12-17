import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  stepUpRefusal,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import {
  readOfficeHolder,
  revokeOfficeHolder
} from "../../../../../../modules/ssk/application/office-holder-directory";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import { validateReason } from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  officeHolderId: string;
  idempotencyKey: string;
  input: { reason: string };
};

/**
 * `POST /api/v1/ssk/office-holders/{officeHolderId}/revoke`
 * (`sskOfficeHolderRevoke`) - ends a term early (REQ-031, THR-003). Like the
 * appointment it needs a fresh step-up (`403 STEP_UP_REQUIRED`; complete it at
 * `POST /api/v1/auth/mfa/step-up`). The reason is kept on the term and is never
 * written to the audit log. A term outside the caller's
 * `ssk.office_holders.revoke` scope answers 404; one that already ended is
 * `409 STATE_CONFLICT`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const officeHolderId = asUuid(params.officeHolderId);

    if (!officeHolderId) {
      return badId("officeHolderId");
    }

    const write = await prepareWrite(request, validateReason);

    return write instanceof Response ? write : { officeHolderId, ...write };
  },
  authorize: SSK_GUARDS.officeHolders.revoke,
  handler: async ({ tx, tenantId, auth, tokenHash, prepared, locals, now }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("holder-write", tenantId, actor);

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
        action: "officeHolderStepUpRefused",
        resourceId: prepared.officeHolderId,
        severity: "warning",
        attributes: {
          operationId: "sskOfficeHolderRevoke",
          permissionKey: "ssk.office_holders.revoke",
          reason: "step_up_required"
        }
      });

      return refusedStepUp;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.office_holders.revoke"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.office_holder.revoke:${prepared.officeHolderId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        id: prepared.officeHolderId,
        reason: prepared.input.reason
      },
      replay: async (status, stored) => {
        const holder = await readOfficeHolder(tx, tenantId, stored.id);

        return holder ? replayJson(status, holder) : notFound();
      },
      produce: async () => {
        const result = await revokeOfficeHolder(
          tx,
          ctx,
          prepared.officeHolderId,
          prepared.input.reason
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "officeHolderRevoked",
              resourceId: result.holder.id,
              attributes: {
                operationId: "sskOfficeHolderRevoke",
                permissionKey: "ssk.office_holders.revoke",
                roleKey: result.holder.roleKey,
                capacity: result.holder.capacity
              }
            });

            return {
              status: 200,
              data: result.holder,
              stored: { id: result.holder.id }
            };
          case "already_ended":
            return fail(409, "STATE_CONFLICT", "The term has already ended.");
          default:
            return notFound();
        }
      }
    });
  }
});
