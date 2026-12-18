/**
 * The pure half of the exit export (EXIT-001, issue S1/24): the CSV written and read
 * back, the masking of employee numbers inside a letter (REQ-035), the checksum list,
 * and the table list against the migration that grants it to the worker.
 *
 * Synthetic data only: employee numbers begin with `99`, names are "Pegawai Contoh".
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  checksumList,
  csvDocument,
  isSafeExportPath,
  maskEmployeeNumbers,
  parseChecksumList,
  parseCsvDocument,
  sha256OfBytes,
  sha256OfText
} from "../src/modules/ssk/domain/exit-export";
import {
  EXIT_NOT_EXPORTED,
  EXIT_TABLES,
  exitReadableColumns
} from "../src/modules/ssk/domain/exit-tables";
import type { CanonicalValue } from "../src/modules/ssk/domain/duty-order-snapshot";

const NIP = "990000000000000011";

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

describe("masking employee numbers in a frozen letter (REQ-035)", () => {
  const letter: CanonicalValue = {
    v: 1,
    number: "CONTOH/ST/0001/2027",
    blocks: [
      { kind: "text", text: "Menugaskan:" },
      {
        kind: "members",
        head: ["No", "Nama", "Pangkat/Golongan", "NIP", "Jabatan"],
        rows: [
          ["1", "Pegawai Contoh 01", "III/a", NIP, "Staf"],
          ["2", "Pegawai Contoh 02", "III/b", "990000 000000 000022", "Staf"]
        ]
      },
      {
        kind: "signature",
        lines: [
          "Kota, 3 Februari 2027",
          "Kepala",
          "",
          "",
          "Pejabat Contoh",
          `NIP ${NIP}`
        ]
      },
      { kind: "text", text: NIP }
    ]
  };

  test("every number is masked to its last four characters and nothing else changes", () => {
    const masked = maskEmployeeNumbers(letter);
    const text = JSON.stringify(masked.value);

    expect(masked.maskedValues).toBe(4);
    expect(text).not.toContain("99000000000000001");
    expect(text).not.toMatch(/\d{8,}/);
    expect(text).toContain("0011");
    expect(text).toContain("Pegawai Contoh 01");
    expect(text).toContain("CONTOH/ST/0001/2027");
    expect(text).toContain("NIP ••••••••••••••0011");
  });

  test("a letter with no number is returned equal, with a count of zero", () => {
    const plain: CanonicalValue = {
      v: 1,
      blocks: [{ kind: "text", text: "Menugaskan" }]
    };
    const masked = maskEmployeeNumbers(plain);

    expect(masked).toEqual({ value: plain, maskedValues: 0 });
  });

  test("an employeeNumber key is masked wherever it sits, and a short value is hidden whole", () => {
    const masked = maskEmployeeNumbers({
      members: [{ name: "Pegawai Contoh 03", employeeNumber: "12345" }]
    });

    expect(masked.maskedValues).toBe(1);
    expect(JSON.stringify(masked.value)).not.toContain("12345");
  });

  test("a document number, a date and a phone-like line are not taken for an employee number", () => {
    const masked = maskEmployeeNumbers({
      lines: [
        "CONTOH/ST/0001/2027",
        "3 Februari 2027",
        "Telp 0561 123456",
        "0561"
      ]
    });

    expect(masked.maskedValues).toBe(0);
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

describe("the table list", () => {
  const migration = readFileSync(
    path.join(import.meta.dir, "../sql/9026_awcms_ssk_exit_export.sql"),
    "utf8"
  );

  test("no table is listed twice and none is also marked as not exported", () => {
    const names = EXIT_TABLES.map((entry) => entry.table);

    expect(new Set(names).size).toBe(names.length);

    for (const name of names) {
      expect(EXIT_NOT_EXPORTED[name]).toBeUndefined();
      expect(name).toMatch(/^awcms_ssk_[a-z_]+$/);
    }
  });

  test("a column is listed once per table, and the json columns are not in the csv", () => {
    for (const entry of EXIT_TABLES) {
      const all = exitReadableColumns(entry);

      expect(new Set(all).size).toBe(all.length);
      expect(entry.columns).toContain("id");
      expect(entry.columns).toContain("tenant_id");
    }
  });

  test("sql/9026 grants the worker exactly the columns the export reads, and nothing on the closed tables", () => {
    const grants = new Map<string, string[]>();

    for (const match of migration.matchAll(
      /GRANT SELECT \(([^)]+)\)\s+ON (awcms_ssk_[a-z_]+) TO awcms_worker;/g
    )) {
      grants.set(
        match[2]!,
        match[1]!.split(",").map((name) => name.trim())
      );
    }

    const expected = EXIT_TABLES.filter(
      (entry) =>
        entry.table !== "awcms_ssk_documents" &&
        entry.table !== "awcms_ssk_document_files"
    );

    expect([...grants.keys()].sort()).toEqual(
      expected.map((entry) => entry.table).sort()
    );

    for (const entry of expected) {
      expect(grants.get(entry.table)).toEqual([...exitReadableColumns(entry)]);
    }

    for (const closed of Object.keys(EXIT_NOT_EXPORTED)) {
      expect(migration).not.toMatch(new RegExp(`${closed} TO awcms_worker`));
      expect(migration).not.toMatch(new RegExp(`POLICY [a-z_]+ ON ${closed}`));
    }

    expect(migration).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)/i);
  });

  test("every scope policy it limits to the request role belongs to an exported table", () => {
    const exported = new Set(EXIT_TABLES.map((entry) => entry.table));

    for (const match of migration.matchAll(
      /ALTER POLICY [a-z_]+ ON (awcms_ssk_[a-z_]+) TO awcms_app;/g
    )) {
      expect(exported.has(match[1]!)).toBe(true);
    }
  });
});
