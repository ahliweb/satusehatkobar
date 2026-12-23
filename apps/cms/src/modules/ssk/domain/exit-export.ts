/**
 * The pure half of the exit export (EXIT-001; issue S1/24, ADR-SSK-0016): the CSV the
 * tables are written in and read back from, the shape of the manifest, and the checksum
 * list.
 *
 * No database, no file system, no clock: `application/exit-export.ts` does the reading
 * and writing, `application/exit-export-verify.ts` the offline check.
 *
 * CSV, on purpose written so that nothing but a CSV reader is needed to read it back:
 *
 *   - UTF-8, a header row of column names, CRLF between rows (RFC 4180), every value
 *     already text (the database casts it, so a date or a number has one spelling);
 *   - a NULL is an empty cell and an empty text is a quoted empty cell (`""`), so the
 *     two stay apart;
 *   - spreadsheet formulas are neutralised in the reversible mode of
 *     `csvCellForWrite` (a cell that starts with `=`, `+`, `-`, `@`, TAB or CR gets one
 *     leading apostrophe), and `restoreCsvCell` removes exactly that apostrophe. An
 *     importer that is not a spreadsheet applies it to every cell it reads.
 */
import { createHash } from "node:crypto";

import {
  csvCellForWrite,
  restoreCsvCell
} from "../../../lib/security/csv-formula";
import type { CanonicalValue } from "./duty-order-snapshot";
import { EXIT_TABLES, type ExitPictureColumn } from "./exit-tables";

export const EXIT_FORMAT = "ssk-exit-export";
export const EXIT_FORMAT_VERSION = 4;

/** What the folder carries, stated in the manifest so a reader never has to guess. */
export const EXIT_SCOPE_CODE = "full_costs_and_employee_numbers";

const tablesWithout = (...later: string[]) =>
  EXIT_TABLES.map((entry) => entry.table).filter(
    (table) => !later.includes(table)
  );

/**
 * The scope and the tables that belong to each format version. Version 1 is from before
 * ADR-SSK-0016: it left the costs out and masked the employee numbers. Version 2 is from
 * before the shared list of funding sources and account codes (REQ-079), version 3 from
 * before the logos of the letterhead (REQ-080). A folder of an earlier version can still
 * be checked, no longer written. A table added to `EXIT_TABLES` needs a new version here,
 * or the folders written before it stop verifying.
 */
export const EXIT_VERSIONS: ReadonlyMap<
  number,
  { scope: string; tables: readonly string[] }
> = new Map([
  [
    1,
    {
      scope: "no_costs_masked_employee_numbers",
      tables: tablesWithout(
        "awcms_ssk_duty_order_cost_lines",
        "awcms_ssk_duty_order_round_parts",
        "awcms_ssk_budget_codes",
        "awcms_ssk_logos"
      )
    }
  ],
  [
    2,
    {
      scope: EXIT_SCOPE_CODE,
      tables: tablesWithout("awcms_ssk_budget_codes", "awcms_ssk_logos")
    }
  ],
  [
    3,
    {
      scope: EXIT_SCOPE_CODE,
      tables: tablesWithout("awcms_ssk_logos")
    }
  ],
  [
    EXIT_FORMAT_VERSION,
    {
      scope: EXIT_SCOPE_CODE,
      tables: EXIT_TABLES.map((entry) => entry.table)
    }
  ]
]);

export function sha256OfText(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function sha256OfBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// --- CSV -----------------------------------------------------------------------------------

/**
 * A document of `columns` and `rows`. A cell is written by `csvCellForWrite` in its
 * reversible mode, inline in the `map` below because `tests/csv-formula-neutralisation
 * .test.ts` holds every comma-joined row in `src/` to that: a NULL is an empty cell and
 * an empty text is `""`, the one thing this file adds.
 */
export function csvDocument(
  columns: readonly string[],
  rows: readonly (readonly (string | null)[])[]
): string {
  const lines = [
    columns.map((column) => csvCellForWrite(column)).join(","),
    ...rows.map((row) =>
      row
        .map((value) =>
          value === null
            ? ""
            : value === ""
              ? '""'
              : csvCellForWrite(value, { reversible: true })
        )
        .join(",")
    )
  ];

  return `${lines.join("\r\n")}\r\n`;
}

export type CsvParseResult =
  | { ok: true; header: string[]; rows: (string | null)[][] }
  | { ok: false; reason: string };

/**
 * Reads a document written by {@link csvDocument}: RFC 4180 with CRLF, quoted cells,
 * `""` for a quote inside a cell. A quoted empty cell is the empty text, an unquoted
 * empty cell is NULL. Every other cell is passed through `restoreCsvCell`, which undoes
 * the formula apostrophe. The header is not restored (column names are code).
 */
export function parseCsvDocument(text: string): CsvParseResult {
  const records: { value: string; quoted: boolean }[][] = [];
  let record: { value: string; quoted: boolean }[] = [];
  let value = "";
  let quoted = false;
  let inQuotes = false;
  let at = 0;

  const endCell = () => {
    record.push({ value, quoted });
    value = "";
    quoted = false;
  };

  while (at < text.length) {
    const char = text[at]!;

    if (inQuotes) {
      if (char === '"') {
        if (text[at + 1] === '"') {
          value += '"';
          at += 2;
          continue;
        }

        inQuotes = false;
        at += 1;
        continue;
      }

      value += char;
      at += 1;
      continue;
    }

    if (char === '"' && value === "" && !quoted) {
      inQuotes = true;
      quoted = true;
      at += 1;
      continue;
    }

    if (char === ",") {
      endCell();
      at += 1;
      continue;
    }

    if (char === "\r" && text[at + 1] === "\n") {
      endCell();
      records.push(record);
      record = [];
      at += 2;
      continue;
    }

    if (char === "\n" || char === "\r") {
      return { ok: false, reason: "a bare line break outside a quoted cell" };
    }

    if (quoted) {
      return { ok: false, reason: "text after the closing quote of a cell" };
    }

    value += char;
    at += 1;
  }

  if (inQuotes) {
    return { ok: false, reason: "a quoted cell is never closed" };
  }

  if (value !== "" || quoted || record.length > 0) {
    return { ok: false, reason: "the last row does not end with a line break" };
  }

  const first = records[0];

  if (!first) {
    return { ok: false, reason: "no header row" };
  }

  const header = first.map((cell) => cell.value);

  for (const row of records.slice(1)) {
    if (row.length !== header.length) {
      return {
        ok: false,
        reason: `a row has ${row.length} cells, the header has ${header.length}`
      };
    }
  }

  return {
    ok: true,
    header,
    rows: records
      .slice(1)
      .map((row) =>
        row.map((cell) =>
          cell.value === "" && !cell.quoted ? null : restoreCsvCell(cell.value)
        )
      )
  };
}

/** The bytes a snapshot is written as: indented JSON with a final newline. */
export function snapshotText(value: CanonicalValue): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The file of a picture: named by its row, `.png` or `.jpg` by the type the row records. */
export function picturePath(
  directory: string,
  rowId: string,
  mediaType: string
): string {
  return `${directory}/${rowId}.${mediaType === "image/png" ? "png" : "jpg"}`;
}

// --- the manifest --------------------------------------------------------------------------

export type ManifestTable = {
  table: string;
  file: string;
  columns: string[];
  rows: number;
  bytes: number;
  sha256: string;
  /** The `jsonb` columns that are NOT in the CSV and where their files are. */
  jsonColumns: { column: string; directory: string }[];
  /** The picture that is NOT in the CSV, one file per row: see {@link picturePath}. */
  picture?: ExitPictureColumn;
};

export type ManifestSnapshot = {
  table: string;
  column: string;
  rowId: string;
  path: string;
  bytes: number;
  sha256: string;
  /**
   * The `content_sha256` the database recorded, when the row has one: of a letter, or of a
   * round, which hashes to it together with its two parts.
   */
  recordedContentSha256: string | null;
  /** Version 1 only: employee numbers were masked, so the file no longer hashes to `recordedContentSha256`. */
  redacted?: boolean;
};

export type ManifestFile = {
  fileId: string;
  documentId: string;
  scanStatus: string;
  superseded: boolean;
  recordedSha256: string;
  byteSize: number;
  /** `null` when the bytes were not written; `withheld` then says why. */
  path: string | null;
  withheld: "not_clean" | "object_missing" | "fingerprint_mismatch" | null;
};

export type ExitManifest = {
  format: typeof EXIT_FORMAT;
  formatVersion: number;
  exportId: string;
  tenantId: string;
  exportedAt: string;
  scope: string;
  csv: {
    encoding: "UTF-8";
    lineEnding: "CRLF";
    nullCell: "empty";
    emptyTextCell: '""';
    formulaNeutralisation: string;
  };
  tables: ManifestTable[];
  snapshots: ManifestSnapshot[];
  files: ManifestFile[];
  notExported: { table: string; reason: string }[];
  totals: {
    rows: number;
    snapshots: number;
    files: number;
    filesWritten: number;
  };
};

export const CSV_NEUTRALISATION_NOTE =
  "A cell that starts, after any run of apostrophes, with =, +, -, @, TAB, CR or their full-width forms was written with one extra leading apostrophe. A reader that is not a spreadsheet removes exactly one leading apostrophe from a cell when what remains still starts with apostrophes followed by such a character.";

/** `sha256sum -c` compatible: `<hex>  <path>`, sorted by path, one per line. */
export function checksumList(
  entries: readonly { path: string; sha256: string }[]
): string {
  return [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((entry) => `${entry.sha256}  ${entry.path}\n`)
    .join("");
}

export function parseChecksumList(
  text: string
): { ok: true; entries: Map<string, string> } | { ok: false; reason: string } {
  const entries = new Map<string, string>();

  for (const line of text.split("\n")) {
    if (line === "") {
      continue;
    }

    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);

    if (!match) {
      return { ok: false, reason: "a line is not `<sha256>  <path>`" };
    }

    if (entries.has(match[2]!)) {
      return { ok: false, reason: `a path is listed twice` };
    }

    entries.set(match[2]!, match[1]!);
  }

  return { ok: true, entries };
}

/** A path inside the export: relative, forward slashes, no `..`, no hidden or odd characters. */
export function isSafeExportPath(path: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(path) &&
    !path.split("/").some((part) => part === "." || part === "..")
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
