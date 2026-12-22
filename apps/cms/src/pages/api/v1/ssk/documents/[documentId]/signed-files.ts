import type { APIContext, APIRoute } from "astro";

import { fail } from "../../../../../../modules/_shared/api-response";
import {
  defineTenantRoute,
  type TenantRouteHandlerContext,
  type TenantRouteRequestContext
} from "../../../../../../modules/_shared/tenant-route";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../../../../../modules/ssk/application/file-store";
import {
  accessDenied,
  notFound,
  readIdempotencyKey,
  replayJson,
  runIdempotent,
  validationFailed,
  writeRateLimitRefusal
} from "../../../../../../modules/ssk/application/master-data-support";
import {
  checkSignedFileUpload,
  getSignedFileView,
  recordSignedFile,
  type SignedFileView,
  type UploadRefusal
} from "../../../../../../modules/ssk/application/signed-file";
import {
  enterSskActorContext,
  type SskActorContext
} from "../../../../../../modules/ssk/application/ssk-actor-context";
import { recordMasterDataAudit } from "../../../../../../modules/ssk/application/ssk-audit-log";
import {
  asUuid,
  badId
} from "../../../../../../modules/ssk/application/ssk-route-support";
import {
  isPdfContentType,
  judgeSignedFile,
  MAX_SIGNED_FILE_BYTES,
  newStorageKey,
  sha256Hex
} from "../../../../../../modules/ssk/domain/signed-file";
import { SSK_GUARDS } from "../../../../../../modules/ssk/domain/ssk-permissions";
import { resolveSskFileStore } from "../../../../../../modules/ssk/infrastructure/file-store-resolver";
import {
  bodyTooLargeResponse,
  readCappedBytes
} from "../../../../../../lib/security/request-body-limit";

type Upload = {
  documentId: string;
  idempotencyKey: string;
  bytes: Uint8Array;
  fileSha256: string;
};

type Accepted = { tenantId: string; upload: Upload; store: SskFileStore };

/** Leaves an audit row that says why, and hands the answer back. */
type Refuse = (reason: string, response: Response) => Promise<Response>;

const storageUnavailable = () =>
  fail(
    503,
    "STORAGE_UNAVAILABLE",
    "The private file store is not available. Nothing was saved."
  );

async function readUpload({
  request,
  params
}: TenantRouteRequestContext): Promise<Upload | Response> {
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
      : fail(415, "UNSUPPORTED_FILE", "The content of the file is not a PDF.");
  }

  return {
    documentId,
    idempotencyKey,
    bytes: read.bytes,
    fileSha256: await sha256Hex(read.bytes)
  };
}

function answerRefusal(
  outcome: UploadRefusal,
  refuse: Refuse
): Response | Promise<Response> {
  switch (outcome) {
    case "not_found":
      return notFound();
    case "scope_denied":
      return accessDenied();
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
  }
}

/**
 * What both transactions of an upload do around their own `work`: enter the caller's
 * scope, answer a repeated request with the first result, and audit how it ended.
 */
async function runUploadStep(
  { tx, tenantId, auth, locals }: TenantRouteHandlerContext<unknown>,
  upload: Upload,
  work: (
    ctx: SskActorContext,
    refuse: Refuse
  ) => Promise<SignedFileView | Response>
): Promise<Response> {
  const actor = auth.context.tenantUserId;
  const audit = {
    tenantId,
    actorTenantUserId: actor,
    correlationId: locals.correlationId
  };
  const attributes = {
    operationId: "sskSignedFileUpload",
    permissionKey: "ssk.documents.update"
  };
  const ctx = await enterSskActorContext(tx, {
    tenantId,
    tenantUserId: actor,
    permissionKey: "ssk.documents.update"
  });

  return runIdempotent<{ id: string }>(tx, {
    tenantId,
    scope: `ssk.signed_file.upload:${upload.documentId}`,
    idempotencyKey: upload.idempotencyKey,
    actorTenantUserId: actor,
    requestPayload: {
      id: upload.documentId,
      fileSha256: upload.fileSha256,
      byteSize: upload.bytes.length
    },
    replay: async (status, stored) => {
      const file = await getSignedFileView(
        tx,
        ctx,
        upload.documentId,
        stored.id
      );

      return file ? replayJson(status, file) : notFound();
    },
    produce: async () => {
      const result = await work(ctx, async (reason, response) => {
        await recordMasterDataAudit(tx, audit, {
          action: "signedFileUploadRefused",
          resourceId: upload.documentId,
          severity: "warning",
          attributes: { ...attributes, reason }
        });

        return response;
      });

      if (result instanceof Response) {
        return result;
      }

      await recordMasterDataAudit(tx, audit, {
        action: "signedFileUploaded",
        resourceId: result.id,
        attributes: { ...attributes, status: "pending" }
      });

      return { status: 201, data: result, stored: { id: result.id } };
    }
  });
}

/** The first transaction: may this person add this file to this document now? */
async function accept(context: APIContext): Promise<Accepted | Response> {
  let accepted: Accepted | undefined;
  const answer = await defineTenantRoute<Upload>({
    workClass: "interactive",
    prepare: readUpload,
    authorize: SSK_GUARDS.documents.update,
    handler: async (step) => {
      const { tx, tenantId, auth, prepared: upload } = step;
      const limited = writeRateLimitRefusal(
        "signed-file-upload",
        tenantId,
        auth.context.tenantUserId
      );

      if (limited) {
        return limited;
      }

      return runUploadStep(step, upload, async (ctx, refuse) => {
        // Fail closed: with no private store there is nowhere to keep the file, and
        // the request is refused before the document is even read.
        const resolution = resolveSskFileStore();

        if (!resolution.configured) {
          return refuse("store_not_configured", storageUnavailable());
        }

        const check = await checkSignedFileUpload(
          tx,
          ctx,
          upload.documentId,
          upload.fileSha256
        );

        if (check.outcome !== "ok") {
          return answerRefusal(check.outcome, refuse);
        }

        accepted = { tenantId, upload, store: resolution.store };

        // Not sent: `accepted` is what this step returns.
        return new Response(null);
      });
    }
  })(context);

  return accepted ?? answer;
}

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
 * The store is called between two transactions (ADR-SSK-0015), each with the whole guard
 * of the route. The body is read before the first one opens, so neither a slow client nor
 * a slow store holds a database connection.
 */
export const POST: APIRoute = async (context) => {
  const accepted = await accept(context);

  if (accepted instanceof Response) {
    return accepted;
  }

  const { tenantId, upload, store } = accepted;
  const storageKey = newStorageKey(tenantId);
  let stored = false;
  let saved = false;

  try {
    stored = await store.put(storageKey, upload.bytes).then(
      () => true,
      (error: unknown) => {
        if (error instanceof SskFileStoreError) {
          return false;
        }

        throw error;
      }
    );

    return await defineTenantRoute({
      workClass: "interactive",
      authorize: SSK_GUARDS.documents.update,
      handler: async (step) => {
        let inserted = false;
        const answer = await runUploadStep(
          step,
          upload,
          async (ctx, refuse) => {
            if (!stored) {
              return refuse("store_unavailable", storageUnavailable());
            }

            const result = await recordSignedFile(
              step.tx,
              ctx,
              upload.documentId,
              {
                storageKey,
                fileSha256: upload.fileSha256,
                byteSize: upload.bytes.length
              }
            );

            if (result.outcome !== "ok") {
              return answerRefusal(result.outcome, refuse);
            }

            inserted = true;

            return result.file;
          }
        );

        // Only now: a request that loses its Idempotency-Key to another one is rolled
        // back after the insert. From here just the commit is left; if that fails, nobody
        // knows whether the row exists, and a row without its object is worse than an
        // object without its row.
        saved = inserted;

        return answer;
      }
    })(context);
  } finally {
    if (!saved) {
      const removed = store.remove(storageKey).catch(() => undefined);

      // A store that just failed can take as long again. The caller does not wait for it.
      if (stored) {
        await removed;
      }
    }
  }
};
