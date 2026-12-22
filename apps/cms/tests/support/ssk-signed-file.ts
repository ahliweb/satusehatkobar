/**
 * The steps of the two signed-file routes, taken inside ONE transaction: for tests of what
 * the database allows, and for tests that only need a file to be there.
 *
 * The routes call the store between two transactions (ADR-SSK-0015). That order, and what
 * happens to an object whose row is refused, is theirs, and only
 * `ssk-signed-file-api.integration.test.ts` tests it.
 */
import type { SskFileStore } from "../../src/modules/ssk/application/file-store";
import {
  checkSignedFileUpload,
  fetchSignedFile,
  locateSignedFile,
  recordSignedFile
} from "../../src/modules/ssk/application/signed-file";
import type { SskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import { newStorageKey } from "../../src/modules/ssk/domain/signed-file";

export async function uploadSignedFile(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  store: SskFileStore,
  documentId: string,
  upload: { bytes: Uint8Array; fileSha256: string }
) {
  const check = await checkSignedFileUpload(
    tx,
    ctx,
    documentId,
    upload.fileSha256
  );

  if (check.outcome !== "ok") {
    return check;
  }

  const storageKey = newStorageKey(ctx.tenantId);

  await store.put(storageKey, upload.bytes);

  return recordSignedFile(tx, ctx, documentId, {
    storageKey,
    fileSha256: upload.fileSha256,
    byteSize: upload.bytes.length
  });
}

export async function readSignedFile(
  tx: Bun.SQL,
  ctx: SskActorContext,
  store: SskFileStore,
  documentId: string,
  fileId: string
) {
  const located = await locateSignedFile(tx, ctx, documentId, fileId);

  return located.outcome === "ok"
    ? fetchSignedFile(store, located.file)
    : located;
}
