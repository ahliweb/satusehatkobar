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
 *   - the manifest is the manifest the checksum list covers, has a known format, and lists
 *     the tables of that format, no more and no fewer;
 *   - every table file has the columns, the row count, the size and the SHA-256 the
 *     manifest says, and parses as the CSV it claims to be;
 *   - every snapshot a table promises exists; a letter hashes to the `content_sha256` the
 *     database recorded for it, and so does a round once its costs and employee numbers
 *     are put back (in a version 1 folder: only the letters that were not masked);
 *   - every logo has its picture, and that and every signed original has the SHA-256 the
 *     database recorded.
 *
 * Content that does not match its recorded fingerprint is a finding about the source, not
 * about the copy, and is marked `contentMismatch`: `exportTenant` reports it and keeps the
 * folder, because an exit export must not be impossible over one altered row.
 *
 * It does not prove that the data is complete against the source (the source is not
 * here); the export's own integration test does that against a database.
 *
 * An export of some years is tens of thousands of small files and a few large tables. The files
 * are read by their place on the disk, a table is taken apart one row at a time, and only what
 * has a content to compare is read a second time, a group of files after another.
 */
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  contentSha256,
  reconstructRoundSnapshot,
  type CanonicalValue
} from "../domain/duty-order-snapshot";
import {
  EXIT_FORMAT,
  EXIT_VERSIONS,
  isSafeExportPath,
  parseChecksumList,
  picturePath,
  readCsvDocument,
  sha256OfBytes,
  type ExitManifest,
  type ManifestSnapshot
} from "../domain/exit-export";
import { EXIT_TABLES } from "../domain/exit-tables";

/** Tables whose snapshots the database recorded a `content_sha256` for: letters and rounds. */
const FINGERPRINTED = new Set(
  EXIT_TABLES.filter(
    (entry) => entry.json && entry.columns.includes("content_sha256")
  ).map((entry) => entry.table)
);

/**
 * So many snapshots are compared at once. The two parts of a round lie far from it on the disk:
 * read one round after another they cost a seek each, and read all together they would be in
 * memory all together.
 */
export const COMPARED_TOGETHER = 2_000;

export type VerifyIssue = {
  path: string;
  problem: string;
  /** The file is as it was exported; its content differs from the fingerprint the database recorded. */
  contentMismatch?: true;
};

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

async function listFiles(
  root: string,
  relative = "",
  found: string[] = []
): Promise<string[]> {
  const entries = await readdir(path.join(root, relative), {
    withFileTypes: true
  });

  for (const entry of entries) {
    const next = relative === "" ? entry.name : `${relative}/${entry.name}`;

    if (entry.isDirectory()) {
      await listFiles(root, next, found);
    } else if (entry.isFile()) {
      found.push(next);
    } else {
      // A link or a device inside an export is never expected.
      found.push(`${next}\u0000not-a-regular-file`);
    }
  }

  return found;
}

/**
 * The files by their inode numbers, which is about how they lie on the disk. A directory names
 * them in no such order, and a disk that has to seek for each of them reads the tens of
 * thousands of files of an export ten times slower that way.
 */
async function inDiskOrder(root: string, names: string[]): Promise<string[]> {
  const places = await Promise.all(
    names.map(async (name) => ({
      name,
      inode: (await lstat(path.join(root, name))).ino
    }))
  );

  return places.sort((a, b) => a.inode - b.inode).map(({ name }) => name);
}

/**
 * `beforeRead` is called with each file before it is read, and what it throws ends the check: a
 * large folder on a slow disk takes minutes, and an export that is stopped must not sit them out.
 */
export async function verifyExportDirectory(
  dir: string,
  beforeRead: (file: string) => void = () => undefined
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

  const readBelow = (relative: string): Promise<Buffer> => {
    beforeRead(relative);

    return readFile(path.join(root, relative));
  };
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
  const onDisk = await inDiskOrder(
    root,
    present.filter((name) => !name.includes("\u0000") && name !== "SHA256SUMS")
  );

  for (const name of onDisk) {
    hashes.set(name, sha256OfBytes(await readBelow(name)));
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

  const version = EXIT_VERSIONS.get(manifest.formatVersion);

  if (manifest.format !== EXIT_FORMAT || version === undefined) {
    fail("manifest.json", "an unknown format or format version");

    return result();
  }

  if (manifest.scope !== version.scope) {
    fail("manifest.json", "the scope does not belong to this format version");
  }

  const tablesListed = manifest.tables.map((table) => table.table).sort();

  if (tablesListed.join() !== [...version.tables].sort().join()) {
    fail("manifest.json", "the tables are not those of this format version");
  }

  const read = async (relative: string): Promise<Buffer | null> =>
    isSafeExportPath(relative) ? readBelow(relative).catch(() => null) : null;
  /** What the first pass found; null for a file that is not there. */
  const sha256Of = (relative: string): string | null =>
    isSafeExportPath(relative) ? (hashes.get(relative) ?? null) : null;
  const claimed = new Set<string>(["manifest.json", "SHA256SUMS"]);
  /** `<round id> <part kind>` to the file of that part. */
  const partFiles = new Map<string, string>();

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

    if (sha256Of(table.file) !== table.sha256) {
      fail(table.file, "the SHA-256 differs from the manifest");
    }

    const picture = EXIT_TABLES.find(
      (entry) => entry.table === table.table
    )?.picture;
    const isParts = table.table === "awcms_ssk_duty_order_round_parts";
    const needed: (string | null)[][] = [];
    const parsed = readCsvDocument(bytes.toString("utf8"), (row) => {
      if (isParts || picture) {
        needed.push(row);
      }
    });

    if (!parsed.ok) {
      fail(table.file, `not a valid CSV: ${parsed.reason}`);
      continue;
    }

    if (parsed.header.join(",") !== table.columns.join(",")) {
      fail(table.file, "the header differs from the manifest columns");
    }

    if (parsed.rows !== table.rows) {
      fail(table.file, "the row count differs from the manifest");
    }

    counts.rows += parsed.rows;

    if (isParts) {
      const [id, roundId, partKind] = ["id", "round_id", "part_kind"].map(
        (column) => parsed.header.indexOf(column)
      ) as [number, number, number];

      for (const row of needed) {
        partFiles.set(
          `${row[roundId]} ${row[partKind]}`,
          `${table.jsonColumns[0]?.directory}/${row[id]}.json`
        );
      }
    }

    if (picture) {
      const [id, mediaType, recorded] = [
        "id",
        "media_type",
        "content_sha256"
      ].map((column) => parsed.header.indexOf(column)) as [
        number,
        number,
        number
      ];

      for (const row of needed) {
        const file = picturePath(
          picture.directory,
          `${row[id]}`,
          `${row[mediaType]}`
        );
        const sha256 = sha256Of(file);

        claimed.add(file);

        if (sha256 === null) {
          fail(file, "the picture is missing");
        } else if (sha256 !== row[recorded]) {
          fail(file, "the picture does not match the recorded SHA-256");
        }
      }
    }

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
  const place = new Map(onDisk.map((name, index) => [name, index]));
  const isUnproven = (snapshot: ManifestSnapshot) =>
    snapshot.redacted || snapshot.recordedContentSha256 === null;
  const isRound = (snapshot: ManifestSnapshot) =>
    snapshot.table === "awcms_ssk_duty_order_rounds";
  const partOf = (snapshot: ManifestSnapshot, kind: "identities" | "costs") =>
    partFiles.get(`${snapshot.rowId} ${kind}`) ?? "";
  /** What a content is made of: the snapshot, and of a round the two parts taken out of it. */
  const filesOf = (snapshot: ManifestSnapshot): string[] =>
    isRound(snapshot)
      ? [
          snapshot.path,
          partOf(snapshot, "identities"),
          partOf(snapshot, "costs")
        ]
      : [snapshot.path];

  for (let at = 0; at < manifest.snapshots.length; at += COMPARED_TOGETHER) {
    const together = manifest.snapshots.slice(at, at + COMPARED_TOGETHER);
    const contents = new Map<string, Buffer | null>();
    const needed = together
      .filter((snapshot) => !isUnproven(snapshot))
      .flatMap(filesOf)
      .filter((name) => place.has(name))
      .sort((a, b) => place.get(a)! - place.get(b)!);

    for (const name of needed) {
      const bytes = await read(name);

      if (bytes === null) {
        fail(name, "it could not be read a second time");
      }

      contents.set(name, bytes);
    }

    // A missing part shows below, as a round that does not hash to its fingerprint.
    const valueOf = (name: string) => {
      const bytes = contents.get(name) ?? null;

      return bytes === null
        ? null
        : (JSON.parse(bytes.toString("utf8")) as CanonicalValue);
    };

    for (const snapshot of together) {
      counts.snapshots += 1;
      claimed.add(snapshot.path);

      const sha256 = sha256Of(snapshot.path);

      if (sha256 === null) {
        fail(snapshot.path, "the snapshot file is missing");
        continue;
      }

      if (sha256 !== snapshot.sha256) {
        fail(snapshot.path, "the SHA-256 differs from the manifest");
      }

      // Only a version 1 folder may leave a letter or a round without its fingerprint.
      if (isUnproven(snapshot)) {
        if (manifest.formatVersion > 1 && FINGERPRINTED.has(snapshot.table)) {
          fail(
            snapshot.path,
            "the manifest names no fingerprint to check it by"
          );
        }

        continue;
      }

      // Named above. What nobody could read says nothing about the record.
      if (filesOf(snapshot).some((name) => contents.get(name) === null)) {
        continue;
      }

      try {
        const value = valueOf(snapshot.path);
        const content = isRound(snapshot)
          ? reconstructRoundSnapshot({
              masked: value,
              identities: valueOf(partOf(snapshot, "identities")),
              costs: valueOf(partOf(snapshot, "costs"))
            })
          : value;

        if (contentSha256(content) !== snapshot.recordedContentSha256) {
          issues.push({
            path: snapshot.path,
            problem: "the content does not hash to the recorded content_sha256",
            contentMismatch: true
          });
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

    const sha256 = sha256Of(file.path);

    if (sha256 === null) {
      fail(file.path, "the signed original is missing");
    } else if (sha256 !== file.recordedSha256) {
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
