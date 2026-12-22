/**
 * The object storage adapter of the private file store (OD-25, ADR-SSK-0015; THR-012)
 * against a fake S3 server: a key is never overwritten, `null` means "this key does not
 * exist" and nothing else, a read stops at its limit, and no failure shows a signed URL.
 *
 * That a real provider judges two writes at the same moment as this server does is proven
 * on the owner's bucket with `ssk:file-store:check`, whose own judgment is tested here.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";

import { checkFileStore } from "../scripts/ssk-file-store-check";
import { validateEnv } from "../scripts/validate-env";
import { resetProviderCircuitBreakersForTests } from "../src/lib/database/circuit-breaker";
import { SskFileStoreError } from "../src/modules/ssk/application/file-store";
import {
  MAX_SIGNED_FILE_BYTES,
  newStorageKey
} from "../src/modules/ssk/domain/signed-file";
import { resolveSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";
import { createS3FileStore } from "../src/modules/ssk/infrastructure/s3-file-store";
import {
  FAKE_S3_BUCKET,
  FAKE_S3_SECRET,
  s3Error,
  startFakeS3,
  type S3Intercept
} from "./support/fake-s3";

const TENANT = "00000000-0000-4000-8000-000000000099";
const encoder = new TextEncoder();
const PDF = encoder.encode("%PDF-1.7\nContoh\n%%EOF\n");

const servers: ReturnType<typeof startFakeS3>[] = [];

/** A server of its own for one test, and stores that use it. */
function fakeS3(intercept?: S3Intercept) {
  const server = startFakeS3(intercept);

  servers.push(server);

  const storeOf = (bucket: string, timeoutMs = 2_000) =>
    createS3FileStore({
      endpoint: server.endpoint,
      bucket,
      accessKeyId: "synthetic-id",
      secretAccessKey: FAKE_S3_SECRET,
      timeoutMs
    });

  return { ...server, storeOf, store: storeOf(FAKE_S3_BUCKET) };
}

beforeEach(() => resetProviderCircuitBreakersForTests());

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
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
    expect(new URL(requests[0]!.url).pathname).toBe(
      `/${FAKE_S3_BUCKET}/${key}`
    );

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

  test("a key that another writer is writing right now is taken as well", async () => {
    const { store } = fakeS3(() => s3Error(409, "ConditionalRequestConflict"));

    expect((await failureOf(store.put(newStorageKey(TENANT), PDF))).code).toBe(
      "exists"
    );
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
  test("a body that ends too early is a failure, never a shorter file", async () => {
    const server = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        data(socket) {
          socket.end("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\n%PDF-1.7");
        }
      }
    });

    try {
      const store = createS3FileStore({
        endpoint: `http://127.0.0.1:${server.port}`,
        bucket: FAKE_S3_BUCKET,
        accessKeyId: "synthetic-id",
        secretAccessKey: FAKE_S3_SECRET,
        timeoutMs: 2_000
      });

      expect(
        (await failureOf(store.get(newStorageKey(TENANT), 1000))).code
      ).toBe("unavailable");
    } finally {
      server.stop(true);
    }
  });

  test("neither a silent server nor a body that stalls holds the caller past the time limit", async () => {
    const stalls: S3Intercept[] = [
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
        storeOf(FAKE_S3_BUCKET, 200).get(newStorageKey(TENANT), 1000)
      );

      expect(failure.code).toBe("unavailable");
      expect(failure.message).toContain("TimeoutError");
    }
  });

  test("a failure names no signed URL, in the error or in the log", async () => {
    const { store, stop } = fakeS3();
    const lines: string[] = [];
    const spy = spyOn(console, "log").mockImplementation((...line) => {
      lines.push(line.join(" "));
    });

    await stop();

    try {
      const failure = await failureOf(store.get(newStorageKey(TENANT), 1000));
      const shown = `${Bun.inspect(failure)}\n${lines.join("\n")}`;

      expect(failure.code).toBe("unavailable");
      expect(lines.join("\n")).toContain("SSK file store request failed.");
      expect(shown).not.toContain("X-Amz-");
      expect(shown).not.toContain(FAKE_S3_SECRET);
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

describe("resolveSskFileStore with object storage", () => {
  const settings = {
    SSK_FILE_STORE_S3_ENDPOINT: "https://contoh.objects.test",
    SSK_FILE_STORE_S3_BUCKET: FAKE_S3_BUCKET,
    SSK_FILE_STORE_S3_ACCESS_KEY_ID: "synthetic-id",
    SSK_FILE_STORE_S3_SECRET_ACCESS_KEY: FAKE_S3_SECRET
  };
  const invalid = {
    configured: false,
    reason: "invalid_configuration"
  } as const;

  test("its four variables give a store that writes to that server and that bucket", async () => {
    const { env, endpoint, objects } = fakeS3();
    const keys: string[] = [];

    for (const written of [endpoint, `${endpoint}/`]) {
      const resolution = resolveSskFileStore({
        ...env,
        SSK_FILE_STORE_S3_ENDPOINT: written
      });
      const key = newStorageKey(TENANT);

      if (!resolution.configured) throw new Error("no store");

      await resolution.store.put(key, PDF);
      keys.push(key);
    }

    expect([...objects.keys()]).toEqual(keys);
    expect(resolveSskFileStore(settings).configured).toBe(true);
  });

  test("a part of the four, or a directory next to any of them, gives no store", () => {
    for (const [name, value] of Object.entries(settings)) {
      expect(resolveSskFileStore({ ...settings, [name]: " " })).toEqual(
        invalid
      );
      expect(
        resolveSskFileStore({
          SSK_FILE_STORE_DIR: "/var/lib/ssk/files",
          [name]: value
        })
      ).toEqual(invalid);
    }

    expect(
      resolveSskFileStore({
        ...settings,
        SSK_FILE_STORE_DIR: "/var/lib/ssk/files"
      })
    ).toEqual(invalid);
  });

  test("an address that is not the bare origin of a TLS server gives no store", () => {
    for (const endpoint of [
      "contoh.objects.test",
      "http://contoh.objects.test",
      `https://contoh.objects.test/${FAKE_S3_BUCKET}`,
      "https://user:word@contoh.objects.test",
      "https://contoh.objects.test?x=1"
    ]) {
      expect(
        resolveSskFileStore({
          ...settings,
          SSK_FILE_STORE_S3_ENDPOINT: endpoint
        })
      ).toEqual(invalid);
    }
  });

  test("a bucket name that would change the path of a request gives no store", () => {
    for (const bucket of ["ssk/contoh", "..", "SSK-contoh", "-ssk", "ss"]) {
      expect(
        resolveSskFileStore({ ...settings, SSK_FILE_STORE_S3_BUCKET: bucket })
      ).toEqual(invalid);
    }
  });

  test("config:validate reports settings that give no store", () => {
    const about = (env: Record<string, string>) =>
      validateEnv(env).filter((problem) =>
        problem.startsWith("SSK_FILE_STORE_*")
      );

    expect(about({ ...settings, SSK_FILE_STORE_S3_BUCKET: "" })).toHaveLength(
      1
    );
    expect(about({ SSK_FILE_STORE_DIR: "var/files" })).toHaveLength(1);
    expect(about(settings)).toEqual([]);
    expect(about({})).toEqual([]);
  });
});

describe("ssk:file-store:check", () => {
  test("a store that refuses a taken key passes, and nothing is left in it", async () => {
    const { store, objects } = fakeS3();

    expect(await checkFileStore(store, false)).toContain("never overwritten");
    expect(objects.size).toBe(0);
  });

  test("a provider that ignores the condition of a write fails, and says so even when it does not remove either", async () => {
    const { store } = fakeS3((request) =>
      request.method === "PUT"
        ? new Response(null, { status: 200 })
        : request.method === "DELETE"
          ? s3Error(403, "AccessDenied")
          : undefined
    );

    await expect(checkFileStore(store, false)).rejects.toThrow(
      'two writers of one key were answered "written" and "written"'
    );
  });

  test("the keys of the jobs pass only when the provider refuses their write", async () => {
    const answering = (status: number, code: string) =>
      fakeS3((request) =>
        request.method === "GET" ? undefined : s3Error(status, code)
      ).store;
    const writer = fakeS3();

    expect(
      await checkFileStore(answering(403, "AccessDenied"), true)
    ).toContain("403 AccessDenied");
    await expect(
      checkFileStore(answering(503, "SlowDown"), true)
    ).rejects.toThrow("a write was not refused");
    await expect(checkFileStore(writer.store, true)).rejects.toThrow(
      "these keys can write"
    );
    expect(writer.objects.size).toBe(0);
  });

  test("a bucket that does not exist fails", async () => {
    await expect(
      checkFileStore(fakeS3().storeOf("ssk-lain"), true)
    ).rejects.toThrow("NoSuchBucket");
  });
});
