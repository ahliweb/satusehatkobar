import { ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  createAgenda,
  listAgendas,
  readAgenda
} from "../../../../../modules/ssk/application/agenda-directory";
import {
  accessDenied,
  parseListParams,
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal,
  type ListParams
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  AGENDA_MESSAGES,
  validateAgendaListQuery,
  validateAgendaWrite,
  type AgendaListFilters,
  type AgendaWriteInput
} from "../../../../../modules/ssk/domain/agenda-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type ListPrepared = { list: ListParams; filters: AgendaListFilters };

/**
 * `GET /api/v1/ssk/agendas` (`sskAgendaList`) - the agendas in the caller's
 * `ssk.agendas.read` scope whose time overlaps the period `from` to `to` (WIB
 * calendar days, both included), in start order, keyset paginated (REQ-003). `status`
 * narrows by status and `search` matches the title and the place. `awaitingMe=true`
 * leaves only the agendas on which the caller has the next move, the longest wait first
 * (REQ-082). Each row says whether the caller created it (`createdByMe`), what they may do
 * with it (`mayDecide`, `mayCreateDutyOrder`), whether its unit is still active
 * (`unitActive`) and how many duty orders are active on it.
 * The scope is applied by the query and again by row level security, so an employee of one
 * unit never sees another unit's agendas (TST-003-1).
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const list = parseListParams(url);

    if (list instanceof Response) {
      return list;
    }

    const filters = validateAgendaListQuery(url);

    return filters.valid
      ? { list, filters: filters.value }
      : validationFailed(filters.errors);
  },
  authorize: SSK_GUARDS.agendas.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.agendas.read"
    });

    return ok(
      await listAgendas(
        tx,
        ctx,
        {
          ...prepared.filters,
          search: prepared.list.search,
          limit: prepared.list.limit
        },
        prepared.list.cursor
      )
    );
  }
});

type CreatePrepared = {
  idempotencyKey: string;
  input: AgendaWriteInput;
};

/**
 * `POST /api/v1/ssk/agendas` (`sskAgendaCreate`) - writes a draft agenda (REQ-001).
 * The creator is the caller and must belong to the unit: a unit outside the
 * caller's `ssk.agendas.create` scope is `403 ACCESS_DENIED`, an unknown or
 * inactive unit is `400 VALIDATION_ERROR` on `unitId`, and an end that is not
 * after the start is `400` on `endsAt` (TST-001-2). The draft appears in the list
 * at once (TST-001-1). `Idempotency-Key` is required; a replay answers with the
 * first result.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) =>
    prepareWrite(request, (raw) => validateAgendaWrite(raw, "create")),
  authorize: SSK_GUARDS.agendas.create,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("agenda-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.agendas.create"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: "ssk.agenda.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const row = await readAgenda(tx, ctx, stored.id);

        return row ? replayJson(status, row) : accessDenied();
      },
      produce: async () => {
        const result = await createAgenda(tx, ctx, prepared.input);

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
                action: "agendaCreated",
                resourceId: result.agenda.id,
                attributes: {
                  operationId: "sskAgendaCreate",
                  permissionKey: "ssk.agendas.create",
                  status: "draft"
                }
              }
            );

            return {
              status: 201,
              data: result.agenda,
              stored: { id: result.agenda.id }
            };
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
