/**
 * The logos of the letterhead (issue #251, REQ-080, THR-011), database layer:
 * `application/logo-directory.ts` and the policies and guards of `sql/9033`, against a
 * real PostgreSQL, as the least-privilege runtime role with FORCE RLS in force. The raw
 * statements are a writer that skips the API and meets the second layer.
 *
 *   TST-080-3  the administrator of a health centre is refused the regional logo and the
 *              logo of another institution, by the application and by the database.
 *   TST-080-4, TST-080-5 (the database side)  a row holds a PNG or a JPEG within the
 *              limits and nothing else.
 *   TST-080-7 (the side of the store)  a logo that was replaced or taken off keeps its
 *              picture, for whoever writes.
 *
 * The routes are in `ssk-master-data-api.integration.test.ts`, the letters in
 * `ssk-issuance-db.integration.test.ts`.
 *
 * Generated pictures and synthetic data only. Gated on `DATABASE_URL` (harness section
 * Gating).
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
  enter,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { pngImage } from "../support/ssk-logo-image";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  listLogoPlaces,
  mayManageLogo,
  readLogoImage,
  readLogoPictures,
  retireLogo,
  uploadLogo,
  type LogoPlace
} from "../../src/modules/ssk/application/logo-directory";
import { LOGO_LIMIT_BYTES } from "../../src/modules/ssk/domain/logo-validation";

const suite = integrationEnabled ? describe : describe.skip;

const OTHER_TENANT = "a1930000-0000-4000-8000-00000000000b";

let world: ApprovalWorld;
/** The administrators of the institutions: two of the dinas, one of each other. */
const admins = { dinas: "", bidang: "", pkm: "", rs: "" };

/** `null` is the regional logo, otherwise the unit whose logo it is. */
type Place = string | null;

async function upload(
  tx: Bun.TransactionSQL,
  by: string,
  place: Place,
  content = pngImage(60, 72)
) {
  const ctx = await enter(tx, by, "ssk.units.manage");

  return uploadLogo(tx, ctx, place, {
    mediaType: "image/png",
    width: 60,
    height: 72,
    content
  });
}

/** The logo that an upload puts on the letterhead. */
async function uploaded(
  tx: Bun.TransactionSQL,
  by: string,
  place: Place,
  content?: Uint8Array<ArrayBuffer>
) {
  const result = await upload(tx, by, place, content);

  if (result.outcome !== "ok") {
    throw new Error(`the logo was refused: ${result.outcome}`);
  }

  return result.place.logo!;
}

async function takeOff(tx: Bun.TransactionSQL, by: string, logoId: string) {
  return retireLogo(tx, await enter(tx, by, "ssk.units.manage"), logoId);
}

async function placesFor(
  tx: Bun.TransactionSQL,
  userId: string
): Promise<LogoPlace[]> {
  return listLogoPlaces(tx, await enter(tx, userId, "ssk.units.read"));
}

async function imageFor(
  tx: Bun.TransactionSQL,
  userId: string,
  logoId: string
) {
  return readLogoImage(tx, await enter(tx, userId, "ssk.units.read"), logoId);
}

const unitRef = (key: "pkm" | "rs") => ({
  id: world.units[key],
  name: `Kantor ${key}`,
  orgLevel: key === "pkm" ? "puskesmas" : "rumah_sakit",
  letterCode: key.toUpperCase()
});

/** A logo written by hand, as a caller that skips the application would. */
function insertLogo(
  sql: Bun.SQL,
  by: string,
  place: Place,
  over: {
    content?: Uint8Array;
    mediaType?: string;
    width?: number;
    height?: number;
  } = {}
) {
  return sql`
    INSERT INTO awcms_ssk_logos
      (tenant_id, unit_id, media_type, width_px, height_px, content, created_by)
    VALUES (${TENANT}, ${place}::uuid, ${over.mediaType ?? "image/png"},
            ${over.width ?? 60}, ${over.height ?? 72},
            ${over.content ?? pngImage(60, 72)}, ${by}::uuid)
    RETURNING id
  `;
}

const inRequest = <T>(fn: (tx: Bun.TransactionSQL) => Promise<T>) =>
  withTenantOrThrow(getRuntimeSql(), TENANT, fn);

/** The superuser connection in a transaction that is always rolled back: guards fire, RLS does not. */
async function adminRolledBack(
  fn: (tx: Bun.TransactionSQL) => Promise<void>
): Promise<void> {
  await expect(
    getAdminSql().begin(async (tx) => {
      await fn(tx);
      throw new Rollback("rollback");
    })
  ).rejects.toBeInstanceOf(Rollback);
}

suite("ssk letterhead logos: database layer (issue #251, REQ-080)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();

    for (const [key, name, officeCode, employeeNo] of [
      ["dinas", "Admin Contoh 01", "d0", "99700051"],
      ["bidang", "Admin Contoh 02", "bidang", "99700052"],
      ["pkm", "Admin Contoh 03", "pkm", "99700053"],
      ["rs", "Admin Contoh 04", "rs", "99700054"]
    ] as const) {
      admins[key] = (
        await seedPerson({
          name,
          officeCode,
          roles: ["ssk_admin_lembaga"],
          employeeNo
        })
      ).userId;
    }
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("the places on the letterhead", () => {
    test("the regional logo comes first, then every institution but the dinas in the reader's scope, by name, with or without a logo", async () => {
      await rolledBack(async (tx) => {
        const region = await uploaded(tx, admins.dinas, null);
        const own = await uploaded(tx, admins.pkm, world.units.pkm);
        const regionPlace = { unit: null, logo: region };
        const pkmPlace = { unit: unitRef("pkm"), logo: own };

        expect(region).toEqual({
          id: region.id,
          mediaType: "image/png",
          width: 60,
          height: 72,
          byteSize: pngImage(60, 72).length,
          uploadedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
        });
        expect(await placesFor(tx, world.users.auditor)).toEqual([
          regionPlace,
          pkmPlace,
          { unit: unitRef("rs"), logo: null }
        ]);
        expect(await placesFor(tx, world.users.creatorPustu)).toEqual([
          regionPlace,
          pkmPlace
        ]);
        expect(await placesFor(tx, world.users.creatorBidang)).toEqual([
          regionPlace
        ]);
      });
    });

    test("an institution that is no longer active has no place, and takes no logo", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, admins.pkm, "ssk.units.manage");
        await tx`
          UPDATE awcms_ssk_units SET status = 'inactive', row_version = row_version + 1
          WHERE id = ${world.units.pkm}::uuid
        `;

        expect(await placesFor(tx, world.users.auditor)).toEqual([
          { unit: null, logo: null },
          { unit: unitRef("rs"), logo: null }
        ]);
        expect(await upload(tx, admins.pkm, world.units.pkm)).toEqual({
          outcome: "unit_inactive"
        });
      });
    });

    test("another logo takes the place of the former one, which is kept with who replaced it", async () => {
      await rolledBack(async (tx) => {
        const first = await uploaded(tx, admins.dinas, null);
        const other = pngImage(60, 72, [160, 30, 30]);
        const second = await uploaded(tx, admins.bidang, null, other);

        expect(second.id).not.toBe(first.id);
        expect((await placesFor(tx, admins.dinas))[0]!.logo).toEqual(second);
        expect(
          await tx`
            SELECT id, retired_at IS NOT NULL AS retired, retired_by
            FROM awcms_ssk_logos ORDER BY retired_at NULLS LAST
          `
        ).toEqual([
          { id: first.id, retired: true, retired_by: admins.bidang },
          { id: second.id, retired: false, retired_by: null }
        ]);

        // Each keeps its own picture, for every reader.
        for (const [logo, content] of [
          [first, pngImage(60, 72)],
          [second, other]
        ] as const) {
          const image = await imageFor(tx, world.users.creatorPkm, logo.id);

          expect(image!.mediaType).toBe("image/png");
          expect(new Uint8Array(image!.content)).toEqual(content);
        }

        expect(
          await imageFor(tx, world.users.creatorPkm, crypto.randomUUID())
        ).toBeNull();
      });
    });

    test("a logo is taken off once, and leaves the other places alone", async () => {
      await rolledBack(async (tx) => {
        const region = await uploaded(tx, admins.dinas, null);
        const own = await uploaded(tx, admins.pkm, world.units.pkm);

        expect(await takeOff(tx, admins.pkm, own.id)).toEqual({
          outcome: "ok",
          place: { unit: unitRef("pkm"), logo: null }
        });
        expect(await takeOff(tx, admins.pkm, own.id)).toEqual({
          outcome: "not_in_force"
        });
        expect(await placesFor(tx, world.users.creatorPkm)).toEqual([
          { unit: null, logo: region },
          { unit: unitRef("pkm"), logo: null }
        ]);
        expect(await takeOff(tx, admins.bidang, region.id)).toEqual({
          outcome: "ok",
          place: { unit: null, logo: null }
        });
      });
    });
  });

  test("a letter gets the pictures of the logos it names, only when they are the ones it was issued with", async () => {
    await rolledBack(async (tx) => {
      const other = pngImage(60, 72, [160, 30, 30]);
      const region = await uploaded(tx, admins.dinas, null);
      const own = await uploaded(tx, admins.pkm, world.units.pkm, other);
      const sha256 = (content: Uint8Array) =>
        new Bun.CryptoHasher("sha256").update(content).digest("hex");

      await takeOff(tx, admins.pkm, own.id);
      await enter(tx, world.users.creatorPkm, "ssk.documents.read");

      const pictures = await readLogoPictures(tx, TENANT, [
        { id: region.id, sha256: sha256(pngImage(60, 72)) },
        { id: own.id, sha256: sha256(other) }
      ]);

      expect(pictures.size).toBe(2);
      expect(pictures.get(region.id)!.mediaType).toBe("image/png");
      expect(new Uint8Array(pictures.get(own.id)!.content)).toEqual(other);
      // The fingerprint of another picture, a logo that is not there, and no logo at all.
      expect(
        (
          await readLogoPictures(tx, TENANT, [
            { id: region.id, sha256: sha256(other) },
            { id: crypto.randomUUID(), sha256: sha256(other) }
          ])
        ).size
      ).toBe(0);
      expect((await readLogoPictures(tx, TENANT, [])).size).toBe(0);
    });
  });

  describe("who puts a logo where (TST-080-3, THR-011)", () => {
    test("the application answers each administrator for each place", async () => {
      await rolledBack(async (tx) => {
        const { units, users } = world;
        const answers: Record<string, unknown[]> = {};

        for (const [label, userId] of Object.entries({
          ...admins,
          // An employee and an official hold no permission for it.
          creatorPkm: users.creatorPkm,
          kadis: users.kadis
        })) {
          answers[label] = [];

          for (const place of [null, units.pkm, units.rs]) {
            const ctx = await enter(tx, userId, "ssk.units.manage");
            const may = await mayManageLogo(tx, ctx, place);
            const { outcome } = await upload(tx, userId, place);

            // The screen offers a button exactly where the upload is taken.
            expect(may).toBe(outcome === "ok");
            answers[label].push(outcome);
          }
        }

        expect(answers).toEqual({
          dinas: ["ok", "not_found", "not_found"],
          bidang: ["ok", "not_found", "not_found"],
          pkm: ["scope_denied", "ok", "not_found"],
          rs: ["scope_denied", "not_found", "ok"],
          creatorPkm: ["scope_denied", "not_found", "not_found"],
          kadis: ["scope_denied", "not_found", "not_found"]
        });
      });
    });

    test("TST-080-3: the administrator of another institution is refused by the application and by the database", async () => {
      await rolledBack(async (tx) => {
        const region = await uploaded(tx, admins.dinas, null);
        const own = await uploaded(tx, admins.pkm, world.units.pkm);

        for (const [by, place, logo] of [
          [admins.pkm, null, region],
          [admins.rs, null, region],
          [admins.rs, world.units.pkm, own],
          // A health centre is no part of the dinas's own institution.
          [admins.dinas, world.units.pkm, own]
        ] as const) {
          expect(await upload(tx, by, place)).toEqual({
            outcome: place === null ? "scope_denied" : "not_found"
          });
          // Out of reach reads like a logo that does not exist.
          expect(await takeOff(tx, by, logo.id)).toEqual({
            outcome: "not_found"
          });

          // The same administrator, past the application.
          await enter(tx, by, "ssk.units.manage");
          await refusedInSavepoint(
            tx,
            (sp) => insertLogo(sp, by, place),
            /row-level security/
          );

          const touched = (await tx`
            UPDATE awcms_ssk_logos SET retired_at = now(), retired_by = ${by}::uuid
            WHERE id = ${logo.id}::uuid
            RETURNING id
          `) as unknown[];

          expect(touched).toEqual([]);
        }

        expect(await placesFor(tx, world.users.creatorPkm)).toEqual([
          { unit: null, logo: region },
          { unit: unitRef("pkm"), logo: own }
        ]);
      });
    });

    test("a logo is uploaded and taken off in the caller's own name, and never deleted", async () => {
      await rolledBack(async (tx) => {
        const region = await uploaded(tx, admins.dinas, null);

        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_logos
            SET retired_at = now(), retired_by = ${admins.bidang}::uuid
            WHERE id = ${region.id}::uuid
          `,
          /row-level security/
        );
        await takeOff(tx, admins.dinas, region.id);
        await refusedInSavepoint(
          tx,
          (sp) => insertLogo(sp, admins.bidang, null),
          /row-level security/
        );
        // Nor written as one that has already ended, by whoever it names.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_logos
              (tenant_id, media_type, width_px, height_px, content, created_by,
               retired_at, retired_by)
            VALUES (${TENANT}, 'image/png', 60, 72, ${pngImage(60, 72)},
                    ${admins.dinas}::uuid, now(), ${admins.bidang}::uuid)
          `,
          /row-level security/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`DELETE FROM awcms_ssk_logos`,
          /permission denied/
        );
      });
    });

    test("the dinas and the units inside an institution have no logo of their own", async () => {
      await rolledBack(async (tx) => {
        for (const [by, place] of [
          [admins.dinas, world.units.d0],
          [admins.dinas, world.units.bidang],
          [admins.pkm, world.units.pustu],
          [admins.pkm, world.units.tu]
        ] as const) {
          expect(await upload(tx, by, place)).toEqual({
            outcome: "not_an_institution"
          });
          await refusedInSavepoint(
            tx,
            (sp) => insertLogo(sp, by, place),
            /LOGO_PLACE_INVALID/
          );
        }

        expect(await upload(tx, admins.pkm, crypto.randomUUID())).toEqual({
          outcome: "not_found"
        });
      });
    });

    test("every SSK user of the tenant reads the logos that letters print; without an acting user, and from another tenant, there are none", async () => {
      await rolledBack(async (tx) => {
        const count = async () =>
          (
            (await tx`SELECT count(*)::int AS n FROM awcms_ssk_logos`) as {
              n: number;
            }[]
          )[0]!.n;

        await uploaded(tx, admins.dinas, null);
        await uploaded(tx, admins.pkm, world.units.pkm);
        await enter(tx, world.users.creatorRs, "ssk.documents.read");
        expect(await count()).toBe(2);
        await tx`SELECT set_config('ssk.actor_id', '', true)`;
        expect(await count()).toBe(0);
        await enter(tx, admins.dinas, "ssk.units.manage");
        await tx`SELECT set_config('app.current_tenant_id', ${OTHER_TENANT}, true)`;
        expect(await count()).toBe(0);
      });
    });

    test("the background worker reaches no logo", async () => {
      const [row] = (await getAdminSql()`
        SELECT has_table_privilege('awcms_worker', 'public.awcms_ssk_logos', 'SELECT, INSERT, UPDATE, DELETE') AS any_table,
               has_any_column_privilege('awcms_worker', 'public.awcms_ssk_logos', 'SELECT, INSERT, UPDATE') AS any_column
      `) as { any_table: boolean; any_column: boolean }[];

      expect(row).toEqual({ any_table: false, any_column: false });
    });
  });

  describe("what a logo is never changes", () => {
    test("a logo only ever ends, once: its picture, its place and its author stay, whoever writes", async () => {
      await adminRolledBack(async (tx) => {
        const [logo] = (await insertLogo(tx, admins.pkm, world.units.pkm)) as {
          id: string;
        }[];
        const target = tx`id = ${logo!.id}::uuid`;
        const end = tx`retired_at = now(), retired_by = ${admins.pkm}::uuid`;

        // Each of these would be allowed if it only ended the logo.
        for (const changed of [
          tx`id = gen_random_uuid()`,
          tx`tenant_id = ${OTHER_TENANT}::uuid`,
          tx`unit_id = NULL`,
          tx`media_type = 'image/jpeg'`,
          tx`width_px = 61`,
          tx`height_px = 73`,
          tx`content = ${pngImage(60, 72, [1, 2, 3])}`,
          tx`created_at = now() - interval '1 day'`,
          tx`created_by = ${admins.rs}::uuid`
        ]) {
          await refusedInSavepoint(
            tx,
            (sp) =>
              sp`UPDATE awcms_ssk_logos SET ${end}, ${changed} WHERE ${target}`,
            /LOGO_IMMUTABLE/
          );
        }

        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_logos SET width_px = width_px WHERE ${target}`,
          /LOGO_IMMUTABLE/
        );
        await tx`UPDATE awcms_ssk_logos SET ${end} WHERE ${target}`;

        for (const again of [
          tx`retired_by = ${admins.rs}::uuid`,
          tx`retired_at = NULL, retired_by = NULL`
        ]) {
          await refusedInSavepoint(
            tx,
            (sp) => sp`UPDATE awcms_ssk_logos SET ${again} WHERE ${target}`,
            /LOGO_IMMUTABLE/
          );
        }

        await refusedInSavepoint(
          tx,
          (sp) => sp`DELETE FROM awcms_ssk_logos WHERE ${target}`,
          /LOGO_IMMUTABLE/
        );
      });
    });

    test("the table refuses what the application would not write, and takes the fingerprint itself", async () => {
      await adminRolledBack(async (tx) => {
        const by = admins.pkm;

        for (const [over, constraint] of [
          [{ mediaType: "image/svg+xml" }, /_media_type_check/],
          [{ mediaType: "image/webp" }, /_media_type_check/],
          [{ content: new Uint8Array(0) }, /_content_check/],
          [{ content: new Uint8Array(LOGO_LIMIT_BYTES + 1) }, /_content_check/],
          [{ width: 0 }, /_size_check/],
          [{ width: 4001 }, /_size_check/],
          [{ height: 0 }, /_size_check/],
          [{ height: 4001 }, /_size_check/]
        ] as const) {
          await refusedInSavepoint(
            tx,
            (sp) => insertLogo(sp, by, null, over),
            constraint
          );
        }

        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_logos
              (tenant_id, media_type, width_px, height_px, content, created_by, retired_at)
            VALUES (${TENANT}, 'image/png', 1, 1, ${pngImage(1, 1)}, ${by}::uuid, now())
          `,
          /_retired_check/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_logos
              (tenant_id, media_type, width_px, height_px, content, created_by, content_sha256)
            VALUES (${TENANT}, 'image/png', 1, 1, ${pngImage(1, 1)}, ${by}::uuid, 'x')
          `,
          /content_sha256/
        );

        const largest = new Uint8Array(LOGO_LIMIT_BYTES).fill(7);

        await insertLogo(tx, by, null, {
          content: largest,
          width: 4000,
          height: 4000
        });
        expect(
          await tx`
            SELECT content_sha256, octet_length(content) AS bytes FROM awcms_ssk_logos
          `
        ).toEqual([
          {
            content_sha256: new Bun.CryptoHasher("sha256")
              .update(largest)
              .digest("hex"),
            bytes: LOGO_LIMIT_BYTES
          }
        ]);
      });
    });

    test("one place holds one logo in force", async () => {
      await adminRolledBack(async (tx) => {
        for (const place of [null, world.units.pkm]) {
          await insertLogo(tx, admins.dinas, place);
          await refusedInSavepoint(
            tx,
            (sp) => insertLogo(sp, admins.dinas, place),
            /awcms_ssk_logos_in_force_key/
          );
        }

        await insertLogo(tx, admins.dinas, world.units.rs);
      });
    });
  });

  // Last: what it writes is committed, and a logo cannot be deleted.
  test("two logos uploaded for one place at the same moment: the second waits and replaces the first", async () => {
    let second: ReturnType<typeof upload> | undefined;
    const first = await inRequest(async (tx) => {
      const logo = await uploaded(tx, admins.dinas, null);

      second = inRequest((other) =>
        upload(other, admins.bidang, null, pngImage(60, 72, [160, 30, 30]))
      );
      // Read below; a refusal before that must not end the test run.
      second.catch(() => {});

      for (let tries = 0, waiting = 0; waiting === 0; tries += 1) {
        if (tries === 200) {
          throw new Error("the second upload does not wait for the first");
        }

        await Bun.sleep(50);

        const [row] = (await getAdminSql()`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
        `) as { n: number }[];

        waiting = row!.n;
      }

      return logo;
    });
    const answer = await second!;

    expect(answer).toMatchObject({ outcome: "ok", place: { unit: null } });
    expect(
      await getAdminSql()`
        SELECT id, retired_by FROM awcms_ssk_logos ORDER BY retired_at NULLS LAST
      `
    ).toEqual([
      { id: first.id, retired_by: admins.bidang },
      {
        id: answer.outcome === "ok" ? answer.place.logo!.id : "",
        retired_by: null
      }
    ]);
  });
});
