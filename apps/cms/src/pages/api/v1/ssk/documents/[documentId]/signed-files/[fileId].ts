import { fail } from "../../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../../modules/_shared/tenant-route";
import { notFound } from "../../../../../../../modules/ssk/application/master-data-support";
import { readSignedFile } from "../../../../../../../modules/ssk/application/signed-file";
import { enterSskActorContext } from "../../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../../modules/ssk/application/ssk-route-support";
import { SSK_GUARDS } from "../../../../../../../modules/ssk/domain/ssk-permissions";
import { resolveSskFileStore } from "../../../../../../../modules/ssk/infrastructure/file-store-resolver";

type Prepared = { documentId: string; fileId: string };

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
 */
export const GET = defineTenantRoute<Prepared>({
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
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const audit = {
      tenantId,
      actorTenantUserId: actor,
      correlationId: locals.correlationId
    };
    const refuse = async (
      reason: string,
      response: Response
    ): Promise<Response> => {
      await recordMasterDataAudit(tx, audit, {
        action: "signedFileDownloadRefused",
        resourceId: prepared.fileId,
        severity: "warning",
        attributes: {
          operationId: "sskSignedFileDownload",
          permissionKey: "ssk.documents.read",
          reason
        }
      });

      return response;
    };
    const resolution = resolveSskFileStore();

    if (!resolution.configured) {
      return refuse(
        "store_not_configured",
        fail(
          503,
          "STORAGE_UNAVAILABLE",
          "The private file store is not available."
        )
      );
    }

    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.read"
    });
    const result = await readSignedFile(
      tx,
      ctx,
      resolution.store,
      prepared.documentId,
      prepared.fileId
    );

    switch (result.outcome) {
      case "ok":
        await recordMasterDataAudit(tx, audit, {
          action: "signedFileDownloaded",
          resourceId: prepared.fileId,
          attributes: {
            operationId: "sskSignedFileDownload",
            permissionKey: "ssk.documents.read"
          }
        });

        return new Response(result.bytes as BodyInit, {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-length": String(result.bytes.length),
            "content-disposition": 'attachment; filename="scan.pdf"',
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox"
          }
        });
      case "not_found":
        return refuse("not_in_scope", notFound());
      case "rejected":
        return refuse("scan_rejected", notFound());
      case "not_ready":
        return refuse(
          "scan_pending",
          fail(409, "FILE_NOT_READY", "The file is still being scanned.")
        );
      case "object_missing":
        return refuse("object_missing", notFound());
      case "integrity_mismatch":
        return refuse(
          "integrity_mismatch",
          fail(
            503,
            "STORAGE_UNAVAILABLE",
            "The stored file does not match its fingerprint and is not served."
          )
        );
      default:
        return refuse(
          "store_unavailable",
          fail(
            503,
            "STORAGE_UNAVAILABLE",
            "The private file store is not available."
          )
        );
    }
  }
});
