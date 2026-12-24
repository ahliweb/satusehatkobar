/**
 * The operating signals of Satu Sehat Kobar against a real database (S1/25,
 * `docs/ssk/system-design.md` section 9).
 *
 * The collector runs as the real `awcms_worker` role of an ephemeral, fully migrated
 * database with FORCE row level security in force, so passing proves that the grants the
 * worker holds (sql/9027 columns, the audit trail, the domain event deliveries) are enough.
 * Time is injected, so a step is "late" by moving `now`, never by editing a row.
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
  issueDocuments,
  revokeDocument
} from "../../src/modules/ssk/application/document-issue";
import { scanPendingFilesForTenant } from "../../src/modules/ssk/application/file-scan";
import type { SskFileScanner } from "../../src/modules/ssk/application/file-scanner";
import {
  SskFileStoreError,
  type SskFileStore
} from "../../src/modules/ssk/application/file-store";
import { collectSskMetrics } from "../../src/modules/ssk/application/ssk-metrics";
import { uploadSignedFile } from "../support/ssk-signed-file";
import {
  SSK_METRIC_KEYS,
  evaluateMetrics
} from "../../src/modules/ssk/domain/ssk-metrics";
import { sha256Hex } from "../../src/modules/ssk/domain/signed-file";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT_B = "a1920000-0000-4000-8000-00000000000b";
const encoder = new TextEncoder();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

let world: ApprovalWorld;

function memoryStore(): SskFileStore {
  const objects = new Map<string, Uint8Array>();

  return {
    async put(key, bytes) {
      if (objects.has(key)) {
        throw new SskFileStoreError("exists", "taken");
      }

      objects.set(key, bytes);
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async remove(key) {
      objects.delete(key);
    }
  };
}

const cleanScanner: SskFileScanner = {
  name: "fake",
  async scan() {
    return { verdict: "clean" };
  }
};

const pdf = (label: string): Uint8Array =>
  encoder.encode(`%PDF-1.7\n% ${label}\ntrailer\n%%EOF\n`);

const collect = (tenantId = TENANT, now = new Date()) =>
  collectSskMetrics(getWorkerRoleSql(), tenantId, now);

/** An order without cost, approved and issued by the operator: the id of its letter. */
async function issueLetter(title?: string): Promise<string> {
  return getAdminSql().begin(async (tx) => {
    const issued = await readyOrder(
      tx,
      world.users.creatorBidang,
      world.units.bidang,
      [world.employments.execBidang],
      false,
      title
    );
    const first = await submit(
      tx,
      world.users.creatorBidang,
      issued.id,
      issued.rowVersion
    );

    if (first.outcome !== "ok") {
      throw new Error(`submit refused: ${JSON.stringify(first)}`);
    }

    await approveAllAs(tx, issued.id, [
      world.users.headBidang,
      world.users.sekretaris,
      world.users.kadis
    ]);

    const rows = (await tx`
      SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders WHERE id = ${issued.id}::uuid
    `) as { row_version: number }[];
    const ctx = await enter(
      tx,
      world.users.operatorDinas,
      "ssk.documents.publish"
    );
    const result = await issueDocuments(tx, ctx, issued.id, {
      datedOn: "2027-02-03",
      rowVersion: rows[0]!.row_version
    });

    if (result.outcome !== "ok") {
      throw new Error(`issue refused: ${JSON.stringify(result)}`);
    }

    return result.documents[0]!.id;
  });
}

/** The operator uploads the signed scan of a letter; it waits for the scanner. */
async function uploadScan(
  letter: string,
  label: string,
  store = memoryStore()
): Promise<void> {
  const bytes = pdf(label);

  await getAdminSql().begin(async (tx) => {
    const ctx = await enter(
      tx,
      world.users.operatorDinas,
      "ssk.documents.update"
    );
    const uploaded = await uploadSignedFile(tx, ctx, store, letter, {
      bytes,
      fileSha256: await sha256Hex(bytes)
    });

    if (uploaded.outcome !== "ok") {
      throw new Error(`upload refused: ${JSON.stringify(uploaded)}`);
    }
  });
}

async function insertAudit(
  tenantId: string,
  action: string,
  actor: string | null,
  at: Date,
  attributes: Record<string, unknown> = {}
) {
  await getAdminSql()`
    INSERT INTO awcms_audit_events
      (tenant_id, actor_tenant_user_id, module_key, action, resource_type, resource_id,
       severity, message, attributes, created_at)
    VALUES (${tenantId}::uuid, ${actor}::uuid, 'ssk', ${action}, 'ssk_duty_order', 'x',
            'warning', 'synthetic', ${attributes}::jsonb, ${at.toISOString()}::timestamptz)
  `;
}

async function insertDelivery(
  tenantId: string,
  status: "pending" | "delivered",
  at: Date
) {
  const [event] = (await getAdminSql()`
    INSERT INTO awcms_domain_events
      (tenant_id, event_type, event_version, aggregate_type, aggregate_id, order_key, producer_module)
    VALUES (${tenantId}::uuid, 'awcms.ssk.sample.recorded', '1.0', 'sample', gen_random_uuid(), 'k', 'ssk')
    RETURNING id, event_sequence
  `) as { id: string; event_sequence: string }[];

  await getAdminSql()`
    INSERT INTO awcms_domain_event_deliveries
      (tenant_id, event_id, event_sequence, event_type, event_version, order_key, consumer_name,
       status, created_at)
    VALUES (${tenantId}::uuid, ${event!.id}::uuid, ${event!.event_sequence}, 'awcms.ssk.sample.recorded',
            '1.0', 'k', 'ssk.sample_consumer', ${status}, ${at.toISOString()}::timestamptz)
  `;
}

suite("ssk operating signals (S1/25)", () => {
  let documentId = "";

  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();

    if (!workerRoleActivated) {
      throw new Error(
        "awcms_worker is not activated; the signals cannot be tested"
      );
    }

    world = await seedApprovalWorld();

    for (const documentType of ["st", "spd"]) {
      await seedPublishedTemplate(getAdminSql(), {
        tenantId: TENANT,
        drafter: world.users.auditor,
        publisher: world.users.kadis,
        documentType,
        effectiveFrom: "2026-01-01",
        blocks: [
          { kind: "letterhead" },
          { kind: "heading", text: "SURAT" },
          { kind: "field", placeholder: "document.number" },
          { kind: "members" },
          { kind: "signature" }
        ],
        signerTitle: documentType === "spd" ? "Pejabat Pembuat Komitmen" : null
      });
    }

    await seedOfficeHolder(
      world.units.d0,
      world.users.plhBidang,
      world.users.auditor,
      "commitment_officer"
    );

    // One order issued as a letter, whose signed scan is uploaded and still pending, and
    // one order submitted and waiting at its first step.
    documentId = await issueLetter();

    await getAdminSql().begin(async (tx) => {
      const waiting = await readyOrder(
        tx,
        world.users.creatorBidang,
        world.units.bidang,
        [world.employments.execBidang],
        false,
        "Supervisi menunggu Contoh"
      );
      const sent = await submit(
        tx,
        world.users.creatorBidang,
        waiting.id,
        waiting.rowVersion
      );

      if (sent.outcome !== "ok") {
        throw new Error(`submit refused: ${JSON.stringify(sent)}`);
      }
    });

    await uploadScan(documentId, "tst-metrics");

    await getAdminSql()`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${TENANT_B}, 'ssk-metrics-b', 'ssk-metrics-b Name', 'ssk-metrics-b Legal', 'active', 'en', 'light')
    `;
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  test("a quiet world: one step waiting, one scan pending, nothing alerts", async () => {
    const now = new Date();
    const snapshot = await collect(TENANT, now);

    expect(snapshot).toMatchObject({
      openSteps: 1,
      lateOpenSteps: 0,
      pendingScans: 1,
      pendingOutbox: 0,
      oldestOutboxAgeSeconds: 0,
      memberConflictsLastWeek: 0,
      accessDeniedMaxPerUser: 0,
      accessDeniedUsersAtLimit: 0,
      ledgerDifference: 0
    });
    expect(evaluateMetrics(snapshot).alerts).toEqual([]);
    expect(Object.keys(snapshot).sort()).toEqual([...SSK_METRIC_KEYS].sort());
  });

  test("a step is late by the clock: two working days, then it alerts", async () => {
    const now = new Date();
    const inOneDay = await collect(TENANT, new Date(now.getTime() + DAY));
    const later = await collect(TENANT, new Date(now.getTime() + 10 * DAY));

    expect(inOneDay.lateOpenSteps).toBe(0);
    expect(later.lateOpenSteps).toBe(1);
    expect(later.oldestOpenStepAgeSeconds).toBeGreaterThanOrEqual(
      10 * 86400 - 5
    );
    expect(evaluateMetrics(later).alerts).toContain("step_late");
  });

  test("a signed scan that waits past 15 minutes alerts, and a clean scan clears it", async () => {
    const now = new Date();
    const waiting = await collect(
      TENANT,
      new Date(now.getTime() + 16 * MINUTE)
    );

    expect(waiting.pendingScans).toBe(1);
    expect(waiting.oldestPendingScanAgeSeconds).toBeGreaterThan(900);
    expect(evaluateMetrics(waiting).alerts).toContain("scan_pending");
    expect(
      evaluateMetrics(
        await collect(TENANT, new Date(now.getTime() + 5 * MINUTE))
      ).alerts
    ).not.toContain("scan_pending");

    // The scanner runs: the file is judged and no longer waits.
    const store = memoryStore();
    const files = (await getAdminSql()`
      SELECT storage_key FROM awcms_ssk_document_files WHERE document_id = ${documentId}::uuid
    `) as { storage_key: string }[];

    await store.put(files[0]!.storage_key, pdf("tst-metrics"));
    await scanPendingFilesForTenant(getWorkerRoleSql(), TENANT, {
      store,
      scanner: cleanScanner
    });

    const cleared = await collect(
      TENANT,
      new Date(now.getTime() + 16 * MINUTE)
    );

    expect(cleared.pendingScans).toBe(0);
    expect(cleared.oldestPendingScanAgeSeconds).toBe(0);
  });

  test("an old delivery alerts past 10 minutes and a delivered one does not count", async () => {
    const now = new Date();

    await insertDelivery(
      TENANT,
      "pending",
      new Date(now.getTime() - 11 * MINUTE)
    );
    await insertDelivery(
      TENANT,
      "delivered",
      new Date(now.getTime() - 3 * DAY)
    );

    const snapshot = await collect(TENANT, now);

    expect(snapshot.pendingOutbox).toBe(1);
    expect(snapshot.oldestOutboxAgeSeconds).toBeGreaterThanOrEqual(660);
    expect(snapshot.oldestOutboxAgeSeconds).toBeLessThan(700);
    expect(evaluateMetrics(snapshot).alerts).toContain("outbox_old");
  });

  test("member conflicts are counted over a week, only the submit refusal with that reason, and never alert", async () => {
    const now = new Date();
    const submitRefused = "ssk.duty_order.submit_refused";

    for (const days of [0.1, 2, 6.5]) {
      await insertAudit(
        TENANT,
        submitRefused,
        world.users.creatorBidang,
        new Date(now.getTime() - days * DAY),
        {
          reason: "member_conflict"
        }
      );
    }

    await insertAudit(
      TENANT,
      submitRefused,
      world.users.creatorBidang,
      new Date(now.getTime() - 8 * DAY),
      {
        reason: "member_conflict"
      }
    );
    await insertAudit(
      TENANT,
      submitRefused,
      world.users.creatorBidang,
      new Date(now.getTime() - DAY),
      {
        reason: "no_eligible_approver"
      }
    );

    const snapshot = await collect(TENANT, now);

    expect(snapshot.memberConflictsLastWeek).toBe(3);
    expect(evaluateMetrics(snapshot).alerts).not.toContain(
      "access_denied_burst"
    );
    expect(
      evaluateMetrics(snapshot).signals.some(
        (signal) => signal.id === ("member_conflicts" as string)
      )
    ).toBe(false);
  });

  test("refused reads: 20 by one user in 10 minutes alerts, 19 does not, and no user is named", async () => {
    const now = new Date();
    const denied = "ssk.duty_order.read_denied";

    for (let index = 0; index < 19; index += 1) {
      await insertAudit(
        TENANT,
        denied,
        world.users.creatorBidang,
        new Date(now.getTime() - index * 10_000)
      );
    }

    // Others, an older burst and a document refusal of the same user do not change the maximum.
    for (let index = 0; index < 5; index += 1) {
      await insertAudit(
        TENANT,
        denied,
        world.users.headBidang,
        new Date(now.getTime() - index * 10_000)
      );
    }

    for (let index = 0; index < 30; index += 1) {
      await insertAudit(
        TENANT,
        denied,
        world.users.kadis,
        new Date(now.getTime() - 11 * MINUTE - index * 1000)
      );
    }

    const below = await collect(TENANT, now);

    expect(below.accessDeniedMaxPerUser).toBe(19);
    expect(below.accessDeniedUsersAtLimit).toBe(0);
    expect(evaluateMetrics(below).alerts).not.toContain("access_denied_burst");

    await insertAudit(
      TENANT,
      "ssk.document.read_denied",
      world.users.creatorBidang,
      new Date(now.getTime() - 5_000)
    );

    const at = await collect(TENANT, now);

    expect(at.accessDeniedMaxPerUser).toBe(20);
    expect(at.accessDeniedUsersAtLimit).toBe(1);
    expect(evaluateMetrics(at).alerts).toContain("access_denied_burst");

    // What is reported holds counts and ages only: no id of a user, no name, no number.
    const text = JSON.stringify({ at, evaluation: evaluateMetrics(at) });

    for (const user of Object.values(world.users)) {
      expect(text).not.toContain(user);
    }

    expect(text).not.toMatch(/Pegawai|Pejabat|Operator|Pelaksana/);
    expect(text).not.toMatch(/\d{8,}/);
  });

  test("another tenant's rows are never counted", async () => {
    const now = new Date();

    for (let index = 0; index < 25; index += 1) {
      await insertAudit(
        TENANT_B,
        "ssk.duty_order.read_denied",
        null,
        new Date(now.getTime() - index * 1000)
      );
    }

    await insertDelivery(
      TENANT_B,
      "pending",
      new Date(now.getTime() - 2 * DAY)
    );

    const a = await collect(TENANT, now);
    const b = await collect(TENANT_B, now);

    expect(a.accessDeniedMaxPerUser).toBe(20);
    expect(a.pendingOutbox).toBe(1);
    expect(b).toMatchObject({
      accessDeniedMaxPerUser: 25,
      accessDeniedUsersAtLimit: 1,
      pendingOutbox: 1,
      openSteps: 0,
      pendingScans: 0,
      ledgerDifference: 0
    });
  });

  test("the number ledger: a number nobody holds, and a live letter whose number was voided, each count", async () => {
    const admin = getAdminSql();
    const [letter] = (await admin`
      SELECT n.id, n.sequence_id, n.unit_id, n.value
      FROM awcms_ssk_document_numbers n
      JOIN awcms_ssk_documents d ON d.tenant_id = n.tenant_id AND d.number_id = n.id
      WHERE n.tenant_id = ${TENANT}::uuid
      LIMIT 1
    `) as { id: string; sequence_id: string; unit_id: string; value: number }[];

    expect((await collect()).ledgerDifference).toBe(0);

    // A number taken and given to no letter: the counter moves and the number is written,
    // as an issuance does, but the letter never follows (the issuance is one transaction,
    // so this is what a defect in it, or an edit outside the application, would leave).
    await admin.begin(async (tx) => {
      const [counter] = (await tx`
        UPDATE awcms_ssk_number_sequences
        SET last_value = last_value + 1
        WHERE id = ${letter!.sequence_id}::uuid
        RETURNING last_value
      `) as { last_value: number }[];

      await tx`
        INSERT INTO awcms_ssk_document_numbers
          (tenant_id, sequence_id, unit_id, value, formatted, created_by)
        VALUES (${TENANT}::uuid, ${letter!.sequence_id}::uuid, ${letter!.unit_id}::uuid,
                ${counter!.last_value}, 'CONTOH/SINTETIK/500', ${world.users.operatorDinas}::uuid)
      `;
    });
    expect((await collect()).ledgerDifference).toBe(1);

    // The number of a letter that is still in force is voided. The database refuses it
    // (a number is void only with its revoked document), so the guard is switched off for
    // this one statement in this ephemeral database: what is shown is that the signal
    // would notice it if anything ever got past the guard.
    await admin.begin(async (tx) => {
      await tx.unsafe(
        "ALTER TABLE awcms_ssk_document_numbers DISABLE TRIGGER USER"
      );
      await tx`
        UPDATE awcms_ssk_document_numbers
        SET status = 'void', void_reason = 'synthetic void of a live letter', voided_at = now()
        WHERE id = ${letter!.id}::uuid
      `;
      await tx.unsafe(
        "ALTER TABLE awcms_ssk_document_numbers ENABLE TRIGGER USER"
      );
    });

    const snapshot = await collect();

    expect(snapshot.ledgerDifference).toBe(2);
    expect(evaluateMetrics(snapshot).alerts).toContain("ledger_mismatch");
  });

  test("TST-027-6: a replacement for a signed letter is waited for as well, and no longer once the letter is revoked", async () => {
    const letter = await issueLetter("Supervisi dicabut Contoh");
    const store = memoryStore();
    const later = new Date(Date.now() + 16 * MINUTE);

    await uploadScan(letter, "tst-metrics-signed", store);
    await scanPendingFilesForTenant(getWorkerRoleSql(), TENANT, {
      store,
      scanner: cleanScanner
    });
    expect((await collect(TENANT, later)).pendingScans).toBe(0);

    await uploadScan(letter, "tst-metrics-replacement", store);
    expect((await collect(TENANT, later)).pendingScans).toBe(1);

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

    const snapshot = await collect(TENANT, later);

    expect(snapshot).toMatchObject({
      pendingScans: 0,
      oldestPendingScanAgeSeconds: 0
    });
    expect(evaluateMetrics(snapshot).alerts).not.toContain("scan_pending");
  });

  test("a run writes nothing: no audit row, no row anywhere", async () => {
    const count = async () =>
      (
        (await getAdminSql()`
          SELECT (SELECT count(*) FROM awcms_audit_events)::int AS audit,
                 (SELECT count(*) FROM awcms_ssk_document_numbers)::int AS numbers,
                 (SELECT count(*) FROM awcms_domain_event_deliveries)::int AS deliveries
        `) as Record<string, number>[]
      )[0];
    const before = await count();

    await collect();
    await collect(TENANT_B);

    expect(await count()).toEqual(before);
  });
});
