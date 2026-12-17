import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  moveAgenda,
  readAgenda
} from "../../../../../../modules/ssk/application/agenda-directory";
import {
  accessDenied,
  notFound,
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
  validateReasonRequired,
  type ReasonRequiredInput
} from "../../../../../../modules/ssk/domain/agenda-validation";
import { MASTER_DATA_MESSAGES } from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  agendaId: string;
  idempotencyKey: string;
  input: ReasonRequiredInput;
};

/**
 * `POST /api/v1/ssk/agendas/{agendaId}/return` (`sskAgendaReturn`) - sends a
 * proposed agenda back to its creator as a draft, with a reason of 10 to 1000
 * characters (REQ-002). Only a current office holder of the unit returns it (`403
 * NOT_OFFICE_HOLDER`). Any status but proposed is `409 STATE_CONFLICT`, a stale
 * `rowVersion` `409 STALE_VERSION`. An agenda outside the caller's scope answers
 * `404 NOT_FOUND`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const agendaId = asUuid(params.agendaId);

    if (!agendaId) {
      return badId("agendaId");
    }

    const write = await prepareWrite(request, validateReasonRequired);

    return write instanceof Response ? write : { agendaId, ...write };
  },
  authorize: SSK_GUARDS.agendas.approve,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("agenda-write", tenantId, actor);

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
      permissionKey: "ssk.agendas.approve"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.agenda.return:${prepared.agendaId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: { id: prepared.agendaId, ...prepared.input },
      replay: async (status, stored) => {
        const row = await readAgenda(tx, tenantId, actor, stored.id);

        return row ? replayJson(status, row) : notFound();
      },
      produce: async () => {
        const result = await moveAgenda(
          tx,
          ctx,
          prepared.agendaId,
          "return",
          prepared.input.rowVersion,
          prepared.input.reason
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "agendaReturned",
              resourceId: result.agenda.id,
              attributes: {
                operationId: "sskAgendaReturn",
                permissionKey: "ssk.agendas.approve",
                status: "draft",
                version: result.agenda.rowVersion
              }
            });

            return {
              status: 200,
              data: result.agenda,
              stored: { id: result.agenda.id }
            };
          case "not_found":
            return notFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The agenda changed since it was read; reload and try again."
            );
          case "state_conflict":
            return fail(
              409,
              "STATE_CONFLICT",
              "The agenda is not in a status that allows this."
            );
          case "self_decision":
            await recordMasterDataAudit(tx, audit, {
              action: "agendaDecisionRefused",
              resourceId: prepared.agendaId,
              severity: "warning",
              attributes: {
                operationId: "sskAgendaReturn",
                permissionKey: "ssk.agendas.approve",
                reason: "self_decision"
              }
            });

            return fail(
              403,
              "SELF_DECISION",
              "The creator of an agenda does not confirm it; ask another authorised officer."
            );
          case "not_office_holder":
            await recordMasterDataAudit(tx, audit, {
              action: "agendaDecisionRefused",
              resourceId: prepared.agendaId,
              severity: "warning",
              attributes: {
                operationId: "sskAgendaReturn",
                permissionKey: "ssk.agendas.approve",
                reason: "not_office_holder"
              }
            });

            return fail(
              403,
              "NOT_OFFICE_HOLDER",
              "Only a current office holder of the unit can do this."
            );
          case "active_orders":
            return fail(
              409,
              "AGENDA_HAS_ACTIVE_ORDER",
              "The agenda has an active duty order and cannot be cancelled.",
              {},
              { trackingCodes: result.trackingCodes }
            );
          case "reason_required":
            return validationFailed([
              { field: "reason", message: MASTER_DATA_MESSAGES.reason }
            ]);
          default:
            return accessDenied();
        }
      }
    });
  }
});
