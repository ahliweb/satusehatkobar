import { fail, ok } from "../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../modules/_shared/tenant-route";
import {
  listNumberLedger,
  type NumberBookFilters
} from "../../../../modules/ssk/application/document-directory";
import { parseListParams } from "../../../../modules/ssk/application/master-data-support";
import { enterSskActorContext } from "../../../../modules/ssk/application/ssk-actor-context";
import { SSK_GUARDS } from "../../../../modules/ssk/domain/ssk-permissions";
import type { KeysetCursor } from "../../../../modules/_shared/keyset-pagination";

type Prepared = { filters: NumberBookFilters; cursor: KeysetCursor | null };

/**
 * `GET /api/v1/ssk/document-numbers` (`sskNumberLedger`) - the number book, newest
 * first, keyset paginated (REQ-024, TST-024-2): every number ever used, a void one
 * with the reason its document was revoked. Filters: `search` on the written number,
 * `year`, `documentType`. A number is visible to whoever can see its document.
 */
export const GET = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: ({ url }) => {
    const list = parseListParams(url);

    if (list instanceof Response) {
      return list;
    }

    const yearText = url.searchParams.get("year");
    const typeText = url.searchParams.get("documentType");
    let year: number | null = null;

    if (yearText) {
      year = Number(yearText);

      if (!Number.isInteger(year) || year < 2000 || year > 2100) {
        return fail(400, "VALIDATION_ERROR", "year is not valid.");
      }
    }

    if (typeText && typeText !== "st" && typeText !== "spd") {
      return fail(400, "VALIDATION_ERROR", "documentType is not valid.");
    }

    return {
      filters: {
        search: list.search,
        year,
        documentType: (typeText as "st" | "spd" | null) ?? null,
        limit: list.limit
      },
      cursor: list.cursor
    };
  },
  authorize: SSK_GUARDS.documents.read,
  handler: async ({ tx, tenantId, auth, prepared }) => {
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: auth.context.tenantUserId,
      permissionKey: "ssk.documents.read"
    });

    return ok(
      await listNumberLedger(tx, ctx, prepared.filters, prepared.cursor)
    );
  }
});
