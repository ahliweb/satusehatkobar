/**
 * The half of the exit export that needs no database (EXIT-001, issue S1/24,
 * ADR-SSK-0016): the CSV written and read back, the checksum list, a folder of format
 * version 1 that must stay checkable, the grant lists against the migration that issues
 * them, and the connection of the export.
 *
 * Synthetic data only: employee numbers begin with `99`, names are "Pegawai Contoh".
 */
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { validateEnv } from "../scripts/validate-env";
import { verifyExportDirectory } from "../src/modules/ssk/application/exit-export-verify";
import {
  SSK_EXPORT_ROLE_INSERT_COLUMNS,
  SSK_EXPORT_ROLE_READ_COLUMNS,
  SSK_WORKER_READ_COLUMNS,
  type ColumnGrants
} from "../src/modules/ssk/domain/database-grants";
import {
  checksumList,
  csvDocument,
  EXIT_FORMAT_VERSION,
  EXIT_SCOPE_CODE,
  EXIT_VERSIONS,
  isSafeExportPath,
  parseChecksumList,
  parseCsvDocument,
  sha256OfBytes,
  sha256OfText,
  type ExitManifest
} from "../src/modules/ssk/domain/exit-export";
import {
  EXIT_NOT_EXPORTED,
  EXIT_TABLES,
  exitReadableColumns
} from "../src/modules/ssk/domain/exit-tables";
import {
  assertNoSharedLogins,
  openExportDatabaseClient
} from "../src/modules/ssk/infrastructure/export-database-client";

describe("csv written and read back", () => {
  test("a null, an empty text, quotes, commas and line breaks survive", () => {
    const rows = [
      ["a", null, ""],
      ['he said "hi", then left', "line1\nline2", "plain"],
      ["Pegawai Contoh 01", "x", "y"]
    ];
    const text = csvDocument(["one", "two", "three"], rows);
    const parsed = parseCsvDocument(text);

    expect(parsed.ok).toBe(true);

    if (parsed.ok) {
      expect(parsed.header).toEqual(["one", "two", "three"]);
      expect(parsed.rows).toEqual(rows);
    }

    expect(text.endsWith("\r\n")).toBe(true);
    expect(text.split("\r\n")[1]).toBe('a,,""');
  });

  test("a formula is neutralised on the way out and restored on the way in", () => {
    for (const value of [
      "=1+1",
      "+cmd",
      "-5",
      "@SUM(A1)",
      "\tx",
      "'=already"
    ]) {
      const line = csvDocument(["v"], [[value]]).split("\r\n")[1]!;

      expect(line.startsWith("'") || line.startsWith("\"'")).toBe(true);
    }

    const values = [
      '=HYPERLINK("http://x.test")',
      "'=already",
      "-5",
      "ordinary"
    ];
    const parsed = parseCsvDocument(
      csvDocument(
        ["v"],
        values.map((v) => [v])
      )
    );

    expect(parsed.ok && parsed.rows.map((row) => row[0])).toEqual(values);
  });

  test("a document that is not what the writer produces is refused with a reason", () => {
    expect(parseCsvDocument("")).toEqual({
      ok: false,
      reason: "no header row"
    });
    expect(parseCsvDocument("a,b\r\n1\r\n")).toMatchObject({ ok: false });
    expect(parseCsvDocument("a,b\r\n1,2")).toMatchObject({ ok: false });
    expect(parseCsvDocument('a\r\n"never closed\r\n')).toMatchObject({
      ok: false
    });
    expect(parseCsvDocument("a,b\n1,2\n")).toMatchObject({ ok: false });
    expect(parseCsvDocument('a\r\n"x"y\r\n')).toMatchObject({ ok: false });
  });

  test("a table with no rows is a header and nothing else", () => {
    const parsed = parseCsvDocument(csvDocument(["a", "b"], []));

    expect(parsed).toEqual({ ok: true, header: ["a", "b"], rows: [] });
  });
});

describe("checksum list", () => {
  test("is sorted, sha256sum shaped, and read back", () => {
    const text = checksumList([
      { path: "tables/b.csv", sha256: sha256OfText("b") },
      { path: "manifest.json", sha256: sha256OfText("m") }
    ]);

    expect(text.split("\n")[0]).toBe(`${sha256OfText("m")}  manifest.json`);

    const parsed = parseChecksumList(text);

    expect(parsed.ok && [...parsed.entries.keys()]).toEqual([
      "manifest.json",
      "tables/b.csv"
    ]);
    expect(sha256OfBytes(new TextEncoder().encode("m"))).toBe(
      sha256OfText("m")
    );
  });

  test("a malformed or doubled line is refused", () => {
    expect(parseChecksumList("nothex  a\n").ok).toBe(false);
    expect(
      parseChecksumList(`${sha256OfText("a")}  a\n${sha256OfText("b")}  a\n`).ok
    ).toBe(false);
  });

  test("only plain relative paths are accepted", () => {
    expect(isSafeExportPath("tables/awcms_ssk_units.csv")).toBe(true);
    expect(isSafeExportPath("files/0a/1b.pdf")).toBe(true);

    for (const bad of [
      "../x",
      "/etc/passwd",
      "a//b",
      "a/../b",
      ".hidden",
      "a b",
      "a\\b",
      ""
    ]) {
      expect(isSafeExportPath(bad)).toBe(false);
    }
  });
});

describe("a folder of format version 1, from before ADR-SSK-0016", () => {
  // Written by the export of that time from the synthetic tenant of its integration test.
  // Never regenerate it: the code that wrote it is gone, and the folders it wrote are not.
  const files = JSON.parse(
    readFileSync(
      path.join(import.meta.dir, "fixtures/ssk-exit-export-v1.json"),
      "utf8"
    )
  ) as Record<string, string>;
  const scratch: string[] = [];

  function folder(change: Record<string, string> = {}): string {
    const dir = mkdtempSync(path.join(tmpdir(), "ssk-exit-v1-"));

    scratch.push(dir);

    for (const [name, text] of Object.entries({ ...files, ...change })) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }

    return dir;
  }

  /** The folder with a changed manifest and a checksum list that agrees with it. */
  function withManifest(change: Partial<ExitManifest>): string {
    const manifest = JSON.stringify({
      ...(JSON.parse(files["manifest.json"]!) as ExitManifest),
      ...change
    });
    const listed = parseChecksumList(files["SHA256SUMS"]!);

    if (!listed.ok) {
      throw new Error(listed.reason);
    }

    return folder({
      "manifest.json": manifest,
      SHA256SUMS: checksumList(
        [...listed.entries].map(([name, sha256]) => ({
          path: name,
          sha256: name === "manifest.json" ? sha256OfText(manifest) : sha256
        }))
      )
    });
  }

  afterAll(() => {
    for (const dir of scratch) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("still verifies", async () => {
    const manifest = JSON.parse(files["manifest.json"]!) as ExitManifest;
    const result = await verifyExportDirectory(folder());

    expect(manifest.formatVersion).toBe(1);
    expect(manifest.scope).toBe("no_costs_masked_employee_numbers");
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(result.counts.tables).toBe(manifest.tables.length);
    expect(result.counts.pdfs).toBeGreaterThan(0);
  });

  test("a changed table is still found", async () => {
    const name = "tables/awcms_ssk_units.csv";
    const result = await verifyExportDirectory(
      folder({ [name]: `${files[name]!}x` })
    );

    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain(name);
  });

  test("a version that does not exist and the scope of another version are refused", async () => {
    for (const [change, problem] of [
      [
        { formatVersion: EXIT_FORMAT_VERSION + 1 },
        "an unknown format or format version"
      ],
      [
        { scope: EXIT_SCOPE_CODE },
        "the scope does not belong to this format version"
      ],
      [
        { formatVersion: EXIT_FORMAT_VERSION },
        "the scope does not belong to this format version"
      ]
    ] as const) {
      const result = await verifyExportDirectory(withManifest(change));

      expect(result.ok).toBe(false);
      expect(result.issues[0]).toEqual({ path: "manifest.json", problem });
    }
  });

  test("it cannot pass for a later folder, which has the costs and a fingerprint for every letter and round", async () => {
    const unproven = (
      JSON.parse(files["manifest.json"]!) as ExitManifest
    ).snapshots.filter(
      (snapshot) => snapshot.table !== "awcms_ssk_document_templates"
    );

    expect(unproven.length).toBeGreaterThan(0);

    for (const formatVersion of [2, EXIT_FORMAT_VERSION]) {
      const result = await verifyExportDirectory(
        withManifest({ formatVersion, scope: EXIT_SCOPE_CODE })
      );

      expect(result.issues).toEqual([
        {
          path: "manifest.json",
          problem: "the tables are not those of this format version"
        },
        ...unproven.map((snapshot) => ({
          path: snapshot.path,
          problem: "the manifest names no fingerprint to check it by"
        }))
      ]);
    }
  });

  test("a table left out of the manifest and of the folder is missed", async () => {
    const gone = "awcms_ssk_number_sequences";
    const manifest = JSON.parse(files["manifest.json"]!) as ExitManifest;
    const dir = withManifest({
      tables: manifest.tables.filter((table) => table.table !== gone)
    });

    rmSync(path.join(dir, `tables/${gone}.csv`));

    const sums = path.join(dir, "SHA256SUMS");

    writeFileSync(
      sums,
      readFileSync(sums, "utf8")
        .split("\n")
        .filter((line) => !line.endsWith(`tables/${gone}.csv`))
        .join("\n")
    );
    expect((await verifyExportDirectory(dir)).issues).toEqual([
      {
        path: "manifest.json",
        problem: "the tables are not those of this format version"
      }
    ]);
  });

  test("the export writes version 4 now, with the logos of the letterhead, and says that the costs and numbers are inside", () => {
    expect(EXIT_FORMAT_VERSION).toBe(4);
    expect(EXIT_SCOPE_CODE).toBe("full_costs_and_employee_numbers");
    expect([...EXIT_VERSIONS.keys()]).toEqual([1, 2, 3, 4]);

    const added = (version: number) =>
      EXIT_VERSIONS.get(version)!.tables.filter(
        (table) => !EXIT_VERSIONS.get(version - 1)!.tables.includes(table)
      );

    expect(added(2)).toEqual([
      "awcms_ssk_duty_order_cost_lines",
      "awcms_ssk_duty_order_round_parts"
    ]);
    expect(added(3)).toEqual(["awcms_ssk_budget_codes"]);
    expect(added(4)).toEqual(["awcms_ssk_logos"]);
  });
});

describe("the grant lists against the migrations", () => {
  const read = (name: string) =>
    readFileSync(path.join(import.meta.dir, "../sql", name), "utf8");
  // What the roles were given first, then what a later migration added to them.
  const migration =
    read("9027_awcms_ssk_export_role.sql") +
    read("9032_awcms_ssk_budget_codes.sql") +
    read("9033_awcms_ssk_logos.sql") +
    read("9034_awcms_ssk_signed_duty_order.sql");

  function granted(
    privilege: "SELECT" | "INSERT",
    grantee: string
  ): ColumnGrants {
    const grants: Record<string, string[]> = {};

    for (const [, columns, table] of migration.matchAll(
      new RegExp(
        `GRANT ${privilege} \\(([^)]+)\\)\\s+ON ([a-z_]+) TO ${grantee};`,
        "g"
      )
    )) {
      (grants[table!] ??= []).push(
        ...columns!.split(",").map((name) => name.trim())
      );
    }

    return grants;
  }

  test("the export role gets exactly its lists, and the worker exactly its own", () => {
    expect(granted("SELECT", "awcms_ssk_export")).toEqual(
      SSK_EXPORT_ROLE_READ_COLUMNS
    );
    expect(granted("INSERT", "awcms_ssk_export")).toEqual(
      SSK_EXPORT_ROLE_INSERT_COLUMNS
    );
    expect(granted("SELECT", "awcms_worker")).toEqual(SSK_WORKER_READ_COLUMNS);
    // Nothing else is granted: one line opens the schema, two let the application write
    // the budget codes and the logos, one lets the worker sign a duty order, and every
    // other GRANT is one of the three kinds above. The worker's letters have two of them.
    expect(migration).toContain(
      "GRANT USAGE ON SCHEMA public TO awcms_ssk_export;"
    );
    expect(migration).toContain(
      "GRANT SELECT, INSERT, UPDATE ON awcms_ssk_budget_codes TO awcms_app;"
    );
    expect(migration).toContain(
      "GRANT SELECT, INSERT, UPDATE ON awcms_ssk_logos TO awcms_app;"
    );
    expect(migration).toContain(
      "GRANT UPDATE (status) ON awcms_ssk_duty_orders TO awcms_worker;"
    );
    expect(migration.match(/^\s*GRANT /gm)!.length).toBe(
      5 +
        Object.keys(SSK_EXPORT_ROLE_READ_COLUMNS).length +
        Object.keys(SSK_EXPORT_ROLE_INSERT_COLUMNS).length +
        Object.keys(SSK_WORKER_READ_COLUMNS).length
    );
  });

  test("the worker reads no cost, no letter content and no snapshot", () => {
    expect(SSK_WORKER_READ_COLUMNS).not.toHaveProperty(
      "awcms_ssk_duty_order_cost_lines"
    );
    expect(SSK_WORKER_READ_COLUMNS).not.toHaveProperty(
      "awcms_ssk_duty_order_round_parts"
    );

    const json = EXIT_TABLES.flatMap((entry) =>
      (entry.json ?? []).map((column) => `${entry.table}.${column.column}`)
    );

    for (const [table, columns] of Object.entries(SSK_WORKER_READ_COLUMNS)) {
      for (const column of columns) {
        expect(json).not.toContain(`${table}.${column}`);
      }
    }
  });

  test("a closed table is not named at all", () => {
    expect(Object.keys(EXIT_NOT_EXPORTED)).toEqual([
      "awcms_ssk_staff_positions"
    ]);
    expect(migration).not.toMatch(/ON awcms_ssk_staff_positions/);
  });

  test("a table is listed once, with its id and tenant, and a column once per table", () => {
    const names = EXIT_TABLES.map((entry) => entry.table);

    expect(new Set(names).size).toBe(names.length);

    for (const entry of EXIT_TABLES) {
      const all = exitReadableColumns(entry);

      expect(EXIT_NOT_EXPORTED[entry.table]).toBeUndefined();
      expect(entry.table).toMatch(/^awcms_ssk_[a-z_]+$/);
      expect(new Set(all).size).toBe(all.length);
      expect(entry.columns).toContain("id");
      expect(entry.columns).toContain("tenant_id");
    }
  });
});

describe("the connection of the export", () => {
  const saved = process.env.SSK_EXPORT_DATABASE_URL;
  const own = "postgres://awcms_ssk_export:x@db.test:5432/awcms";

  afterEach(() => {
    if (saved === undefined) {
      delete process.env.SSK_EXPORT_DATABASE_URL;
    } else {
      process.env.SSK_EXPORT_DATABASE_URL = saved;
    }
  });

  test("a shared login next to it is refused by name, and never printed", () => {
    for (const name of [
      "DATABASE_URL",
      "WORKER_DATABASE_URL",
      "SETUP_DATABASE_URL"
    ]) {
      let message = "";

      try {
        assertNoSharedLogins({
          SSK_EXPORT_DATABASE_URL: own,
          [name]: "postgres://someone:do-not-print@db.test/awcms"
        });
      } catch (error) {
        message = (error as Error).message;
      }

      expect(message).toContain(`(${name})`);
      expect(message).not.toContain("do-not-print");
    }
  });

  test("a blank shared login counts as absent, which is how the jobs-dedicated service withholds it", () => {
    expect(() =>
      assertNoSharedLogins({
        SSK_EXPORT_DATABASE_URL: own,
        DATABASE_URL: "",
        WORKER_DATABASE_URL: " "
      })
    ).not.toThrow();
  });

  test("without its own connection string it refuses, and falls back to nothing", () => {
    for (const value of [undefined, "", "  "]) {
      if (value === undefined) {
        delete process.env.SSK_EXPORT_DATABASE_URL;
      } else {
        process.env.SSK_EXPORT_DATABASE_URL = value;
      }

      expect(() => openExportDatabaseClient()).toThrow(
        /SSK_EXPORT_DATABASE_URL is required/
      );
    }
  });

  test("config:validate refuses it in the environment of a deployment", () => {
    const about = (env: Record<string, string>) =>
      validateEnv(env).filter((problem) =>
        problem.startsWith("SSK_EXPORT_DATABASE_URL")
      );

    expect(about({ SSK_EXPORT_DATABASE_URL: own })).toHaveLength(1);
    expect(about({ SSK_EXPORT_DATABASE_URL: own })[0]).not.toContain(own);
    expect(about({ SSK_EXPORT_DATABASE_URL: "" })).toEqual([]);
    expect(about({})).toEqual([]);
  });
});
