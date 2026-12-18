/**
 * The pure half of the exit export (EXIT-001; issue S1/24): the CSV the tables are
 * written in and read back from, the masking of employee numbers inside a frozen
 * snapshot (REQ-035), the shape of the manifest, and the checksum list.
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
import { maskEmployeeNumber, type CanonicalValue } from "./duty-order-snapshot";

export const EXIT_FORMAT = "ssk-exit-export";
export const EXIT_FORMAT_VERSION = 1;

/** What the export leaves out and changes, stated in the manifest so a reader never has to guess. */
export const EXIT_SCOPE_CODE = "no_costs_masked_employee_numbers";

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

// --- masking (REQ-035) ---------------------------------------------------------------------

/** A string that is nothing but an employee number: eight or more digits, with the separators people type. */
const NUMBER_ONLY = /^[\d .]+$/;
const NIP_LINE = /^(NIP\s+)([\d .]+)$/;

function digitCount(text: string): number {
  return (text.match(/\d/g) ?? []).length;
}

function maskText(text: string): { text: string; masked: boolean } {
  const line = NIP_LINE.exec(text);

  if (line && digitCount(line[2]!) >= 8) {
    return {
      text: `${line[1]}${maskEmployeeNumber(line[2]!.trim())}`,
      masked: true
    };
  }

  if (NUMBER_ONLY.test(text) && digitCount(text) >= 8) {
    return { text: maskEmployeeNumber(text.trim()) ?? "", masked: true };
  }

  return { text, masked: false };
}

export type Masked = { value: CanonicalValue; maskedValues: number };

/**
 * Hides all but the last four characters of every employee number in a frozen
 * snapshot. A letter prints the number of every executor and of its signer in table
 * cells, in a `NIP ...` line, and in the member list, so the walk masks, anywhere in
 * the tree: a string that is only an employee number (eight or more digits, with
 * spaces or dots), a line that is `NIP` followed by one, and the value of any
 * `employeeNumber` key. It is defence in depth: the stored round snapshot is already
 * masked (`sql/9015`), the letters are not.
 *
 * The masked copy no longer hashes to the `content_sha256` of the stored snapshot. The
 * manifest says so for every snapshot that changed (`redacted: true`) and keeps the
 * original fingerprint.
 */
export function maskEmployeeNumbers(value: CanonicalValue): Masked {
  let maskedValues = 0;

  const walk = (node: CanonicalValue, key: string | null): CanonicalValue => {
    if (typeof node === "string") {
      if (key === "employeeNumber" && digitCount(node) > 0) {
        maskedValues += 1;

        return maskEmployeeNumber(node) ?? "";
      }

      const result = maskText(node);

      if (result.masked) {
        maskedValues += 1;
      }

      return result.text;
    }

    if (Array.isArray(node)) {
      return node.map((item) => walk(item as CanonicalValue, null));
    }

    if (node !== null && typeof node === "object") {
      const record = node as {
        readonly [key: string]: CanonicalValue | undefined;
      };
      const next: { [key: string]: CanonicalValue } = {};

      for (const name of Object.keys(record)) {
        const child = record[name];

        if (child !== undefined) {
          next[name] = walk(child, name);
        }
      }

      return next;
    }

    return node;
  };

  const masked = walk(value, null);

  return { value: masked, maskedValues };
}

/** The bytes a snapshot is written as: indented JSON with a final newline. */
export function snapshotText(value: CanonicalValue): string {
  return `${JSON.stringify(value, null, 2)}\n`;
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
};

export type ManifestSnapshot = {
  table: string;
  column: string;
  rowId: string;
  path: string;
  bytes: number;
  sha256: string;
  /** The `content_sha256` the database recorded for the original, when the row has one. */
  recordedContentSha256: string | null;
  /** Employee numbers were masked, so the file no longer hashes to `recordedContentSha256`. */
  redacted: boolean;
  maskedValues: number;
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
  scope: typeof EXIT_SCOPE_CODE;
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
