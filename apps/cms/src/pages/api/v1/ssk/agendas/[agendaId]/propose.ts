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
  validateVersionOnly,
  type VersionOnlyInput
} from "../../../../../../modules/ssk/domain/agenda-validation";
import { MASTER_DATA_MESSAGES } from "../../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  agendaId: string;
  idempotencyKey: string;
  input: VersionOnlyInput;
};

/**
 * `POST /api/v1/ssk/agendas/{agendaId}/propose` (`sskAgendaPropose`) - the creator
 * proposes a draft for confirmation (REQ-002). The agenda must be a draft with its
 * required fields filled; any other status is `409 STATE_CONFLICT`, a stale
 * `rowVersion` is `409 STALE_VERSION`, and someone other than the creator is `403
 * ACCESS_DENIED`. An agenda outside the caller's scope answers `404 NOT_FOUND`.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const agendaId = asUuid(params.agendaId);

    if (!agendaId) {
      return badId("agendaId");
    }

    const write = await prepareWrite(request, validateVersionOnly);

    return write instanceof Response ? write : { agendaId, ...write };
  },
  authorize: SSK_GUARDS.agendas.update,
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
      permissionKey: "ssk.agendas.update"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.agenda.propose:${prepared.agendaId}`,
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
          "propose",
          prepared.input.rowVersion,
          null
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "agendaProposed",
              resourceId: result.agenda.id,
              attributes: {
                operationId: "sskAgendaPropose",
                permissionKey: "ssk.agendas.update",
                status: "proposed",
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
                operationId: "sskAgendaPropose",
                permissionKey: "ssk.agendas.update",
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
                operationId: "sskAgendaPropose",
                permissionKey: "ssk.agendas.update",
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
