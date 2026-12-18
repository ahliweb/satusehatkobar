/**
 * Offline check of an exit export (EXIT-001; issue S1/24). It reads a folder written by
 * `exportTenant` and nothing else: no database, no network, no file store. An operator
 * runs it on the copy that was handed over (`bun run ssk:export:verify -- --dir=<folder>`),
 * and `exportTenant` runs it on its own output before the folder gets its final name.
 *
 * It proves what a copy can prove without the system that wrote it:
 *
 *   - every file is listed in `SHA256SUMS` with the right SHA-256 and nothing else is in
 *     the folder (a file added later is as suspect as one changed);
 *   - the manifest is the manifest the checksum list covers and has a known format;
 *   - every table file has the columns, the row count, the size and the SHA-256 the
 *     manifest says, and parses as the CSV it claims to be;
 *   - every snapshot a table promises exists, and a snapshot that was NOT masked still
 *     hashes to the `content_sha256` the database recorded for it;
 *   - every signed original has the SHA-256 the database recorded.
 *
 * It does not prove that the data is complete against the source (the source is not
 * here); the export's own integration test does that against a database.
 */
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  contentSha256,
  type CanonicalValue
} from "../domain/duty-order-snapshot";
import {
  EXIT_FORMAT,
  EXIT_FORMAT_VERSION,
  isSafeExportPath,
  parseChecksumList,
  parseCsvDocument,
  sha256OfBytes,
  type ExitManifest
} from "../domain/exit-export";

export type VerifyIssue = { path: string; problem: string };

export type VerifyResult = {
  ok: boolean;
  issues: VerifyIssue[];
  counts: {
    files: number;
    tables: number;
    rows: number;
    snapshots: number;
    pdfs: number;
  };
};

async function listFiles(root: string, relative = ""): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), {
    withFileTypes: true
  });
  const found: string[] = [];

  for (const entry of entries) {
    const next = relative === "" ? entry.name : `${relative}/${entry.name}`;

    if (entry.isDirectory()) {
      found.push(...(await listFiles(root, next)));
    } else if (entry.isFile()) {
      found.push(next);
    } else {
      // A link or a device inside an export is never expected.
      found.push(`${next}\u0000not-a-regular-file`);
    }
  }

  return found;
}

export async function verifyExportDirectory(
  dir: string
): Promise<VerifyResult> {
  const issues: VerifyIssue[] = [];
  const counts = { files: 0, tables: 0, rows: 0, snapshots: 0, pdfs: 0 };
  const fail = (file: string, problem: string) =>
    issues.push({ path: file, problem });
  const result = (): VerifyResult => ({
    ok: issues.length === 0,
    issues,
    counts
  });
  const root = path.resolve(dir);
  const top = await lstat(root).catch(() => null);

  if (!top || !top.isDirectory()) {
    fail(".", "the export folder does not exist");

    return result();
  }

  const present = await listFiles(root);

  counts.files = present.length;

  for (const name of present) {
    if (name.includes("\u0000")) {
      fail(name.split("\u0000")[0]!, "not a regular file");
    } else if (!isSafeExportPath(name)) {
      fail(name, "the name is not an allowed export path");
    }
  }

  // --- the checksum list ---------------------------------------------------------------
  const sums = await readFile(path.join(root, "SHA256SUMS"), "utf8").catch(
    () => null
  );

  if (sums === null) {
    fail("SHA256SUMS", "missing");

    return result();
  }

  const listed = parseChecksumList(sums);

  if (!listed.ok) {
    fail("SHA256SUMS", listed.reason);

    return result();
  }

  const hashes = new Map<string, string>();

  for (const name of present) {
    if (name.includes("\u0000") || name === "SHA256SUMS") {
      continue;
    }

    const bytes = await readFile(path.join(root, name));

    hashes.set(name, sha256OfBytes(bytes));
  }

  for (const [name, expected] of listed.entries) {
    const actual = hashes.get(name);

    if (actual === undefined) {
      fail(name, "listed in SHA256SUMS but missing");
    } else if (actual !== expected) {
      fail(name, "SHA-256 differs from SHA256SUMS");
    }
  }

  for (const name of hashes.keys()) {
    if (!listed.entries.has(name)) {
      fail(name, "present but not listed in SHA256SUMS");
    }
  }

  // --- the manifest --------------------------------------------------------------------
  let manifest: ExitManifest;

  try {
    manifest = JSON.parse(
      await readFile(path.join(root, "manifest.json"), "utf8")
    ) as ExitManifest;
  } catch {
    fail("manifest.json", "missing or not JSON");

    return result();
  }

  if (
    manifest.format !== EXIT_FORMAT ||
    manifest.formatVersion !== EXIT_FORMAT_VERSION
  ) {
    fail("manifest.json", "an unknown format or format version");

    return result();
  }

  const read = async (relative: string): Promise<Buffer | null> =>
    isSafeExportPath(relative)
      ? readFile(path.join(root, relative)).catch(() => null)
      : null;
  const claimed = new Set<string>(["manifest.json", "SHA256SUMS"]);

  // --- tables --------------------------------------------------------------------------
  for (const table of manifest.tables) {
    counts.tables += 1;
    claimed.add(table.file);

    const bytes = await read(table.file);

    if (bytes === null) {
      fail(table.file, "the table file is missing");
      continue;
    }

    if (bytes.length !== table.bytes) {
      fail(table.file, "the size differs from the manifest");
    }

    if (sha256OfBytes(bytes) !== table.sha256) {
      fail(table.file, "the SHA-256 differs from the manifest");
    }

    const parsed = parseCsvDocument(bytes.toString("utf8"));

    if (!parsed.ok) {
      fail(table.file, `not a valid CSV: ${parsed.reason}`);
      continue;
    }

    if (parsed.header.join(",") !== table.columns.join(",")) {
      fail(table.file, "the header differs from the manifest columns");
    }

    if (parsed.rows.length !== table.rows) {
      fail(table.file, "the row count differs from the manifest");
    }

    counts.rows += parsed.rows.length;

    // Every snapshot the table promises, once per row that has the column.
    for (const json of table.jsonColumns) {
      const promised = manifest.snapshots.filter(
        (snapshot) =>
          snapshot.table === table.table && snapshot.column === json.column
      );

      if (promised.length > table.rows) {
        fail(table.file, `more ${json.column} snapshots than rows`);
      }
    }
  }

  // --- snapshots -----------------------------------------------------------------------
  for (const snapshot of manifest.snapshots) {
    counts.snapshots += 1;
    claimed.add(snapshot.path);

    const bytes = await read(snapshot.path);

    if (bytes === null) {
      fail(snapshot.path, "the snapshot file is missing");
      continue;
    }

    if (sha256OfBytes(bytes) !== snapshot.sha256) {
      fail(snapshot.path, "the SHA-256 differs from the manifest");
    }

    if (!snapshot.redacted && snapshot.recordedContentSha256 !== null) {
      try {
        const value = JSON.parse(bytes.toString("utf8")) as CanonicalValue;

        if (contentSha256(value) !== snapshot.recordedContentSha256) {
          fail(
            snapshot.path,
            "the content does not hash to the recorded content_sha256"
          );
        }
      } catch {
        fail(snapshot.path, "not valid JSON");
      }
    }
  }

  // --- signed originals ----------------------------------------------------------------
  for (const file of manifest.files) {
    if (file.path === null) {
      if (file.withheld === null) {
        fail(file.fileId, "no path and no reason for withholding it");
      }

      continue;
    }

    counts.pdfs += 1;
    claimed.add(file.path);

    const bytes = await read(file.path);

    if (bytes === null) {
      fail(file.path, "the signed original is missing");
    } else if (sha256OfBytes(bytes) !== file.recordedSha256) {
      fail(
        file.path,
        "the signed original does not match the recorded SHA-256"
      );
    }
  }

  for (const name of hashes.keys()) {
    if (!claimed.has(name)) {
      fail(name, "present but not described by the manifest");
    }
  }

  return result();
}
