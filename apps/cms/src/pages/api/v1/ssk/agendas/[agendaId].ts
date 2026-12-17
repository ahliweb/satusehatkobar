import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  getAgendaInScope,
  updateAgenda,
  type AgendaView
} from "../../../../../modules/ssk/application/agenda-directory";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../modules/ssk/application/ssk-route-support";
import {
  AGENDA_MESSAGES,
  validateAgendaWrite,
  type AgendaWriteInput
} from "../../../../../modules/ssk/domain/agenda-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

/**
 * `GET /api/v1/ssk/agendas/{agendaId}` (`sskAgendaGet`) - one agenda in the caller's
 * `ssk.agendas.read` scope. An agenda outside it answers `404 NOT_FOUND`, identical
 * to one that does not exist (THR-001).
 */
export const GET = defineTenantRoute<{ agendaId: string }>({
  workClass: "interactive",
  prepare: ({ params }) => {
    const agendaId = asUuid(params.agendaId);

    return agendaId ? { agendaId } : badId("agendaId");
  },
  authorize: SSK_GUARDS.agendas.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.agendas.read"
    });
    const agenda = await getAgendaInScope(tx, ctx, prepared.agendaId);

    return agenda ? ok(agenda) : notFound();
  }
});

type Prepared = {
  agendaId: string;
  idempotencyKey: string;
  input: AgendaWriteInput;
};

/**
 * `PATCH /api/v1/ssk/agendas/{agendaId}` (`sskAgendaUpdate`) - changes a draft
 * (REQ-001). Only the creator changes it, and only while it is a draft: any other
 * status is `409 STATE_CONFLICT`. `rowVersion` is the optimistic lock (`409
 * STALE_VERSION`). Moving the draft to another unit needs that unit in the caller's
 * `ssk.agendas.create` scope, `403 ACCESS_DENIED` otherwise. An agenda outside the
 * caller's scope answers `404 NOT_FOUND`.
 */
export const PATCH = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const agendaId = asUuid(params.agendaId);

    if (!agendaId) {
      return badId("agendaId");
    }

    const write = await prepareWrite(request, (raw) =>
      validateAgendaWrite(raw, "update")
    );

    return write instanceof Response ? write : { agendaId, ...write };
  },
  authorize: SSK_GUARDS.agendas.update,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("agenda-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.agendas.update"
    });

    return runIdempotent<AgendaView>(tx, {
      tenantId,
      scope: `ssk.agenda.update:${prepared.agendaId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await updateAgenda(
          tx,
          ctx,
          prepared.agendaId,
          prepared.input
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(
              tx,
              {
                tenantId,
                actorTenantUserId: actor,
                correlationId: locals.correlationId
              },
              {
                action: "agendaUpdated",
                resourceId: result.agenda.id,
                attributes: {
                  operationId: "sskAgendaUpdate",
                  permissionKey: "ssk.agendas.update",
                  status: result.agenda.status,
                  version: result.agenda.rowVersion
                }
              }
            );

            return { status: 200, data: result.agenda, stored: result.agenda };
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
              "Only a draft agenda can be changed."
            );
          case "unit_inactive":
            return validationFailed([
              { field: "unitId", message: AGENDA_MESSAGES.unitInactive }
            ]);
          default:
            return accessDenied();
        }
      }
    });
  }
});
