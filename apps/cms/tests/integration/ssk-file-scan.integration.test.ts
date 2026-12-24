/**
 * The scan of the signed scans of Satu Sehat Kobar (issue S1/21; REQ-027, THR-011,
 * ADR-SSK-0008).
 *
 * The scan runs as the real `awcms_worker` role of an ephemeral, fully migrated
 * database, with FORCE row level security in force, an in-memory `SskFileStore` behind
 * the port and a fake scanner behind `SskFileScanner` (no product is chosen, OD-26).
 * The data of each test is committed, because the job opens transactions of its own,
 * and is removed again after the test.
 *
 * Tests, by catalogue id (docs/ssk/katalog/kebutuhan.md):
 *   TST-027-1  a 2 MB PDF is uploaded, the scan reports clean, the document becomes
 *              `signed` and shows the fingerprint; a file that is not clean is never
 *              served and never signs the document.
 *   TST-027-2  a file that is not a PDF is refused and nothing is stored; a PDF with a
 *              script is rejected by the scan and its document stays `issued`.
 *   TST-027-3  a clean scan of the ST signs the duty order and stands on its timeline;
 *              the scan of a travel order signs that letter only.
 *   TST-027-4  a letter says why the check rejected its file.
 *   TST-027-5  a replacement that waits or was rejected stands next to the file in force.
 * And what the database decides about the scanner's seat (`sql/9025`, `sql/9034`): the
 * worker's exact privileges, a document signed only by that seat and only with a clean
 * file, a duty order signed only by that seat and only once its ST is, a clean file
 * superseded only when another is live, and the evidence of a scan written once.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  spyOn,
  test
} from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  getAdminSql,
  getRuntimeSql,
  getWorkerRoleSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase,
  workerRoleActivated
} from "./harness";
import {
  approveAllAs,
  enter,
  readyOrder,
  refusedInSavepoint,
  Rollback,
  runCommitRules,
  seedApprovalWorld,
  seedOfficeHolder,
  seedPerson,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { readSignedFile, uploadSignedFile } from "../support/ssk-signed-file";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { STANDARD_BLOCKS } from "../../src/lib/ui/ssk-template-screen";
import {
  getDocumentView,
  listDocumentsOfOrder
} from "../../src/modules/ssk/application/document-directory";
import {
  issueDocuments,
  revokeDocument
} from "../../src/modules/ssk/application/document-issue";
import {
  getDutyOrder,
  getDutyOrderTimeline,
  listDutyOrders
} from "../../src/modules/ssk/application/duty-order-directory";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import type { SignedFileView } from "../../src/modules/ssk/application/signed-file";
import type { SskFileScanner } from "../../src/modules/ssk/application/file-scanner";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../src/modules/ssk/application/file-store";
import { clearSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  judgeSignedFile,
  MAX_SIGNED_FILE_BYTES,
  newStorageKey,
  sha256Hex
} from "../../src/modules/ssk/domain/signed-file";
import { unconfiguredFileScanner } from "../../src/modules/ssk/infrastructure/file-scanner-resolver";

const suite = integrationEnabled ? describe : describe.skip;

const DATED_ON = "2027-02-03";
const OTHER_TENANT = "a1920000-0000-4000-8000-0000000000ff";
const encoder = new TextEncoder();

let world: ApprovalWorld;

function memoryStore() {
  const objects = new Map<string, Uint8Array>();
  let broken = false;
  const store: SskFileStore = {
    async put(key, bytes) {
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

// Filled and then written into, not spread: the ceiling test pads with 10 MiB.
const pdf = (label: string, padding = 0): Uint8Array => {
  const head = encoder.encode(`%PDF-1.7\n% ${label}\n`);
  const tail = encoder.encode("\ntrailer\n%%EOF\n");
  const bytes = new Uint8Array(head.length + padding + tail.length).fill(0x20);

  bytes.set(head, 0);
  bytes.set(tail, head.length + padding);

  return bytes;
};

const scannerSaying = (
  answer: Awaited<ReturnType<SskFileScanner["scan"]>>
): SskFileScanner & { calls: number } => {
  const scanner = {
    name: "fake",
    calls: 0,
    async scan() {
      scanner.calls += 1;

      return answer;
    }
  };

  return scanner;
};

const cleanScanner = () => scannerSaying({ verdict: "clean" });

/** A transaction on the superuser connection that is rolled back, for statement attacks. */
async function adminRolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  let result: T | undefined;

  try {
    await getAdminSql().begin(async (tx) => {
      result = await fn(tx);
      await runCommitRules(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }

  return result as T;
}

async function approvedAndIssued(
  tx: Bun.TransactionSQL,
  withCost = false,
  executor = world.employments.execBidang
) {
  const order = await readyOrder(
    tx,
    world.users.creatorBidang,
    world.units.bidang,
    [executor],
    withCost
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
    ...(withCost ? [world.users.keuanganDinas] : []),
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

  // The ST comes before the travel orders.
  const [document, travelOrder] = (await tx`
    SELECT id, content_sha256 FROM awcms_ssk_documents
    WHERE duty_order_id = ${order.id}::uuid ORDER BY document_type DESC
  `) as { id: string; content_sha256: string }[];

  return { orderId: order.id, document: document!, travelOrder };
}

/** An issued order whose data stays committed, so the job can see it. */
async function issuedOrder(
  ...options: [withCost?: boolean, executor?: string]
) {
  let issued: Awaited<ReturnType<typeof approvedAndIssued>> | undefined;

  await getAdminSql().begin(async (tx) => {
    issued = await approvedAndIssued(tx, ...options);
  });

  return issued!;
}

const issuedDocument = async () => (await issuedOrder()).document;

async function upload(
  store: SskFileStore,
  documentId: string,
  bytes: Uint8Array,
  by = world.users.operatorDinas
) {
  return getAdminSql().begin(async (tx) => {
    const ctx = await enter(tx, by, "ssk.documents.update");

    return uploadSignedFile(tx, ctx, store, documentId, {
      bytes,
      fileSha256: await sha256Hex(bytes)
    });
  });
}

const fileIdOf = (result: Awaited<ReturnType<typeof upload>>) =>
  (result as { file: { id: string } }).file.id;

const runScan = (
  store: SskFileStore,
  scanner: SskFileScanner,
  options: { pageSize?: number; signal?: AbortSignal } = {}
) =>
  scanPendingFilesForTenant(getWorkerRoleSql(), TENANT, {
    store,
    scanner,
    ...options
  });

/**
 * `count` pending files of one document, written straight into the table: an upload would
 * retire the earlier ones. One transaction gives them all the same `created_at`.
 */
async function pendingFiles(
  store: SskFileStore,
  document: { id: string; content_sha256: string },
  count: number,
  label: string
) {
  await getAdminSql().begin(async (tx) => {
    for (let index = 0; index < count; index += 1) {
      const bytes = pdf(`${label}-${index}`);
      const key = newStorageKey(TENANT);

      await store.put(key, bytes);
      await tx`
        INSERT INTO awcms_ssk_document_files
          (tenant_id, document_id, document_content_sha256, storage_key,
           file_sha256, byte_size, file_kind, created_by)
        VALUES (${TENANT}, ${document.id}::uuid, ${document.content_sha256},
                ${key}, ${await sha256Hex(bytes)}, ${bytes.length}, 'scan',
                ${world.users.operatorDinas}::uuid)
      `;
    }
  });
}

/** A clean scan of one letter. Leaves the session in the scanner's seat, the letter unsigned. */
async function cleanScan(
  tx: Bun.TransactionSQL,
  letter: { id: string },
  label: string
) {
  const ctx = await enter(
    tx,
    world.users.operatorDinas,
    "ssk.documents.update"
  );
  const bytes = pdf(label);
  const uploaded = await uploadSignedFile(
    tx,
    ctx,
    memoryStore().store,
    letter.id,
    { bytes, fileSha256: await sha256Hex(bytes) }
  );

  await clearSskActorContext(tx);
  await tx`
    UPDATE awcms_ssk_document_files SET scan_status = 'clean', scanned_at = now()
    WHERE id = ${fileIdOf(uploaded)}::uuid
  `;
}

const markSigned = (tx: Bun.SQL, letter: { id: string }) =>
  tx`UPDATE awcms_ssk_documents SET status = 'signed' WHERE id = ${letter.id}::uuid`;

/** What the job writes for a clean scan of one letter, without its duty order. */
async function signLetter(
  tx: Bun.TransactionSQL,
  letter: { id: string },
  label: string
) {
  await cleanScan(tx, letter, label);
  await markSigned(tx, letter);
}

/**
 * Starts a scan while another transaction holds the row that `hold` locks, and lets that
 * transaction go on with `then` once the scan waits for it.
 */
async function scanWhileHeld(
  store: SskFileStore,
  hold: (tx: Bun.TransactionSQL) => Promise<unknown>,
  then: (tx: Bun.TransactionSQL) => Promise<unknown>
) {
  let scan: ReturnType<typeof runScan> | undefined;

  await getAdminSql().begin(async (tx) => {
    const [holder] = (await tx`SELECT pg_backend_pid() AS pid`) as {
      pid: number;
    }[];

    await hold(tx);
    scan = runScan(store, cleanScanner());
    // Read below; a failure before that must not end the test run.
    scan.catch(() => {});

    for (let tries = 0, waiting = 0; waiting === 0; tries += 1) {
      if (tries === 100) {
        throw new Error("the scan does not wait for the other transaction");
      }

      await Bun.sleep(50);

      const [row] = (await getAdminSql()`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE ${holder!.pid}::int = ANY (pg_blocking_pids(pid))
      `) as { n: number }[];

      waiting = row!.n;
    }

    await then(tx);
  });

  return scan!;
}

/** Cannot judge a file whose content names `label`; every other file is clean. */
function scannerGivingUpOn(label: string) {
  const asked: string[] = [];
  const scanner: SskFileScanner = {
    name: "fake",
    async scan(bytes) {
      const text = new TextDecoder().decode(bytes);

      asked.push(text);

      return text.includes(label)
        ? { verdict: "unavailable", reason: "scan_limit_exceeded" }
        : { verdict: "clean" };
    }
  };

  return { scanner, asked };
}

async function fileRow(id: string) {
  const rows = (await getAdminSql()`
    SELECT scan_status, scan_reason, scanned_at, superseded_at
    FROM awcms_ssk_document_files WHERE id = ${id}::uuid
  `) as {
    scan_status: string;
    scan_reason: string | null;
    scanned_at: Date | null;
    superseded_at: Date | null;
  }[];

  return rows[0]!;
}

async function statusOf(documentId: string) {
  const rows = (await getAdminSql()`
    SELECT status FROM awcms_ssk_documents WHERE id = ${documentId}::uuid
  `) as { status: string }[];

  return rows[0]!.status;
}

/** The files each letter of an order shows, as the letter officer reads them. */
async function filesShown(orderId: string) {
  return withTenantOrThrow(getRuntimeSql(), TENANT, async (tx) => {
    const ctx = await enter(
      tx,
      world.users.operatorDinas,
      "ssk.documents.read"
    );
    const letters = (await listDocumentsOfOrder(tx, ctx, orderId))!;
    const one = await getDocumentView(tx, ctx, letters[0]!.id);

    // The list and the single letter give the same answer.
    expect(one).toEqual(letters[0]!);

    return letters.map(({ signedFile, replacement }) => ({
      signedFile: brief(signedFile),
      replacement: brief(replacement)
    }));
  });
}

const brief = (file: SignedFileView | null) =>
  file && [file.id, file.scanStatus, file.rejectionReason];

/** The status of an order and its signature and revocation on the timeline, as `userId` reads them. */
async function orderAsRead(
  orderId: string,
  userId = world.users.creatorBidang
) {
  return withTenantOrThrow(getRuntimeSql(), TENANT, async (tx) => {
    const ctx = await enter(tx, userId, "ssk.duty_orders.read");
    const order = await getDutyOrder(tx, ctx, orderId);
    const { events } = await getDutyOrderTimeline(tx, ctx, orderId);

    return {
      status: order!.status,
      events: events.filter(({ kind }) => ["signed", "revoked"].includes(kind))
    };
  });
}

suite("ssk file scan (S1/21)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();

    if (!workerRoleActivated) {
      throw new Error(
        "awcms_worker is not activated; the scan cannot be tested"
      );
    }

    world = await seedApprovalWorld();
    await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      effectiveFrom: "2026-01-01"
    });
    await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      documentType: "spd",
      effectiveFrom: "2026-01-01",
      blocks: STANDARD_BLOCKS.spd.map((kind) => ({ kind })),
      signerTitle: "Pejabat Pembuat Komitmen"
    });
    // Who signs the travel orders of the dinas (OD-04).
    await seedOfficeHolder(
      world.units.d0,
      world.users.plhBidang,
      world.users.auditor,
      "commitment_officer"
    );
  });

  afterEach(async () => {
    resetDatabaseCircuitBreakerForTests();
    // The documents stay; their files go, so one test never scans another's.
    await getAdminSql()`DELETE FROM awcms_ssk_document_files`;
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("the scan of a file (REQ-027)", () => {
    test("TST-027-1: a 2 MB PDF scanned clean signs the document, which shows the fingerprint, and the file is then served", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const bytes = pdf("tst-027-1", 2 * 1024 * 1024);
      const uploaded = await upload(memory.store, document.id, bytes);

      expect(uploaded.outcome).toBe("ok");

      const fileId = fileIdOf(uploaded);

      // Before the scan: pending, the document is still `issued`.
      expect(await statusOf(document.id)).toBe("issued");

      const scanner = cleanScanner();
      const counts = await runScan(memory.store, scanner);

      expect(counts).toMatchObject({
        examined: 1,
        clean: 1,
        signed: 1,
        rejected: 0,
        held: 0,
        stoppedEarly: false
      });
      expect(scanner.calls).toBe(1);
      expect(await statusOf(document.id)).toBe("signed");
      expect(await fileRow(fileId)).toMatchObject({
        scan_status: "clean",
        scan_reason: null,
        superseded_at: null
      });
      expect((await fileRow(fileId)).scanned_at).toBeInstanceOf(Date);

      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );
        const view = await getDocumentView(tx, ctx, document.id);

        expect(view!.status).toBe("signed");
        expect(view!.signedFile).toMatchObject({
          id: fileId,
          scanStatus: "clean",
          fileSha256: await sha256Hex(bytes)
        });

        const served = await readSignedFile(
          tx,
          ctx,
          memory.store,
          document.id,
          fileId
        );

        expect(served.outcome).toBe("ok");
        expect((served as { bytes: Uint8Array }).bytes).toEqual(bytes);
      });

      // A second run finds nothing to do: idempotent.
      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 0,
        signed: 0
      });
    });

    test("TST-027-2: a text file named .pdf is refused by the type check, and a text file that got past it is rejected by the scan", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const text = encoder.encode("just text, not a PDF");

      // The route judges the type from the content before it stores anything (the HTTP
      // answer, 415, is proved in ssk-signed-file-api); nothing reaches the store.
      expect(judgeSignedFile(text)).toEqual({ ok: false, reason: "not_pdf" });
      expect(memory.objects.size).toBe(0);
      expect(await runScan(memory.store, cleanScanner())).toMatchObject({
        examined: 0
      });

      // Defence in depth: bytes that bypassed the route are judged again by the scan.
      const fileId = fileIdOf(await upload(memory.store, document.id, text));
      const scanner = cleanScanner();

      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 1,
        rejected: 1
      });
      expect(scanner.calls).toBe(0);
      expect(await fileRow(fileId)).toMatchObject({
        scan_status: "rejected",
        scan_reason: "type_not_pdf"
      });
      expect(await statusOf(document.id)).toBe("issued");
    });

    test("a PDF with a script is rejected by the pre-check, the scanner is never asked, and the document stays issued", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const bad = encoder.encode(
        "%PDF-1.7\n1 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n%%EOF\n"
      );
      const fileId = fileIdOf(await upload(memory.store, document.id, bad));
      const scanner = cleanScanner();
      const counts = await runScan(memory.store, scanner);

      expect(counts).toMatchObject({ examined: 1, rejected: 1, clean: 0 });
      expect(scanner.calls).toBe(0);
      expect(await fileRow(fileId)).toMatchObject({
        scan_status: "rejected",
        scan_reason: "script"
      });
      expect(await statusOf(document.id)).toBe("issued");

      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );

        expect(
          (await readSignedFile(tx, ctx, memory.store, document.id, fileId))
            .outcome
        ).toBe("rejected");
      });
    });

    test("TST-027-3: a clean scan of the ST signs the duty order, and its timeline says when", async () => {
      const { orderId, document } = await issuedOrder();
      const unscanned = await issuedOrder();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("st"))
      );

      // The orders of the list under "signed"; other tests of this file sign theirs too.
      const listedAsSigned = () =>
        getAdminSql().begin(async (tx) => {
          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.read"
          );
          const { items } = await listDutyOrders(tx, ctx, {
            status: "signed",
            mine: false,
            limit: 50
          });

          expect(items.filter((item) => item.status !== "signed")).toEqual([]);
          return items.map((item) => item.id);
        });

      expect(await orderAsRead(orderId)).toEqual({
        status: "issued",
        events: []
      });
      expect(await listedAsSigned()).not.toContain(orderId);

      await runScan(memory.store, cleanScanner());

      const signed = {
        status: "signed" as const,
        events: [
          {
            at: (await fileRow(fileId)).scanned_at!.toISOString(),
            kind: "signed" as const,
            round: null,
            actorLabel: "Operator surat",
            summary: "Pindaian bertanda tangan diterima",
            reason: null
          }
        ]
      };

      for (const reader of [
        world.users.creatorBidang,
        world.users.kadis,
        world.users.operatorDinas,
        world.users.auditor
      ]) {
        expect(await orderAsRead(orderId, reader)).toEqual(signed);
      }

      expect(await listedAsSigned()).toContain(orderId);
      expect(await orderAsRead(unscanned.orderId)).toEqual({
        status: "issued",
        events: []
      });

      // A better scan takes the place of the file; the order was signed with the first.
      await upload(memory.store, document.id, pdf("st, straight"));
      await runScan(memory.store, cleanScanner());
      expect((await fileRow(fileId)).superseded_at).toBeInstanceOf(Date);
      expect(await orderAsRead(orderId)).toEqual(signed);

      // It ends like an issued one: revoked by the final approver.
      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(tx, world.users.kadis, "ssk.documents.revoke");

        expect(
          await revokeDocument(tx, ctx, document.id, "Tanggal salah tercetak.")
        ).toMatchObject({ outcome: "ok" });
      });
      expect(await orderAsRead(orderId)).toMatchObject({
        status: "revoked",
        events: [{ kind: "signed" }, { kind: "revoked" }]
      });
    });

    test("TST-027-3: the scan of a travel order signs that letter and leaves the duty order issued", async () => {
      const { orderId, document, travelOrder } = await issuedOrder(
        true,
        world.employments.headBidang2
      );
      const memory = memoryStore();

      await upload(memory.store, travelOrder!.id, pdf("spd"));
      await runScan(memory.store, cleanScanner());

      expect(await statusOf(travelOrder!.id)).toBe("signed");
      expect(await statusOf(document.id)).toBe("issued");
      expect(await orderAsRead(orderId)).toEqual({
        status: "issued",
        events: []
      });
    });

    test("an ST that is revoked while its scan is being judged stays revoked, and nothing is signed", async () => {
      const { orderId, document } = await issuedOrder();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("revoked-meanwhile"))
      );
      const counts = await scanWhileHeld(
        memory.store,
        (tx) =>
          tx`SELECT id FROM awcms_ssk_duty_orders WHERE id = ${orderId}::uuid FOR UPDATE`,
        async (tx) => {
          const ctx = await enter(
            tx,
            world.users.kadis,
            "ssk.documents.revoke"
          );

          expect(
            await revokeDocument(
              tx,
              ctx,
              document.id,
              "Tanggal salah tercetak."
            )
          ).toMatchObject({ outcome: "ok" });
        }
      );

      expect(counts).toMatchObject({ examined: 1, skipped: 1, signed: 0 });
      expect((await fileRow(fileId)).scan_status).toBe("pending");
      expect(await orderAsRead(orderId)).toMatchObject({
        status: "revoked",
        events: [{ kind: "revoked" }]
      });
    });

    test("a revocation that began before the scan ended stands after the signature on the timeline", async () => {
      const { orderId, document } = await issuedOrder();
      const memory = memoryStore();

      await upload(memory.store, document.id, pdf("overlapping"));
      await getAdminSql().begin(async (tx) => {
        // The time of this transaction is taken here.
        const ctx = await enter(tx, world.users.kadis, "ssk.documents.revoke");

        await runScan(memory.store, cleanScanner());
        expect(
          await revokeDocument(tx, ctx, document.id, "Tanggal salah tercetak.")
        ).toMatchObject({ outcome: "ok" });
      });

      const { status, events } = await orderAsRead(orderId);

      expect(status).toBe("revoked");
      expect(events.map(({ kind }) => kind)).toEqual(["signed", "revoked"]);
    });

    test("a better scan uploaded while the first one is being judged takes its place", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const first = fileIdOf(
        await upload(memory.store, document.id, pdf("crooked"))
      );
      let second = "";
      const counts = await scanWhileHeld(
        memory.store,
        (tx) =>
          tx`SELECT id FROM awcms_ssk_documents WHERE id = ${document.id}::uuid FOR UPDATE`,
        async (tx) => {
          const ctx = await enter(
            tx,
            world.users.operatorDinas,
            "ssk.documents.update"
          );

          second = fileIdOf(
            await uploadSignedFile(tx, ctx, memory.store, document.id, {
              bytes: pdf("straight"),
              fileSha256: await sha256Hex(pdf("straight"))
            })
          );
        }
      );

      expect(counts).toMatchObject({ examined: 1, skipped: 1, signed: 0 });
      expect(await fileRow(first)).toMatchObject({
        scan_status: "pending",
        superseded_at: expect.any(Date)
      });
      expect(await runScan(memory.store, cleanScanner())).toMatchObject({
        clean: 1,
        signed: 1
      });
      expect((await fileRow(second)).scan_status).toBe("clean");
    });

    test("an infected answer rejects the file with a code", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("infected"))
      );

      await runScan(
        memory.store,
        scannerSaying({ verdict: "infected", reason: "sig_found" })
      );

      expect(await fileRow(fileId)).toMatchObject({
        scan_status: "rejected",
        scan_reason: "sig_found"
      });
      expect(await statusOf(document.id)).toBe("issued");
    });

    test("TST-027-4: the letter says why its file was rejected, and never the scanner's name for it", async () => {
      const { orderId, document } = await issuedOrder();
      const memory = memoryStore();
      const infected = scannerSaying({
        verdict: "infected",
        reason: "win_test_eicar_hdb_1"
      });

      for (const [body, scanner, reason] of [
        ["<< /Encrypt 9 0 R >>", cleanScanner(), "encrypted"],
        ["<< /S /JavaScript >>", cleanScanner(), "active_content"],
        ["not the end", cleanScanner(), "damaged"],
        ["found", infected, "infected"]
      ] as const) {
        const bytes =
          reason === "damaged" ? encoder.encode(body) : pdf(`\n${body}`);
        const fileId = fileIdOf(await upload(memory.store, document.id, bytes));

        expect(await filesShown(orderId)).toEqual([
          { signedFile: [fileId, "pending", null], replacement: null }
        ]);

        await runScan(memory.store, scanner);

        expect(await filesShown(orderId)).toEqual([
          { signedFile: [fileId, "rejected", reason], replacement: null }
        ]);
      }
    });

    test("TST-027-5: a replacement that waits or was rejected stands next to the file in force, on its own letter only", async () => {
      // Somebody of their own: two orders with costs on the same days are a conflict.
      const { employmentId } = await seedPerson({
        name: "Pelaksana Contoh 21",
        officeCode: "bidang",
        roles: [],
        employeeNo: "990000000000000121"
      });
      const { orderId, document, travelOrder } = await issuedOrder(
        true,
        employmentId
      );
      const memory = memoryStore();
      const add = async (letter: { id: string }, label: string) =>
        fileIdOf(await upload(memory.store, letter.id, pdf(label)));
      const [first, travel] = [
        await add(document, "in-force"),
        await add(travelOrder!, "travel")
      ];

      await runScan(memory.store, cleanScanner());

      const inForce = [first, "clean", null];
      const untouched = {
        signedFile: [travel, "clean", null],
        replacement: null
      };

      expect(await filesShown(orderId)).toEqual([
        { signedFile: inForce, replacement: null },
        untouched
      ]);

      const crooked = await add(document, "crooked");

      expect(await filesShown(orderId)).toEqual([
        { signedFile: inForce, replacement: [crooked, "pending", null] },
        untouched
      ]);

      await runScan(
        memory.store,
        scannerSaying({ verdict: "infected", reason: "sig_found" })
      );

      expect(await filesShown(orderId)).toEqual([
        {
          signedFile: inForce,
          replacement: [crooked, "rejected", "infected"]
        },
        untouched
      ]);

      // The file in force is still the one that is served.
      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.read"
        );

        expect(
          (await readSignedFile(tx, ctx, memory.store, document.id, first))
            .outcome
        ).toBe("ok");
      });

      const better = await add(document, "better");

      await runScan(memory.store, cleanScanner());

      expect(await filesShown(orderId)).toEqual([
        { signedFile: [better, "clean", null], replacement: null },
        untouched
      ]);
    });

    test("fails closed: with no scanner configured, an unavailable or a failing scanner, the file stays pending, unserved, and the document stays issued", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("quarantine"))
      );
      const throwing: SskFileScanner = {
        name: "throws",
        async scan() {
          throw new Error("socket closed");
        }
      };

      for (const scanner of [
        unconfiguredFileScanner,
        scannerSaying({ verdict: "unavailable", reason: "timeout" }),
        throwing
      ]) {
        const counts = await runScan(memory.store, scanner);

        expect(counts).toMatchObject({
          examined: 1,
          held: 1,
          clean: 0,
          rejected: 0,
          signed: 0
        });
        expect(await fileRow(fileId)).toMatchObject({
          scan_status: "pending",
          scan_reason: null,
          scanned_at: null
        });
        expect(await statusOf(document.id)).toBe("issued");
      }

      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );

        expect(
          (await readSignedFile(tx, ctx, memory.store, document.id, fileId))
            .outcome
        ).toBe("not_ready");
      });

      // When a scanner finally answers, the held file is the one that is judged.
      expect(await runScan(memory.store, cleanScanner())).toMatchObject({
        clean: 1,
        signed: 1
      });
      expect(await statusOf(document.id)).toBe("signed");
    });

    test("a changed object is rejected; a missing one is held, and judged once it is back", async () => {
      const first = await issuedDocument();
      const second = await issuedDocument();
      const memory = memoryStore();
      const missingId = fileIdOf(
        await upload(memory.store, first.id, pdf("missing"))
      );
      const changedId = fileIdOf(
        await upload(memory.store, second.id, pdf("changed"))
      );
      const keys = (await getAdminSql()`
        SELECT id, storage_key FROM awcms_ssk_document_files
      `) as { id: string; storage_key: string }[];
      const keyOf = (id: string) => keys.find((k) => k.id === id)!.storage_key;

      const missing = memory.objects.get(keyOf(missingId))!;

      memory.objects.delete(keyOf(missingId));
      memory.objects.set(keyOf(changedId), pdf("tampered"));

      const scanner = cleanScanner();

      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 2,
        rejected: 1,
        held: 1,
        heldReasons: { object_missing: 1 },
        clean: 0
      });
      expect(scanner.calls).toBe(0);
      expect(await fileRow(missingId)).toMatchObject({
        scan_status: "pending",
        scan_reason: null
      });
      expect((await fileRow(changedId)).scan_reason).toBe(
        "fingerprint_mismatch"
      );

      memory.objects.set(keyOf(missingId), missing);

      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 1,
        clean: 1,
        signed: 1
      });
    });

    test("one object that cannot be read holds up nobody; a store out of reach ends the run and changes nothing", async () => {
      const memory = memoryStore();
      const sound = await issuedDocument();
      const broken = await issuedDocument();
      const soundFile = fileIdOf(
        await upload(memory.store, sound.id, pdf("older"))
      );
      const brokenFile = fileIdOf(
        await upload(memory.store, broken.id, pdf("newer"))
      );
      const [{ storage_key: brokenKey }] = (await getAdminSql()`
        SELECT storage_key FROM awcms_ssk_document_files
        WHERE id = ${brokenFile}::uuid
      `) as [{ storage_key: string }];
      const store: SskFileStore = {
        ...memory.store,
        async get(key, maxBytes) {
          if (key === brokenKey) {
            throw new SskFileStoreError("unavailable", "Cannot be read.");
          }

          return memory.store.get(key, maxBytes);
        }
      };

      expect(await runScan(store, cleanScanner())).toMatchObject({
        examined: 2,
        held: 1,
        heldReasons: { store_unavailable: 1 },
        clean: 1,
        stoppedEarly: false
      });
      expect((await fileRow(soundFile)).scan_status).toBe("clean");

      await pendingFiles(memory.store, broken, 5, "store-down");
      memory.break();

      expect(await runScan(memory.store, cleanScanner())).toMatchObject({
        examined: 3,
        held: 3,
        heldReasons: { store_unavailable: 3 },
        clean: 0,
        rejected: 0,
        stoppedEarly: true
      });
      expect((await fileRow(brokenFile)).scan_status).toBe("pending");
    });

    test("a file of a revoked document is left alone", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("before-revoke"))
      );
      const revoked = await getAdminSql().begin(async (tx) => {
        const ctx = await enter(tx, world.users.kadis, "ssk.documents.revoke");

        return revokeDocument(tx, ctx, document.id, "Tanggal salah tercetak.");
      });

      expect(revoked.outcome).toBe("ok");
      expect(await statusOf(document.id)).toBe("revoked");

      const scanner = cleanScanner();

      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 0
      });
      expect(scanner.calls).toBe(0);
      expect((await fileRow(fileId)).scan_status).toBe("pending");
    });

    test("a replacement that turns clean supersedes the older clean file; the document stays signed and shows the newest", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const firstId = fileIdOf(
        await upload(memory.store, document.id, pdf("first"))
      );

      await runScan(memory.store, cleanScanner());
      expect(await statusOf(document.id)).toBe("signed");

      // The replacement is uploaded: the clean file stays live until the new one is clean.
      const secondId = fileIdOf(
        await upload(memory.store, document.id, pdf("second"))
      );

      expect((await fileRow(firstId)).superseded_at).toBeNull();

      // A replacement the scanner cannot judge changes nothing.
      await runScan(memory.store, unconfiguredFileScanner);
      expect((await fileRow(firstId)).superseded_at).toBeNull();
      expect((await fileRow(secondId)).scan_status).toBe("pending");

      const counts = await runScan(memory.store, cleanScanner());

      expect(counts).toMatchObject({ clean: 1, signed: 0 });
      expect((await fileRow(firstId)).superseded_at).toBeInstanceOf(Date);
      expect((await fileRow(secondId)).superseded_at).toBeNull();
      expect(await statusOf(document.id)).toBe("signed");

      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );
        const view = await getDocumentView(tx, ctx, document.id);

        expect(view!.signedFile!.id).toBe(secondId);
      });
    });

    test("the pages follow each other in one run, and a run for another tenant touches nothing here", async () => {
      const memory = memoryStore();
      const a = await issuedDocument();
      const b = await issuedDocument();

      await upload(memory.store, a.id, pdf("batch-a"));
      await upload(memory.store, b.id, pdf("batch-b"));

      const other = await scanPendingFilesForTenant(
        getWorkerRoleSql(),
        "a1920000-0000-4000-8000-0000000000ff",
        { store: memory.store, scanner: cleanScanner() }
      );

      expect(other).toMatchObject({ examined: 0, clean: 0 });

      expect(
        await runScan(memory.store, cleanScanner(), { pageSize: 1 })
      ).toMatchObject({ examined: 2, clean: 2 });
      expect(
        await runScan(memory.store, cleanScanner(), { pageSize: 1 })
      ).toMatchObject({ examined: 0 });
    });

    test("fifty files the scanner cannot judge do not hold up the one it can, even when that one is the oldest", async () => {
      const memory = memoryStore();
      const sound = await issuedDocument();
      const stuck = await issuedDocument();
      const soundFile = fileIdOf(
        await upload(memory.store, sound.id, pdf("sound"))
      );

      await pendingFiles(memory.store, stuck, 50, "stuck");

      const { scanner, asked } = scannerGivingUpOn("stuck");

      expect(await runScan(memory.store, scanner)).toMatchObject({
        examined: 51,
        held: 50,
        heldReasons: { scan_limit_exceeded: 50 },
        clean: 1,
        signed: 1
      });
      expect(await fileRow(soundFile)).toMatchObject({ scan_status: "clean" });
      expect(await statusOf(sound.id)).toBe("signed");
      expect(await statusOf(stuck.id)).toBe("issued");
      // Every file was asked about once, although fifty share one `created_at`, and the
      // newest came first.
      expect(new Set(asked).size).toBe(51);
      expect(asked).toHaveLength(51);
      expect(asked.at(-1)).toContain("sound");
    });

    test("a scanner that is down ends the run after the page it was noticed on", async () => {
      const memory = memoryStore();

      await pendingFiles(memory.store, await issuedDocument(), 5, "waiting");

      expect(
        await runScan(memory.store, unconfiguredFileScanner, { pageSize: 2 })
      ).toMatchObject({
        examined: 2,
        held: 2,
        heldReasons: { no_scanner_configured: 2 },
        stoppedEarly: true
      });
    });

    test("the file on which the scanner went down is named in the log, the ones after it are not", async () => {
      const memory = memoryStore();

      await pendingFiles(memory.store, await issuedDocument(), 3, "waiting");

      const newest = (await getAdminSql()`
        SELECT id FROM awcms_ssk_document_files
        ORDER BY created_at DESC, id DESC LIMIT 1
      `) as { id: string }[];
      const lines: string[] = [];
      const output = spyOn(console, "log").mockImplementation((line) => {
        lines.push(String(line));
      });

      try {
        await runScan(memory.store, unconfiguredFileScanner);
      } finally {
        output.mockRestore();
      }

      const named = lines
        .map((line) => JSON.parse(line) as { fileId?: string })
        .flatMap(({ fileId }) => fileId ?? []);

      expect(named).toEqual([newest[0]!.id]);
    });

    test("a run that is told to stop judges no further file and keeps what it wrote", async () => {
      const memory = memoryStore();
      const documents = [await issuedDocument(), await issuedDocument()];

      for (const document of documents) {
        await upload(memory.store, document.id, pdf(`stop-${document.id}`));
      }

      const stop = new AbortController();
      const scanner: SskFileScanner = {
        name: "fake",
        async scan() {
          stop.abort();

          return { verdict: "clean" };
        }
      };

      expect(
        await runScan(memory.store, scanner, { signal: stop.signal })
      ).toMatchObject({ examined: 1, clean: 1, signed: 1 });
      expect(
        (await Promise.all(documents.map(({ id }) => statusOf(id)))).sort()
      ).toEqual(["issued", "signed"]);
    });

    test("the largest accepted file is scanned within the ceiling", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const filler = MAX_SIGNED_FILE_BYTES - pdf("ceiling").length;
      const bytes = pdf("ceiling", filler);

      expect(bytes.length).toBe(MAX_SIGNED_FILE_BYTES);

      await upload(memory.store, document.id, bytes);
      expect(await runScan(memory.store, cleanScanner())).toMatchObject({
        clean: 1,
        signed: 1
      });
    });
  });

  describe("the scanner's seat, decided by the database (sql/9025, sql/9027, sql/9034)", () => {
    // Reads are by column too since sql/9027; ssk-export-role.integration.test.ts proves the exact list.
    test("the worker holds exactly the scanner's privileges, none of them table-wide", async () => {
      const rows = (await getAdminSql()`
        SELECT
          has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'SELECT') AS f_select,
          has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'INSERT') AS f_insert,
          has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'DELETE') AS f_delete,
          has_table_privilege('awcms_worker', 'awcms_ssk_document_files', 'UPDATE') AS f_update_table,
          has_table_privilege('awcms_worker', 'awcms_ssk_documents', 'SELECT') AS d_select,
          has_table_privilege('awcms_worker', 'awcms_ssk_documents', 'INSERT') AS d_insert,
          has_table_privilege('awcms_worker', 'awcms_ssk_documents', 'DELETE') AS d_delete,
          has_table_privilege('awcms_worker', 'awcms_ssk_documents', 'UPDATE') AS d_update_table,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'scan_status', 'UPDATE') AS c_scan,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'scanned_at', 'UPDATE') AS c_at,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'scan_reason', 'UPDATE') AS c_reason,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'superseded_at', 'UPDATE') AS c_super,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'storage_key', 'UPDATE') AS c_key,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'file_sha256', 'UPDATE') AS c_sha,
          has_column_privilege('awcms_worker', 'awcms_ssk_document_files', 'storage_key', 'SELECT') AS c_key_read,
          has_column_privilege('awcms_worker', 'awcms_ssk_documents', 'content_snapshot', 'SELECT') AS dc_letter_read,
          has_column_privilege('awcms_worker', 'awcms_ssk_documents', 'status', 'UPDATE') AS dc_status,
          has_column_privilege('awcms_worker', 'awcms_ssk_documents', 'content_sha256', 'UPDATE') AS dc_content,
          has_column_privilege('awcms_worker', 'awcms_ssk_documents', 'revoke_reason', 'UPDATE') AS dc_reason,
          has_table_privilege('awcms_worker', 'awcms_ssk_duty_orders', 'SELECT, INSERT, DELETE, UPDATE') AS o_table,
          has_column_privilege('awcms_worker', 'awcms_ssk_duty_orders', 'status', 'UPDATE') AS o_status,
          has_column_privilege('awcms_worker', 'awcms_ssk_duty_orders', 'row_version', 'UPDATE') AS o_version,
          has_column_privilege('awcms_worker', 'awcms_ssk_duty_orders', 'cancel_reason', 'UPDATE') AS o_reason,
          has_column_privilege('awcms_worker', 'awcms_ssk_duty_orders', 'title', 'SELECT') AS o_title_read
      `) as Record<string, boolean>[];

      expect(rows[0]).toEqual({
        f_select: false,
        f_insert: false,
        f_delete: false,
        f_update_table: false,
        d_select: false,
        d_insert: false,
        d_delete: false,
        d_update_table: false,
        c_scan: true,
        c_at: true,
        c_reason: true,
        c_super: true,
        c_key: false,
        c_sha: false,
        c_key_read: true,
        dc_letter_read: false,
        dc_status: true,
        dc_content: false,
        dc_reason: false,
        o_table: false,
        o_status: true,
        o_version: false,
        o_reason: false,
        o_title_read: false
      });
    });

    test("as the worker role, an insert, a delete and a change of a frozen column are refused", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();
      const fileId = fileIdOf(
        await upload(memory.store, document.id, pdf("worker-attack"))
      );
      const worker = getWorkerRoleSql();

      for (const attempt of [
        () =>
          worker.begin(async (tx) => {
            await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await tx`DELETE FROM awcms_ssk_document_files WHERE id = ${fileId}::uuid`;
          }),
        () =>
          worker.begin(async (tx) => {
            await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await tx`UPDATE awcms_ssk_document_files SET storage_key = 'x' WHERE id = ${fileId}::uuid`;
          }),
        () =>
          worker.begin(async (tx) => {
            await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await tx`UPDATE awcms_ssk_documents SET content_sha256 = ${"0".repeat(64)} WHERE id = ${document.id}::uuid`;
          }),
        () =>
          worker.begin(async (tx) => {
            await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await tx`DELETE FROM awcms_ssk_documents WHERE id = ${document.id}::uuid`;
          })
      ]) {
        await expect(attempt()).rejects.toThrow(/permission denied/);
        resetDatabaseCircuitBreakerForTests();
      }
    });

    test("the worker sees the files of its tenant and nothing of another", async () => {
      const document = await issuedDocument();
      const memory = memoryStore();

      await upload(memory.store, document.id, pdf("rls"));

      const count = async (tenant: string) =>
        getWorkerRoleSql().begin(async (tx) => {
          await tx`SELECT set_config('app.current_tenant_id', ${tenant}, true)`;

          return (
            (await tx`SELECT count(*)::int AS n FROM awcms_ssk_document_files`) as {
              n: number;
            }[]
          )[0]!.n;
        });

      expect(await count(TENANT)).toBe(1);
      expect(await count(OTHER_TENANT)).toBe(0);
    });

    test("a document is signed only by the scanner's seat and only with a clean file bound to its content", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const ctx = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.update"
        );
        const up = await uploadSignedFile(tx, ctx, memory.store, document.id, {
          bytes: pdf("guard"),
          fileSha256: await sha256Hex(pdf("guard"))
        });
        const fileId = (up as { file: { id: string } }).file.id;

        // A request cannot sign, with or without a clean file.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_documents SET status = 'signed' WHERE id = ${document.id}::uuid`,
          /SIGN_RESERVED/
        );

        // The scanner's seat (no actor) cannot sign while the file is still pending.
        await clearSskActorContext(tx);
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_documents SET status = 'signed' WHERE id = ${document.id}::uuid`,
          /NO_CLEAN_FILE/
        );

        // Nor with a clean file that is not bound to the issued content.
        await tx`SET CONSTRAINTS ALL DEFERRED`;
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET document_content_sha256 = ${"9".repeat(64)} WHERE id = ${fileId}::uuid`,
          /FILE_FROZEN/
        );

        // Clean and bound: now it may, and only that edge, touching nothing else.
        await tx`UPDATE awcms_ssk_document_files SET scan_status = 'clean', scanned_at = now() WHERE id = ${fileId}::uuid`;
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_documents SET status = 'signed', revoke_reason = 'x' WHERE id = ${document.id}::uuid`,
          /STATE_CONFLICT|CHECK|check/
        );
        await tx`UPDATE awcms_ssk_documents SET status = 'signed' WHERE id = ${document.id}::uuid`;

        const rows = (await tx`
          SELECT status FROM awcms_ssk_documents WHERE id = ${document.id}::uuid
        `) as { status: string }[];

        expect(rows[0]!.status).toBe("signed");

        // Signed is not a way back: only a revocation leaves it.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_documents SET status = 'issued' WHERE id = ${document.id}::uuid`,
          /STATE_CONFLICT/
        );
      });
    });

    test("a duty order is signed only by the scanner's seat, once its ST is and together with it", async () => {
      await adminRolledBack(async (tx) => {
        const { orderId, document, travelOrder } = await approvedAndIssued(
          tx,
          true
        );
        const sign = (sp: Bun.SQL) =>
          sp`UPDATE awcms_ssk_duty_orders SET status = 'signed', row_version = row_version + 1 WHERE id = ${orderId}::uuid`;
        /** What the end of the transaction checks, now. */
        const commit = async (sp: Bun.SQL) => {
          await sp`SET CONSTRAINTS ALL IMMEDIATE`;
          await sp`SET CONSTRAINTS ALL DEFERRED`;
        };

        // A signed travel order is not a signed ST.
        await signLetter(tx, travelOrder!, "guard-spd");
        await refusedInSavepoint(tx, sign, /ST_NOT_SIGNED/);
        await commit(tx);

        // A signed ST does not leave its order behind, not even when the worker's
        // transaction ends where it does not see the order.
        await cleanScan(tx, document, "guard-st");
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`SET LOCAL ROLE awcms_worker`;
            await sp`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await markSigned(sp, document);
            await sp`SELECT set_config('app.current_tenant_id', ${OTHER_TENANT}, true)`;
            await commit(sp);
          },
          /ORDER_NOT_SIGNED/
        );
        await markSigned(tx, document);
        await refusedInSavepoint(tx, commit, /ORDER_NOT_SIGNED/);

        // A request does not sign, not even once the ST is signed: neither the operator
        // who uploaded the scan nor the creator, whose role may write this very order.
        await enter(tx, world.users.operatorDinas, "ssk.documents.update");
        await refusedInSavepoint(tx, sign, /SIGN_RESERVED/);
        await enter(tx, world.users.creatorBidang, "ssk.duty_orders.update");
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
            await sp`SET LOCAL ROLE awcms_app`;
            await sign(sp);
          },
          /SIGN_RESERVED/
        );

        await clearSskActorContext(tx);
        await sign(tx);
        await commit(tx);

        const rows = (await tx`
          SELECT status FROM awcms_ssk_duty_orders WHERE id = ${orderId}::uuid
        `) as { status: string }[];

        expect(rows[0]!.status).toBe("signed");
      });
    });

    test("an ST signed and revoked in one transaction takes its duty order with it both times", async () => {
      await adminRolledBack(async (tx) => {
        const { orderId, document } = await approvedAndIssued(tx);

        await signLetter(tx, document, "signed-then-revoked");
        await tx`UPDATE awcms_ssk_duty_orders SET status = 'signed' WHERE id = ${orderId}::uuid`;

        const ctx = await enter(tx, world.users.kadis, "ssk.documents.revoke");

        expect(
          await revokeDocument(tx, ctx, document.id, "Tanggal salah tercetak.")
        ).toMatchObject({ outcome: "ok" });
        await tx`SET CONSTRAINTS ALL IMMEDIATE`;

        const rows = (await tx`
          SELECT status FROM awcms_ssk_duty_orders WHERE id = ${orderId}::uuid
        `) as { status: string }[];

        expect(rows[0]!.status).toBe("revoked");
      });
    });

    test("the worker takes a duty order from issued to signed and nowhere else, and writes nothing else of it", async () => {
      const { orderId } = await issuedOrder();
      const signed = await issuedOrder();
      const memory = memoryStore();
      let draftId = "";

      await upload(memory.store, signed.document.id, pdf("signed-order"));
      await runScan(memory.store, cleanScanner());

      await getAdminSql().begin(async (tx) => {
        draftId = (
          await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          )
        ).id;
      });

      const asWorker = <T>(fn: (tx: Bun.TransactionSQL) => Promise<T>) =>
        getWorkerRoleSql().begin(async (tx) => {
          await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;

          return fn(tx);
        });

      for (const [attempt, refusal] of [
        [
          (tx: Bun.TransactionSQL) =>
            tx`UPDATE awcms_ssk_duty_orders SET status = 'signed' WHERE id = ${orderId}::uuid`,
          /ST_NOT_SIGNED/
        ],
        [
          (tx: Bun.TransactionSQL) =>
            tx`UPDATE awcms_ssk_duty_orders SET status = 'revoked' WHERE id = ${orderId}::uuid`,
          /row-level security/
        ],
        [
          (tx: Bun.TransactionSQL) =>
            tx`UPDATE awcms_ssk_duty_orders SET title = 'x' WHERE id = ${orderId}::uuid`,
          /permission denied/
        ],
        [
          (tx: Bun.TransactionSQL) =>
            tx`SELECT title FROM awcms_ssk_duty_orders WHERE id = ${orderId}::uuid`,
          /permission denied/
        ]
      ] as const) {
        await expect(asWorker(attempt)).rejects.toThrow(refusal);
        resetDatabaseCircuitBreakerForTests();
      }

      // A draft and a signed order are out of its reach altogether, to lock as to write.
      for (const [id, next] of [
        [draftId, "cancelled"],
        [signed.orderId, "revoked"]
      ] as const) {
        const reached = await asWorker(async (tx) => [
          ...((await tx`UPDATE awcms_ssk_duty_orders SET status = ${next} WHERE id = ${id}::uuid RETURNING id`) as unknown[]),
          ...((await tx`SELECT id FROM awcms_ssk_duty_orders WHERE id = ${id}::uuid FOR UPDATE`) as unknown[])
        ]);

        expect(reached).toEqual([]);
      }
    });

    test("the migration signs the orders whose ST was signed before it, and no other", async () => {
      const repair = /^UPDATE awcms_ssk_duty_orders[^;]+;/m.exec(
        readFileSync(
          path.join(
            import.meta.dir,
            "../../sql/9034_awcms_ssk_signed_duty_order.sql"
          ),
          "utf8"
        )
      )![0];

      await adminRolledBack(async (tx) => {
        const signed = await approvedAndIssued(tx);
        const waiting = await approvedAndIssued(tx, true);

        await signLetter(tx, signed.document, "before-the-migration");
        await signLetter(tx, waiting.travelOrder!, "spd-before-the-migration");
        await tx.unsafe(repair);

        const rows = (await tx`
          SELECT id, status FROM awcms_ssk_duty_orders
          WHERE id IN (${signed.orderId}::uuid, ${waiting.orderId}::uuid)
        `) as { id: string; status: string }[];

        expect(new Map(rows.map(({ id, status }) => [id, status]))).toEqual(
          new Map([
            [signed.orderId, "signed"],
            [waiting.orderId, "issued"]
          ])
        );
      });
    });

    test("the evidence of a scan is written once, with its result, and a clean file is superseded only when another is live", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const ctx = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.update"
        );
        const up = await uploadSignedFile(tx, ctx, memory.store, document.id, {
          bytes: pdf("evidence"),
          fileSha256: await sha256Hex(pdf("evidence"))
        });
        const id = (up as { file: { id: string } }).file.id;

        await clearSskActorContext(tx);

        // A result without its time, and a time without its result, are refused.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scan_status = 'clean' WHERE id = ${id}::uuid`,
          /scanned_check|check constraint/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scanned_at = now() WHERE id = ${id}::uuid`,
          /FILE_FROZEN/
        );
        // A reason that is not a short code is refused.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scan_status = 'rejected', scanned_at = now(), scan_reason = 'Has Spaces And /path' WHERE id = ${id}::uuid`,
          /reason_check|check constraint/
        );

        await tx`UPDATE awcms_ssk_document_files SET scan_status = 'clean', scanned_at = now() WHERE id = ${id}::uuid`;

        // The evidence is frozen once written.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scan_reason = 'later' WHERE id = ${id}::uuid`,
          /FILE_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET scanned_at = now() + interval '1 day' WHERE id = ${id}::uuid`,
          /FILE_FROZEN/
        );

        // The only live clean file cannot be superseded: a document keeps its file.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET superseded_at = now() WHERE id = ${id}::uuid`,
          /NO_REPLACEMENT/
        );
      });
    });

    test("a request cannot supersede a clean file even when another is clean", async () => {
      await adminRolledBack(async (tx) => {
        const { document } = await approvedAndIssued(tx);
        const memory = memoryStore();
        const ctx = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.update"
        );
        const first = await uploadSignedFile(
          tx,
          ctx,
          memory.store,
          document.id,
          {
            bytes: pdf("a"),
            fileSha256: await sha256Hex(pdf("a"))
          }
        );
        const firstId = (first as { file: { id: string } }).file.id;

        await clearSskActorContext(tx);
        await tx`UPDATE awcms_ssk_document_files SET scan_status = 'clean', scanned_at = now() WHERE id = ${firstId}::uuid`;

        const again = await enter(
          tx,
          world.users.operatorDinas,
          "ssk.documents.update"
        );
        const second = await uploadSignedFile(
          tx,
          again,
          memory.store,
          document.id,
          { bytes: pdf("b"), fileSha256: await sha256Hex(pdf("b")) }
        );
        const secondId = (second as { file: { id: string } }).file.id;

        await clearSskActorContext(tx);
        await tx`UPDATE awcms_ssk_document_files SET scan_status = 'clean', scanned_at = now() WHERE id = ${secondId}::uuid`;

        await enter(tx, world.users.operatorDinas, "ssk.documents.update");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_document_files SET superseded_at = now() WHERE id = ${firstId}::uuid`,
          /CLEAN_FILE_LIVE/
        );

        // The scanner's seat may, because the replacement is clean.
        await clearSskActorContext(tx);
        await tx`UPDATE awcms_ssk_document_files SET superseded_at = now() WHERE id = ${firstId}::uuid`;
      });
    });
  });
});
