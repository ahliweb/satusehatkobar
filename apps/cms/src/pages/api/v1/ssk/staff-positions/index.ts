import { ok } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  prepareWrite,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  listStaffPositions,
  readStaffPositionEntry,
  recordStaffPosition
} from "../../../../../modules/ssk/application/staff-position-directory";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";
import {
  STAFF_POSITION_MESSAGES,
  validateStaffPositionQuery,
  validateStaffPositionWrite,
  type StaffPositionQuery,
  type StaffPositionWriteInput
} from "../../../../../modules/ssk/domain/staff-position-validation";

/**
 * `GET /api/v1/ssk/staff-positions` (`sskStaffPositionList`) - the active employees of
 * the units the caller's `ssk.units.manage` reaches, by name, each with the recorded
 * position in force today and the next one (REQ-078). `missing=true` keeps only those
 * who have none for the unit they work in. The employee number is masked and the search
 * matches the name only (REQ-035).
 */
export const GET = defineTenantRoute<StaffPositionQuery>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const query = validateStaffPositionQuery(url);

    return query.valid ? query.value : validationFailed(query.errors);
  },
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.units.manage"
    });
    const result = await listStaffPositions(tx, ctx, prepared);

    return result.outcome === "ok"
      ? ok({ items: result.items, nextCursor: result.nextCursor })
      : validationFailed([
          { field: "cursor", message: STAFF_POSITION_MESSAGES.cursor }
        ]);
  }
});

type RecordPrepared = {
  idempotencyKey: string;
  input: StaffPositionWriteInput;
};

/** The one answer about an employee who cannot be reached, whatever the reason. */
const employeeNotFound = () =>
  validationFailed([
    { field: "employmentId", message: STAFF_POSITION_MESSAGES.employee }
  ]);

const dayRefused = (message: string) =>
  validationFailed([{ field: "effectiveFrom", message }]);

/**
 * `POST /api/v1/ssk/staff-positions` (`sskStaffPositionRecord`) - records the rank, the
 * position and the travel class of an employee from a day on (REQ-078). The unit is
 * the one the person works in now, never the caller's choice. The operation says nothing
 * about the staff of another institution: `employeeNotFound` is also the answer to a
 * replay after the person has left. The audit row and the idempotency record keep ids
 * only.
 */
export const POST = defineTenantRoute<RecordPrepared>({
  workClass: "interactive",
  prepare: ({ request }) => prepareWrite(request, validateStaffPositionWrite),
  authorize: SSK_GUARDS.units.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal(
      "staff-position-write",
      tenantId,
      actor
    );

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.units.manage"
    });

    return runIdempotent<{ employmentId: string }>(tx, {
      tenantId,
      scope: "ssk.staff_position.record",
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => {
        const entry = await readStaffPositionEntry(
          tx,
          ctx,
          stored.employmentId
        );

        return entry ? replayJson(status, entry) : employeeNotFound();
      },
      produce: async () => {
        const result = await recordStaffPosition(tx, ctx, prepared.input);

        if (result.outcome === "employee_not_found") {
          return employeeNotFound();
        }

        if (result.outcome === "before_transfer") {
          return dayRefused(
            STAFF_POSITION_MESSAGES.beforeTransfer(result.since)
          );
        }

        if (result.outcome === "after_departure") {
          return dayRefused(
            STAFF_POSITION_MESSAGES.afterDeparture(result.leaves)
          );
        }

        if (result.outcome === "later_position") {
          return dayRefused(STAFF_POSITION_MESSAGES.laterPosition);
        }

        await recordMasterDataAudit(
          tx,
          {
            tenantId,
            actorTenantUserId: actor,
            correlationId: locals.correlationId
          },
          {
            action: "staffPositionRecorded",
            resourceId: result.positionId,
            attributes: {
              operationId: "sskStaffPositionRecord",
              permissionKey: "ssk.units.manage"
            }
          }
        );

        return {
          status: 201,
          data: result.entry,
          stored: { employmentId: result.entry.employmentId }
        };
      }
    });
  }
});
