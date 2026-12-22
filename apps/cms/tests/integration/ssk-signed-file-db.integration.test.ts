/**
 * The signed scans of Satu Sehat Kobar, database layer (issue S1/20).
 *
 * Runs the application code of the upload and the download as the runtime role of an
 * ephemeral, fully migrated database with FORCE row level security in force, with an
 * in-memory `SskFileStore` standing behind the port, and attacks the same table with
 * statements that skip the application, to prove the database refuses what the
 * application never sends. Every test runs in a transaction that is rolled back.
 *
 * Tests, by catalogue id (docs/ssk/katalog/kebutuhan.md):
 *   TST-027-1  a PDF is uploaded and waits for the scan; it is served only when the
 *              scan says clean, byte for byte, with its fingerprint.
 *   TST-027-2  nothing is stored for a refused upload (the store and the table agree).
 * And every guard of `sql/9024` attacked with a statement that must fail: a scan that
 * is born clean, a kind that is not a scan, a file written for someone else, a file
 * that is not bound to the issued content, a file for a revoked document, a scan
 * result written by a request, every frozen column, a clean file superseded by a
 * request, a delete; and row level security across units and the worker role.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test
} from "bun:test";

import {
  getAdminSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import {
  approveAllAs,
  enter,
  readyOrder,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { getDocumentView } from "../../src/modules/ssk/application/document-directory";
import {
  issueDocuments,
  revokeDocument
} from "../../src/modules/ssk/application/document-issue";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../src/modules/ssk/application/file-store";
import {
  readSignedFile,
  uploadSignedFile
} from "../../src/modules/ssk/application/signed-file";
import { clearSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  newStorageKey,
  sha256Hex
} from "../../src/modules/ssk/domain/signed-file";

const suite = integrationEnabled ? describe : describe.skip;

const DATED_ON = "2027-02-03";
const REASON = "Tanggal pelaksanaan salah tercetak.";
const encoder = new TextEncoder();

let world: ApprovalWorld;

/** An in-memory private store behind the port; `broken` simulates an unreachable one. */
function memoryStore() {
  const objects = new Map<string, Uint8Array>();
  let broken = false;
  const store: SskFileStore = {
    async put(key, bytes) {
      if (broken) {
        throw new SskFileStoreError("unavailable", "down");
      }

      if (objects.has(key)) {
        throw new SskFileStoreError("exists", "taken");
      }

      objects.set(key, bytes);
    },
    async get(key) {
      if (broken) {
        throw new SskFileStoreError("unavailable", "down");
      }

      return objects.get(key) ?? null;
    },
    async remove(key) {
      objects.delete(key);
    }
  };

  return {
    store,
    objects,
    break: () => {
      broken = true;
    }
  };
}

const pdf = (label: string): Uint8Array =>
  encoder.encode(`%PDF-1.7\n% ${label}\ntrailer\n%%EOF\n`);

/**
 * A superuser transaction that is always rolled back. The scanner (S1/21) is a
 * background role that no request reaches; until it exists a superuser stands in for
 * its seat, so the tests that need a scan result run here. Row level security is proven
 * by the tests that run as the runtime role.
 */
async function adminRolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  let result: T | undefined;

  try {
    await getAdminSql().begin(async (tx) => {
      result = await fn(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }

  return result as T;
}

async function approvedAndIssued(tx: Bun.TransactionSQL) {
  const order = await readyOrder(
    tx,
    world.users.creatorBidang,
    world.units.bidang,
    [world.employments.execBidang],
    false
  );
  const submitted = await submit(
    tx,
    world.users.creatorBidang,
    order.id,
    order.rowVersion
  );

  if (submitted.outcome !== "ok") {
    throw new Error(`submit refused: ${JSON.stringify(submitted)}`);
  }

  await approveAllAs(tx, order.id, [
    world.users.headBidang,
    world.users.sekretaris,
    world.users.kadis
  ]);

  const rows = (await tx`
    SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
  `) as { row_version: number }[];
  const ctx = await enter(
    tx,
    world.users.operatorDinas,
    "ssk.documents.publish"
  );
  const result = await issueDocuments(tx, ctx, order.id, {
    datedOn: DATED_ON,
    rowVersion: rows[0]!.row_version
  });

  if (result.outcome !== "ok") {
    throw new Error(`issue refused: ${JSON.stringify(result)}`);
  }

  const [document] = (await tx`
    SELECT id, content_sha256 FROM awcms_ssk_documents WHERE id = ${result.documents[0]!.id}::uuid
  `) as { id: string; content_sha256: string }[];

  return { orderId: order.id, document: document! };
}

async function uploadAs(
  tx: Bun.TransactionSQL,
  by: string,
  store: SskFileStore,
  documentId: string,
  bytes: Uint8Array
) {
  const ctx = await enter(tx, by, "ssk.documents.update");

  return uploadSignedFile(tx, ctx, store, documentId, {
    bytes,
    fileSha256: await sha256Hex(bytes)
  });
}

/** The scanner's seat: no actor in the session, as the worker role has none. */
async function scannerMarks(
  tx: Bun.TransactionSQL,
  fileId: string,
  status: "clean" | "rejected"
) {
  await clearSskActorContext(tx);
  await tx`UPDATE awcms_ssk_document_files SET scan_status = ${status}, scanned_at = now() WHERE id = ${fileId}::uuid`;
}

/** A raw insert as the signed-in person, to attack the guards. */
function rawInsert(
  sp: Bun.SQL,
  fields: {
    documentId: string;
    contentSha: string;
    createdBy: string;
    kind?: string;
    scan?: string;
    superseded?: boolean;
    sha?: string;
  }
) {
  return sp`
    INSERT INTO awcms_ssk_document_files
      (tenant_id, document_id, document_content_sha256, storage_key, file_sha256,
       byte_size, file_kind, scan_status, superseded_at, created_by)
    VALUES (${TENANT}, ${fields.documentId}::uuid, ${fields.contentSha},
            ${newStorageKey(TENANT)}, ${fields.sha ?? "a".repeat(64)}, 100,
            ${fields.kind ?? "scan"}, ${fields.scan ?? "pending"},
            ${fields.superseded ? new Date() : null}, ${fields.createdBy}::uuid)
  `;
}

suite("ssk signed scans: database layer (S1/20)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();
    await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      effectiveFrom: "2026-01-01"
    });
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("upload and download (REQ-027)", () => {
    test("TST-027-1: a PDF waits for the scan, is bound to the issued content, and is served only once clean", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const bytes = pdf("tst-027-1");
        const result = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          bytes
        );

        expect(result.outcome).toBe("ok");

        const file = (result as { outcome: "ok"; file: { id: string } }).file;
        const [row] = (await tx`
          SELECT document_content_sha256, scan_status, file_kind, byte_size::int AS size,
                 file_sha256, storage_key, superseded_at
          FROM awcms_ssk_document_files WHERE id = ${file.id}::uuid
        `) as Record<string, unknown>[];

        expect(row).toMatchObject({
          document_content_sha256: document.content_sha256,
          scan_status: "pending",
          file_kind: "scan",
          size: bytes.length,
          file_sha256: await sha256Hex(bytes),
          superseded_at: null
        });
        expect(memory.objects.has(row!.storage_key as string)).toBe(true);

        // Pending: not served.
        const reader = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );

        expect(
          (await readSignedFile(tx, reader, memory.store, document.id, file.id))
            .outcome
        ).toBe("not_ready");

        // The scanner says clean: served byte for byte, with the fingerprint.
        await scannerMarks(tx, file.id, "clean");

        const clean = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );
        const served = await readSignedFile(
          tx,
          clean,
          memory.store,
          document.id,
          file.id
        );

        expect(served.outcome).toBe("ok");
        expect((served as { bytes: Uint8Array }).bytes).toEqual(bytes);
        expect((served as { fileSha256: string }).fileSha256).toBe(
          await sha256Hex(bytes)
        );

        // The document shows the clean file.
        const view = await getDocumentView(tx, clean, document.id);

        expect(view!.signedFile).toMatchObject({
          id: file.id,
          scanStatus: "clean",
          fileSha256: await sha256Hex(bytes)
        });
      });
    });

    test("TST-027-2: a refused upload leaves nothing in the store: the same bytes, a broken store and a revoked document", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const bytes = pdf("tst-027-2");

        expect(
          (
            await uploadAs(
              tx,
              world.users.operatorDinas,
              memory.store,
              document.id,
              bytes
            )
          ).outcome
        ).toBe("ok");
        expect(memory.objects.size).toBe(1);

        // The same bytes again: the replay is refused and the second object is removed.
        expect(
          (
            await uploadAs(
              tx,
              world.users.operatorDinas,
              memory.store,
              document.id,
              bytes
            )
          ).outcome
        ).toBe("duplicate");
        expect(memory.objects.size).toBe(1);

        // A store that cannot be written: refused, no row.
        const down = memoryStore();

        down.break();

        expect(
          (
            await uploadAs(
              tx,
              world.users.operatorDinas,
              down.store,
              document.id,
              pdf("down")
            )
          ).outcome
        ).toBe("storage_unavailable");

        const rows = (await tx`
          SELECT count(*)::int AS n FROM awcms_ssk_document_files
          WHERE document_id = ${document.id}::uuid
        `) as { n: number }[];

        expect(rows[0]!.n).toBe(1);

        // A revoked document takes no file.
        const revoker = await enter(
          tx,
          world.users.kadis,
          "ssk.documents.revoke"
        );
        const revoked = await revokeDocument(tx, revoker, document.id, REASON);

        expect(revoked.outcome).toBe("ok");
        expect(
          (
            await uploadAs(
              tx,
              world.users.operatorDinas,
              memory.store,
              document.id,
              pdf("after-revoke")
            )
          ).outcome
        ).toBe("state_conflict");
        expect(memory.objects.size).toBe(1);
      });
    });

    test("a stored object that no longer matches its fingerprint, or is gone, is never served", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const uploaded = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("integrity")
        );
        const fileId = (uploaded as { file: { id: string } }).file.id;

        await scannerMarks(tx, fileId, "clean");

        const reader = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.read"
        );
        const key = [...memory.objects.keys()][0]!;

        memory.objects.set(key, pdf("swapped"));
        expect(
          (await readSignedFile(tx, reader, memory.store, document.id, fileId))
            .outcome
        ).toBe("integrity_mismatch");

        memory.objects.delete(key);
        expect(
          (await readSignedFile(tx, reader, memory.store, document.id, fileId))
            .outcome
        ).toBe("object_missing");
      });
    });

    test("a rejected file is never served", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const uploaded = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("rejected")
        );
        const fileId = (uploaded as { file: { id: string } }).file.id;

        await scannerMarks(tx, fileId, "rejected");

        const reader = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.read"
        );

        expect(
          (await readSignedFile(tx, reader, memory.store, document.id, fileId))
            .outcome
        ).toBe("rejected");
      });
    });
  });

  describe("scope across units (THR-001)", () => {
    test("an official of another unit reads and writes no file of the document", async () => {
      await rolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const uploaded = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("scope")
        );
        const fileId = (uploaded as { file: { id: string } }).file.id;

        await scannerMarks(tx, fileId, "clean");

        const stranger = await enter(
          tx,
          world.users.headBidang2,
          "ssk.documents.read"
        );

        expect(
          await readSignedFile(tx, stranger, memory.store, document.id, fileId)
        ).toEqual({ outcome: "not_found" });

        const strangerUpload = await enter(
          tx,
          world.users.headBidang2,
          "ssk.documents.update"
        );

        expect(
          (
            await uploadSignedFile(
              tx,
              strangerUpload,
              memory.store,
              document.id,
              {
                bytes: pdf("intruder"),
                fileSha256: await sha256Hex(pdf("intruder"))
              }
            )
          ).outcome
        ).toMatch(/not_found|scope_denied/);

        // The table itself shows the stranger no row, and refuses a direct insert.
        const seen = (await tx`
          SELECT count(*)::int AS n FROM awcms_ssk_document_files
        `) as { n: number }[];

        expect(seen[0]!.n).toBe(0);
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, {
              documentId: document.id,
              contentSha: document.content_sha256,
              createdBy: world.users.headBidang2
            }),
          /./
        );
      });
    });

    test("the application role cannot delete or truncate a file, and a request's UPDATE reaches only rows it can see", async () => {
      await rolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const uploaded = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("no-delete")
        );
        const id = (uploaded as { file: { id: string } }).file.id;

        await enter(tx, world.users.operatorDinas, "ssk.documents.update");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_document_files WHERE id = ${id}::uuid`,
          /permission denied/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`TRUNCATE awcms_ssk_document_files`,
          /permission denied/
        );

        // The stranger's UPDATE touches no row: the policy hides it.
        await enter(tx, world.users.headBidang2, "ssk.documents.update");

        const touched = (await tx`
          UPDATE awcms_ssk_document_files SET superseded_at = now()
          WHERE id = ${id}::uuid
          RETURNING id
        `) as unknown[];

        expect(touched).toEqual([]);
      });
    });

    test("the worker role holds only the scanner's privileges, and the application role cannot delete", async () => {
      const rows = (await getAdminSql()`
        SELECT has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'SELECT') AS w_select,
               has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'INSERT') AS w_insert,
               has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'UPDATE') AS w_update,
               has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'DELETE') AS w_delete,
               has_table_privilege('awcms_app', 'awcms_ssk_document_files', 'DELETE') AS a_delete,
               has_table_privilege('awcms_app', 'awcms_ssk_document_files', 'TRUNCATE') AS a_truncate
      `) as Record<string, boolean>[];

      // The worker reads (sql/9027) and updates (sql/9025) by column only, so every
      // table-level answer is false.
      expect(rows[0]).toEqual({
        w_select: false,
        w_insert: false,
        w_update: false,
        w_delete: false,
        a_delete: false,
        a_truncate: false
      });
    });
  });

  describe("the file guards (sql/9024), attacked", () => {
    test("an insert is refused when it is born clean, not a scan, superseded, for someone else, or unbound", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const me = world.users.operatorDinas;

        await enter(tx, me, "ssk.documents.update");

        const base = {
          documentId: document.id,
          contentSha: document.content_sha256,
          createdBy: me
        };

        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, { ...base, scan: "clean", sha: "b".repeat(64) }),
          /SCAN_RESERVED/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, { ...base, superseded: true, sha: "c".repeat(64) }),
          /SCAN_RESERVED/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, { ...base, kind: "signed_pdf", sha: "d".repeat(64) }),
          /KIND_RESERVED/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, {
              ...base,
              createdBy: world.users.kadis,
              sha: "e".repeat(64)
            }),
          /NOT_ACTOR/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, {
              ...base,
              contentSha: "f".repeat(64),
              sha: "1".repeat(64)
            }),
          /CONTENT_MISMATCH/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawInsert(sp, {
              ...base,
              documentId: "00000000-0000-4000-8000-0000000009ff",
              sha: "2".repeat(64)
            }),
          /./
        );
      });
    });

    test("a stored file cannot be changed by a request: columns frozen, scan result reserved, delete refused", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const uploaded = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("frozen")
        );
        const id = (uploaded as { file: { id: string } }).file.id;

        await enter(tx, world.users.operatorDinas, "ssk.documents.update");

        for (const [change, pattern] of [
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET file_sha256 = ${"9".repeat(64)} WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET byte_size = 5 WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET storage_key = ${newStorageKey(TENANT)} WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET document_content_sha256 = ${"9".repeat(64)} WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET created_by = ${world.users.kadis}::uuid WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET file_kind = 'signed_pdf' WHERE id = ${id}::uuid`,
            /FILE_FROZEN/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET scan_status = 'clean' WHERE id = ${id}::uuid`,
            /SCAN_RESERVED/
          ],
          [
            (sp: Bun.SQL) =>
              sp`UPDATE awcms_ssk_document_files SET scan_status = 'rejected' WHERE id = ${id}::uuid`,
            /SCAN_RESERVED/
          ]
        ] as const) {
          await refusedInSavepoint(tx, change, pattern);
        }

        // The scanner's seat can write the result once, and nothing after it.
        await scannerMarks(tx, id, "clean");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scan_status = 'rejected' WHERE id = ${id}::uuid`,
          /FILE_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scan_status = 'pending' WHERE id = ${id}::uuid`,
          /FILE_FROZEN/
        );
      });
    });

    test("a request cannot supersede a clean file, and a supersede is written once", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const first = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("one")
        );
        const firstId = (first as { file: { id: string } }).file.id;

        // A second upload retires the first, which never became clean (application path).
        const second = await uploadAs(
          tx,
          world.users.operatorDinas,
          memory.store,
          document.id,
          pdf("two")
        );
        const secondId = (second as { file: { id: string } }).file.id;
        const stamps = (await tx`
          SELECT id, superseded_at FROM awcms_ssk_document_files
          WHERE document_id = ${document.id}::uuid
        `) as { id: string; superseded_at: Date | null }[];

        expect(
          stamps.find((row) => row.id === firstId)!.superseded_at
        ).not.toBeNull();
        expect(
          stamps.find((row) => row.id === secondId)!.superseded_at
        ).toBeNull();

        // A superseded file is not restored, and a second stamp is not written.
        await enter(tx, world.users.operatorDinas, "ssk.documents.update");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET superseded_at = NULL WHERE id = ${firstId}::uuid`,
          /FILE_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET superseded_at = now() + interval '1 day' WHERE id = ${firstId}::uuid`,
          /FILE_FROZEN/
        );

        // Once the scanner says clean, a request cannot retire it.
        await scannerMarks(tx, secondId, "clean");
        await enter(tx, world.users.operatorDinas, "ssk.documents.update");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET superseded_at = now() WHERE id = ${secondId}::uuid`,
          /CLEAN_FILE_LIVE/
        );
      });
    });
  });
});
