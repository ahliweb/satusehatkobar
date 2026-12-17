import { fail, ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  parseListParams,
  prepareWrite,
  replayJson,
  runIdempotent,
  stepUpRefusal,
  validationFailed,
  writeRateLimitRefusal,
  type ListParams
} from "../../../../../modules/ssk/application/master-data-support";
import {
  assignOfficeHolder,
  listOfficeHolders,
  readOfficeHolder
} from "../../../../../modules/ssk/application/office-holder-directory";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../modules/ssk/application/ssk-route-support";
import {
  MASTER_DATA_MESSAGES,
  validateOfficeHolderWrite,
  type OfficeHolderWriteInput
} from "../../../../../modules/ssk/domain/master-data-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type ListPrepared = ListParams & {
  unitId: string | null;
  activeOn: string | null;
};

/**
 * `GET /api/v1/ssk/office-holders` (`sskOfficeHolderList`) - the register of office
 * holders in the caller's `ssk.office_holders.read` scope. `activeOn` is a calendar
 * date in the tenant's time zone; a term counts on that day while any part of the
 * day falls in `[effectiveFrom, end)`, where `end` is the earlier of `effectiveTo`
 * (exclusive) and `revokedAt`.
 */
export const GET = defineTenantRoute<ListPrepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const list = parseListParams(url);

    if (list instanceof Response) {
      return list;
    }

    const unitIdText = url.searchParams.get("unitId");
    const unitId = unitIdText ? asUuid(unitIdText) : null;

    if (unitIdText && !unitId) {
      return badId("unitId");
    }

    const activeOn = url.searchParams.get("activeOn");

    if (
      activeOn &&
      (!DATE_PATTERN.test(activeOn) ||
        Number.isNaN(Date.parse(`${activeOn}T00:00:00Z`)))
    ) {
      return fail(400, "VALIDATION_ERROR", "activeOn must be a date.");
    }

    return { ...list, unitId, activeOn: activeOn ?? null };
  },
  authorize: SSK_GUARDS.officeHolders.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.office_holders.read"
    });

    return ok(
      await listOfficeHolders(
        tx,
        ctx,
        {
          search: prepared.search,
          limit: prepared.limit,
          unitId: prepared.unitId,
          activeOn: prepared.activeOn
        },
        prepared.cursor
      )
    );
  }
});

type AssignPrepared = { idempotencyKey: string; input: OfficeHolderWriteInput };

/**
 * `POST /api/v1/ssk/office-holders` (`sskOfficeHolderAssign`) - appoints a
 * definitive holder, a Plt or a Plh (REQ-031, THR-003).
 *
 * The act needs a FRESH STEP-UP: a session with a recent second-factor proof
 * (platform `requireStepUp`). Without one the answer is `403 STEP_UP_REQUIRED`,
 * nothing is written, and the refusal is audited. A client completes the step-up
 * with the platform endpoint `POST /api/v1/auth/mfa/step-up` and repeats the call.
 * Two definitive terms of one office in one unit never overlap
 * (`409 HOLDER_OVERLAP`). The holder's name is never stored in the register or in
 * the idempotency record: both keep ids, and the name is read from the profile.
 */
export const POST = defineTenantRoute<AssignPrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateOfficeHolderWrite),
  authorize: SSK_GUARDS.officeHolders.assign,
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
        resourceId: prepared.input.unitId,
        severity: "warning",
        attributes: {
          operationId: "sskOfficeHolderAssign",
          permissionKey: "ssk.office_holders.assign",
          reason: "step_up_required"
        }
      });

      return refusedStepUp;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.office_holders.assign"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: "ssk.office_holder.assign",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        ...prepared.input,
        effectiveFrom: prepared.input.effectiveFrom.toISOString(),
        effectiveTo: prepared.input.effectiveTo?.toISOString() ?? null
      },
      replay: async (status, stored) => {
        const holder = await readOfficeHolder(tx, tenantId, stored.id);

        return holder ? replayJson(status, holder) : accessDenied();
      },
      produce: async () => {
        const result = await assignOfficeHolder(tx, ctx, prepared.input);

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "officeHolderAssigned",
              resourceId: result.holder.id,
              attributes: {
                operationId: "sskOfficeHolderAssign",
                permissionKey: "ssk.office_holders.assign",
                roleKey: result.holder.roleKey,
                capacity: result.holder.capacity
              }
            });

            return {
              status: 201,
              data: result.holder,
              stored: { id: result.holder.id }
            };
          case "overlap":
            return fail(
              409,
              "HOLDER_OVERLAP",
              "A definitive holder already covers part of that period."
            );
          case "unit_not_found":
            return validationFailed([
              { field: "unitId", message: MASTER_DATA_MESSAGES.unitNotFound }
            ]);
          case "unit_inactive":
            return validationFailed([
              { field: "unitId", message: MASTER_DATA_MESSAGES.unitInactive }
            ]);
          case "user_not_found":
            return validationFailed([
              {
                field: "tenantUserId",
                message: MASTER_DATA_MESSAGES.userNotFound
              }
            ]);
          default:
            return accessDenied();
        }
      }
    });
  }
});
