import type { APIContext, APIRoute } from "astro";

import { fail } from "../../../../../../../modules/_shared/api-response";
import {
  defineTenantRoute,
  type TenantRouteHandlerContext
} from "../../../../../../../modules/_shared/tenant-route";
import type { SskFileStore } from "../../../../../../../modules/ssk/application/file-store";
import { notFound } from "../../../../../../../modules/ssk/application/master-data-support";
import {
  fetchSignedFile,
  locateSignedFile,
  type LocatedFile
} from "../../../../../../../modules/ssk/application/signed-file";
import { enterSskActorContext } from "../../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../../modules/ssk/domain/ssk-permissions";
import { resolveSskFileStore } from "../../../../../../../modules/ssk/infrastructure/file-store-resolver";

type Requested = { documentId: string; fileId: string };

type Located = { fileId: string; file: LocatedFile; store: SskFileStore };

const storageUnavailable = (message: string) =>
  fail(503, "STORAGE_UNAVAILABLE", message);

/** The audit row of one download; with a `reason` it says why there was none. */
function auditDownload(
  { tx, tenantId, auth, locals }: TenantRouteHandlerContext<unknown>,
  fileId: string,
  reason?: string
): Promise<void> {
  const attributes = {
    operationId: "sskSignedFileDownload",
    permissionKey: "ssk.documents.read"
  };

  return recordMasterDataAudit(
    tx,
    {
      tenantId,
      actorTenantUserId: auth.context.tenantUserId,
      correlationId: locals.correlationId
    },
    reason
      ? {
          action: "signedFileDownloadRefused",
          resourceId: fileId,
          severity: "warning",
          attributes: { ...attributes, reason }
        }
      : { action: "signedFileDownloaded", resourceId: fileId, attributes }
  );
}

/** The first transaction: is there a clean file here that this person may have? */
async function locate(context: APIContext): Promise<Located | Response> {
  let located: Located | undefined;
  const answer = await defineTenantRoute<Requested>({
    workClass: "interactive",
    prepare: ({ params }) => {
      const documentId = asUuid(params.documentId);

      if (!documentId) {
        return badId("documentId");
      }

      const fileId = asUuid(params.fileId);

      return fileId ? { documentId, fileId } : badId("fileId");
    },
    authorize: SSK_GUARDS.documents.read,
    handler: async (step) => {
      const { tx, tenantId, auth, prepared } = step;
      const refuse = async (reason: string, response: Response) => {
        await auditDownload(step, prepared.fileId, reason);

        return response;
      };
      const resolution = resolveSskFileStore();

      if (!resolution.configured) {
        return refuse(
          "store_not_configured",
          storageUnavailable("The private file store is not available.")
        );
      }

      const ctx = await enterSskActorContext(tx, {
        tenantId,
        tenantUserId: auth.context.tenantUserId,
        permissionKey: "ssk.documents.read"
      });
      const result = await locateSignedFile(
        tx,
        ctx,
        prepared.documentId,
        prepared.fileId
      );

      switch (result.outcome) {
        case "ok":
          located = {
            fileId: prepared.fileId,
            file: result.file,
            store: resolution.store
          };

          // Not sent: `located` is what this step returns.
          return new Response(null);
        case "not_found":
          return refuse("not_in_scope", notFound());
        case "rejected":
          return refuse("scan_rejected", notFound());
        case "not_ready":
          return refuse(
            "scan_pending",
            fail(409, "FILE_NOT_READY", "The file is still being scanned.")
          );
      }
    }
  })(context);

  return located ?? answer;
}

/**
 * `GET /api/v1/ssk/documents/{documentId}/signed-files/{fileId}`
 * (`sskSignedFileDownload`) - the bytes of a signed scan (REQ-027, THR-011,
 * THR-012). The file is served only when its scan is `clean`: a file still being
 * scanned is `409 FILE_NOT_READY`, a rejected one is `404 NOT_FOUND` and is never
 * served. The bytes come through the application only, never from a public address,
 * and are checked against the SHA-256 on record before a byte leaves. They are sent
 * as an attachment, `no-store`, `nosniff`, in a response that allows nothing to run.
 * Every download is audited, and a file outside the caller's `ssk.documents.read`
 * scope is `404 NOT_FOUND`, identical to one that does not exist, also audited.
 *
 * The store is read between two transactions (ADR-SSK-0015), each with the whole guard of
 * the route; the second writes the audit row before the bytes leave.
 */
export const GET: APIRoute = async (context) => {
  const located = await locate(context);

  if (located instanceof Response) {
    return located;
  }

  const fetched = await fetchSignedFile(located.store, located.file);

  return defineTenantRoute({
    workClass: "interactive",
    authorize: SSK_GUARDS.documents.read,
    handler: async (step) => {
      if (fetched.outcome !== "ok") {
        const reason =
          fetched.outcome === "storage_unavailable"
            ? "store_unavailable"
            : fetched.outcome;

        await auditDownload(step, located.fileId, reason);

        switch (fetched.outcome) {
          case "object_missing":
            return notFound();
          case "integrity_mismatch":
            return storageUnavailable(
              "The stored file does not match its fingerprint and is not served."
            );
          case "storage_unavailable":
            return storageUnavailable(
              "The private file store is not available."
            );
        }
      }

      await auditDownload(step, located.fileId);

      return new Response(fetched.bytes as BodyInit, {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-length": String(fetched.bytes.length),
          "content-disposition": 'attachment; filename="scan.pdf"',
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox"
        }
      });
    }
  })(context);
};
