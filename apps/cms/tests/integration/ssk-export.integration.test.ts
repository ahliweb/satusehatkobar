/**
 * The exit export of Satu Sehat Kobar (issue S1/24, ADR-SSK-0016; EXIT-001,
 * `docs/ssk/blueprint.md` section 8): "tested into an empty environment".
 *
 * The export runs as the real `awcms_ssk_export` role of an ephemeral, fully migrated
 * database with FORCE row level security in force, on the connection the command itself
 * opens, with an in-memory `SskFileStore` behind the port and the data of a real approval,
 * issuance and scan. What it proves:
 *
 *   - the folder verifies offline, and tampering, a stray file and a missing file do not;
 *   - the data is complete and exact: the CSV of every table, read back with nothing but
 *     the CSV reader into an EMPTY schema, equals the source row by row, every JSON file
 *     equals its column, and the signed originals and the logos are byte for byte what was
 *     stored;
 *   - TST-034-3, TST-035-3: the costs and the full employee numbers are among them and are
 *     more than zero, while `awcms_worker` is still refused them;
 *   - TST-036-3, TST-036-4: nothing leaves without an active operator of the tenant, whose
 *     user id is in the audit, and the database refuses every other audit row of the role;
 *   - a letter or a round that differs from its recorded fingerprint is reported;
 *   - tenant isolation: another tenant's rows never appear;
 *   - fail closed: an existing folder, an unreadable store, an inactive tenant and a signal
 *     stop the export, and a failure leaves no half-written folder behind;
 *   - TST-036-5, TST-036-6: that holds too when the signal comes twice, and a folder that
 *     cannot be removed is named to the operator and marked in the audit.
 *
 * Which columns the two roles hold is in `ssk-export-role.integration.test.ts`.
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
import { randomUUID } from "node:crypto";
import { constants, existsSync, readFileSync, renameSync } from "node:fs";
import {
  appendFile,
  chmod,
  cp,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  adminUrlForDatabase,
  EPHEMERAL_DATABASE_NAME,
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
import { acquireAdvisoryLock } from "../../src/lib/jobs/advisory-lock";
import { DEFAULT_LOCK_RELEASE_GRACE_MS } from "../../src/lib/jobs/job-runner";
import {
  ExitExportError,
  exportTenant
} from "../../src/modules/ssk/application/exit-export";
import { verifyExportDirectory } from "../../src/modules/ssk/application/exit-export-verify";
import {
  issueDocuments,
  revokeDocument
} from "../../src/modules/ssk/application/document-issue";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import type { SskFileScanner } from "../../src/modules/ssk/application/file-scanner";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../src/modules/ssk/application/file-store";
import { jpegHeader, pngImage } from "../support/ssk-logo-image";
import { uploadSignedFile } from "../support/ssk-signed-file";
import { SSK_EXPORT_ROLE_NAME } from "../../src/modules/ssk/domain/database-grants";
import {
  checksumList,
  parseCsvDocument,
  sha256OfBytes,
  type ExitManifest
} from "../../src/modules/ssk/domain/exit-export";
import {
  EXIT_NOT_EXPORTED,
  EXIT_TABLES,
  exitReadableColumns
} from "../../src/modules/ssk/domain/exit-tables";
import { sha256Hex } from "../../src/modules/ssk/domain/signed-file";
import {
  assertConnectedAsExportRole,
  openExportDatabaseClient
} from "../../src/modules/ssk/infrastructure/export-database-client";
import { createFilesystemFileStore } from "../../src/modules/ssk/infrastructure/filesystem-file-store";

const suite = integrationEnabled ? describe : describe.skip;

const DATED_ON = "2027-02-03";
const TENANT_B = "a1920000-0000-4000-8000-00000000000b";
const encoder = new TextEncoder();
const FIRST_REGION = pngImage(60, 72);
const SECOND_REGION = pngImage(60, 72, [10, 120, 60]);

let world: ApprovalWorld;
/** The connection the export runs on, opened the way `bun run ssk:export` opens it. */
let exportSql: Bun.SQL;
let exportUrl = "";
/** The one user of the other tenant. */
let foreignUser = "";
const scratch: string[] = [];

/**
 * Gives the role a login for this file, as the operator does for one export. A role belongs
 * to the whole server, so this file and `ssk-export-role.integration.test.ts` must not run
 * against one server at the same time.
 */
async function openAsExportRole(): Promise<void> {
  const password = randomUUID();
  const until = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const url = new URL(adminUrlForDatabase(EPHEMERAL_DATABASE_NAME));

  await getAdminSql().unsafe(
    `ALTER ROLE ${SSK_EXPORT_ROLE_NAME} LOGIN PASSWORD '${password}' VALID UNTIL '${until}'`
  );
  url.username = SSK_EXPORT_ROLE_NAME;
  url.password = password;
  exportUrl = url.toString();

  const saved = process.env.SSK_EXPORT_DATABASE_URL;

  process.env.SSK_EXPORT_DATABASE_URL = exportUrl;

  try {
    exportSql = openExportDatabaseClient();
  } finally {
    if (saved === undefined) {
      delete process.env.SSK_EXPORT_DATABASE_URL;
    } else {
      process.env.SSK_EXPORT_DATABASE_URL = saved;
    }
  }

  await assertConnectedAsExportRole(exportSql);
}

/** One statement of `sql`, inside one tenant. */
async function inTenant<T>(
  sql: Bun.SQL,
  tenantId: string,
  statement: string
): Promise<T[]> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL app.current_tenant_id = '${tenantId}'`);

    return tx.unsafe(statement);
  }) as Promise<T[]>;
}

/** The message of the refusal, or "" when nothing was refused. */
async function refusalOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();

    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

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

/**
 * The same connection; every answer of a transaction goes to `see` first, which may take its
 * time. `asks` is called right before a statement is sent.
 */
function watchAnswers(
  sql: Bun.SQL,
  see: (rows: Record<string, unknown>[]) => unknown,
  asks: () => void = () => undefined
): Bun.SQL {
  const through = <T extends object>(
    target: T,
    own: Record<string, unknown>
  ): T =>
    new Proxy(target, {
      get: (_, name) => {
        const value = own[name as string] ?? Reflect.get(target, name);

        return typeof value === "function" ? value.bind(target) : value;
      }
    });

  return through(sql, {
    begin: (run: (tx: Bun.TransactionSQL) => Promise<unknown>) =>
      sql.begin((tx) =>
        run(
          through(tx, {
            unsafe: async (text: string, values?: unknown[]) => {
              asks();

              const rows = await tx.unsafe(text, values);

              await see([...rows]);

              return rows;
            }
          })
        )
      )
  });
}

/** A logo in force from now on, as an upload leaves it; the one it replaces has ended. */
async function putLogo(
  unitId: string | null,
  mediaType: "image/png" | "image/jpeg",
  content: Uint8Array
): Promise<void> {
  const by = world.users.auditor;

  await getAdminSql().begin(async (tx) => {
    await tx`
      UPDATE awcms_ssk_logos SET retired_at = now(), retired_by = ${by}::uuid
      WHERE tenant_id = ${TENANT} AND retired_at IS NULL
        AND unit_id IS NOT DISTINCT FROM ${unitId}::uuid
    `;
    await tx`
      INSERT INTO awcms_ssk_logos
        (tenant_id, unit_id, media_type, width_px, height_px, content, created_by)
      VALUES (${TENANT}, ${unitId}::uuid, ${mediaType}, 60, 72, ${content}, ${by}::uuid)
    `;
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
    if (!/\.(pdf|png|jpg)$/.test(name)) {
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
    tables: {
      table: string;
      rows: number;
      file: string;
      columns: string[];
      picture?: { column: string; directory: string };
    }[];
    snapshots: {
      path: string;
      table: string;
      rowId: string;
      recordedContentSha256: string | null;
    }[];
    files: {
      fileId: string;
      documentId: string;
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

    await openAsExportRole();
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
    // still waits (the scanner has not run), so its file is pending and withheld. The
    // regional logo is replaced between the two.
    store = memoryStore();
    await putLogo(null, "image/png", FIRST_REGION);
    await putLogo(world.units.pkm, "image/jpeg", jpegHeader(320, 200));
    documentA = await issuedDocument(true);
    bytesA = pdf("tst-exit-a");
    await upload(store.store, documentA, bytesA);
    await runScan(store.store);
    await putLogo(null, "image/png", SECOND_REGION);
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
    foreignUser = user!.id;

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

    await exportSql?.close({ timeout: 1 });
    await getAdminSql().unsafe(
      `ALTER ROLE ${SSK_EXPORT_ROLE_NAME} NOLOGIN PASSWORD NULL`
    );
    await teardownIntegrationDatabase();
  });

  /** The export as the command runs it: on the role's own connection, by an operator of the tenant. */
  const run = (
    outDir: string,
    change: {
      tenantId?: string;
      operatorId?: string;
      store?: SskFileStore;
      signal?: AbortSignal;
    } = {}
  ) =>
    exportTenant(exportSql, change.tenantId ?? TENANT, {
      store: change.store ?? store.store,
      operatorId: change.operatorId ?? world.users.operatorDinas,
      outDir,
      signal: change.signal
    });

  async function exportTo(options: { status?: "complete" | "partial" } = {}) {
    const base = await scratchDir();
    const out = path.join(base, "export");
    const result = await run(out);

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
        "awcms_ssk_budget_codes",
        "awcms_ssk_duty_order_cost_lines",
        "awcms_ssk_duty_order_rounds",
        "awcms_ssk_duty_order_round_parts",
        "awcms_ssk_approval_steps",
        "awcms_ssk_approval_decisions",
        "awcms_ssk_document_templates",
        "awcms_ssk_document_numbers",
        "awcms_ssk_documents",
        "awcms_ssk_document_files",
        "awcms_ssk_logos"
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

    test("every logo is a picture of its own, byte for byte, and a letter finds the one it was issued with, replaced or not", async () => {
      const { out } = await exportTo();
      const manifest = await readManifest(out);
      const logos = (await getAdminSql()`
        SELECT id, media_type, content FROM awcms_ssk_logos
        WHERE tenant_id = ${TENANT}
      `) as { id: string; media_type: string; content: Uint8Array }[];
      const pictureOf = (logo: { id: string; media_type: string }) =>
        `logos/${logo.id}.${logo.media_type === "image/png" ? "png" : "jpg"}`;

      expect(logos.map((logo) => logo.media_type).sort()).toEqual([
        "image/jpeg",
        "image/png",
        "image/png"
      ]);
      expect(
        (await walk(out)).filter((name) => name.startsWith("logos/"))
      ).toEqual(logos.map(pictureOf).sort());

      for (const logo of logos) {
        expect(
          Buffer.from(logo.content).equals(
            await readFile(path.join(out, pictureOf(logo)))
          )
        ).toBe(true);
      }

      // The manifest says where the column went that the CSV does not have.
      const table = manifest.tables.find(
        (entry) => entry.table === "awcms_ssk_logos"
      )!;

      expect(table.columns).not.toContain("content");
      expect(table.picture).toEqual({ column: "content", directory: "logos" });

      for (const [documentId, picture] of [
        [documentA, FIRST_REGION],
        [documentB, SECOND_REGION]
      ] as const) {
        const letter = JSON.parse(
          await readFile(
            path.join(out, `snapshots/documents/${documentId}.json`),
            "utf8"
          )
        ) as { blocks: { logos?: { id: string; sha256: string }[] }[] };
        const [named, ...others] = letter.blocks[0]!.logos!;

        expect(others).toEqual([]);
        expect(named!.sha256).toBe(sha256OfBytes(picture));
        expect(
          Buffer.from(picture).equals(
            await readFile(path.join(out, `logos/${named!.id}.png`))
          )
        ).toBe(true);
      }
    });

    test("no answer of the database holds more than one picture, so the number of logos does not decide how much memory an export takes", async () => {
      const stored = (await getAdminSql()`
        SELECT encode(content, 'base64') AS text FROM awcms_ssk_logos
        WHERE tenant_id = ${TENANT}
      `) as { text: string }[];
      const texts = new Set<unknown>(stored.map((logo) => logo.text));
      const pictures: number[] = [];
      const watched = watchAnswers(exportSql, (rows) => {
        const held = rows
          .flatMap((row) => Object.values(row))
          .filter((value) => texts.has(value)).length;

        if (held > 0) pictures.push(held);
      });

      await exportTenant(watched, TENANT, {
        store: store.store,
        operatorId: world.users.operatorDinas,
        outDir: path.join(await scratchDir(), "export")
      });

      expect(pictures).toEqual([1, 1, 1]);
    });

    describe("a table with more rows than one answer holds", () => {
      const file = "tables/awcms_ssk_budget_codes.csv";
      const isCode = (row?: Record<string, unknown>) =>
        row?.kind === "account_code";
      const exportOfB = (
        see: (rows: Record<string, unknown>[]) => unknown,
        outDir: string,
        { asks, signal }: { asks?: () => void; signal?: AbortSignal } = {}
      ) =>
        exportTenant(watchAnswers(exportSql, see, asks), TENANT_B, {
          store: store.store,
          operatorId: foreignUser,
          outDir,
          signal
        });

      beforeAll(async () => {
        // All of one moment, so that the id alone decides their order. The dash in the names is
        // one character of three bytes, and the manifest counts bytes.
        await getAdminSql()`
          INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
          SELECT ${TENANT_B}::uuid, 'account_code', 'CONTOH.' || n,
                 'Rekening Contoh – ' || n, ${foreignUser}::uuid
          FROM generate_series(1, 1234) AS n
        `;
      });

      test("is whole and in its order, and the rows of an answer are on the disk before the next one is asked for", async () => {
        const out = path.join(await scratchDir(), "export");
        const answers: number[] = [];
        /** Of each statement: the codes that were answered before it and are not on the disk. */
        const behind: number[] = [];
        let answered = 0;
        const rowsOf = (dir: string) => {
          const written = path.join(dir, file);
          const read = existsSync(written)
            ? parseCsvDocument(readFileSync(written, "utf8"))
            : undefined;

          return read?.ok
            ? read.rows.map((row) => row[read.header.indexOf("id")])
            : [];
        };

        await exportOfB(
          (rows) => {
            answers.push(rows.length);
            answered += isCode(rows[0]) ? rows.length : 0;
          },
          out,
          {
            asks: () => behind.push(answered - rowsOf(`${out}.partial`).length)
          }
        );

        const stored = (await getAdminSql()`
          SELECT id FROM awcms_ssk_budget_codes
          WHERE tenant_id = ${TENANT_B} ORDER BY created_at, id
        `) as { id: string }[];

        expect(stored).toHaveLength(1234);
        expect(rowsOf(out)).toEqual(stored.map((row) => row.id));
        expect(Math.max(...answers)).toBe(500);
        expect(answered).toBe(1234);
        expect(new Set(behind)).toEqual(new Set([0]));
      });

      test("a stop while it is read does not wait for the rest of it", async () => {
        const base = await scratchDir();
        const stop = new AbortController();
        let answers = 0;

        await expect(
          exportOfB(
            (rows) => {
              if (isCode(rows[0])) {
                answers += 1;
                stop.abort();
              }
            },
            path.join(base, "export"),
            { signal: stop.signal }
          )
        ).rejects.toMatchObject({ code: "interrupted" });
        expect(answers).toBe(1);
        expect(await readdir(base)).toEqual([]);
      });
    });

    test("all tables are of one moment: a row committed while the export runs is in none of them", async () => {
      const out = path.join(await scratchDir(), "export");
      const late: string[] = [];
      const watched = watchAnswers(exportSql, async (rows) => {
        // The units are read first, the budget codes long after them.
        if (late.length === 0 && rows[0]?.org_level !== undefined) {
          const [row] = (await getAdminSql()`
            INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
            VALUES (${TENANT}, 'account_code', 'CONTOH.TERLAMBAT',
                    'Rekening Contoh Terlambat', ${world.users.auditor}::uuid)
            RETURNING id
          `) as { id: string }[];

          late.push(row!.id);
        }
      });

      await exportTenant(watched, TENANT, {
        store: store.store,
        operatorId: world.users.operatorDinas,
        outDir: out
      });

      expect(late).toHaveLength(1);
      expect(await allText(out)).not.toContain(late[0]!);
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

    test("TST-027-6: the scan of a letter that was revoked meanwhile is withheld, and the run does not wait for it", async () => {
      const letter = await issuedDocument(false);

      await upload(store.store, letter, pdf("tst-exit-revoked"));
      await getAdminSql().begin(async (tx) => {
        const ctx = await enter(tx, world.users.kadis, "ssk.documents.revoke");
        const revoked = await revokeDocument(
          tx,
          ctx,
          letter,
          "Tanggal salah tercetak."
        );

        expect(revoked.outcome).toBe("ok");
      });

      const { out, result } = await exportTo({ status: "complete" });
      const manifest = await readManifest(out);

      expect(result.counts.pendingLive).toBe(0);
      expect(
        manifest.files.filter((file) => file.documentId === letter)
      ).toMatchObject([
        {
          scanStatus: "pending",
          superseded: false,
          path: null,
          withheld: "not_clean"
        }
      ]);
      expect((await verifyExportDirectory(out)).ok).toBe(true);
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

  describe("costs and employee numbers leave, by the export role only (REQ-034, REQ-035)", () => {
    test("TST-034-3: the cost lines are in the folder as the database has them, and a background job is still refused them", async () => {
      const costs = (await getAdminSql()`
        SELECT amount::text AS amount FROM awcms_ssk_duty_order_cost_lines
        WHERE tenant_id = ${TENANT} ORDER BY duty_order_id, line_no, id
      `) as { amount: string }[];

      expect(costs.length).toBeGreaterThan(0);

      const { out } = await exportTo();
      const csv = parseCsvDocument(
        await readFile(
          path.join(out, "tables/awcms_ssk_duty_order_cost_lines.csv"),
          "utf8"
        )
      );

      expect(
        csv.ok && csv.rows.map((row) => row[csv.header.indexOf("amount")])
      ).toEqual(costs.map((cost) => cost.amount));

      for (const statement of [
        "SELECT amount FROM awcms_ssk_duty_order_cost_lines",
        "SELECT content FROM awcms_ssk_duty_order_round_parts",
        "SELECT content_snapshot FROM awcms_ssk_documents"
      ]) {
        expect(
          await refusalOf(() => inTenant(getWorkerRoleSql(), TENANT, statement))
        ).toMatch(/permission denied/);
      }
    });

    test("TST-035-3: the letters and the identities of a round carry the full employee numbers", async () => {
      const numbers = (
        (await getAdminSql()`
          SELECT employee_no FROM awcms_hr_employments WHERE tenant_id = ${TENANT}
        `) as { employee_no: string }[]
      ).map((row) => row.employee_no);
      const { out } = await exportTo();
      const manifest = await readManifest(out);

      for (const table of [
        "awcms_ssk_documents",
        "awcms_ssk_duty_order_round_parts"
      ]) {
        const texts = await Promise.all(
          manifest.snapshots
            .filter((snapshot) => snapshot.table === table)
            .map((snapshot) => readFile(path.join(out, snapshot.path), "utf8"))
        );

        expect(
          numbers.filter((number) =>
            texts.some((text) => text.includes(number))
          ).length
        ).toBeGreaterThan(0);
      }

      // The check of the folder compared every one of them with its fingerprint.
      const fingerprinted = manifest.snapshots.filter((snapshot) =>
        ["awcms_ssk_documents", "awcms_ssk_duty_order_rounds"].includes(
          snapshot.table
        )
      );

      expect(fingerprinted.length).toBeGreaterThan(0);
      expect(
        fingerprinted.every(
          (snapshot) => snapshot.recordedContentSha256 !== null
        )
      ).toBe(true);
      expect((await verifyExportDirectory(out)).ok).toBe(true);
      expect(manifest.scope).toBe("full_costs_and_employee_numbers");
    });

    test("every JSON file equals its column, row for row", async () => {
      const { out } = await exportTo();
      const { snapshots } = await readManifest(out);

      for (const entry of EXIT_TABLES) {
        for (const json of entry.json ?? []) {
          const rows = (await getAdminSql().unsafe(
            `SELECT id, ${json.column}::text AS content FROM ${entry.table}
             WHERE tenant_id = $1::uuid AND ${json.column} IS NOT NULL`,
            [TENANT]
          )) as { id: string; content: string }[];

          expect(
            snapshots
              .filter((snapshot) => snapshot.table === entry.table)
              .map((snapshot) => snapshot.rowId)
              .sort()
          ).toEqual(rows.map((row) => row.id).sort());

          for (const row of rows) {
            const file = `snapshots/${json.directory}/${row.id}.json`;

            expect(
              JSON.parse(await readFile(path.join(out, file), "utf8"))
            ).toEqual(JSON.parse(row.content));
          }
        }
      }
    });

    test("every table and every column of the module is exported, or closed with a reason", async () => {
      const rows = (await getAdminSql()`
        SELECT c.relname AS table_name, a.attname AS column_name
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE c.relname LIKE 'awcms\_ssk\_%' AND c.relkind = 'r'
      `) as { table_name: string; column_name: string }[];
      const columnsOf = (table: string) =>
        rows
          .filter((row) => row.table_name === table)
          .map((row) => row.column_name)
          .sort();

      expect([...new Set(rows.map((row) => row.table_name))].sort()).toEqual(
        [
          ...EXIT_TABLES.map((entry) => entry.table),
          ...Object.keys(EXIT_NOT_EXPORTED)
        ].sort()
      );

      for (const entry of EXIT_TABLES) {
        expect(columnsOf(entry.table)).toEqual(
          [...exitReadableColumns(entry)].sort()
        );
      }

      const { out } = await exportTo();

      expect((await readManifest(out)).notExported).toEqual(
        Object.entries(EXIT_NOT_EXPORTED).map(([table, reason]) => ({
          table,
          reason
        }))
      );
    });

    test("a request without an acting user still sees nothing, costs included: the scope policies keep applying to awcms_app", async () => {
      const [counts] = await inTenant<Record<string, number>>(
        getAppRoleSql(),
        TENANT,
        `SELECT (SELECT count(*) FROM awcms_ssk_units)::int AS units,
                (SELECT count(*) FROM awcms_ssk_duty_orders)::int AS orders,
                (SELECT count(*) FROM awcms_ssk_document_numbers)::int AS numbers,
                (SELECT count(*) FROM awcms_ssk_duty_order_cost_lines)::int AS costs,
                (SELECT count(*) FROM awcms_ssk_duty_order_round_parts)::int AS parts`
      );

      expect(counts).toEqual({
        units: 0,
        orders: 0,
        numbers: 0,
        costs: 0,
        parts: 0
      });
    });
  });

  describe("tenant isolation", () => {
    test("the role reads one tenant at a time: inside another tenant it sees no cost of this one", async () => {
      const count =
        "SELECT count(*)::int AS n FROM awcms_ssk_duty_order_cost_lines";
      const seenIn = async (tenantId: string) =>
        (await inTenant<{ n: number }>(exportSql, tenantId, count))[0]!.n;

      expect(await seenIn(TENANT)).toBeGreaterThan(0);
      expect(await seenIn(TENANT_B)).toBe(0);
    });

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
      const result = await run(other, {
        tenantId: TENANT_B,
        operatorId: foreignUser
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

  test("the check reads the files as they lie on the disk, and an original or a picture only once", async () => {
    const { out } = await exportTo();
    const read: string[] = [];

    expect(
      (await verifyExportDirectory(out, (file) => read.push(file))).issues
    ).toEqual([]);

    const files = (await walk(out)).filter((name) => name !== "SHA256SUMS");
    const places = new Map(
      await Promise.all(
        files.map(
          async (name) =>
            [name, (await stat(path.join(out, name))).ino] as const
        )
      )
    );
    const first = read.slice(0, files.length);

    // Once through the whole folder, by inode number.
    expect(first).toEqual(
      files.toSorted((a, b) => places.get(a)! - places.get(b)!)
    );

    const again = read.slice(files.length);
    const compared = again.filter((name) => !name.startsWith("tables/"));

    // Then again only what has a content to compare: the tables, the letters and the rounds.
    expect(new Set(again.map((name) => path.dirname(name)))).toEqual(
      new Set([
        "tables",
        "snapshots/documents",
        "snapshots/rounds",
        "snapshots/round-parts"
      ])
    );
    // These by inode number too, and not a round with its two parts and then the next round.
    expect(compared).toEqual(
      compared.toSorted((a, b) => places.get(a)! - places.get(b)!)
    );
    expect(new Set(compared).size).toBe(compared.length);
  });

  test("the check is stopped before any file it would read, also when it reads one again", async () => {
    const { out } = await exportTo();
    const files = (await walk(out)).length - 1;

    // The first file of all, the first table, and the first letter or round that is compared.
    for (const at of [1, files + 1, files + EXIT_TABLES.length + 1]) {
      let read = 0;

      await expect(
        verifyExportDirectory(out, () => {
          read += 1;

          if (read === at) {
            throw new Error("stopped here");
          }
        })
      ).rejects.toThrow("stopped here");
      expect(read).toBe(at);
    }
  });

  describe("the offline check refuses what was changed", () => {
    async function copyOfExport() {
      const { out } = await exportTo();
      const base = await scratchDir();
      const copy = path.join(base, "copy");

      await cp(out, copy, { recursive: true });

      return copy;
    }

    /** The checksum list of the folder as it is now: who changed a file can change that too. */
    async function rewriteChecksums(copy: string) {
      const names = (await walk(copy)).filter((name) => name !== "SHA256SUMS");

      await writeFile(
        path.join(copy, "SHA256SUMS"),
        checksumList(
          await Promise.all(
            names.map(async (name) => ({
              path: name,
              sha256: sha256OfBytes(await readFile(path.join(copy, name)))
            }))
          )
        )
      );
    }

    test("a letter or a part of a round that cannot be read again is a fault of the copy, not of the record", async () => {
      const copy = await copyOfExport();
      const { snapshots } = await readManifest(copy);

      for (const table of [
        "awcms_ssk_documents",
        "awcms_ssk_duty_order_round_parts"
      ]) {
        const name = snapshots.find((entry) => entry.table === table)!.path;
        const file = path.join(copy, name);
        let reads = 0;
        const { issues } = await verifyExportDirectory(copy, (next) => {
          reads += next === name ? 1 : 0;

          if (next === name && reads === 2) {
            renameSync(file, `${copy}.aside`);
          }
        });

        renameSync(`${copy}.aside`, file);
        expect(issues).toEqual([
          { path: name, problem: "it could not be read a second time" }
        ]);
      }
    });

    test("a link in the folder is named, and nobody reads what it points to", async () => {
      const copy = await copyOfExport();
      const read: string[] = [];

      await symlink("awcms_ssk_units.csv", path.join(copy, "tables/link.csv"));

      expect(
        (await verifyExportDirectory(copy, (name) => read.push(name))).issues
      ).toEqual([{ path: "tables/link.csv", problem: "not a regular file" }]);
      expect(read).not.toContain("tables/link.csv");
    });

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

    test("a folder of an earlier format version still verifies with the tables of its time; a later one without them does not", async () => {
      const copy = await copyOfExport();
      const manifestPath = path.join(copy, "manifest.json");
      const manifest = JSON.parse(
        await readFile(manifestPath, "utf8")
      ) as ExitManifest;

      expect(manifest.formatVersion).toBe(4);

      const issuesAs = async (formatVersion: number) => {
        await writeFile(
          manifestPath,
          JSON.stringify({ ...manifest, formatVersion })
        );
        await rewriteChecksums(copy);

        return (await verifyExportDirectory(copy)).issues;
      };

      await rm(path.join(copy, "logos"), { recursive: true });

      for (const [version, added] of [
        [4, "awcms_ssk_logos"],
        [3, "awcms_ssk_budget_codes"]
      ] as const) {
        await rm(path.join(copy, `tables/${added}.csv`));
        manifest.tables = manifest.tables.filter(
          (table) => table.table !== added
        );
        expect(await issuesAs(version - 1)).toEqual([]);
        expect(await issuesAs(version)).toEqual([
          {
            path: "manifest.json",
            problem: "the tables are not those of this format version"
          }
        ]);
      }
    });

    test("a changed logo, a missing one and one that no row names are found, although the checksum list agrees with them", async () => {
      const copy = await copyOfExport();
      const [changed, missing] = (await walk(copy)).filter((name) =>
        name.startsWith("logos/")
      );
      const stray = `logos/${randomUUID()}.png`;

      await writeFile(path.join(copy, changed!), pngImage(60, 72, [1, 2, 3]));
      await rm(path.join(copy, missing!));
      await writeFile(path.join(copy, stray), FIRST_REGION);
      await rewriteChecksums(copy);

      const { issues } = await verifyExportDirectory(copy);

      expect(issues).toHaveLength(3);
      expect(issues).toContainEqual({
        path: changed!,
        problem: "the picture does not match the recorded SHA-256"
      });
      expect(issues).toContainEqual({
        path: missing!,
        problem: "the picture is missing"
      });
      expect(issues).toContainEqual({
        path: stray,
        problem: "present but not described by the manifest"
      });
    });

    test("a letter and an original that were changed or are missing are found, although the checksum list agrees with them", async () => {
      const copy = await copyOfExport();
      const names = await walk(copy);
      const letter = names.find((name) =>
        name.startsWith("snapshots/documents/")
      )!;
      const original = names.find((name) => name.startsWith("files/"))!;

      // One more line break: the letter still says the same, but it is not the file that was written.
      await appendFile(path.join(copy, letter), "\n");
      await appendFile(path.join(copy, original), "\n");
      await rewriteChecksums(copy);
      expect((await verifyExportDirectory(copy)).issues).toEqual([
        { path: letter, problem: "the SHA-256 differs from the manifest" },
        {
          path: original,
          problem: "the signed original does not match the recorded SHA-256"
        }
      ]);

      await rm(path.join(copy, letter));
      await rm(path.join(copy, original));
      await rewriteChecksums(copy);
      expect((await verifyExportDirectory(copy)).issues).toEqual([
        { path: letter, problem: "the snapshot file is missing" },
        { path: original, problem: "the signed original is missing" }
      ]);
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

      await expect(run(out)).rejects.toMatchObject({ code: "output_exists" });
      expect(await readFile(out, "utf8")).toBe("mine");
      expect(await readdir(base)).toEqual(["taken"]);
    });

    test("a missing parent folder is refused before anything is read", async () => {
      const base = await scratchDir();

      await expect(
        run(path.join(base, "no", "such", "export"))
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

      await expect(run(out, { store: broken.store })).rejects.toBeInstanceOf(
        ExitExportError
      );
      expect(await readdir(base)).toEqual([]);

      const failed = await auditRows("ssk.export.failed");

      expect(failed.length).toBe(before + 1);
      expect(failed.at(-1)!.attributes).toEqual({
        operationId: "sskExport",
        reason: "store_unavailable"
      });
    });

    test("stopped halfway, it removes the folder it had begun and leaves a failed row", async () => {
      const base = await scratchDir();
      const stop = new AbortController();
      const before = (await auditRows()).length;
      let begun: string[] = [];

      await expect(
        run(path.join(base, "export"), {
          signal: stop.signal,
          store: {
            ...store.store,
            async get(key, maxBytes) {
              begun = await readdir(path.join(base, "export.partial"));
              stop.abort();

              return store.store.get(key, maxBytes);
            }
          }
        })
      ).rejects.toMatchObject({ code: "interrupted" });
      expect(begun).toContain("tables");
      expect(await readdir(base)).toEqual([]);
      expect(
        (await auditRows())
          .slice(before)
          .map((row) => [row.action, row.attributes.reason])
      ).toEqual([
        ["ssk.export.started", undefined],
        ["ssk.export.failed", "interrupted"]
      ]);
    });

    test("stopped while it checks its folder, it does not read the rest first", async () => {
      const base = await scratchDir();
      const list = path.join(base, "export.partial", "SHA256SUMS");
      let looks = 0;
      // The list is the last file written. The stop comes at the second look after it.
      const signal = {
        get aborted() {
          looks += existsSync(list) ? 1 : 0;

          return looks > 1;
        }
      } as AbortSignal;

      await expect(
        run(path.join(base, "export"), { signal })
      ).rejects.toMatchObject({ code: "interrupted" });
      expect(looks).toBe(2);
      expect(await readdir(base)).toEqual([]);
    });

    test("TST-036-6: a folder that cannot be removed is named to the operator and marked in the audit", async () => {
      const base = await scratchDir();
      const left = path.join(base, "export.partial");
      const before = (await auditRows()).length;

      try {
        await expect(
          run(path.join(base, "export"), {
            store: {
              ...store.store,
              async get() {
                // As on a volume that no longer takes writes: nothing in there can go.
                await chmod(path.join(left, "tables"), 0o500);

                throw new SskFileStoreError("unavailable", "down");
              }
            }
          })
        ).rejects.toMatchObject({
          code: "folder_left",
          message: expect.stringContaining(left)
        });
      } finally {
        await chmod(path.join(left, "tables"), 0o700);
      }

      expect(
        (await auditRows())
          .slice(before)
          .map((row) => [row.action, row.attributes])
      ).toEqual([
        ["ssk.export.started", expect.anything()],
        [
          "ssk.export.failed",
          {
            operationId: "sskExport",
            reason: "store_unavailable",
            status: "folder_left"
          }
        ]
      ]);
    });

    test("a failure that the audit does not take is told to the operator", async () => {
      const base = await scratchDir();
      const admin = getAdminSql();
      const before = (await auditRows()).length;

      await admin.unsafe(`
        CREATE FUNCTION refuse_failed_exports() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$;
        CREATE TRIGGER refuse_failed_exports BEFORE INSERT ON awcms_audit_events
        FOR EACH ROW WHEN (NEW.action = 'ssk.export.failed')
        EXECUTE FUNCTION refuse_failed_exports();
      `);

      try {
        await expect(
          run(path.join(base, "export"), {
            store: {
              ...store.store,
              async get() {
                throw new SskFileStoreError("unavailable", "down");
              }
            }
          })
        ).rejects.toMatchObject({
          code: "not_audited",
          message: expect.stringContaining("nothing of it was kept"),
          cause: { code: "store_unavailable" }
        });
      } finally {
        await admin.unsafe("DROP FUNCTION refuse_failed_exports() CASCADE");
      }

      expect(await readdir(base)).toEqual([]);
      expect(
        (await auditRows()).slice(before).map((row) => row.action)
      ).toEqual(["ssk.export.started"]);
    });

    test("an inactive tenant is not exported and nothing is written", async () => {
      await getAdminSql()`UPDATE awcms_tenants SET status = 'suspended' WHERE id = ${TENANT_B}`;

      const base = await scratchDir();

      await expect(
        run(path.join(base, "export"), {
          tenantId: TENANT_B,
          operatorId: foreignUser
        })
      ).rejects.toMatchObject({ code: "tenant_not_active" });
      expect(await readdir(base)).toEqual([]);
    });

    test("a missing original makes the run partial and the manifest names it", async () => {
      const out = path.join(await scratchDir(), "export");
      const result = await run(out, { store: memoryStore().store });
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
      const result = await run(out, { store: altered.store });

      expect(result.status).toBe("partial");
      expect(result.counts.filesMismatched).toBe(1);
      expect((await walk(out)).some((name) => name.endsWith(".pdf"))).toBe(
        false
      );
    });
  });

  describe("content that differs from its recorded fingerprint", () => {
    // Past the guards that make these rows immutable, as only the database's owner can.
    const write = (table: string, column: string, id: string, text: string) =>
      getAdminSql().begin(async (tx) => {
        await tx.unsafe("SET LOCAL session_replication_role = 'replica'");
        await tx.unsafe(
          `UPDATE ${table} SET ${column} = $1::text::jsonb WHERE id = $2::uuid`,
          [text, id]
        );
      });

    test("a letter and the costs of a round changed after the fact make the run partial, and the check names both", async () => {
      const [letter] = (await getAdminSql()`
        SELECT id, content_snapshot::text AS text FROM awcms_ssk_documents
        WHERE id = ${documentB}::uuid
      `) as { id: string; text: string }[];
      const [part] = (await getAdminSql()`
        SELECT id, round_id, content::text AS text FROM awcms_ssk_duty_order_round_parts
        WHERE tenant_id = ${TENANT} AND part_kind = 'costs'
          AND jsonb_array_length(content -> 'lines') > 0
      `) as { id: string; round_id: string; text: string }[];
      const changed = (text: string) =>
        JSON.stringify({ ...JSON.parse(text), changed: true });

      try {
        await write(
          "awcms_ssk_documents",
          "content_snapshot",
          letter!.id,
          changed(letter!.text)
        );
        await write(
          "awcms_ssk_duty_order_round_parts",
          "content",
          part!.id,
          changed(part!.text)
        );

        const { out, result } = await exportTo({ status: "partial" });
        const verification = await verifyExportDirectory(out);

        expect(result.counts.snapshotsMismatched).toBe(2);
        expect(verification.ok).toBe(false);
        expect(
          verification.issues.every((issue) => issue.contentMismatch)
        ).toBe(true);
        expect(verification.issues.map((issue) => issue.path).sort()).toEqual(
          [
            `snapshots/documents/${letter!.id}.json`,
            `snapshots/rounds/${part!.round_id}.json`
          ].sort()
        );
      } finally {
        await write(
          "awcms_ssk_documents",
          "content_snapshot",
          letter!.id,
          letter!.text
        );
        await write(
          "awcms_ssk_duty_order_round_parts",
          "content",
          part!.id,
          part!.text
        );
      }

      await exportTo({ status: "complete" });
    });
  });

  describe("the operator and the audit (REQ-036)", () => {
    test("TST-036-4: an export writes a started and a finished row that name the operator by id, with codes and counts only", async () => {
      const before = (await auditRows()).length;
      const { out } = await exportTo();
      const manifest = await readManifest(out);
      const rows = (await auditRows()).slice(before);

      expect(rows.map((row) => row.action)).toEqual([
        "ssk.export.started",
        "ssk.export.finished"
      ]);

      for (const row of rows) {
        expect(row.actor_tenant_user_id).toBe(world.users.operatorDinas);
        expect(row.resource_type).toBe("ssk_export");
        expect(row.resource_id).toBe(manifest.exportId);
        expect(row.severity).toBe("info");
        for (const key of Object.keys(row.attributes)) {
          expect(["operationId", "scope", "status", "count"]).toContain(key);
        }
        const {
          actor_tenant_user_id: _id,
          resource_id: _export,
          ...rest
        } = row;

        expect(JSON.stringify(rest)).not.toMatch(
          /Pegawai|Pejabat|Operator|Pelaksana/
        );
        expect(JSON.stringify(rest)).not.toMatch(/\d{8,}/);
      }

      expect(rows[1]!.attributes).toEqual({
        operationId: "sskExport",
        scope: "full_costs_and_employee_numbers",
        status: "complete",
        count: EXIT_TABLES.length
      });
    });

    test("TST-036-3: an id that is no active user of the tenant stops the export before anything is read, and leaves a failed row that names nobody", async () => {
      const refused = async (operatorId: string) => {
        const base = await scratchDir();
        const before = (await auditRows()).length;

        await expect(
          run(path.join(base, "export"), { operatorId })
        ).rejects.toMatchObject({ code: "operator_not_valid" });
        expect(await readdir(base)).toEqual([]);

        const rows = (await auditRows()).slice(before);

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          action: "ssk.export.failed",
          severity: "warning",
          actor_tenant_user_id: null,
          attributes: { operationId: "sskExport", reason: "operator_not_valid" }
        });
      };

      for (const id of ["", "operator", randomUUID(), foreignUser]) {
        await refused(id);
      }

      const user = world.users.pltKadis;

      for (const [column, held, other] of [
        ["status", "active", "inactive"],
        ["principal_kind", "user", "delegated"]
      ]) {
        const set = (value: string) =>
          getAdminSql().unsafe(
            `UPDATE awcms_tenant_users SET ${column} = $1 WHERE id = $2::uuid`,
            [value, user]
          );

        try {
          await set(other!);
          await refused(user);
        } finally {
          await set(held!);
        }
      }
    });

    test("an operator deactivated while the export runs ends it without a folder", async () => {
      const operator = world.users.operatorDinas;
      const set = (status: string) =>
        getAdminSql()`UPDATE awcms_tenant_users SET status = ${status} WHERE id = ${operator}::uuid`;
      const base = await scratchDir();
      const before = (await auditRows()).length;

      try {
        await expect(
          run(path.join(base, "export"), {
            store: {
              ...store.store,
              async get(key, maxBytes) {
                await set("inactive");

                return store.store.get(key, maxBytes);
              }
            }
          })
        ).rejects.toThrow(/row-level security/);
      } finally {
        await set("active");
      }

      expect(await readdir(base)).toEqual([]);

      const rows = (await auditRows()).slice(before);

      expect(rows.map((row) => [row.action, row.actor_tenant_user_id])).toEqual(
        [
          ["ssk.export.started", operator],
          ["ssk.export.failed", null]
        ]
      );
    });

    test("the database itself refuses an audit row of the role that is not one of an export by such an operator", async () => {
      const kept = "kept until here";
      const insert = (change: Record<string, unknown>) =>
        refusalOf(() =>
          exportSql.begin(async (tx) => {
            await tx.unsafe(`SET LOCAL app.current_tenant_id = '${TENANT}'`);

            const row = {
              tenant_id: TENANT,
              actor_tenant_user_id: world.users.operatorDinas,
              actor_tenant_id: null,
              module_key: "ssk",
              action: "ssk.export.started",
              resource_type: "ssk_export",
              message: "SSK exit export started",
              ...change
            };

            await tx`INSERT INTO awcms_audit_events ${tx(row)}`;
            throw new Error(kept);
          })
        );

      expect(await insert({})).toBe(kept);
      expect(
        await insert({
          action: "ssk.export.failed",
          actor_tenant_user_id: null
        })
      ).toBe(kept);

      for (const change of [
        { actor_tenant_user_id: null },
        { actor_tenant_user_id: foreignUser },
        { action: "ssk.document.issued" },
        { module_key: "identity_access" },
        { resource_type: "ssk_document" },
        { actor_tenant_id: TENANT_B },
        { tenant_id: TENANT_B }
      ]) {
        expect(await insert(change)).toMatch(/row-level security/);
      }
    });
  });

  describe("the command itself, with the environment of the jobs-dedicated service", () => {
    const start = (args: string[], env: Record<string, string>) =>
      Bun.spawn(["bun", ...args], {
        cwd: path.join(import.meta.dir, "../.."),
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          // Blank, as that service sets them: a shared login is withheld, not absent.
          DATABASE_URL: "",
          WORKER_DATABASE_URL: "",
          SETUP_DATABASE_URL: "",
          ...env
        },
        stdout: "pipe",
        stderr: "pipe"
      });

    async function ended(child: ReturnType<typeof start>) {
      const [stdout, stderr] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text()
      ]);

      return { code: await child.exited, output: stdout + stderr };
    }

    const command = (args: string[], env: Record<string, string>) =>
      ended(start(args, env));

    test("it refuses without an operator, next to a shared login and with a wrong password, and otherwise writes a folder its own check accepts", async () => {
      const files = await scratchDir();
      const base = await scratchDir();
      const out = path.join(base, "export");
      const onDisk = createFilesystemFileStore(files)!;

      for (const [key, bytes] of store.objects) {
        await onDisk.put(key, bytes);
      }

      const env = {
        SSK_EXPORT_DATABASE_URL: exportUrl,
        SSK_FILE_STORE_DIR: files
      };
      const script = [
        "scripts/ssk-export.ts",
        `--tenant-id=${TENANT}`,
        `--out=${out}`
      ];
      const operator = `--operator-id=${world.users.operatorDinas}`;
      const wrong = new URL(exportUrl);

      wrong.password = randomUUID();

      const [nobody, shared, stranger] = await Promise.all([
        command(script, env),
        command([...script, operator], { ...env, DATABASE_URL: exportUrl }),
        command([...script, operator], {
          ...env,
          SSK_EXPORT_DATABASE_URL: wrong.toString()
        })
      ]);

      expect(nobody.code).toBe(64);
      expect(nobody.output).toContain("--operator-id");

      for (const refused of [shared, stranger]) {
        expect(refused.code).toBe(1);
        expect(refused.output).toContain("REFUSED");
      }

      expect(await readdir(base)).toEqual([]);

      const done = await command([...script, operator], env);

      expect(done.output).toContain("ssk:export complete");
      expect(done.code).toBe(0);

      const checked = await command(
        ["scripts/ssk-export-verify.ts", `--dir=${out}`],
        {}
      );

      expect(checked.output).toContain("ssk:export:verify OK");
      expect(checked.code).toBe(0);

      for (const { output } of [nobody, shared, stranger, done]) {
        expect(output).not.toContain(new URL(exportUrl).password);
        expect(output).not.toContain(wrong.password);
      }
    });

    test("started while another export runs, it writes nothing and does not end like a complete one", async () => {
      const base = await scratchDir();
      const before = (await auditRows()).length;
      // What a running export holds, under the name of its job.
      const other = await acquireAdvisoryLock(getAdminSql(), "ssk:export");

      expect(other).not.toBeNull();

      try {
        const { code, output } = await command(
          [
            "scripts/ssk-export.ts",
            `--tenant-id=${TENANT}`,
            `--operator-id=${world.users.operatorDinas}`,
            `--out=${path.join(base, "export")}`
          ],
          {
            SSK_EXPORT_DATABASE_URL: exportUrl,
            SSK_FILE_STORE_DIR: await scratchDir()
          }
        );

        expect(output).toContain("ssk:export (skipped, ");
        expect(code).toBe(1);
      } finally {
        await other?.release();
      }

      expect(await readdir(base)).toEqual([]);
      expect(await auditRows()).toHaveLength(before);
    });

    /** The command of this tenant's operator, writing `<base>/export`. */
    const exporting = (
      base: string,
      files: string,
      env: Record<string, string> = {}
    ) =>
      start(
        [
          "scripts/ssk-export.ts",
          `--tenant-id=${TENANT}`,
          `--operator-id=${world.users.operatorDinas}`,
          `--out=${path.join(base, "export")}`,
          `--json-output=${path.join(files, "telemetry.json")}`
        ],
        {
          SSK_EXPORT_DATABASE_URL: exportUrl,
          SSK_FILE_STORE_DIR: files,
          ...env
        }
      );

    /** What `look` finds, once it finds something; the command must not end before. */
    async function whileRunning<T>(
      child: ReturnType<typeof start>,
      look: () => Promise<T | undefined>
    ): Promise<T> {
      for (;;) {
        const found = await look();

        if (found !== undefined) {
          return found;
        }

        expect([child.exitCode, child.signalCode]).toEqual([null, null]);
        await Bun.sleep(50);
      }
    }

    /** Until the command waits for somebody who has locked `table`. */
    const waitsFor = (child: ReturnType<typeof start>, table: string) =>
      whileRunning(child, async () => {
        const [row] = (await getAdminSql()`
          SELECT count(*)::int AS n FROM pg_locks
          WHERE NOT granted AND relation = ${table}::regclass
        `) as { n: number }[];

        return row!.n > 0 || undefined;
      });

    /** Sends the signal, and returns when the job runner has reported the stop. */
    async function stop(
      child: ReturnType<typeof start>,
      files: string,
      signal: NodeJS.Signals
    ): Promise<void> {
      child.kill(signal);
      await whileRunning(
        child,
        async () => existsSync(path.join(files, "telemetry.json")) || undefined
      );
    }

    const auditSince = async (before: number) =>
      (await auditRows())
        .slice(before)
        .map((row) => [row.action, row.attributes.reason]);
    const STOPPED = [
      ["ssk.export.started", undefined],
      ["ssk.export.failed", "interrupted"]
    ];

    /**
     * Runs the command and holds it, on any machine, where it reads its first signed original:
     * its tables and letters are written by then. It goes on when `meanwhile` has ended.
     */
    async function heldAtAnOriginal(
      meanwhile: (held: {
        child: ReturnType<typeof start>;
        base: string;
        files: string;
      }) => Promise<void>,
      env: Record<string, string> = {}
    ) {
      const base = await scratchDir();
      const files = await scratchDir();
      const original = path.join(files, [...store.objects.keys()][0]!);

      // A pipe in the place of the original: who reads it waits until somebody has written.
      await mkdir(path.dirname(original), { recursive: true });
      expect((await Bun.$`mkfifo ${original}`).exitCode).toBe(0);

      const child = exporting(base, files, env);

      try {
        // Refused until the export has the other end open.
        const pipe = await whileRunning(child, () =>
          open(original, constants.O_WRONLY | constants.O_NONBLOCK).catch(
            () => undefined
          )
        );

        try {
          expect(await readdir(base)).toEqual(["export.partial"]);
          await meanwhile({ child, base, files });
        } finally {
          await pipe.close();
        }

        return { ...(await ended(child)), base };
      } finally {
        child.kill("SIGKILL");
      }
    }

    test("stopped by a signal, it ends only after its failed row is written", async () => {
      const base = await scratchDir();
      const before = (await auditRows()).length;
      const holder = new Bun.SQL(adminUrlForDatabase(EPHEMERAL_DATABASE_NAME), {
        max: 1
      });
      let child: ReturnType<typeof start> | undefined;

      try {
        // The lock holds the export in the middle of its reading, on any machine.
        await holder.begin(async (tx) => {
          await tx.unsafe(
            "LOCK TABLE awcms_ssk_document_files IN ACCESS EXCLUSIVE MODE"
          );
          child = exporting(base, await scratchDir());
          await waitsFor(child, "awcms_ssk_document_files");
          child.kill("SIGTERM");
          // Longer than the second it gives its connection to close.
          await Bun.sleep(2_500);
          expect(child.exitCode).toBeNull();
        });

        const { code, output } = await ended(child!);

        expect(code).toBe(1);
        expect(output).toContain("terminated");
      } finally {
        child?.kill();
        await holder.close({ timeout: 1 });
      }

      expect(await readdir(base)).toEqual([]);
      expect(await auditSince(before)).toEqual(STOPPED);
    });

    test("stopped when it has ended already, it keeps the folder and says so", async () => {
      const base = await scratchDir();
      const files = await scratchDir();
      const before = (await auditRows()).length;
      const [reading, ending] = [0, 1].map(
        () =>
          new Bun.SQL(adminUrlForDatabase(EPHEMERAL_DATABASE_NAME), { max: 1 })
      ) as [Bun.SQL, Bun.SQL];
      let child: ReturnType<typeof start> | undefined;

      try {
        await ending.begin(async (audit) => {
          await reading.begin(async (tx) => {
            await tx.unsafe(
              "LOCK TABLE awcms_ssk_document_files IN ACCESS EXCLUSIVE MODE"
            );
            child = exporting(base, files);
            await waitsFor(child, "awcms_ssk_document_files");
            await audit.unsafe(
              "LOCK TABLE awcms_audit_events IN EXCLUSIVE MODE"
            );
          });

          // It reads on, checks its folder, and then waits to write its finished row.
          await waitsFor(child!, "awcms_audit_events");
          await stop(child!, files, "SIGINT");
        });

        const { code, output } = await ended(child!);
        const out = path.join(base, "export");

        expect(code).toBe(1);
        expect(output).toContain(
          `had already ended: its folder is kept, ${out}`
        );
        expect(await readdir(base)).toEqual(["export"]);
        expect((await verifyExportDirectory(out)).ok).toBe(true);
      } finally {
        child?.kill("SIGKILL");
        await Promise.all(
          [reading, ending].map((sql) => sql.close({ timeout: 1 }))
        );
      }

      expect(await auditSince(before)).toEqual([
        ["ssk.export.started", undefined],
        ["ssk.export.finished", undefined]
      ]);
    });

    test("stopped, it names the folder at once, and again when it could not remove it", async () => {
      const before = (await auditRows()).length;
      let left = "";

      try {
        const { code, output } = await heldAtAnOriginal(
          async ({ child, base, files }) => {
            left = path.join(base, "export.partial");
            // As on a volume that no longer takes writes: nothing in there can go.
            await chmod(path.join(left, "tables"), 0o500);
            await stop(child, files, "SIGINT");
          }
        );

        expect(code).toBe(1);
        expect(output).toContain(`is stopping. Its folder is ${left}.`);
        expect(output).toContain(`could not be removed: ${left}.`);
      } finally {
        await chmod(path.join(left, "tables"), 0o700);
      }

      expect((await auditRows()).slice(before).at(-1)!.attributes).toEqual({
        operationId: "sskExport",
        reason: "interrupted",
        status: "folder_left"
      });
    });

    test("no other export starts while a stopped one still has its folder", async () => {
      const before = (await auditRows()).length;
      const preload = path.join(await scratchDir(), "impatient.ts");

      // What the runner waits by default for a stopped job, cut short.
      await writeFile(
        preload,
        `const wait = globalThis.setTimeout;
        globalThis.setTimeout = ((run, ms, ...rest) =>
          wait(run, ms === ${DEFAULT_LOCK_RELEASE_GRACE_MS} ? 1 : ms, ...rest)) as typeof wait;`
      );

      const { base } = await heldAtAnOriginal(
        async ({ child, files }) => {
          await stop(child, files, "SIGINT");
          await Bun.sleep(300);

          const other = await acquireAdvisoryLock(getAdminSql(), "ssk:export");

          await other?.release();
          expect(other).toBeNull();
        },
        { BUN_OPTIONS: `--preload=${preload}` }
      );

      expect(await readdir(base)).toEqual([]);
      expect(await auditSince(before)).toEqual(STOPPED);
    });

    test("when the database is gone, it still says what became of the folder", async () => {
      const before = (await auditRows()).length;
      const admin = getAdminSql();
      let left = "";

      try {
        const { code, output } = await heldAtAnOriginal(async ({ base }) => {
          left = path.join(base, "export.partial");
          await chmod(path.join(left, "tables"), 0o500);
          await admin.unsafe(`ALTER ROLE ${SSK_EXPORT_ROLE_NAME} NOLOGIN`);
          await admin`
            SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity
            WHERE usename = ${SSK_EXPORT_ROLE_NAME}
          `;
        });

        expect(code).toBe(1);
        expect(output).toContain(
          `could not be removed: ${left}. It is confidential: remove it yourself. The audit could not record it.`
        );
      } finally {
        await admin.unsafe(`ALTER ROLE ${SSK_EXPORT_ROLE_NAME} LOGIN`);
        await chmod(path.join(left, "tables"), 0o700);
      }

      expect(await auditSince(before)).toEqual([
        ["ssk.export.started", undefined]
      ]);
    });

    // One Ctrl-C can arrive twice: the terminal signals the whole group, and `bun run` passes
    // it on once more. SIGQUIT is Ctrl-\, SIGTERM `docker stop`, SIGHUP a terminal that was lost.
    for (const signal of ["SIGINT", "SIGQUIT", "SIGTERM", "SIGHUP"] as const) {
      test(`TST-036-5: ${signal} twice while it writes leaves no folder and a failed row`, async () => {
        const before = (await auditRows()).length;
        const { code, output, base } = await heldAtAnOriginal(
          async ({ child, files }) => {
            // The runner reports the stop once it has let go of its signals.
            await stop(child, files, signal);
            child.kill(signal);
          }
        );

        expect(await readdir(base)).toEqual([]);
        expect(code).toBe(1);
        expect(output.match(/is stopping/g)).toHaveLength(1);
        expect(output).toContain("nothing of it was kept");
        expect(await auditSince(before)).toEqual(STOPPED);
      });
    }
  });
});
