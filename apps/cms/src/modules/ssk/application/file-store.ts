/**
 * The port through which SSK keeps the bytes of a signed scan (S1/20; REQ-027,
 * THR-012). The database holds the metadata and the fingerprint; the content, which
 * carries names, employee numbers and signatures, lives in a PRIVATE store behind
 * this port and is reached only through the application, under a random key.
 *
 * Two rules the port exists to keep:
 *
 *   1. FAIL CLOSED. With no store configured, `resolveSskFileStore` (`infrastructure/file-store-resolver.ts`) answers
 *      `configured: false` and the upload route answers `503 STORAGE_UNAVAILABLE`;
 *      nothing is written anywhere else, nothing is held in memory for later. A store
 *      that cannot be reached throws `SskFileStoreError`, which the route turns into
 *      the same 503. Never a silent fallback to a public place.
 *   2. NEVER OVERWRITE. `put` refuses an existing key, so a replayed key cannot
 *      replace the bytes of another document.
 *
 * Adapters: the object storage adapter (`infrastructure/s3-file-store.ts`) is the one for
 * production (OD-25, ADR-SSK-0015); the filesystem adapter
 * (`infrastructure/filesystem-file-store.ts`) keeps files under one configured directory
 * and serves the local and test environments. Callers hold the port, never an adapter,
 * and call it outside any database transaction: a store may take seconds to answer.
 */
export class SskFileStoreError extends Error {
  constructor(
    readonly code: "unavailable" | "exists" | "invalid_key",
    message: string
  ) {
    super(message);
    this.name = "SskFileStoreError";
  }
}

export interface SskFileStore {
  /** Writes `bytes` under `key`; throws `SskFileStoreError("exists")` if the key is taken. */
  put(key: string, bytes: Uint8Array): Promise<void>;
  /**
   * Reads the object, at most `maxBytes`. `null` means that the store answered and holds no
   * such object: the scanner rejects the file for good on it. Whatever else goes wrong is
   * `SskFileStoreError("unavailable")`.
   */
  get(key: string, maxBytes: number): Promise<Uint8Array | null>;
  /** Removes the object; absent is success. Used to undo a write whose row was refused. */
  remove(key: string): Promise<void>;
}

/** The environment variable that names the directory of the filesystem adapter. */
export const SSK_FILE_STORE_DIR_ENV = "SSK_FILE_STORE_DIR";

export type SskFileStoreResolution =
  | { configured: true; store: SskFileStore }
  | { configured: false; reason: "not_configured" | "invalid_configuration" };
