import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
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
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import {
  createUnit,
  listUnits,
  type UnitView
} from "../../../../../modules/ssk/application/unit-directory";
import {
  MASTER_DATA_MESSAGES,
  validateUnitListQuery,
  validateUnitWrite,
  type UnitPurpose,
  type UnitWriteInput
} from "../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type ListPrepared = ListParams & { mayCreate: UnitPurpose | null };

/**
 * `GET /api/v1/ssk/units` (`sskUnitList`) - the units in the caller's
 * `ssk.units.read` scope, newest first, keyset paginated. The scope is applied by
 * the query and again by the database policy. `mayCreate=agenda` or
 * `mayCreate=duty_order` leaves only the active units for which the caller may create
 * one, the units a form offers (REQ-001, REQ-006, ALG-007 step 8).
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const list = parseListParams(url);

    if (list instanceof Response) {
      return list;
    }

    const filters = validateUnitListQuery(url);

    return filters.valid
      ? { ...list, ...filters.value }
      : validationFailed(filters.errors);
  },
  authorize: SSK_GUARDS.units.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.read"
    });

    return ok(
      await listUnits(
        tx,
        ctx,
        {
          search: prepared.search,
          limit: prepared.limit,
          mayCreate: prepared.mayCreate
        },
        prepared.cursor
      )
    );
  }
});

type CreatePrepared = { idempotencyKey: string; input: UnitWriteInput };

/**
 * `POST /api/v1/ssk/units` (`sskUnitCreate`) - registers an office as a unit
 * (REQ-030). The level and the institution are derived; the parent kind is checked
 * against the organisation spec (REQ-038, ALG-007) by the API and by the database.
 * `Idempotency-Key` is required; a replay answers with the first result.
 */
export const POST = defineTenantRoute<CreatePrepared>({
  workClass: "interactive",
  prepare: ({ request }) =>
    prepareWrite(request, (raw) => validateUnitWrite(raw, "create")),
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("unit-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.units.manage"
    });

    return runIdempotent<UnitView>(tx, {
      tenantId,
      scope: "ssk.unit.create",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await createUnit(tx, ctx, prepared.input);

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
                action: "unitCreated",
                resourceId: result.unit.id,
                attributes: {
                  operationId: "sskUnitCreate",
                  permissionKey: "ssk.units.manage",
                  unitKind: result.unit.unitKind,
                  orgLevel: result.unit.orgLevel,
                  status: result.unit.status
                }
              }
            );

            return { status: 201, data: result.unit, stored: result.unit };
          case "duplicate_code":
            return fail(
              409,
              "DUPLICATE_CODE",
              "The letter code is used by another active unit."
            );
          case "duplicate_office":
            return fail(
              409,
              "STATE_CONFLICT",
              "This office is already registered as a unit."
            );
          case "parent_not_allowed":
            return fail(
              409,
              "PARENT_NOT_ALLOWED",
              "This unit kind cannot sit under that parent.",
              {},
              { allowedParents: result.allowedParents }
            );
          case "hierarchy_cycle":
            return fail(
              409,
              "STATE_CONFLICT",
              "The office tree above this unit contains a cycle."
            );
          case "office_not_found":
            return fail(
              400,
              "VALIDATION_ERROR",
              "Request is invalid.",
              {},
              {
                fields: [
                  {
                    field: "officeId",
                    message: MASTER_DATA_MESSAGES.officeNotFound
                  }
                ]
              }
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
