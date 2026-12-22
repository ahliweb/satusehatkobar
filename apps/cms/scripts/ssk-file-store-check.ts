/**
 * ssk-file-store-check.ts - `bun run ssk:file-store:check [-- --read-only]`
 * (Satu Sehat Kobar, ADR-SSK-0015).
 *
 * Asks the configured private store the questions the application depends on. A provider is
 * used only after it has answered them with the owner's bucket and keys:
 *
 *   - a key that does not exist is a missing file, not a failure;
 *   - of two writers that arrive together exactly one wins, and a later one is refused;
 *   - the file of the winner comes back, and is gone once removed.
 *
 * With `--read-only` the keys at hand must NOT be able to write. Run it like that for the
 * scan and the export, whose pair only reads.
 *
 * It writes small synthetic files under random keys and removes them. It opens no database.
 *
 * Exit code: 0 every answer is the expected one, 1 one is not (it is printed).
 */
import { logScriptFailure } from "../src/lib/logging/error-log";
import {
  SskFileStoreError,
  type SskFileStore
} from "../src/modules/ssk/application/file-store";
import { newStorageKey } from "../src/modules/ssk/domain/signed-file";
import { requireSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

/** No tenant has this id, so a file left behind cannot be taken for a real one. */
const NO_TENANT = "00000000-0000-0000-0000-000000000000";

/** Two writers may miss each other once; hardly every time. */
const ROUNDS = 5;
const MAX_BYTES = 1024;

const file = (label: string) =>
  new TextEncoder().encode(`%PDF-1.7\n% synthetic ${label}\n%%EOF\n`);

/** `"written"`, `"exists"`, or what the store said instead. */
async function write(
  store: SskFileStore,
  key: string,
  bytes: Uint8Array
): Promise<string> {
  try {
    await store.put(key, bytes);

    return "written";
  } catch (error) {
    if (error instanceof SskFileStoreError) {
      return error.code === "exists" ? "exists" : error.message;
    }

    throw error;
  }
}

async function expectMissing(store: SskFileStore, key: string) {
  if (await store.get(key, MAX_BYTES)) {
    throw new Error("a key without a file came back with one");
  }
}

async function expectOneWinner(store: SskFileStore) {
  const key = newStorageKey(NO_TENANT);
  const files = [file("first"), file("second")];

  try {
    const answers = await Promise.all(
      files.map((bytes) => write(store, key, bytes))
    );
    const winner = files[answers.indexOf("written")];

    if (!winner || !answers.includes("exists")) {
      throw new Error(
        `two writers of one key were answered "${answers.join('" and "')}"`
      );
    }

    const later = await write(store, key, file("later"));

    if (later !== "exists") {
      throw new Error(`a writer of a taken key was answered "${later}"`);
    }

    const kept = await store.get(key, MAX_BYTES);

    if (!kept || Buffer.compare(kept, winner) !== 0) {
      throw new Error("the file of the winner did not come back");
    }
  } catch (error) {
    await store.remove(key).catch(() => undefined);
    throw error;
  }

  await store.remove(key);
  await expectMissing(store, key);
}

/** What the store can do, in one sentence. It throws when that is not what is needed. */
export async function checkFileStore(
  store: SskFileStore,
  readOnly: boolean
): Promise<string> {
  await expectMissing(store, newStorageKey(NO_TENANT));

  if (readOnly) {
    const key = newStorageKey(NO_TENANT);
    const answer = await write(store, key, file("intruder"));

    if (answer === "written") {
      await store.remove(key);
      throw new Error("these keys can write");
    }

    if (!answer.includes(" 403")) {
      throw new Error(`a write was not refused, it failed: "${answer}"`);
    }

    return `these keys read, and a write is refused ("${answer}")`;
  }

  for (let round = 0; round < ROUNDS; round += 1) {
    await expectOneWinner(store);
  }

  return "files are written, read and removed, and a taken key is never overwritten";
}

async function main() {
  try {
    const result = await checkFileStore(
      requireSskFileStore(),
      process.argv.includes("--read-only")
    );

    console.log(`ssk:file-store:check OK: ${result}.`);
  } catch (error) {
    logScriptFailure("ssk:file-store:check FAILED", error);
  }
}

if (import.meta.main) {
  await main();
}
