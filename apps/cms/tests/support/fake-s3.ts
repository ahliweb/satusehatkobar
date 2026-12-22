/**
 * An S3 server with one bucket on this machine, for the tests of the private file store
 * (ADR-SSK-0015). It judges a conditional write and a missing key the way the S3 API
 * describes them; that the chosen provider does so too is proven on the owner's bucket.
 */
export const FAKE_S3_BUCKET = "ssk-contoh";
export const FAKE_S3_SECRET = "synthetic-secret-of-the-fake-server";

export const s3Error = (status: number, code: string) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>-</Message></Error>`,
    { status }
  );

/** Runs before the server answers; a response from here is sent instead of the server's own. */
export type S3Intercept = (
  request: Request
) => Response | void | Promise<Response | void>;

export function startFakeS3(intercept: S3Intercept = () => undefined) {
  const objects = new Map<string, Uint8Array>();
  const requests: Request[] = [];

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    maxRequestBodySize: 64 * 1024 * 1024,
    async fetch(request) {
      requests.push(request.clone());

      const instead = await intercept(request);

      if (instead) return instead;

      const url = new URL(request.url);
      const [, bucket, ...rest] = url.pathname.split("/");
      const key = rest.join("/");

      if (!url.searchParams.has("X-Amz-Signature")) {
        return s3Error(403, "AccessDenied");
      }
      if (bucket !== FAKE_S3_BUCKET) return s3Error(404, "NoSuchBucket");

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
  const endpoint = `http://127.0.0.1:${server.port}`;

  return {
    objects,
    requests,
    endpoint,
    /** The environment of a process that keeps its files here. */
    env: {
      SSK_FILE_STORE_S3_ENDPOINT: endpoint,
      SSK_FILE_STORE_S3_BUCKET: FAKE_S3_BUCKET,
      SSK_FILE_STORE_S3_ACCESS_KEY_ID: "synthetic-id",
      SSK_FILE_STORE_S3_SECRET_ACCESS_KEY: FAKE_S3_SECRET
    },
    stop: () => server.stop(true)
  };
}
