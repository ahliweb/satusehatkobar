/**
 * Which `SskFileStore` this process uses (S1/20). Today there is one adapter, the
 * filesystem one, chosen by `SSK_FILE_STORE_DIR`; a private bucket adapter is the
 * owner's decision and would be chosen here. With nothing configured the answer is
 * `configured: false` and the caller fails closed (`503 STORAGE_UNAVAILABLE`): there
 * is no default directory, no temporary directory and no in-memory fallback.
 */
import {
  SSK_FILE_STORE_DIR_ENV,
  type SskFileStoreResolution
} from "../application/file-store";
import { createFilesystemFileStore } from "./filesystem-file-store";

/**
 * The configured store, or the reason there is none. `env` is a parameter so a test
 * passes its own directory without touching the process environment.
 */
export function resolveSskFileStore(
  env: Record<string, string | undefined> = process.env
): SskFileStoreResolution {
  const directory = env[SSK_FILE_STORE_DIR_ENV]?.trim();

  if (!directory) {
    return { configured: false, reason: "not_configured" };
  }

  const store = createFilesystemFileStore(directory);

  return store
    ? { configured: true, store }
    : { configured: false, reason: "invalid_configuration" };
}
