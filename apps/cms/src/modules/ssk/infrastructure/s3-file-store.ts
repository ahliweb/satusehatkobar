/**
 * The object storage adapter of `SskFileStore` (OD-25, ADR-SSK-0015; THR-012): one private
 * bucket that belongs to SSK alone, behind the S3 API. The owner chose Cloudflare R2.
 *
 * Every request is a URL that is signed here, used here and dropped here: `Bun.S3Client`
 * signs it without a call, `fetch` sends it. The client's own methods cannot give the two
 * answers the port depends on:
 *
 *   - `put` sends `If-None-Match: *`, so the provider itself refuses a key that is taken
 *     (412) or being written (409). Looking first would let two writers through.
 *   - `get` answers `null` for `NoSuchKey` only. A missing bucket is a 404 as well, and
 *     that is a store that fails, not a file that is gone.
 *
 * A signed URL opens one object to whoever holds it, so it never reaches an answer, a log
 * or an error. `fetch` puts the URL on its errors; that is why they are not passed on.
 *
 * Two pairs of keys exist, one per process: the web application may write, read and
 * delete, the scanner and the export only read. The adapter does not know which it holds;
 * the provider refuses what a pair may not do.
 */
import { getProviderCircuitBreaker } from "../../../lib/database/circuit-breaker";
import { log } from "../../../lib/logging/logger";
import {
  SskFileStoreError,
  type SskFileStore
} from "../application/file-store";

export type S3FileStoreSettings = {
  /** The origin of the API, such as `https://<account>.r2.cloudflarestorage.com`. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** For one request, with its body, in milliseconds. */
  timeoutMs?: number;
};

const PROVIDER_KEY = "ssk-file-store";
const TIMEOUT_MS = 30_000;
const URL_LIFETIME_SECONDS = 60;

/** An S3 error document is short; what is longer is not read. */
const MAX_ERROR_BYTES = 4096;

/** The body, or `null` when it is longer than `maxBytes`; it stops reading at the limit. */
async function readAtMost(
  response: Response,
  maxBytes: number
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let total = 0;

  for await (const chunk of response.body ?? []) {
    total += chunk.length;

    if (total > maxBytes) {
      return null;
    }

    chunks.push(chunk);
  }

  return new Uint8Array(Buffer.concat(chunks));
}

/** The `<Code>` of an S3 error document, such as `NoSuchKey`, or an empty string. */
async function errorCodeOf(response: Response): Promise<string> {
  const body = await readAtMost(response, MAX_ERROR_BYTES);

  return (
    /<Code>([A-Za-z]{1,64})<\/Code>/.exec(
      new TextDecoder().decode(body ?? undefined)
    )?.[1] ?? ""
  );
}

function unexpected(response: Response, code: string): SskFileStoreError {
  return new SskFileStoreError(
    "unavailable",
    `The file store answered ${response.status} ${code}`.trimEnd()
  );
}

/** What broke an exchange, without the URL that the error itself carries. */
function unreachable(error: unknown): SskFileStoreError {
  const { code, name } = error as { code?: unknown; name?: unknown };

  return new SskFileStoreError(
    "unavailable",
    `The file store cannot be reached: ${typeof code === "string" ? code : String(name)}`
  );
}

export function createS3FileStore(settings: S3FileStoreSettings): SskFileStore {
  const client = new Bun.S3Client({
    endpoint: settings.endpoint,
    bucket: settings.bucket,
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: "auto"
  });
  const breaker = getProviderCircuitBreaker(PROVIDER_KEY);

  /** One signed request, answered by `read`; every failure leaves as `SskFileStoreError`. */
  async function exchange<T>(
    method: "PUT" | "GET" | "DELETE",
    key: string,
    init: RequestInit,
    read: (response: Response) => Promise<T>
  ): Promise<T> {
    if (!breaker.tryAcquire(new Date())) {
      throw new SskFileStoreError(
        "unavailable",
        "The file store failed several times in a row and is left alone for a moment."
      );
    }

    try {
      const result = await read(
        await fetch(
          client.presign(key, { method, expiresIn: URL_LIFETIME_SECONDS }),
          {
            ...init,
            method,
            redirect: "error",
            signal: AbortSignal.timeout(settings.timeoutMs ?? TIMEOUT_MS)
          }
        )
      );

      breaker.recordSuccess(new Date());

      return result;
    } catch (error) {
      const failure =
        error instanceof SskFileStoreError ? error : unreachable(error);

      if (failure.code === "exists") {
        breaker.recordSuccess(new Date());
      } else {
        breaker.recordFailure(new Date());
        log("warning", "SSK file store request failed.", {
          method,
          detail: failure.message
        });
      }

      throw failure;
    }
  }

  return {
    put: (key, bytes) =>
      exchange(
        "PUT",
        key,
        {
          headers: {
            "content-type": "application/pdf",
            "if-none-match": "*"
          },
          body: bytes as BodyInit
        },
        async (response) => {
          if (response.status === 412 || response.status === 409) {
            throw new SskFileStoreError("exists", "The storage key is taken.");
          }

          if (!response.ok) {
            throw unexpected(response, await errorCodeOf(response));
          }
        }
      ),

    get: (key, maxBytes) =>
      exchange("GET", key, {}, async (response) => {
        if (!response.ok) {
          const code = await errorCodeOf(response);

          if (response.status === 404 && code === "NoSuchKey") {
            return null;
          }

          throw unexpected(response, code);
        }

        const bytes = await readAtMost(response, maxBytes);

        if (!bytes) {
          throw new SskFileStoreError(
            "unavailable",
            "The stored file is larger than allowed."
          );
        }

        return bytes;
      }),

    remove: (key) =>
      exchange("DELETE", key, {}, async (response) => {
        if (response.ok) {
          return;
        }

        const code = await errorCodeOf(response);

        if (code !== "NoSuchKey") {
          throw unexpected(response, code);
        }
      })
  };
}
