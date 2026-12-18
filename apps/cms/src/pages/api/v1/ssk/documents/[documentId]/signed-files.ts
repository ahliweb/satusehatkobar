import { fail } from "../../../../../../modules/_shared/api-response";
import { defineTenantRoute } from "../../../../../../modules/_shared/tenant-route";
import {
  accessDenied,
  notFound,
  readIdempotencyKey,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import { resolveSskFileStore } from "../../../../../../modules/ssk/infrastructure/file-store-resolver";
import {
  getSignedFileView,
  uploadSignedFile
} from "../../../../../../modules/ssk/application/signed-file";
import { enterSskActorContext } from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  isPdfContentType,
  judgeSignedFile,
  MAX_SIGNED_FILE_BYTES,
  sha256Hex
} from "../../../../../../modules/ssk/domain/signed-file";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";
import {
  bodyTooLargeResponse,
  readCappedBytes
} from "../../../../../../lib/security/request-body-limit";

type Prepared = {
  documentId: string;
  idempotencyKey: string;
  bytes: Uint8Array;
  fileSha256: string;
};

/**
 * `POST /api/v1/ssk/documents/{documentId}/signed-files` (`sskSignedFileUpload`) - the
 * scan of a signed document (REQ-027, THR-011, THR-012). The body IS the PDF
 * (`application/pdf`), at most 10 MiB (NFR-07), read under that ceiling and never
 * whole beforehand (`413 PAYLOAD_TOO_LARGE`). The type is decided from the CONTENT, not
 * from the name or the header: a file that is not shaped like a PDF is
 * `415 UNSUPPORTED_FILE` and nothing is stored. The answer is `201` with the SHA-256
 * and `scanStatus: pending`; the file cannot be downloaded until the scanner says it is
 * clean (S1/21). The same bytes for the same document are `409 STATE_CONFLICT` (the
 * replay refusal), a revoked document is `409 STATE_CONFLICT`, and with no private
 * store configured the answer is `503 STORAGE_UNAVAILABLE` and nothing is kept
 * anywhere (fail closed).
 *
 * The body is read in `prepare`, before the transaction opens, so a slow client never
 * holds a database connection.
 */
export const POST = defineTenantRoute<Prepared>({
  workClass: "interactive",
  prepare: async ({ request, params }) => {
    const documentId = asUuid(params.documentId);

    if (!documentId) {
      return badId("documentId");
    }

    const idempotencyKey = readIdempotencyKey(request);

    if (idempotencyKey instanceof Response) {
      return idempotencyKey;
    }

    if (!isPdfContentType(request.headers.get("content-type"))) {
      return fail(
        415,
        "UNSUPPORTED_FILE",
        "The file must be sent as application/pdf."
      );
    }

    const read = await readCappedBytes(request, MAX_SIGNED_FILE_BYTES);

    if (read.tooLarge) {
      return bodyTooLargeResponse(MAX_SIGNED_FILE_BYTES);
    }

    const verdict = judgeSignedFile(read.bytes);

    if (!verdict.ok) {
      return verdict.reason === "empty"
        ? validationFailed([{ field: "file", message: "The file is empty." }])
        : fail(
            415,
            "UNSUPPORTED_FILE",
            "The content of the file is not a PDF."
          );
    }

    return {
      documentId,
      idempotencyKey,
      bytes: read.bytes,
      fileSha256: await sha256Hex(read.bytes)
    };
  },
  authorize: SSK_GUARDS.documents.update,
  handler: async ({ tx, tenantId, auth, prepared, locals }) => {
    const actor = auth.context.tenantUserId;
    const limited = writeRateLimitRefusal(
      "signed-file-upload",
      tenantId,
      actor
    );

    if (limited) {
      return limited;
    }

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
        action: "signedFileUploadRefused",
        resourceId: prepared.documentId,
        severity: "warning",
        attributes: {
          operationId: "sskSignedFileUpload",
          permissionKey: "ssk.documents.update",
          reason
        }
      });

      return response;
    };
    const ctx = await enterSskActorContext(tx, {
      tenantId,
      tenantUserId: actor,
      permissionKey: "ssk.documents.update"
    });

    return runIdempotent<{ id: string }>(tx, {
      tenantId,
      scope: `ssk.signed_file.upload:${prepared.documentId}`,
      idempotencyKey: prepared.idempotencyKey,
      actorTenantUserId: actor,
      requestPayload: {
        id: prepared.documentId,
        fileSha256: prepared.fileSha256,
        byteSize: prepared.bytes.length
      },
      replay: async (status, stored) => {
        const file = await getSignedFileView(
          tx,
          ctx,
          prepared.documentId,
          stored.id
        );

        return file ? replayJson(status, file) : notFound();
      },
      produce: async () => {
        // Fail closed: with no private store there is nowhere to keep the file, and
        // the request is refused before the document is even read.
        const resolution = resolveSskFileStore();

        if (!resolution.configured) {
          return refuse(
            "store_not_configured",
            fail(
              503,
              "STORAGE_UNAVAILABLE",
              "The private file store is not available. Nothing was saved."
            )
          );
        }

        const result = await uploadSignedFile(
          tx,
          ctx,
          resolution.store,
          prepared.documentId,
          { bytes: prepared.bytes, fileSha256: prepared.fileSha256 }
        );

        switch (result.outcome) {
          case "ok":
            await recordMasterDataAudit(tx, audit, {
              action: "signedFileUploaded",
              resourceId: result.file.id,
              attributes: {
                operationId: "sskSignedFileUpload",
                permissionKey: "ssk.documents.update",
                status: "pending"
              }
            });

            return {
              status: 201,
              data: result.file,
              stored: { id: result.file.id }
            };
          case "not_found":
            return notFound();
          case "state_conflict":
            return refuse(
              "state_conflict",
              fail(
                409,
                "STATE_CONFLICT",
                "Only an issued or signed document takes a file."
              )
            );
          case "duplicate":
            return refuse(
              "duplicate_file",
              fail(
                409,
                "STATE_CONFLICT",
                "This file was uploaded for this document already."
              )
            );
          case "storage_unavailable":
            return refuse(
              "store_unavailable",
              fail(
                503,
                "STORAGE_UNAVAILABLE",
                "The private file store is not available. Nothing was saved."
              )
            );
          default:
            return accessDenied();
        }
      }
    });
  }
});
