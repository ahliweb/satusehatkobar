/**
 * Where an employee works today decides (issue #254, ALG-007 item 6), database layer:
 * every reader of the application and the second layer of `sql/9030`, against a real
 * PostgreSQL, as the least-privilege runtime role with FORCE RLS in force. Transfers,
 * endings and new employments are recorded by the personnel module itself.
 *
 *   TST-033-3  a transfer recorded ahead of its day moves the access on that day.
 *   TST-007-3  a person whose ending is recorded ahead is an executor until that day.
 *   TST-078-12 one who has left is not named among the executors without a position.
 *   TST-078-9  until the day of the transfer the former institution records positions,
 *              for the days before it.
 *
 * The database reads its own clock, which a test cannot move. So a rule is shown from
 * both sides: recorded for tomorrow it changes nothing, recorded for today it does.
 *
 * What a letter prints of a signer about to leave is in
 * `ssk-issuance-db.integration.test.ts`; the message about the start day of a position
 * is in `ssk-master-data-api.integration.test.ts`.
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
  dayAt,
  edit,
  employmentOf,
  endEmployment,
  enter,
  fill,
  hire,
  makeDraft,
  recordPosition,
  refusedInSavepoint,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  seedPlainOffice,
  submit,
  TENANT,
  transfer,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { softDeleteEmployment } from "../../src/modules/hr-workforce/application/hr-workforce-directory";
import { softDeleteParty } from "../../src/modules/profile-identity/application/party-directory";
import { readMembersWithoutPosition } from "../../src/modules/ssk/application/duty-order-parts";
import { searchStaff } from "../../src/modules/ssk/application/staff-directory";
import { DUTY_MESSAGES } from "../../src/modules/ssk/domain/duty-order-validation";

const suite = integrationEnabled ? describe : describe.skip;

const NEWCOMER = "Pelaksana Contoh 06";

/** What the author of an order reads on the row of an executor they cannot use. */
const REFUSED_ON_ROW = {
  outcome: "invalid" as const,
  fields: [
    {
      field: "members.0.employmentId",
      message: DUTY_MESSAGES.memberNotFound
    }
  ]
};

let world: ApprovalWorld;
let adminDinas = "";
let adminPkm = "";
/** The profile of a person without an employment. */
let newcomerProfile = "";

/** The units the user reaches with a permission that covers their own unit. */
async function reachOf(tx: Bun.TransactionSQL, userId: string) {
  const ctx = await enter(tx, userId, "ssk.agendas.read");

  return ctx.visibility.unitIds;
}

/** What the database shows the user of the agendas, asked for all of them. */
async function agendasOf(tx: Bun.TransactionSQL, userId: string) {
  await enter(tx, userId, "ssk.agendas.read");

  const rows = (await tx`
    SELECT title FROM awcms_ssk_agendas ORDER BY title
  `) as { title: string }[];

  return rows.map((row) => row.title);
}

/** The unit in which the staff picker offers the person to `by`; `null`: not offered. */
async function offeredTo(tx: Bun.TransactionSQL, by: string, name: string) {
  const ctx = await enter(tx, by, "ssk.units.read");
  const found = await searchStaff(tx, ctx, {
    search: name,
    cursor: null,
    limit: 50
  });

  if (found.outcome !== "ok") {
    throw new Error(`search refused: ${found.outcome}`);
  }

  return found.items[0]?.unitName ?? null;
}

/** What `by` is told when they put the person on a new order of their unit. */
async function chosenBy(
  tx: Bun.TransactionSQL,
  by: string,
  unitId: string,
  employmentId: string
) {
  const draft = await makeDraft(tx, by, unitId);

  return edit(tx, by, draft.id, draft.rowVersion, {
    members: [{ employmentId, isLead: true }]
  });
}

/** An executor written by the author of an order past the application. */
async function memberRowRefused(
  tx: Bun.TransactionSQL,
  by: string,
  unitId: string,
  employmentId: string
) {
  const draft = await makeDraft(tx, by, unitId);

  await enter(tx, by, "ssk.duty_orders.update");
  await refusedInSavepoint(
    tx,
    (sp) => sp`
      INSERT INTO awcms_ssk_duty_order_members
        (tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_by)
      VALUES (${TENANT}, ${draft.id}::uuid, ${employmentId}::uuid, true, 1, ${by}::uuid)
    `,
    /MEMBER_NOT_ACTIVE/
  );
}

suite("ssk: the employment of today (issue #254)", () => {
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

    const [profile] = (await getAdminSql()`
      INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
      VALUES (${TENANT}, 'person', ${NEWCOMER})
      RETURNING id
    `) as { id: string }[];

    newcomerProfile = profile!.id;
    await seedPlainOffice("luar");

    for (const [unitId, title] of [
      [world.units.bidang, "Agenda bidang"],
      [world.units.pustu, "Agenda pustu"]
    ] as const) {
      await getAdminSql()`
        INSERT INTO awcms_ssk_agendas
          (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
        VALUES (${TENANT}, ${unitId}::uuid, ${title}, '2027-02-08T01:00:00Z',
                '2027-02-08T09:00:00Z', 'Lokasi Contoh', ${adminDinas}::uuid)
      `;
    }
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("a transfer", () => {
    test("TST-033-3: the access of an account moves on the day of the transfer, not when it is recorded", async () => {
      const user = world.users.creatorBidang;

      await rolledBack(async (tx) => {
        const { id } = await employmentOf(tx, user);

        await transfer(tx, id, "pustu", await dayAt(tx, 1));
        expect(await reachOf(tx, user)).toEqual([world.units.bidang]);
        expect(await agendasOf(tx, user)).toEqual(["Agenda bidang"]);
      });
      await rolledBack(async (tx) => {
        const { id } = await employmentOf(tx, user);

        await transfer(tx, id, "pustu", await dayAt(tx, 0));
        expect(await reachOf(tx, user)).toEqual([world.units.pustu]);
        expect(await agendasOf(tx, user)).toEqual(["Agenda pustu"]);
      });
    });

    test("until that day the former institution finds the person and puts them on its orders, from it the new one", async () => {
      const person = world.employments.execBidang;
      const name = "Pelaksana Contoh 01";
      const dinas = [world.users.creatorBidang, world.units.bidang] as const;
      const pkm = [world.users.creatorPkm, world.units.pkm] as const;

      await rolledBack(async (tx) => {
        await transfer(tx, person, "pkm", await dayAt(tx, 1));

        expect(await offeredTo(tx, dinas[0], name)).toBe("Kantor bidang");
        expect(await offeredTo(tx, pkm[0], name)).toBeNull();
        expect(await chosenBy(tx, ...dinas, person)).toMatchObject({
          outcome: "ok",
          dutyOrder: { members: [{ name, unitName: "Kantor bidang" }] }
        });
        expect(await chosenBy(tx, ...pkm, person)).toEqual(REFUSED_ON_ROW);
      });
      await rolledBack(async (tx) => {
        await transfer(tx, person, "pkm", await dayAt(tx, 0));

        expect(await offeredTo(tx, dinas[0], name)).toBeNull();
        expect(await offeredTo(tx, pkm[0], name)).toBe("Kantor pkm");
        expect(await chosenBy(tx, ...dinas, person)).toEqual(REFUSED_ON_ROW);
        expect(await chosenBy(tx, ...pkm, person)).toMatchObject({
          outcome: "ok",
          dutyOrder: { members: [{ name, unitName: "Kantor pkm" }] }
        });
      });
    });

    test("TST-078-9: until that day the former institution records positions, for the days before it, and the new one none", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const leaves = await dayAt(tx, 7);

        await transfer(tx, person, "pkm", leaves);

        for (const day of [0, 6]) {
          expect(
            await recordPosition(tx, adminDinas, person, {
              effectiveFrom: await dayAt(tx, day)
            })
          ).toMatchObject({
            outcome: "ok",
            entry: { unitId: world.units.bidang }
          });
        }

        // It would belong to the former unit and never be in force.
        expect(
          await recordPosition(tx, adminDinas, person, {
            effectiveFrom: leaves
          })
        ).toEqual({ outcome: "after_departure", leaves });
        expect(
          await recordPosition(tx, adminPkm, person, { effectiveFrom: leaves })
        ).toEqual({ outcome: "employee_not_found" });

        // The same administrator, past the application.
        await enter(tx, adminPkm, "ssk.units.manage");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_staff_positions
              (tenant_id, employment_id, unit_id, position_title, travel_class,
               effective_from, created_by)
            VALUES (${TENANT}, ${person}::uuid, ${world.units.pkm}::uuid,
                    'Jabatan Contoh', 'C', ${leaves}::date, ${adminPkm}::uuid)
          `,
          /POSITION_UNIT_MISMATCH/
        );
      });
    });

    test("the day of leaving is the first one at another office, an SSK unit or not; later terms at the same office are none", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const leaves = await dayAt(tx, 14);

        await transfer(tx, person, "bidang", await dayAt(tx, 7));
        await transfer(tx, person, "luar", leaves);
        await transfer(tx, person, "pkm", await dayAt(tx, 21));

        for (const [day, reply] of [
          [13, { outcome: "ok", entry: { unitId: world.units.bidang } }],
          [14, { outcome: "after_departure", leaves }],
          [21, { outcome: "after_departure", leaves }]
        ] as const) {
          expect(
            await recordPosition(tx, adminDinas, person, {
              effectiveFrom: await dayAt(tx, day)
            })
          ).toMatchObject(reply);
        }
      });
    });

    test("a transfer still to come does not move the first day a position of the present unit may begin", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const came = await dayAt(tx, -30);

        await transfer(tx, person, "pkm", came);
        await transfer(tx, person, "bidang", await dayAt(tx, 1));

        expect(
          await recordPosition(tx, adminPkm, person, { effectiveFrom: came })
        ).toMatchObject({ outcome: "ok", entry: { unitId: world.units.pkm } });
        expect(
          await recordPosition(tx, adminPkm, person, {
            effectiveFrom: await dayAt(tx, -31)
          })
        ).toEqual({ outcome: "before_transfer", since: came });
      });
    });
  });

  describe("an ending", () => {
    test("TST-007-3: a person is an executor until the day the employment ends, and refused from it", async () => {
      const person = world.employments.execBidang;
      const name = "Pelaksana Contoh 01";
      const by = world.users.creatorBidang;

      await rolledBack(async (tx) => {
        await endEmployment(tx, person, await dayAt(tx, 1));
        expect(await offeredTo(tx, by, name)).toBe("Kantor bidang");

        const draft = await makeDraft(tx, by, world.units.bidang);
        const filled = await fill(tx, by, draft.id, draft.rowVersion, [person]);

        expect(
          (await submit(tx, by, draft.id, filled.rowVersion)).outcome
        ).toBe("ok");
      });
      await rolledBack(async (tx) => {
        const written = await makeDraft(tx, by, world.units.bidang);
        const filled = await fill(tx, by, written.id, written.rowVersion, [
          person
        ]);

        await endEmployment(tx, person, await dayAt(tx, 0));

        expect(await offeredTo(tx, by, name)).toBeNull();
        expect(await submit(tx, by, written.id, filled.rowVersion)).toEqual(
          REFUSED_ON_ROW
        );
        expect(await chosenBy(tx, by, world.units.bidang, person)).toEqual(
          REFUSED_ON_ROW
        );
        await memberRowRefused(tx, by, world.units.bidang, person);
      });
    });

    test("TST-078-12: an executor who has left is not named as one without a position, for the submission refuses them", async () => {
      const person = world.employments.execBidang;
      const by = world.users.creatorBidang;

      for (const [day, named] of [
        [1, [person]],
        [0, []]
      ] as const) {
        await rolledBack(async (tx) => {
          const written = await makeDraft(tx, by, world.units.bidang);

          await fill(tx, by, written.id, written.rowVersion, [person]);
          await endEmployment(tx, person, await dayAt(tx, day));
          await enter(tx, by, "ssk.duty_orders.read");

          const missing = await readMembersWithoutPosition(
            tx,
            TENANT,
            written.id
          );

          expect(missing.map((member) => member.employmentId)).toEqual([
            ...named
          ]);
        });
      }
    });

    test("an account keeps its access until that day and reaches no unit from it", async () => {
      const user = world.users.creatorBidang;

      for (const [day, reach] of [
        [1, [world.units.bidang]],
        [0, []]
      ] as const) {
        await rolledBack(async (tx) => {
          const { id } = await employmentOf(tx, user);

          await endEmployment(tx, id, await dayAt(tx, day));
          expect(await reachOf(tx, user)).toEqual([...reach]);
        });
      }
    });

    test("no position begins on or after the day the employment ends", async () => {
      await rolledBack(async (tx) => {
        const person = world.employments.execBidang;
        const leaves = await dayAt(tx, 7);

        await endEmployment(tx, person, leaves);

        expect(await recordPosition(tx, adminDinas, person)).toMatchObject({
          outcome: "ok"
        });
        expect(
          await recordPosition(tx, adminDinas, person, {
            effectiveFrom: await dayAt(tx, 8)
          })
        ).toEqual({ outcome: "after_departure", leaves });
      });
    });

    test("a person whose employment or profile was deleted is offered no more, although the term still runs", async () => {
      const by = world.users.headBidang;
      const name = "Pegawai Contoh 01";

      for (const deleted of ["employment", "profile"] as const) {
        await rolledBack(async (tx) => {
          const person = await employmentOf(tx, world.users.creatorBidang);

          expect(await offeredTo(tx, by, name)).toBe("Kantor bidang");

          if (deleted === "employment") {
            await softDeleteEmployment(
              tx,
              TENANT,
              person.id,
              { actorTenantUserId: adminDinas, correlationId: undefined },
              "Salah catat."
            );
          } else {
            await softDeleteParty(
              tx,
              TENANT,
              adminDinas,
              person.profileId,
              "Salah catat."
            );
          }

          expect([deleted, await offeredTo(tx, by, name)]).toEqual([
            deleted,
            null
          ]);
        });
      }
    });
  });

  describe("a beginning", () => {
    test("someone hired for tomorrow is not offered and not an executor, by the application and by the database; from the first day they are", async () => {
      const by = world.users.creatorBidang;
      const unit = world.units.bidang;

      await rolledBack(async (tx) => {
        const person = await hire(tx, {
          profileId: newcomerProfile,
          employeeNo: "99700061",
          officeCode: "bidang",
          day: await dayAt(tx, 1)
        });

        expect(await offeredTo(tx, by, NEWCOMER)).toBeNull();
        expect(await chosenBy(tx, by, unit, person)).toEqual(REFUSED_ON_ROW);
        await memberRowRefused(tx, by, unit, person);
      });
      await rolledBack(async (tx) => {
        const person = await hire(tx, {
          profileId: newcomerProfile,
          employeeNo: "99700061",
          officeCode: "bidang",
          day: await dayAt(tx, 0)
        });

        expect(await offeredTo(tx, by, NEWCOMER)).toBe("Kantor bidang");
        expect((await chosenBy(tx, by, unit, person)).outcome).toBe("ok");
      });
    });

    test("someone who starts in a new employment before the former one has ended works in the newer one", async () => {
      const user = world.users.creatorBidang;

      for (const [begins, officeCode, unit] of [
        [1, "pustu", world.units.bidang],
        // The former employment moved last, and is still the former one.
        [-5, "pustu", world.units.pustu],
        // No SSK unit: the former employment counts until it ends.
        [0, "luar", world.units.bidang]
      ] as const) {
        await rolledBack(async (tx) => {
          const former = await employmentOf(tx, user);

          await transfer(tx, former.id, "bidang", await dayAt(tx, 0));
          await endEmployment(tx, former.id, await dayAt(tx, 7));
          await hire(tx, {
            profileId: former.profileId,
            employeeNo: "99700062",
            officeCode,
            day: await dayAt(tx, begins),
            userId: user
          });
          expect(await reachOf(tx, user)).toEqual([unit]);
        });
      }
    });
  });
});
