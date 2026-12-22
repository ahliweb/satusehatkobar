/**
 * Which `SskFileStore` this process uses (OD-25, ADR-SSK-0015): the object storage when its
 * four variables are set, or the directory of `SSK_FILE_STORE_DIR`. Both at once, or a part
 * of the four, is a mistake and gives no store. The caller then fails closed
 * (`503 STORAGE_UNAVAILABLE`): there is no default and no fallback from one to the other.
 */
import type {
  SskFileStore,
  SskFileStoreResolution
} from "../application/file-store";
import { createFilesystemFileStore } from "./filesystem-file-store";
import { createS3FileStore } from "./s3-file-store";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/**
 * The origin that `endpoint` names, if it names nothing more, over TLS unless the server is
 * on this machine; else `null`.
 */
function storeOrigin(endpoint: string): string | null {
  const url = URL.parse(endpoint);

  return url &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" && LOOPBACK.has(url.hostname))) &&
    [url.origin, `${url.origin}/`].includes(endpoint)
    ? url.origin
    : null;
}

/**
 * The configured store, or the reason there is none. `env` is a parameter so a test
 * passes its own settings without touching the process environment.
 */
export function resolveSskFileStore(
  env: NodeJS.ProcessEnv = process.env
): SskFileStoreResolution {
  const directory = env.SSK_FILE_STORE_DIR?.trim();
  const endpoint = env.SSK_FILE_STORE_S3_ENDPOINT?.trim();
  const bucket = env.SSK_FILE_STORE_S3_BUCKET?.trim();
  const accessKeyId = env.SSK_FILE_STORE_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.SSK_FILE_STORE_S3_SECRET_ACCESS_KEY?.trim();
  const invalid = {
    configured: false,
    reason: "invalid_configuration"
  } as const;

  if (!endpoint && !bucket && !accessKeyId && !secretAccessKey) {
    if (!directory) {
      return { configured: false, reason: "not_configured" };
    }

    const store = createFilesystemFileStore(directory);

    return store ? { configured: true, store } : invalid;
  }

  const origin = storeOrigin(endpoint ?? "");

  if (
    directory ||
    !origin ||
    !bucket ||
    !accessKeyId ||
    !secretAccessKey ||
    !BUCKET_NAME.test(bucket)
  ) {
    return invalid;
  }

  return {
    configured: true,
    store: createS3FileStore({
      endpoint: origin,
      bucket,
      accessKeyId,
      secretAccessKey
    })
  };
}

/** The configured store, for a job that has nothing to do without one. */
export function requireSskFileStore(): SskFileStore {
  const resolution = resolveSskFileStore();

  if (!resolution.configured) {
    throw new Error(
      `No usable private file store (${resolution.reason}): set all of SSK_FILE_STORE_S3_*, or SSK_FILE_STORE_DIR, never both.`
    );
  }

  return resolution.store;
}
