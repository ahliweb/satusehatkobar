/**
 * The recorded rank, position and travel class of an employee (issue #249, REQ-078,
 * THR-002), database layer: `application/staff-position-directory.ts` and the policies
 * and guards of `sql/9029`, against a real PostgreSQL, as the least-privilege runtime
 * role with FORCE RLS in force. The raw statements are a writer that skips the API and
 * meets the second layer.
 *
 *   TST-078-2  a new position closes the one in force on its start day.
 *   TST-078-3  an entry with the same start day replaces the recorded one, which is
 *              voided and kept.
 *   TST-078-4  the administrator of another institution is refused by the application
 *              and, without it, by the database; so is the institution that recorded
 *              the position, once the person has moved.
 *   TST-078-5  the rank may be empty, the travel class may not.
 *   TST-078-6  after a transfer the former position does not count, and the new
 *              institution records its own.
 *   TST-078-8  the new institution records nothing for the days before the transfer.
 *
 * What the letters print of it (TST-078-1, -2, -6, -7) is in
 * `ssk-issuance-db.integration.test.ts`; the routes are in
 * `ssk-master-data-api.integration.test.ts`.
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
  getRuntimeSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import {
  dayAt,
  enter,
  fill,
  makeDraft,
  recordPosition,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  TENANT,
  transfer,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  listStaffPositions,
  type RecordPositionOutcome,
  type StaffPositionEntry
} from "../../src/modules/ssk/application/staff-position-directory";

const suite = integrationEnabled ? describe : describe.skip;

let world: ApprovalWorld;
let adminDinas = "";
let adminPkm = "";

type PositionRow = {
  id: string;
  unit_id: string;
  rank_grade: string | null;
  position_title: string;
  from_day: string;
  to_day: string | null;
  voided_by: string | null;
  created_by: string;
};

/** Every row of the person that the present request can read, in order. */
async function rowsOf(
  tx: Bun.SQL,
  employmentId: string
): Promise<PositionRow[]> {
  return (await tx`
    SELECT id, unit_id, rank_grade, position_title,
           to_char(effective_from, 'YYYY-MM-DD') AS from_day,
           to_char(effective_to, 'YYYY-MM-DD') AS to_day,
           voided_by, created_by
    FROM awcms_ssk_staff_positions
    WHERE tenant_id = ${TENANT} AND employment_id = ${employmentId}::uuid
    ORDER BY effective_from, voided_at NULLS LAST, position_title
  `) as PositionRow[];
}

/** What a row says and the days it covers. */
const span = (row: PositionRow) => [
  row.position_title,
  row.from_day,
  row.to_day,
  row.voided_by === null ? "counts" : "voided"
];

async function list(
  tx: Bun.TransactionSQL,
  by: string,
  over: Partial<Parameters<typeof listStaffPositions>[2]> = {}
): Promise<{ items: StaffPositionEntry[]; nextCursor: string | null }> {
  const ctx = await enter(tx, by, "ssk.units.manage");
  const result = await listStaffPositions(tx, ctx, {
    search: null,
    missing: false,
    cursor: null,
    limit: 50,
    ...over
  });

  if (result.outcome !== "ok") {
    throw new Error(`list refused: ${result.outcome}`);
  }

  return result;
}

/** A row written by hand, as a caller that skips the application would. */
function insertRaw(
  sp: Bun.TransactionSQL,
  input: {
    employmentId: string;
    unitId: string;
    by: string;
    from: string;
    travelClass?: string | null;
    voidedBy?: string | null;
  }
) {
  const travelClass = input.travelClass === undefined ? "C" : input.travelClass;
  const voidedBy = input.voidedBy ?? null;

  return sp`
    INSERT INTO awcms_ssk_staff_positions
      (tenant_id, employment_id, unit_id, position_title, travel_class,
       effective_from, created_by, voided_at, voided_by)
    VALUES (${TENANT}, ${input.employmentId}::uuid, ${input.unitId}::uuid, 'Jabatan Tulis Tangan',
            ${travelClass}::text, ${input.from}::date, ${input.by}::uuid,
            CASE WHEN ${voidedBy}::uuid IS NULL THEN NULL ELSE now() END, ${voidedBy}::uuid)
  `;
}

/** One entry in a request of its own, committed, for the tests with two requests. */
const entryOf =
  (by: string, employmentId: string, positionTitle: string, from: string) =>
  () =>
    withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
      recordPosition(tx, by, employmentId, {
        positionTitle,
        effectiveFrom: from
      })
    );

/**
 * Starts the entries while another connection holds the row of the employment, as the
 * personnel module does while it moves a person, and lets go once all of them wait for
 * it. `move` is what that connection writes before it commits.
 */
async function enteredWhileHeld(
  employmentId: string,
  entries: (() => Promise<RecordPositionOutcome>)[],
  move: (tx: Bun.TransactionSQL) => Promise<void> = async () => {}
): Promise<RecordPositionOutcome[]> {
  let answers: Promise<RecordPositionOutcome[]> | undefined;

  await getAdminSql().begin(async (tx) => {
    await tx`
      SELECT id FROM awcms_hr_employments WHERE id = ${employmentId}::uuid FOR UPDATE
    `;
    answers = Promise.all(entries.map((entry) => entry()));
    // Read below; a refusal before that must not end the test run.
    answers.catch(() => {});

    for (let tries = 0, waiting = 0; waiting < entries.length; tries += 1) {
      if (tries === 200) {
        throw new Error(
          "the entries do not wait for the row of the employment"
        );
      }

      await Bun.sleep(50);

      const [row] = (await getAdminSql()`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
      `) as { n: number }[];

      waiting = row!.n;
    }

    await move(tx);
  });

  return answers!;
}

suite("ssk staff positions: database layer (issue #249, REQ-078)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();
    adminDinas = (
      await seedPerson({
        name: "Admin Contoh 01",
        officeCode: "d0",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700031"
      })
    ).userId;
    adminPkm = (
      await seedPerson({
        name: "Admin Contoh 02",
        officeCode: "pkm",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700032"
      })
    ).userId;
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("recording a position", () => {
    test("TST-078-2: a new position closes the one in force on its start day, and a later one waits for its day", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const past = await dayAt(tx, -30);
        const today = await dayAt(tx, 0);
        const soon = await dayAt(tx, 10);
        const later = await dayAt(tx, 30);

        for (const [positionTitle, effectiveFrom] of [
          ["Jabatan Contoh 1", past],
          ["Jabatan Contoh 2", today],
          ["Jabatan Contoh 4", later]
        ] as const) {
          const written = await recordPosition(tx, adminDinas, person, {
            positionTitle,
            effectiveFrom
          });

          expect(written.outcome).toBe("ok");
        }

        // Between two recorded days: it runs until the next one begins.
        const between = await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Contoh 3",
          effectiveFrom: soon
        });

        expect(between).toMatchObject({
          outcome: "ok",
          entry: {
            employmentId: person,
            unitId: world.units.bidang,
            current: {
              positionTitle: "Jabatan Contoh 2",
              effectiveFrom: today,
              unitId: world.units.bidang
            },
            upcoming: {
              positionTitle: "Jabatan Contoh 3",
              effectiveFrom: soon
            }
          }
        });

        const rows = await rowsOf(tx, person);

        expect(rows.map(span)).toEqual([
          ["Jabatan Contoh 1", past, today, "counts"],
          ["Jabatan Contoh 2", today, soon, "counts"],
          ["Jabatan Contoh 3", soon, later, "counts"],
          ["Jabatan Contoh 4", later, null, "counts"]
        ]);
        expect(new Set(rows.map((row) => row.created_by))).toEqual(
          new Set([adminDinas])
        );
      });
    });

    test("TST-078-3: an entry with the same start day replaces the recorded one, which is voided and kept", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const today = await dayAt(tx, 0);

        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Salah Ketik"
        });

        const corrected = await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Contoh"
        });

        expect(corrected).toMatchObject({
          outcome: "ok",
          entry: { current: { positionTitle: "Jabatan Contoh" } }
        });

        const rows = await rowsOf(tx, person);

        expect(rows.map(span)).toEqual([
          ["Jabatan Salah Ketik", today, null, "voided"],
          ["Jabatan Contoh", today, null, "counts"]
        ]);
        expect(rows[0]!.voided_by).toBe(adminDinas);
      });
    });

    test("a day before a position that already began is refused, and nothing is written", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const began = await dayAt(tx, -5);

        await recordPosition(tx, adminDinas, person, { effectiveFrom: began });

        const refused = await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Lebih Lama",
          effectiveFrom: await dayAt(tx, -20)
        });

        expect(refused).toEqual({ outcome: "later_position" });
        expect((await rowsOf(tx, person)).map(span)).toEqual([
          ["Pengelola Program Contoh", began, null, "counts"]
        ]);
      });
    });

    test("TST-078-5: a person outside the civil service has no rank; the travel class is still required", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const written = await recordPosition(tx, adminDinas, person, {
          rankGrade: null
        });

        expect(written).toMatchObject({
          outcome: "ok",
          entry: { current: { rankGrade: null, travelClass: "C" } }
        });

        const raw = {
          employmentId: person,
          unitId: world.units.bidang,
          by: adminDinas,
          from: await dayAt(tx, 5)
        };

        await refusedInSavepoint(
          tx,
          (sp) => insertRaw(sp, { ...raw, travelClass: null }),
          /travel_class/
        );
        await refusedInSavepoint(
          tx,
          (sp) => insertRaw(sp, { ...raw, travelClass: "D" }),
          /class_check/
        );
      });
    });

    test("TST-078-6: after a transfer the former position does not count, and the new institution records its own", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const recorded = await dayAt(tx, -30);
        const moved = await dayAt(tx, -10);
        const planned = await dayAt(tx, 20);

        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan di Bidang",
          effectiveFrom: recorded
        });
        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Rencana di Bidang",
          effectiveFrom: planned
        });
        await transfer(tx, person, "pkm", moved);

        // Gone from the list of the former institution, not filled in at the new one.
        const search = "Pelaksana Contoh 01";

        expect((await list(tx, adminDinas, { search })).items).toEqual([]);

        const [found] = (await list(tx, adminPkm, { search, missing: true }))
          .items;

        expect(found).toMatchObject({
          employmentId: person,
          unitId: world.units.pkm,
          current: {
            positionTitle: "Jabatan di Bidang",
            unitId: world.units.bidang,
            unitName: "Kantor bidang"
          },
          upcoming: null
        });

        // The former institution has no say any more.
        expect(
          await recordPosition(tx, adminDinas, person, { effectiveFrom: moved })
        ).toEqual({ outcome: "employee_not_found" });

        const written = await recordPosition(tx, adminPkm, person, {
          positionTitle: "Jabatan di Puskesmas",
          effectiveFrom: moved
        });

        expect(written).toMatchObject({
          outcome: "ok",
          entry: {
            current: {
              positionTitle: "Jabatan di Puskesmas",
              unitId: world.units.pkm
            },
            upcoming: null
          }
        });

        const rows = await rowsOf(tx, person);

        expect(rows.map(span)).toEqual([
          ["Jabatan di Bidang", recorded, moved, "counts"],
          ["Jabatan di Puskesmas", moved, null, "counts"],
          ["Rencana di Bidang", planned, null, "voided"]
        ]);
        expect(rows[2]!.voided_by).toBe(adminPkm);
      });
    });

    test("TST-078-8: a day before the person came to the unit is refused, and the first day that is not is named", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const recorded = await dayAt(tx, -30);
        const moved = await dayAt(tx, -10);

        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan di Bidang",
          effectiveFrom: recorded
        });
        await transfer(tx, person, "pkm", moved);

        // It would void a position that was in force where the person worked then.
        expect(
          await recordPosition(tx, adminPkm, person, {
            effectiveFrom: await dayAt(tx, -11)
          })
        ).toEqual({ outcome: "before_transfer", since: moved });
        expect((await rowsOf(tx, person)).map(span)).toEqual([
          ["Jabatan di Bidang", recorded, null, "counts"]
        ]);
      });
    });

    test("back in a former unit, the position recorded there counts again, and the next one begins after the return", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const recorded = await dayAt(tx, -60);
        const returned = await dayAt(tx, -10);

        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan di Bidang",
          effectiveFrom: recorded
        });
        await transfer(tx, person, "pkm", await dayAt(tx, -30));
        await transfer(tx, person, "bidang", returned);

        const [found] = (
          await list(tx, adminDinas, { search: "Pelaksana Contoh 01" })
        ).items;

        expect(found).toMatchObject({
          unitId: world.units.bidang,
          current: {
            positionTitle: "Jabatan di Bidang",
            unitId: world.units.bidang
          }
        });
        expect(
          await recordPosition(tx, adminDinas, person, {
            effectiveFrom: await dayAt(tx, -20)
          })
        ).toEqual({ outcome: "before_transfer", since: returned });
        expect(
          await recordPosition(tx, adminDinas, person, {
            positionTitle: "Jabatan Sesudah Kembali",
            effectiveFrom: returned
          })
        ).toMatchObject({ outcome: "ok" });
        expect((await rowsOf(tx, person)).map(span)).toEqual([
          ["Jabatan di Bidang", recorded, returned, "counts"],
          ["Jabatan Sesudah Kembali", returned, null, "counts"]
        ]);
      });
    });

    test("two entries for one person at the same time follow each other, and exactly one is in force", async () => {
      const person = world.employments.execTu;

      try {
        const answers = await enteredWhileHeld(person, [
          entryOf(adminPkm, person, "Jabatan Contoh A", "2026-02-01"),
          entryOf(adminPkm, person, "Jabatan Contoh B", "2026-02-01")
        ]);

        expect(answers.map((answer) => answer.outcome)).toEqual(["ok", "ok"]);

        const rows = await rowsOf(getAdminSql(), person);

        expect(rows.map((row) => row.voided_by === null).sort()).toEqual([
          false,
          true
        ]);
      } finally {
        await getAdminSql()`
          DELETE FROM awcms_ssk_staff_positions WHERE employment_id = ${person}::uuid
        `;
      }
    });

    test("a transfer that is committed while an entry waits comes first: the entry is refused and nothing is written", async () => {
      // Their own person: this transfer stays.
      const { employmentId } = await seedPerson({
        name: "Pegawai Contoh 21",
        officeCode: "tu",
        roles: [],
        employeeNo: "99700041"
      });
      const today = await dayAt(getAdminSql(), 0);
      const answers = await enteredWhileHeld(
        employmentId,
        [entryOf(adminPkm, employmentId, "Jabatan Contoh", today)],
        (tx) => transfer(tx, employmentId, "bidang", today)
      );

      expect(answers).toEqual([{ outcome: "employee_not_found" }]);
      expect(await rowsOf(getAdminSql(), employmentId)).toEqual([]);
    });
  });

  describe("scope (THR-002)", () => {
    test("TST-078-4: the administrator of another institution is refused, by the application and by the database", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const today = await dayAt(tx, 0);

        await recordPosition(tx, adminDinas, person);

        expect(await recordPosition(tx, adminPkm, person)).toEqual({
          outcome: "employee_not_found"
        });

        // The same administrator, past the application.
        await enter(tx, adminPkm, "ssk.units.manage");
        expect(await rowsOf(tx, person)).toEqual([]);
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertRaw(sp, {
              employmentId: person,
              unitId: world.units.bidang,
              by: adminPkm,
              from: today
            }),
          /row-level security/
        );
        // Naming a unit of their own does not help: the person does not work there.
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertRaw(sp, {
              employmentId: person,
              unitId: world.units.pkm,
              by: adminPkm,
              from: today
            }),
          /POSITION_UNIT_MISMATCH/
        );

        const touched = (await tx`
          UPDATE awcms_ssk_staff_positions
          SET voided_at = now(), voided_by = ${adminPkm}::uuid
          WHERE employment_id = ${person}::uuid
          RETURNING id
        `) as unknown[];

        expect(touched).toEqual([]);

        await enter(tx, adminDinas, "ssk.units.manage");
        expect((await rowsOf(tx, person)).map(span)).toEqual([
          ["Pengelola Program Contoh", today, null, "counts"]
        ]);
      });
    });

    test("TST-078-4: once the person has moved, the former institution still reads what it recorded and can no longer end it", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;

        await recordPosition(tx, adminDinas, person, {
          effectiveFrom: await dayAt(tx, -30)
        });
        await transfer(tx, person, "pkm", await dayAt(tx, -10));
        await enter(tx, adminDinas, "ssk.units.manage");

        const before = await rowsOf(tx, person);
        const voided = (await tx`
          UPDATE awcms_ssk_staff_positions
          SET voided_at = now(), voided_by = ${adminDinas}::uuid
          WHERE employment_id = ${person}::uuid
          RETURNING id
        `) as unknown[];
        const closed = (await tx`
          UPDATE awcms_ssk_staff_positions
          SET effective_to = ${await dayAt(tx, 0)}::date
          WHERE employment_id = ${person}::uuid
          RETURNING id
        `) as unknown[];

        expect(before).toHaveLength(1);
        expect([voided.length, closed.length]).toEqual([0, 0]);
        expect(await rowsOf(tx, person)).toEqual(before);
      });
    });

    test("a DELETE meets no row, also for a role that got the grant by mistake", async () => {
      const attempt = getAdminSql().begin(async (tx) => {
        const person = world.employments.execBidang;

        await tx`GRANT DELETE ON awcms_ssk_staff_positions TO awcms_app`;
        await tx`SET LOCAL ROLE awcms_app`;
        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await recordPosition(tx, adminDinas, person);

        const deleted = (await tx`
          DELETE FROM awcms_ssk_staff_positions RETURNING id
        `) as unknown[];

        expect(deleted).toHaveLength(0);
        expect(await rowsOf(tx, person)).toHaveLength(1);

        throw new Rollback("rollback");
      });

      await expect(attempt).rejects.toBeInstanceOf(Rollback);
    });

    test("a position is written in the caller's own name, and never deleted", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;

        await recordPosition(tx, adminDinas, person);
        await refusedInSavepoint(
          tx,
          async (sp) =>
            insertRaw(sp, {
              employmentId: world.employments.headBidang,
              unitId: world.units.bidang,
              by: world.users.kadis,
              from: await dayAt(sp, 0)
            }),
          /row-level security/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`DELETE FROM awcms_ssk_staff_positions`,
          /permission denied/
        );
      });
    });

    test("without an acting user nothing is readable", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;

        await recordPosition(tx, adminDinas, person);
        await tx`SELECT set_config('ssk.actor_id', '', true)`;
        expect(await rowsOf(tx, person)).toEqual([]);
      });
    });

    test("a position is read by its owner and by whoever sees an order of that person, and by no other employee", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const readBy = async (userId: string) => {
          await enter(tx, userId, "ssk.duty_orders.read");

          return (await rowsOf(tx, person)).length;
        };

        await recordPosition(tx, adminDinas, person);
        expect(await readBy(world.users.execBidang)).toBe(1);
        expect(await readBy(world.users.creatorBidang)).toBe(0);
        expect(await readBy(world.users.creatorPkm)).toBe(0);

        // Named on an order, the person's position is part of what its creator reads.
        const draft = await makeDraft(
          tx,
          world.users.creatorBidang,
          world.units.bidang
        );

        await fill(tx, world.users.creatorBidang, draft.id, draft.rowVersion, [
          person
        ]);
        expect(await readBy(world.users.creatorBidang)).toBe(1);
        expect(await readBy(world.users.creatorPkm)).toBe(0);
      });
    });
  });

  describe("a recorded position never changes, it only ends", () => {
    test("the guards refuse every other write, also from the administrator in scope", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const past = await dayAt(tx, -30);
        const today = await dayAt(tx, 0);
        const soon = await dayAt(tx, 10);

        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Lama",
          effectiveFrom: past
        });
        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Salah Ketik"
        });
        await recordPosition(tx, adminDinas, person, {
          positionTitle: "Jabatan Kini"
        });

        const rows = await rowsOf(tx, person);
        const idOf = (title: string) =>
          rows.find((row) => row.position_title === title)!.id;
        const closed = idOf("Jabatan Lama");
        const voided = idOf("Jabatan Salah Ketik");
        const open = idOf("Jabatan Kini");

        const attempts: [
          string,
          (sp: Bun.TransactionSQL) => Promise<unknown>,
          RegExp
        ][] = [
          [
            "rewrite what it says",
            (sp) =>
              sp`UPDATE awcms_ssk_staff_positions SET rank_grade = 'Pembina (IV/a)' WHERE id = ${open}::uuid`,
            /POSITION_IMMUTABLE/
          ],
          [
            "move its start",
            (sp) =>
              sp`UPDATE awcms_ssk_staff_positions SET effective_from = ${past}::date WHERE id = ${open}::uuid`,
            /POSITION_IMMUTABLE/
          ],
          [
            "reopen a closed one",
            (sp) =>
              sp`UPDATE awcms_ssk_staff_positions SET effective_to = NULL WHERE id = ${closed}::uuid`,
            /POSITION_STATE/
          ],
          [
            "extend a closed one",
            (sp) =>
              sp`UPDATE awcms_ssk_staff_positions SET effective_to = ${soon}::date WHERE id = ${closed}::uuid`,
            /POSITION_STATE/
          ],
          [
            "bring back a voided one",
            (sp) =>
              sp`UPDATE awcms_ssk_staff_positions SET voided_at = NULL, voided_by = NULL WHERE id = ${voided}::uuid`,
            /POSITION_STATE/
          ],
          [
            "void and end at once",
            (sp) =>
              sp`
                UPDATE awcms_ssk_staff_positions
                SET voided_at = now(), voided_by = ${adminDinas}::uuid, effective_to = ${soon}::date
                WHERE id = ${open}::uuid
              `,
            /POSITION_STATE/
          ],
          [
            "void in the name of someone else",
            (sp) =>
              sp`
                UPDATE awcms_ssk_staff_positions
                SET voided_at = now(), voided_by = ${world.users.kadis}::uuid
                WHERE id = ${open}::uuid
              `,
            /POSITION_STATE/
          ],
          [
            "void as of another moment",
            (sp) =>
              sp`
                UPDATE awcms_ssk_staff_positions
                SET voided_at = now() - interval '1 day', voided_by = ${adminDinas}::uuid
                WHERE id = ${open}::uuid
              `,
            /POSITION_STATE/
          ],
          [
            "write one that is already voided",
            (sp) =>
              insertRaw(sp, {
                employmentId: person,
                unitId: world.units.bidang,
                by: adminDinas,
                from: soon,
                voidedBy: adminDinas
              }),
            /POSITION_VOID_ON_INSERT/
          ],
          [
            "write a second one for the same days",
            (sp) =>
              insertRaw(sp, {
                employmentId: person,
                unitId: world.units.bidang,
                by: adminDinas,
                from: soon
              }),
            /overlap_excl/
          ]
        ];

        for (const [, statement, expected] of attempts) {
          await refusedInSavepoint(tx, statement, expected);
        }

        expect((await rowsOf(tx, person)).map(span)).toEqual([
          ["Jabatan Lama", past, today, "counts"],
          ["Jabatan Salah Ketik", today, null, "voided"],
          ["Jabatan Kini", today, null, "counts"]
        ]);
      });
    });
  });

  describe("the list an administrator works through", () => {
    test("it holds the employees of the units in scope, by name, with the number masked", async () => {
      await rolledBack(async (tx) => {
        const { items, nextCursor } = await list(tx, adminDinas);
        const units = new Set<string>([
          world.units.d0,
          world.units.bidang,
          world.units.bidang2,
          world.units.sek
        ]);

        expect(nextCursor).toBeNull();
        expect(items.length).toBeGreaterThan(5);
        expect(items.every((item) => units.has(item.unitId))).toBe(true);
        expect(
          items.find((item) => item.name === "Pelaksana Contoh 01")
        ).toEqual({
          employmentId: world.employments.execBidang,
          name: "Pelaksana Contoh 01",
          nipMasked: `${"•".repeat(14)}0101`,
          unitId: world.units.bidang,
          unitName: "Kantor bidang",
          jobTitle: "Pengelola Program Contoh",
          current: null,
          upcoming: null
        });
        expect(JSON.stringify(items)).not.toContain("990000000000000101");

        const pkm = (await list(tx, adminPkm)).items.map((item) => item.name);

        expect(pkm).toContain("Pelaksana Contoh 02");
        expect(pkm).not.toContain("Pelaksana Contoh 01");
      });
    });

    test("pages follow each other without a gap or a repeat, and a bad cursor is named", async () => {
      await rolledBack(async (tx) => {
        const all = (await list(tx, adminDinas)).items.map(
          (item) => item.employmentId
        );
        const paged: string[] = [];
        let cursor: string | null = null;

        do {
          const page = await list(tx, adminDinas, { limit: 3, cursor });

          expect(page.items.length).toBeLessThanOrEqual(3);
          paged.push(...page.items.map((item) => item.employmentId));
          cursor = page.nextCursor;
        } while (cursor !== null);

        expect(paged).toEqual(all);

        const ctx = await enter(tx, adminDinas, "ssk.units.manage");

        expect(
          await listStaffPositions(tx, ctx, {
            search: null,
            missing: false,
            cursor: "bukan-kursor",
            limit: 10
          })
        ).toEqual({ outcome: "bad_cursor" });
      });
    });

    test("it is searched by name, wildcards are plain characters, and it can hold only those not filled in", async () => {
      await rolledBack(async (tx) => {
        const names = async (over: Parameters<typeof list>[2]) =>
          (await list(tx, adminPkm, over)).items.map((item) => item.name);

        expect(await names({ search: "pelaksana" })).toEqual([
          "Pelaksana Contoh 02",
          "Pelaksana Contoh 03",
          "Pelaksana Contoh 04"
        ]);
        expect(await names({ search: "%%" })).toEqual([]);

        await recordPosition(tx, adminPkm, world.employments.execTu);
        // One that begins later does not fill in the present.
        await recordPosition(tx, adminPkm, world.employments.execPustu, {
          effectiveFrom: await dayAt(tx, 10)
        });
        expect(await names({ search: "pelaksana", missing: true })).toEqual([
          "Pelaksana Contoh 02",
          "Pelaksana Contoh 04"
        ]);
      });
    });

    test("a person who left is not listed and cannot be recorded", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const today = await dayAt(tx, 0);

        await tx`
          UPDATE awcms_hr_employment_terms SET effective_to = ${today}::date
          WHERE employment_id = ${person}::uuid AND effective_to IS NULL
        `;
        await tx`
          INSERT INTO awcms_hr_employment_terms
            (tenant_id, employment_id, office_id, employment_type, status, effective_from)
          SELECT ${TENANT}, ${person}::uuid, o.id, 'permanent', 'terminated', ${today}::date
          FROM awcms_offices o
          WHERE o.tenant_id = ${TENANT} AND o.office_code = 'bidang'
        `;

        const { items } = await list(tx, adminDinas, {
          search: "Pelaksana Contoh 01"
        });

        expect(items).toEqual([]);
        expect(await recordPosition(tx, adminDinas, person)).toEqual({
          outcome: "employee_not_found"
        });
      });
    });
  });
});
