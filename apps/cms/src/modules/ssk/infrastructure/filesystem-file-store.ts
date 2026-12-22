/**
 * The filesystem adapter of `SskFileStore` (S1/20). Files live under ONE absolute
 * directory the operator names (`SSK_FILE_STORE_DIR`), which must be outside any
 * directory the web server publishes. Every key is confined to that directory
 * (`confinedPath`, finding A7), a write goes to a temporary name and is renamed into
 * place, a key that exists is never overwritten, and files are created readable by the
 * service user only (mode 0600; directories 0700).
 *
 * It is the adapter for local development, tests and a single-host deployment. It is
 * not a backup: the directory must be part of the host's own backup (docs/ssk/penerapan.md).
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";

import { resolveConfinedPath } from "../../../lib/security/confined-path";
import {
  SskFileStoreError,
  type SskFileStore
} from "../application/file-store";

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

/** `null` when the directory setting is not an absolute path. */
export function createFilesystemFileStore(
  directory: string
): SskFileStore | null {
  if (!isAbsolute(directory)) {
    return null;
  }

  const root = resolve(directory);

  function pathOf(key: string): string {
    const confined = resolveConfinedPath(root, key);

    if (!confined.ok) {
      throw new SskFileStoreError(
        "invalid_key",
        "The storage key is not valid."
      );
    }

    return confined.absolutePath;
  }

  return {
    async put(key, bytes) {
      const target = pathOf(key);

      try {
        await mkdir(dirname(target), { recursive: true, mode: 0o700 });

        try {
          await stat(target);
          throw new SskFileStoreError("exists", "The storage key is taken.");
        } catch (error) {
          if (error instanceof SskFileStoreError) {
            throw error;
          }

          if (!isMissing(error)) {
            throw error;
          }
        }

        const temporary = `${target}.${randomUUID()}.tmp`;

        try {
          await writeFile(temporary, bytes, { mode: 0o600, flag: "wx" });
          await rename(temporary, target);
        } catch (error) {
          await rm(temporary, { force: true });
          throw error;
        }
      } catch (error) {
        if (error instanceof SskFileStoreError) {
          throw error;
        }

        throw new SskFileStoreError(
          "unavailable",
          "The file store cannot be written."
        );
      }
    },

    async get(key, maxBytes) {
      const target = pathOf(key);

      try {
        const info = await stat(target);

        if (info.size > maxBytes) {
          throw new SskFileStoreError(
            "unavailable",
            "The stored file is larger than allowed."
          );
        }

        return new Uint8Array(await readFile(target));
      } catch (error) {
        if (error instanceof SskFileStoreError) {
          throw error;
        }

        // `null` says "this file is gone", which the scanner and the export both record. A
        // job whose container lacks the volume must not say that about every file.
        if (isMissing(error) && (await isDirectory(root))) {
          return null;
        }

        throw new SskFileStoreError(
          "unavailable",
          "The file store cannot be read."
        );
      }
    },

    async remove(key) {
      const target = pathOf(key);

      try {
        await rm(target, { force: true });
      } catch {
        throw new SskFileStoreError(
          "unavailable",
          "The file store cannot be written."
        );
      }
    }
  };
}
