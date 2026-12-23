/**
 * ssk-export-verify.ts - `bun run ssk:export:verify -- --dir=<folder>`
 * (Satu Sehat Kobar, issue S1/24, EXIT-001).
 *
 * Checks a folder written by `bun run ssk:export` with nothing but the folder: every
 * file against `SHA256SUMS` and the manifest, every table's header and row count, every
 * letter and every round against the fingerprint the database recorded, and every logo and
 * every signed original against its recorded SHA-256 (rules in
 * `src/modules/ssk/application/exit-export-verify.ts`). Folders of format version 1, which
 * had no costs and masked numbers, verify too. It opens no database and no network
 * connection and changes nothing, so it can run on any copy, on any machine.
 *
 * Exit code: 0 the folder verifies, 1 it does not (each issue is printed), 64 bad usage.
 */
import { verifyExportDirectory } from "../src/modules/ssk/application/exit-export-verify";

async function main() {
  const dir = process.argv
    .find((arg) => arg.startsWith("--dir="))
    ?.slice("--dir=".length);

  if (!dir) {
    console.error("usage: bun run ssk:export:verify -- --dir=<export folder>");
    process.exit(64);
  }

  const result = await verifyExportDirectory(dir);

  for (const issue of result.issues) {
    console.error(`FAIL ${issue.path}: ${issue.problem}`);
  }

  console.log(
    `ssk:export:verify ${result.ok ? "OK" : "FAILED"}: ${result.counts.files} file(s), ${result.counts.tables} table(s), ${result.counts.rows} row(s), ${result.counts.snapshots} snapshot(s), ${result.counts.pdfs} signed original(s).`
  );

  process.exit(result.ok ? 0 : 1);
}

if (import.meta.main) {
  await main();
}
