/**
 * The exit export of Satu Sehat Kobar (issue S1/24; EXIT-001, `docs/ssk/blueprint.md`
 * section 8): "tested into an empty environment".
 *
 * The export runs as the real `awcms_worker` role of an ephemeral, fully migrated
 * database with FORCE row level security in force, an in-memory `SskFileStore` behind
 * the port and the data of a real approval, issuance and scan. What it proves:
 *
 *   - the folder verifies offline, and tampering, a stray file and a missing file do not;
 *   - the data is complete and exact: the CSV of every table, read back with nothing but
 *     the CSV reader into an EMPTY schema, equals the source row by row; the signed
 *     originals are byte for byte what was stored and match the recorded SHA-256;
 *   - REQ-034: no cost line, no cost amount and no round part leaves, and the role that
 *     runs the export cannot read them;
 *   - REQ-035: no employee number of the seed appears anywhere in the folder, while the
 *     letters in the database do carry them;
 *   - the worker reads exactly the columns `domain/exit-tables.ts` lists, writes nothing,
 *     and the scope policies still hide every row from a request without an actor;
 *   - tenant isolation: another tenant's rows never appear;
 *   - fail closed: an existing folder, an unreadable store and an inactive tenant stop
 *     the export, and a failure leaves no half-written folder behind;
 *   - every export is audited with codes and counts only.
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
  cp,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  getAdminSql,
  getAppRoleSql,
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
  seedApprovalWorld,
  seedOfficeHolder,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import {
  ExitExportError,
  exportTenant
} from "../../src/modules/ssk/application/exit-export";
import { verifyExportDirectory } from "../../src/modules/ssk/application/exit-export-verify";
import { issueDocuments } from "../../src/modules/ssk/application/document-issue";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import type { SskFileScanner } from "../../src/modules/ssk/application/file-scanner";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../src/modules/ssk/application/file-store";
import { uploadSignedFile } from "../../src/modules/ssk/application/signed-file";
import {
  parseCsvDocument,
  sha256OfBytes
} from "../../src/modules/ssk/domain/exit-export";
import {
  EXIT_NOT_EXPORTED,
  EXIT_TABLES,
  exitReadableColumns
} from "../../src/modules/ssk/domain/exit-tables";
import { sha256Hex } from "../../src/modules/ssk/domain/signed-file";

const suite = integrationEnabled ? describe : describe.skip;

const DATED_ON = "2027-02-03";
const TENANT_B = "a1920000-0000-4000-8000-00000000000b";
const encoder = new TextEncoder();

let world: ApprovalWorld;
const scratch: string[] = [];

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

const pdf = (label: string): Uint8Array =>
  encoder.encode(`%PDF-1.7\n% ${label}\ntrailer\n%%EOF\n`);

const cleanScanner: SskFileScanner = {
  name: "fake",
  async scan() {
    return { verdict: "clean" };
  }
};

async function scratchDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ssk-exit-"));

  scratch.push(dir);

  return dir;
}

async function issuedDocument(withCost: boolean) {
  let documentId = "";

  await getAdminSql().begin(async (tx) => {
    const order = await readyOrder(
      tx,
      world.users.creatorBidang,
      world.units.bidang,
      [world.employments.execBidang],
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

    // A costed order also waits for the finance verifier (step condition `has_cost`).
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

    documentId = result.documents[0]!.id;
  });

  return documentId;
}

async function upload(
  store: SskFileStore,
  documentId: string,
  bytes: Uint8Array
) {
  return getAdminSql().begin(async (tx) => {
    const ctx = await enter(
      tx,
      world.users.operatorDinas,
      "ssk.documents.update"
    );

    return uploadSignedFile(tx, ctx, store, documentId, {
      bytes,
      fileSha256: await sha256Hex(bytes)
    });
  });
}

const runScan = (store: SskFileStore) =>
  scanPendingFilesForTenant(getWorkerRoleSql(), TENANT, {
    store,
    scanner: cleanScanner
  });

async function walk(dir: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];

  for (const entry of await readdir(path.join(dir, prefix), {
    withFileTypes: true
  })) {
    const next = prefix === "" ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      found.push(...(await walk(dir, next)));
    } else {
      found.push(next);
    }
  }

  return found.sort();
}

async function allText(dir: string): Promise<string> {
  const parts: string[] = [];

  for (const name of await walk(dir)) {
    if (!name.endsWith(".pdf")) {
      parts.push(await readFile(path.join(dir, name), "utf8"));
    }
  }

  return parts.join("\n");
}

async function auditRows(action?: string) {
  return (await getAdminSql()`
    SELECT action, severity, actor_tenant_user_id, resource_type, resource_id,
           message, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${TENANT} AND module_key = 'ssk' AND action LIKE 'ssk.export.%'
      AND (${action ?? null}::text IS NULL OR action = ${action ?? null})
    ORDER BY created_at, id
  `) as {
    action: string;
    severity: string;
    actor_tenant_user_id: string | null;
    resource_type: string;
    resource_id: string;
    message: string;
    attributes: Record<string, unknown>;
  }[];
}

async function readManifest(dir: string) {
  return JSON.parse(
    await readFile(path.join(dir, "manifest.json"), "utf8")
  ) as {
    exportId: string;
    scope: string;
    tables: { table: string; rows: number; file: string; columns: string[] }[];
    snapshots: { path: string; redacted: boolean; table: string }[];
    files: {
      fileId: string;
      path: string | null;
      withheld: string | null;
      recordedSha256: string;
    }[];
    notExported: { table: string; reason: string }[];
    totals: {
      rows: number;
      snapshots: number;
      files: number;
      filesWritten: number;
    };
  };
}

suite("ssk exit export (S1/24, EXIT-001)", () => {
  let documentA = "";
  let documentB = "";
  let bytesA: Uint8Array;
  let store: ReturnType<typeof memoryStore>;

  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();

    if (!workerRoleActivated) {
      throw new Error(
        "awcms_worker is not activated; the export cannot be tested"
      );
    }

    world = await seedApprovalWorld();
    // The letters print the executors in a table with their employee numbers, and the
    // signature block names the signer's number: what REQ-035 is about.
    await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      effectiveFrom: "2026-01-01",
      blocks: [
        { kind: "letterhead" },
        { kind: "heading", text: "SURAT TUGAS" },
        { kind: "field", placeholder: "document.number" },
        { kind: "members" },
        { kind: "signature" }
      ]
    });
    await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      documentType: "spd",
      effectiveFrom: "2026-01-01",
      blocks: [
        { kind: "letterhead" },
        { kind: "heading", text: "SURAT PERJALANAN DINAS" },
        { kind: "field", placeholder: "document.number" },
        { kind: "members" },
        { kind: "signature" }
      ],
      signerTitle: "Pejabat Pembuat Komitmen"
    });
    await seedOfficeHolder(
      world.units.d0,
      world.users.plhBidang,
      world.users.auditor,
      "commitment_officer"
    );

    // Document A: with costs, signed by a clean scan. Document B: no cost, its scan
    // still waits (the scanner has not run), so its file is pending and withheld.
    store = memoryStore();
    documentA = await issuedDocument(true);
    bytesA = pdf("tst-exit-a");
    await upload(store.store, documentA, bytesA);
    await runScan(store.store);
    documentB = await issuedDocument(false);

    // Another tenant with one unit, for isolation.
    const admin = getAdminSql();

    await admin`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${TENANT_B}, 'ssk-exit-b', 'ssk-exit-b Name', 'ssk-exit-b Legal', 'active', 'en', 'light')
    `;

    const [profile] = (await admin`
      INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
      VALUES (${TENANT_B}, 'person', 'Pegawai Contoh 91') RETURNING id
    `) as { id: string }[];
    const [identity] = (await admin`
      INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
      VALUES (${TENANT_B}, ${profile!.id}, 'exit-b@example.test', 'x') RETURNING id
    `) as { id: string }[];
    const [user] = (await admin`
      INSERT INTO awcms_tenant_users (tenant_id, identity_id)
      VALUES (${TENANT_B}, ${identity!.id}) RETURNING id
    `) as { id: string }[];
    const [office] = (await admin`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
      VALUES (${TENANT_B}, 'b0', 'Kantor b0', NULL) RETURNING id
    `) as { id: string }[];

    await admin`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${TENANT_B}, ${office!.id}, ${office!.id}, 'dinas', 'dinas', 'B0', ${user!.id})
    `;
  });

  afterEach(async () => {
    resetDatabaseCircuitBreakerForTests();
    await getAdminSql()`UPDATE awcms_tenants SET status = 'active' WHERE id IN (${TENANT}, ${TENANT_B})`;
  });

  afterAll(async () => {
    for (const dir of scratch) {
      await rm(dir, { recursive: true, force: true });
    }

    await teardownIntegrationDatabase();
  });

  async function exportTo(options: { status?: "complete" | "partial" } = {}) {
    const base = await scratchDir();
    const out = path.join(base, "export");
    const result = await exportTenant(getWorkerRoleSql(), TENANT, {
      store: store.store,
      outDir: out
    });

    if (options.status) {
      expect(result.status).toBe(options.status);
    }

    return { base, out, result };
  }

  describe("what is written", () => {
    test("a folder that verifies, whose rows equal the database, with the signed original byte for byte", async () => {
      const { out, result } = await exportTo();
      const verification = await verifyExportDirectory(out);

      expect(verification.issues).toEqual([]);
      expect(verification.ok).toBe(true);

      const manifest = await readManifest(out);
      const admin = getAdminSql();

      // One CSV per exported table, with the database's own row count.
      expect(manifest.tables.map((table) => table.table)).toEqual(
        EXIT_TABLES.map((entry) => entry.table)
      );

      for (const table of manifest.tables) {
        const rows = (await admin.unsafe(
          `SELECT count(*)::int AS n FROM ${table.table} WHERE tenant_id = $1::uuid`,
          [TENANT]
        )) as { n: number }[];

        expect(table.rows).toBe(rows[0]!.n);
      }

      // The tables that hold the record are not empty in this world.
      for (const name of [
        "awcms_ssk_units",
        "awcms_ssk_office_holders",
        "awcms_ssk_duty_orders",
        "awcms_ssk_duty_order_rounds",
        "awcms_ssk_approval_steps",
        "awcms_ssk_approval_decisions",
        "awcms_ssk_document_templates",
        "awcms_ssk_document_numbers",
        "awcms_ssk_documents",
        "awcms_ssk_document_files"
      ]) {
        expect(
          manifest.tables.find((t) => t.table === name)!.rows
        ).toBeGreaterThan(0);
      }

      // One JSON file per frozen snapshot: the letters, the rounds, the agendas, the templates.
      const documents = (await admin`
        SELECT id FROM awcms_ssk_documents WHERE tenant_id = ${TENANT}
      `) as { id: string }[];
      const documentSnapshots = manifest.snapshots.filter(
        (snapshot) => snapshot.table === "awcms_ssk_documents"
      );

      expect(documentSnapshots.map((snapshot) => snapshot.path).sort()).toEqual(
        documents.map((row) => `snapshots/documents/${row.id}.json`).sort()
      );
      expect(
        manifest.snapshots.some(
          (s) => s.table === "awcms_ssk_duty_order_rounds"
        )
      ).toBe(true);
      expect(
        manifest.snapshots.some(
          (s) => s.table === "awcms_ssk_document_templates"
        )
      ).toBe(true);

      // The signed original of A is the stored file, byte for byte; B's scan still waits.
      const fileA = manifest.files.find((file) => file.path !== null)!;

      expect(manifest.totals.filesWritten).toBe(1);
      expect(
        Buffer.from(bytesA).equals(await readFile(path.join(out, fileA.path!)))
      ).toBe(true);
      expect(fileA.recordedSha256).toBe(sha256OfBytes(bytesA));
      expect(fileA.path).toBe(`files/${documentA}/${fileA.fileId}.pdf`);

      // Nothing waits for the scanner yet, so the run is complete.
      expect(result.status).toBe("complete");
      expect(manifest.files.every((file) => file.path !== null)).toBe(true);
    });

    test("a live file still waiting for the scanner is withheld and the run is partial", async () => {
      const waiting = await upload(store.store, documentB, pdf("tst-exit-b"));

      expect(waiting.outcome).toBe("ok");

      const { out, result } = await exportTo({ status: "partial" });
      const manifest = await readManifest(out);
      const held = manifest.files.filter(
        (file) => file.withheld === "not_clean"
      );

      expect(held).toHaveLength(1);
      expect(held[0]!.path).toBeNull();
      expect(result.counts.pendingLive).toBe(1);
      expect(
        (await walk(out)).filter((name) =>
          name.startsWith(`files/${documentB}`)
        )
      ).toEqual([]);
      expect((await verifyExportDirectory(out)).ok).toBe(true);

      await getAdminSql()`DELETE FROM awcms_ssk_document_files WHERE document_id = ${documentB}::uuid`;
    });

    test("the same tenant exported twice gives the same tables, snapshots and originals", async () => {
      const first = await exportTo();
      const second = await exportTo();
      const names = await walk(first.out);

      expect(await walk(second.out)).toEqual(names);

      for (const name of names.filter(
        (entry) => entry !== "manifest.json" && entry !== "SHA256SUMS"
      )) {
        expect(await readFile(path.join(second.out, name))).toEqual(
          await readFile(path.join(first.out, name))
        );
      }
    });

    test("files are private to their owner", async () => {
      const { out } = await exportTo();

      expect((await stat(path.join(out, "manifest.json"))).mode & 0o077).toBe(
        0
      );
      expect((await stat(out)).mode & 0o077).toBe(0);
    });
  });

  describe("restored into an empty environment, with nothing but the export", () => {
    test("every table, row for row, and every original against its recorded SHA-256", async () => {
      const { out } = await exportTo();
      const manifest = await readManifest(out);
      const admin = getAdminSql();

      await admin.unsafe("DROP SCHEMA IF EXISTS ssk_exit_restore CASCADE");
      await admin.unsafe("CREATE SCHEMA ssk_exit_restore");

      try {
        for (const entry of manifest.tables) {
          const parsed = parseCsvDocument(
            await readFile(path.join(out, entry.file), "utf8")
          );

          expect(parsed.ok).toBe(true);

          if (!parsed.ok) {
            continue;
          }

          // The empty environment: a table of text columns, filled only from the CSV.
          const columns = parsed.header
            .map((name) => `"${name}" text`)
            .join(", ");

          await admin.unsafe(
            `CREATE TABLE ssk_exit_restore.${entry.table} (${columns})`
          );

          for (const row of parsed.rows) {
            const marks = row.map((_, index) => `$${index + 1}`).join(", ");

            await admin.unsafe(
              `INSERT INTO ssk_exit_restore.${entry.table} VALUES (${marks})`,
              row
            );
          }

          // The source, read the way the export read it, in a stable order.
          const select = parsed.header
            .map((name) => `"${name}"::text`)
            .join(", ");
          const source = (await admin.begin(async (tx) => {
            await tx.unsafe("SET LOCAL TIME ZONE 'UTC'");

            return tx.unsafe(
              `SELECT ${select} FROM ${entry.table} WHERE tenant_id = $1::uuid`,
              [TENANT]
            ) as Promise<Record<string, string | null>[]>;
          })) as Record<string, string | null>[];
          const restored = (await admin.unsafe(
            `SELECT ${select} FROM ssk_exit_restore.${entry.table}`
          )) as Record<string, string | null>[];
          const key = (row: Record<string, string | null>) =>
            JSON.stringify(parsed.header.map((name) => row[name] ?? null));

          expect(restored).toHaveLength(source.length);
          expect(restored.map(key).sort()).toEqual(source.map(key).sort());
        }

        // The originals: the restored list of files names every PDF with the SHA-256 the
        // PDF actually has, with the database's own table nowhere in the picture.
        const restoredFiles = (await admin.unsafe(
          "SELECT id, document_id, file_sha256, scan_status FROM ssk_exit_restore.awcms_ssk_document_files"
        )) as {
          id: string;
          document_id: string;
          file_sha256: string;
          scan_status: string;
        }[];
        const clean = restoredFiles.filter(
          (file) => file.scan_status === "clean"
        );

        expect(clean.length).toBeGreaterThan(0);

        for (const file of clean) {
          const bytes = await readFile(
            path.join(out, `files/${file.document_id}/${file.id}.pdf`)
          );

          expect(sha256OfBytes(bytes)).toBe(file.file_sha256);
        }
      } finally {
        await admin.unsafe("DROP SCHEMA IF EXISTS ssk_exit_restore CASCADE");
      }
    });
  });

  describe("what does not leave (REQ-034, REQ-035)", () => {
    test("REQ-034: no cost line, no amount and no round part is in the folder, and the manifest says so", async () => {
      const admin = getAdminSql();
      const costs = (await admin`
        SELECT amount::text AS amount, funding_source FROM awcms_ssk_duty_order_cost_lines
        WHERE tenant_id = ${TENANT}
      `) as { amount: string; funding_source: string }[];

      // The precondition: there are costs in the database to leak.
      expect(costs.length).toBeGreaterThan(0);

      const { out } = await exportTo();
      const text = await allText(out);
      const names = await walk(out);

      for (const cost of costs) {
        expect(text).not.toContain(cost.amount);
        expect(text).not.toContain(cost.funding_source);
      }

      expect(
        names.some((name) =>
          /cost_lines|round_parts|staff_positions/.test(name)
        )
      ).toBe(false);

      const manifest = await readManifest(out);

      expect(manifest.notExported.map((entry) => entry.table).sort()).toEqual(
        Object.keys(EXIT_NOT_EXPORTED).sort()
      );
      expect(manifest.scope).toBe("no_costs_masked_employee_numbers");

      // `has_cost` is a fact about the order, not a cost: it is carried.
      const orders = manifest.tables.find(
        (table) => table.table === "awcms_ssk_duty_orders"
      )!;

      expect(orders.columns).toContain("has_cost");
    });

    test("REQ-035: no employee number of the seed is anywhere in the folder, though the letters carry them", async () => {
      const admin = getAdminSql();
      const numbers = (
        (await admin`
          SELECT employee_no FROM awcms_hr_employments WHERE tenant_id = ${TENANT}
        `) as { employee_no: string }[]
      ).map((row) => row.employee_no);
      const lettersInDatabase = (await admin`
        SELECT content_snapshot::text AS text FROM awcms_ssk_documents WHERE tenant_id = ${TENANT}
      `) as { text: string }[];

      // The precondition: the stored letters do print an employee number in full.
      expect(
        numbers.some((number) =>
          lettersInDatabase.some((row) => row.text.includes(number))
        )
      ).toBe(true);

      const { out } = await exportTo();
      const text = await allText(out);

      for (const number of numbers) {
        expect(text).not.toContain(number);
      }

      const manifest = await readManifest(out);

      expect(
        manifest.snapshots.filter(
          (snapshot) =>
            snapshot.table === "awcms_ssk_documents" && snapshot.redacted
        ).length
      ).toBeGreaterThan(0);
    });

    test("the role that runs the export cannot read the closed tables, nor write anything, and reads exactly the listed columns", async () => {
      const worker = getWorkerRoleSql();
      const admin = getAdminSql();

      for (const table of Object.keys(EXIT_NOT_EXPORTED)) {
        let message = "";

        try {
          await worker.begin(async (tx) => {
            await tx.unsafe(`SET LOCAL app.current_tenant_id = '${TENANT}'`);
            await tx.unsafe(`SELECT count(*) FROM ${table}`);
          });
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).toMatch(/permission denied/);
      }

      const privileges = (await admin`
        SELECT c.relname AS table_name, a.attname AS column_name,
               has_column_privilege('awcms_worker', c.oid, a.attnum, 'SELECT') AS can_read
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.relname LIKE 'awcms\_ssk\_%' AND c.relkind = 'r'
      `) as { table_name: string; column_name: string; can_read: boolean }[];
      const readable = new Map<string, Set<string>>();
      const all = new Map<string, Set<string>>();

      for (const row of privileges) {
        all.set(
          row.table_name,
          (all.get(row.table_name) ?? new Set()).add(row.column_name)
        );

        if (row.can_read) {
          readable.set(
            row.table_name,
            (readable.get(row.table_name) ?? new Set()).add(row.column_name)
          );
        }
      }

      // Every table of the module is either exported or closed with a reason, and the two never overlap.
      expect([...all.keys()].sort()).toEqual(
        [
          ...EXIT_TABLES.map((entry) => entry.table),
          ...Object.keys(EXIT_NOT_EXPORTED)
        ].sort()
      );

      for (const entry of EXIT_TABLES) {
        // Every column of an exported table is exported (a column added later breaks this test).
        expect([...all.get(entry.table)!].sort()).toEqual(
          [...exitReadableColumns(entry)].sort()
        );
        expect([...(readable.get(entry.table) ?? [])].sort()).toEqual(
          [...exitReadableColumns(entry)].sort()
        );
      }

      for (const table of Object.keys(EXIT_NOT_EXPORTED)) {
        expect(readable.get(table)).toBeUndefined();
      }

      const writes = (await admin`
        SELECT c.relname AS table_name,
               has_table_privilege('awcms_worker', c.oid, 'INSERT') AS can_insert,
               has_table_privilege('awcms_worker', c.oid, 'DELETE') AS can_delete,
               has_table_privilege('awcms_worker', c.oid, 'UPDATE') AS can_update
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        WHERE c.relname LIKE 'awcms\_ssk\_%' AND c.relkind = 'r'
      `) as {
        table_name: string;
        can_insert: boolean;
        can_delete: boolean;
        can_update: boolean;
      }[];

      for (const row of writes) {
        expect(row).toMatchObject({
          can_insert: false,
          can_delete: false,
          can_update: false
        });
      }
    });

    test("a request without an acting user still sees nothing: the scope policies keep applying to awcms_app", async () => {
      const app = getAppRoleSql();
      const counts = await app.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL app.current_tenant_id = '${TENANT}'`);

        return (await tx.unsafe(
          "SELECT (SELECT count(*) FROM awcms_ssk_units)::int AS units, (SELECT count(*) FROM awcms_ssk_duty_orders)::int AS orders, (SELECT count(*) FROM awcms_ssk_document_numbers)::int AS numbers"
        )) as { units: number; orders: number; numbers: number }[];
      });

      expect(counts[0]).toEqual({ units: 0, orders: 0, numbers: 0 });
    });
  });

  describe("tenant isolation", () => {
    test("another tenant's rows are not in the folder, and the other tenant's export has none of ours", async () => {
      const { out } = await exportTo();
      const admin = getAdminSql();
      const foreign = (await admin`
        SELECT id FROM awcms_ssk_units WHERE tenant_id = ${TENANT_B}
      `) as { id: string }[];

      expect(foreign).toHaveLength(1);
      expect(await allText(out)).not.toContain(foreign[0]!.id);
      expect(await allText(out)).not.toContain(TENANT_B);

      const base = await scratchDir();
      const other = path.join(base, "b");
      const result = await exportTenant(getWorkerRoleSql(), TENANT_B, {
        store: store.store,
        outDir: other
      });
      const manifest = await readManifest(other);
      const units = manifest.tables.find(
        (table) => table.table === "awcms_ssk_units"
      )!;

      expect(result.status).toBe("complete");
      expect(units.rows).toBe(1);
      expect(manifest.totals.files).toBe(0);
      expect(await allText(other)).not.toContain(TENANT);
      expect((await verifyExportDirectory(other)).ok).toBe(true);
    });
  });

  describe("the offline check refuses what was changed", () => {
    async function copyOfExport() {
      const { out } = await exportTo();
      const base = await scratchDir();
      const copy = path.join(base, "copy");

      await cp(out, copy, { recursive: true });

      return copy;
    }

    test("a changed original, a changed table, a stray file, a missing file and a changed manifest each fail, by name", async () => {
      const copy = await copyOfExport();
      const manifest = await readManifest(copy);
      const pdfPath = manifest.files.find((file) => file.path !== null)!.path!;

      expect((await verifyExportDirectory(copy)).ok).toBe(true);

      await writeFile(
        path.join(copy, pdfPath),
        encoder.encode("%PDF-1.7\nchanged\n%%EOF\n")
      );
      expect(
        (await verifyExportDirectory(copy)).issues.map((issue) => issue.path)
      ).toContain(pdfPath);

      const table = path.join(copy, "tables/awcms_ssk_units.csv");

      await writeFile(table, `${await readFile(table, "utf8")}x,y\r\n`);
      expect(
        (await verifyExportDirectory(copy)).issues.map((issue) => issue.path)
      ).toContain("tables/awcms_ssk_units.csv");

      await writeFile(path.join(copy, "notes.txt"), "added later");
      expect((await verifyExportDirectory(copy)).issues).toContainEqual({
        path: "notes.txt",
        problem: "present but not listed in SHA256SUMS"
      });

      await rm(path.join(copy, "tables/awcms_ssk_agendas.csv"));
      expect((await verifyExportDirectory(copy)).issues).toContainEqual({
        path: "tables/awcms_ssk_agendas.csv",
        problem: "listed in SHA256SUMS but missing"
      });

      await writeFile(path.join(copy, "manifest.json"), "{}\n");
      expect(
        (await verifyExportDirectory(copy)).issues.map((issue) => issue.path)
      ).toContain("manifest.json");
    });

    test("a rewritten table whose checksum list was rewritten too is still caught by the manifest", async () => {
      const copy = await copyOfExport();
      const table = path.join(copy, "tables/awcms_ssk_units.csv");
      const bytes = encoder.encode(
        (await readFile(table, "utf8")).replace("dinas", "dinas-rewritten")
      );

      await writeFile(table, bytes);

      const sums = (await readFile(path.join(copy, "SHA256SUMS"), "utf8"))
        .split("\n")
        .map((line) =>
          line.endsWith("  tables/awcms_ssk_units.csv")
            ? `${sha256OfBytes(bytes)}  tables/awcms_ssk_units.csv`
            : line
        )
        .join("\n");

      await writeFile(path.join(copy, "SHA256SUMS"), sums);

      const issues = (await verifyExportDirectory(copy)).issues;

      expect(issues).toContainEqual({
        path: "tables/awcms_ssk_units.csv",
        problem: "the size differs from the manifest"
      });
      expect(issues.map((issue) => issue.problem)).toContain(
        "the SHA-256 differs from the manifest"
      );
    });

    test("a folder that is not there fails by name", async () => {
      const base = await scratchDir();

      expect(
        await verifyExportDirectory(path.join(base, "nothing"))
      ).toMatchObject({
        ok: false,
        issues: [{ path: ".", problem: "the export folder does not exist" }]
      });
    });
  });

  describe("fail closed", () => {
    test("an existing folder is never written over", async () => {
      const base = await scratchDir();
      const out = path.join(base, "taken");

      await writeFile(path.join(base, "taken"), "mine");

      await expect(
        exportTenant(getWorkerRoleSql(), TENANT, {
          store: store.store,
          outDir: out
        })
      ).rejects.toMatchObject({ code: "output_exists" });
      expect(await readFile(out, "utf8")).toBe("mine");
      expect(await readdir(base)).toEqual(["taken"]);
    });

    test("a missing parent folder is refused before anything is read", async () => {
      const base = await scratchDir();

      await expect(
        exportTenant(getWorkerRoleSql(), TENANT, {
          store: store.store,
          outDir: path.join(base, "no", "such", "export")
        })
      ).rejects.toMatchObject({ code: "output_invalid" });
    });

    test("a store that cannot be read stops the export, audits the failure, and leaves nothing behind", async () => {
      const base = await scratchDir();
      const out = path.join(base, "export");
      const broken = memoryStore();

      for (const [key, bytes] of store.objects) {
        broken.objects.set(key, bytes);
      }

      broken.break();

      const before = (await auditRows("ssk.export.failed")).length;

      await expect(
        exportTenant(getWorkerRoleSql(), TENANT, {
          store: broken.store,
          outDir: out
        })
      ).rejects.toBeInstanceOf(ExitExportError);
      expect(await readdir(base)).toEqual([]);

      const failed = await auditRows("ssk.export.failed");

      expect(failed.length).toBe(before + 1);
      expect(failed.at(-1)!.attributes).toEqual({
        operationId: "sskExport",
        reason: "store_unavailable"
      });
    });

    test("an inactive tenant is not exported and nothing is written", async () => {
      await getAdminSql()`UPDATE awcms_tenants SET status = 'suspended' WHERE id = ${TENANT_B}`;

      const base = await scratchDir();

      await expect(
        exportTenant(getWorkerRoleSql(), TENANT_B, {
          store: store.store,
          outDir: path.join(base, "export")
        })
      ).rejects.toMatchObject({ code: "tenant_not_active" });
      expect(await readdir(base)).toEqual([]);
    });

    test("a missing original makes the run partial and the manifest names it", async () => {
      const gone = memoryStore();
      const { out, result } = await (async () => {
        const base = await scratchDir();
        const target = path.join(base, "export");
        const exported = await exportTenant(getWorkerRoleSql(), TENANT, {
          store: gone.store,
          outDir: target
        });

        return { out: target, result: exported };
      })();
      const manifest = await readManifest(out);

      expect(result.status).toBe("partial");
      expect(result.counts.filesMissing).toBe(1);
      expect(
        manifest.files.filter((file) => file.withheld === "object_missing")
      ).toHaveLength(1);
      expect((await verifyExportDirectory(out)).ok).toBe(true);
    });

    test("an original whose bytes no longer match the recorded SHA-256 is withheld, not written", async () => {
      const altered = memoryStore();

      for (const [key] of store.objects) {
        altered.objects.set(
          key,
          encoder.encode("%PDF-1.7\nnot the signed one\n%%EOF\n")
        );
      }

      const base = await scratchDir();
      const out = path.join(base, "export");
      const result = await exportTenant(getWorkerRoleSql(), TENANT, {
        store: altered.store,
        outDir: out
      });

      expect(result.status).toBe("partial");
      expect(result.counts.filesMismatched).toBe(1);
      expect((await walk(out)).some((name) => name.endsWith(".pdf"))).toBe(
        false
      );
    });
  });

  describe("the audit (REQ-036)", () => {
    test("every export writes a started and a finished row with codes and counts only, and no actor", async () => {
      const before = (await auditRows()).length;
      const { out } = await exportTo();
      const manifest = await readManifest(out);
      const rows = (await auditRows()).slice(before);

      expect(rows.map((row) => row.action)).toEqual([
        "ssk.export.started",
        "ssk.export.finished"
      ]);

      for (const row of rows) {
        expect(row.actor_tenant_user_id).toBeNull();
        expect(row.resource_type).toBe("ssk_export");
        expect(row.resource_id).toBe(manifest.exportId);
        expect(row.severity).toBe("info");
        for (const key of Object.keys(row.attributes)) {
          expect(["operationId", "scope", "status", "count"]).toContain(key);
        }
        expect(JSON.stringify(row)).not.toMatch(
          /Pegawai|Pejabat|Operator|Pelaksana/
        );
        expect(JSON.stringify(row)).not.toMatch(/\d{8,}/);
      }

      expect(rows[1]!.attributes).toMatchObject({
        operationId: "sskExport",
        scope: "no_costs_masked_employee_numbers",
        status: "complete",
        count: EXIT_TABLES.length
      });
    });
  });
});
