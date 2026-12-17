/**
 * The guard that keeps issue #72's rule true after every future `git subtree
 * pull`: every commerce migration lives in the reserved `900`-`9999` range,
 * and no non-commerce (upstream-owned) migration does. See
 * `docs/adr/0015-commerce-migrations-live-in-the-reserved-9xx-range.md` in
 * awcms-one and `AGENTS.md`'s subtree section.
 *
 * The band was `900`-`999` until upstream's `db-migrate` accepted four-digit
 * prefixes ordered numerically (ahliweb/awcms#911, upstream ADR-0130). Per
 * awcms-one ADR-0037 D3 it widened to `9999` in the sync that brought that
 * change; commerce continues at `1000`. Upstream still owns `001`-`899`.
 *
 * Satu Sehat Kobar (ADR-SSK-0002, issue S1/01) owns `9000`-`9999` for its
 * `awcms_ssk_*` migrations, so commerce is held to `900`-`8999` and the highest
 * commerce file is far below that bound today (`1070`). A file is the product's
 * when its area starts with `ssk_`.
 */
import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";

const SQL_DIR = path.resolve(import.meta.dir, "..", "sql");
const FILE_PATTERN = /^(\d{3,4})_awcms_([a-z0-9_]+)\.sql$/;

function migrationFiles(): {
  name: string;
  prefix: number;
  isCommerce: boolean;
  isSsk: boolean;
}[] {
  return readdirSync(SQL_DIR)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => {
      const match = FILE_PATTERN.exec(name);

      if (!match) {
        throw new Error(`Unexpected migration file name: ${name}`);
      }

      const [, prefix, area] = match as unknown as [string, string, string];

      return {
        name,
        prefix: Number(prefix),
        isCommerce: area.startsWith("commerce_") || area === "commerce",
        isSsk: area.startsWith("ssk_") || area === "ssk"
      };
    });
}

describe("commerce migrations stay in the reserved 900-8999 range", () => {
  test("every commerce migration has a prefix in 900-8999", () => {
    for (const file of migrationFiles().filter((f) => f.isCommerce)) {
      expect(file.prefix).toBeGreaterThanOrEqual(900);
      expect(file.prefix).toBeLessThanOrEqual(8999);
    }
  });

  test("every SSK migration has a prefix in 9000-9999 (ADR-SSK-0002)", () => {
    const sskFiles = migrationFiles().filter((f) => f.isSsk);

    // Non-vacuity: the three files of issue S1/01 exist.
    expect(sskFiles.length).toBeGreaterThanOrEqual(3);

    for (const file of sskFiles) {
      expect(file.prefix).toBeGreaterThanOrEqual(9000);
      expect(file.prefix).toBeLessThanOrEqual(9999);
    }
  });

  test("no migration of another area sits in the SSK band", () => {
    for (const file of migrationFiles().filter((f) => !f.isSsk)) {
      expect(file.prefix).toBeLessThan(9000);
    }
  });

  test("every upstream (non-commerce, non-SSK) migration has a 3-digit prefix below 900", () => {
    for (const file of migrationFiles().filter(
      (f) => !f.isCommerce && !f.isSsk
    )) {
      expect(file.name).toMatch(/^\d{3}_/);
      expect(file.prefix).toBeLessThan(900);
    }
  });

  test("at least the sixteen known commerce migrations are present", () => {
    const commerceFiles = migrationFiles().filter((f) => f.isCommerce);

    expect(commerceFiles.length).toBeGreaterThanOrEqual(16);
  });
});
