import { fail } from "../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../modules/_shared/tenant-route";
import {
  updateBudgetCode,
  type BudgetCodeView
} from "../../../../../modules/ssk/application/budget-code-directory";
import {
  accessDenied,
  notFound,
  prepareWrite,
  replayJson,
  runIdempotent,
  writeRateLimitRefusal
} from "../../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../modules/ssk/application/ssk-route-support";
import {
  validateBudgetCodeUpdate,
  type BudgetCodeUpdateInput
} from "../../../../../modules/ssk/domain/budget-code-validation";
import { SSK_GUARDS } from "../../../../../modules/ssk/domain/ssk-permissions";

type Prepared = {
  budgetCodeId: string;
  idempotencyKey: string;
  input: BudgetCodeUpdateInput;
};

/**
 * `PATCH /api/v1/ssk/budget-codes/{budgetCodeId}` (`sskBudgetCodeUpdate`) - the name and
 * the status of an entry. Its kind and code never change: cost lines and letters carry a
 * copy of the code. `rowVersion` is the optimistic lock (`409 STALE_VERSION`).
 */
export const PATCH = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const budgetCodeId = asUuid(params.budgetCodeId);

    if (!budgetCodeId) {
      return badId("budgetCodeId");
    }

    const write = await prepareWrite(request, validateBudgetCodeUpdate);

    return write instanceof Response ? write : { budgetCodeId, ...write };
  },
  authorize: SSK_GUARDS.budgetCodes.manage,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal("budget-code-write", tenantId, actor);

    if (limited) {
      return limited;
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.budget_codes.manage"
    });

    return runIdempotent<BudgetCodeView>(tx, {
      tenantId,
      scope: `ssk.budget_code.update:${prepared.budgetCodeId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: prepared.input,
      replay: async (status, stored) => replayJson(status, stored),
      produce: async () => {
        const result = await updateBudgetCode(
          tx,
          ctx,
          prepared.budgetCodeId,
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
                action: "budgetCodeUpdated",
                resourceId: result.entry.id,
                attributes: {
                  operationId: "sskBudgetCodeUpdate",
                  permissionKey: "ssk.budget_codes.manage",
                  status: result.entry.status
                }
              }
            );

            return { status: 200, data: result.entry, stored: result.entry };
          case "duplicate_code":
            return fail(
              409,
              "DUPLICATE_CODE",
              "The same code is active in another letter case."
            );
          case "not_found":
            return notFound();
          case "stale":
            return fail(
              409,
              "STALE_VERSION",
              "The entry changed since it was read; reload and try again."
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
