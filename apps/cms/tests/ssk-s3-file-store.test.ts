/**
 * The object storage adapter of the private file store (OD-25, ADR-SSK-0015; THR-012)
 * against a fake S3 server: a key is never overwritten, `null` means "this key does not
 * exist" and nothing else, a read stops at its limit, and no failure shows a signed URL.
 *
 * That a real provider judges two writes at the same moment as this server does is proven
 * on the owner's bucket, not here.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";

import { resetProviderCircuitBreakersForTests } from "../src/lib/database/circuit-breaker";
import { SskFileStoreError } from "../src/modules/ssk/application/file-store";
import {
  MAX_SIGNED_FILE_BYTES,
  newStorageKey
} from "../src/modules/ssk/domain/signed-file";
import { createS3FileStore } from "../src/modules/ssk/infrastructure/s3-file-store";

const BUCKET = "ssk-contoh";
const SECRET = "synthetic-secret-of-the-fake-server";
const TENANT = "00000000-0000-4000-8000-000000000099";
const encoder = new TextEncoder();
const PDF = encoder.encode("%PDF-1.7\nContoh\n%%EOF\n");

const s3Error = (status: number, code: string) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>-</Message></Error>`,
    { status }
  );

type Handler = (request: Request) => Response | Promise<Response>;

/** An S3 server of one bucket, or `misbehave` instead of it. */
function fakeS3(misbehave?: Handler) {
  const objects = new Map<string, Uint8Array>();
  const requests: Request[] = [];

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    maxRequestBodySize: 64 * 1024 * 1024,
    async fetch(request) {
      requests.push(request.clone());

      if (misbehave) return misbehave(request);

      const url = new URL(request.url);
      const [, bucket, ...rest] = url.pathname.split("/");
      const key = rest.join("/");

      if (!url.searchParams.has("X-Amz-Signature")) {
        return s3Error(403, "AccessDenied");
      }
      if (bucket !== BUCKET) return s3Error(404, "NoSuchBucket");

      if (request.method === "PUT") {
        const bytes = new Uint8Array(await request.arrayBuffer());

        if (request.headers.get("if-none-match") === "*" && objects.has(key)) {
          return s3Error(412, "PreconditionFailed");
        }

        objects.set(key, bytes);

        return new Response(null, { status: 200 });
      }

      if (request.method === "DELETE") {
        objects.delete(key);

        return new Response(null, { status: 204 });
      }

      const found = objects.get(key);

      return found
        ? new Response(found as BodyInit)
        : s3Error(404, "NoSuchKey");
    }
  });

  servers.push(server);

  const storeOf = (bucket: string, timeoutMs = 2_000) =>
    createS3FileStore({
      endpoint: `http://127.0.0.1:${server.port}`,
      bucket,
      accessKeyId: "synthetic-id",
      secretAccessKey: SECRET,
      timeoutMs
    });

  return { objects, requests, server, storeOf, store: storeOf(BUCKET) };
}

const servers: ReturnType<typeof Bun.serve>[] = [];

beforeEach(() => resetProviderCircuitBreakersForTests());

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

/** The error of a promise that must fail with the store's own error. */
async function failureOf(work: Promise<unknown>): Promise<SskFileStoreError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(SskFileStoreError);

    return error as SskFileStoreError;
  }

  throw new Error("the store did not refuse");
}

describe("the S3 store: writing, reading, removing", () => {
  test("a file comes back byte for byte, also at the upload limit, and is gone once removed", async () => {
    const { store, requests } = fakeS3();
    const key = newStorageKey(TENANT);
    const largest = new Uint8Array(MAX_SIGNED_FILE_BYTES).map(
      (_, index) => index % 251
    );

    await store.put(key, largest);

    const read = await store.get(key, MAX_SIGNED_FILE_BYTES);

    expect(Buffer.compare(read!, largest)).toBe(0);
    expect(new URL(requests[0]!.url).pathname).toBe(`/${BUCKET}/${key}`);

    await store.remove(key);

    expect(await store.get(key, MAX_SIGNED_FILE_BYTES)).toBeNull();
    // Absent is success: the upload removes what it may never have written.
    await store.remove(key);
  });

  test("a taken key is refused by the provider, and its content stays", async () => {
    const { store, objects, requests } = fakeS3();
    const key = newStorageKey(TENANT);
    const attempts = await Promise.allSettled([
      store.put(key, PDF),
      store.put(key, encoder.encode("another file"))
    ]);

    expect(attempts.map(({ status }) => status).sort()).toEqual([
      "fulfilled",
      "rejected"
    ]);

    const kept = objects.get(key);

    expect((await failureOf(store.put(key, PDF))).code).toBe("exists");
    expect(objects.get(key)).toBe(kept!);
    // The condition travels with every write; nobody looks first.
    expect(requests.map((request) => request.method)).toEqual([
      "PUT",
      "PUT",
      "PUT"
    ]);
    for (const request of requests) {
      expect(request.headers.get("if-none-match")).toBe("*");
    }
  });
});

describe("the S3 store: what is not a missing file", () => {
  test("a bucket that does not exist is not a missing file", async () => {
    const { storeOf } = fakeS3();
    const failure = await failureOf(
      storeOf("ssk-lain").get(newStorageKey(TENANT), 1000)
    );

    expect(failure.code).toBe("unavailable");
    expect(failure.message).toContain("404 NoSuchBucket");
  });

  test("every other refusal is `unavailable`, for each of the three requests", async () => {
    for (const refuse of [
      () => s3Error(403, "AccessDenied"),
      () => s3Error(409, "ConditionalRequestConflict"),
      () => s3Error(500, "InternalError"),
      () => new Response("Not Found", { status: 404 }),
      () => Response.redirect("https://example.test/elsewhere", 302)
    ]) {
      resetProviderCircuitBreakersForTests();

      const { store } = fakeS3(refuse);
      const key = newStorageKey(TENANT);

      for (const work of [
        store.put(key, PDF),
        store.get(key, 1000),
        store.remove(key)
      ]) {
        expect((await failureOf(work)).code).toBe("unavailable");
      }
    }
  });

  test("a file above the limit is not read to its end", async () => {
    let sent = 0;
    const { store } = fakeS3(
      () =>
        new Response(
          new ReadableStream({
            async pull(controller) {
              sent += 1;
              controller.enqueue(new Uint8Array(64 * 1024));
              await Bun.sleep(1);
            }
          })
        )
    );
    const failure = await failureOf(store.get(newStorageKey(TENANT), 100_000));

    expect(failure.message).toBe("The stored file is larger than allowed.");
    // The stream has no end of its own: that this line runs is the proof.
    expect(sent).toBeGreaterThan(0);
  });
});

describe("the S3 store: a provider that does not answer", () => {
  test("neither a silent server nor a body that stalls holds the caller past the time limit", async () => {
    const stalls: Handler[] = [
      () => new Promise<Response>(() => undefined),
      () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.enqueue(new Uint8Array(10))
          })
        )
    ];

    for (const stall of stalls) {
      const { storeOf } = fakeS3(stall);
      const failure = await failureOf(
        storeOf(BUCKET, 200).get(newStorageKey(TENANT), 1000)
      );

      expect(failure.code).toBe("unavailable");
      expect(failure.message).toContain("TimeoutError");
    }
  });

  test("a failure names no signed URL, in the error or in the log", async () => {
    const { store, server } = fakeS3();
    const lines: string[] = [];
    const spy = spyOn(console, "log").mockImplementation((...line) => {
      lines.push(line.join(" "));
    });

    await server.stop(true);

    try {
      const failure = await failureOf(store.get(newStorageKey(TENANT), 1000));
      const shown = `${Bun.inspect(failure)}\n${lines.join("\n")}`;

      expect(failure.code).toBe("unavailable");
      expect(lines.join("\n")).toContain("SSK file store request failed.");
      expect(shown).not.toContain("X-Amz-");
      expect(shown).not.toContain(SECRET);
      expect(shown).not.toContain("127.0.0.1");
    } finally {
      spy.mockRestore();
    }
  });

  test("after five failures in a row the provider is left alone", async () => {
    const { store, requests } = fakeS3(() => s3Error(503, "SlowDown"));

    for (let attempt = 0; attempt < 7; attempt += 1) {
      expect(
        (await failureOf(store.get(newStorageKey(TENANT), 1000))).code
      ).toBe("unavailable");
    }

    expect(requests).toHaveLength(5);
  });
});
