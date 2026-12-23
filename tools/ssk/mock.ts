#!/usr/bin/env bun
/**
 * mock.ts — serve the examples of docs/ssk/kontrak/openapi.yaml.
 *
 *   bun run ssk:mock [--port 4323]
 *   bun run ssk:mock:esign [--port 4324]   the BSrE contract instead (kontrak/bsre-esign.yaml)
 *
 * The mock is generated from the contract, never written by hand: a path, a
 * status or a field that the contract does not declare cannot be served.
 * `X-Mock-Error: CODE` returns that operation's declared error example.
 * It keeps no state, checks no session, and binds to localhost only.
 */

import { resolve } from "node:path";
import { loadSpec, operations, validate, type Operation } from "./lib.ts";

type Json = Record<string, any>;
/** A valid 1x1 PNG: what the mock serves where the contract declares an image. */
const PNG_1X1 = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgaGj4DwAFhAKAg3fCzwAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const failure = (status: number, code: string, message: string, details?: unknown) =>
  json(status, { success: false, error: { code, message, ...(details ? { details } : {}) }, meta: { correlationId: "corr-mock" } });

export function createHandler(openapi: Json, { idempotency = true } = {}): (request: Request) => Promise<Response> {
  const routes = operations(openapi).map((operation) => ({
    operation, pattern: new RegExp(`^${operation.path.replace(/\{\w+\}/g, "([^/]+)")}$`)
  }));
  const declaredError = (operation: Operation, code: string) => {
    for (const [status, response] of Object.entries(operation.op.responses as Json)) {
      const example = (response as Json).content?.["application/json"]?.examples?.[code];
      if (example) return json(Number(status), example.value, status === "429" ? { "Retry-After": "30" } : {});
    }
    return failure(501, "MOCK_UNDECLARED", `The contract declares no ${code} for ${operation.id}.`);
  };

  return async (request) => {
    const { pathname } = new URL(request.url);
    const onPath = routes.filter((r) => r.pattern.test(pathname));
    if (onPath.length === 0) return failure(404, "NOT_FOUND", "Data tidak ditemukan.");
    const route = onPath.find((r) => r.operation.method === request.method.toLowerCase());
    if (!route) return failure(405, "METHOD_NOT_ALLOWED", "Metode tidak didukung.");
    const { operation } = route;

    const forced = request.headers.get("X-Mock-Error");
    if (forced) return declaredError(operation, forced);

    if (idempotency && operation.method !== "get" && !request.headers.get("Idempotency-Key"))
      return failure(400, "VALIDATION_ERROR", "Periksa isian yang ditandai.", { fields: [{ field: "Idempotency-Key", message: "Wajib diisi." }] });

    const body = operation.op.requestBody?.content?.["application/json"];
    if (body) {
      const payload = await request.json().catch(() => undefined);
      const errors = validate(openapi, body.schema, payload);
      if (errors.length) return failure(400, "VALIDATION_ERROR", "Periksa isian yang ditandai.", { fields: errors.map((message) => ({ field: message.split(":")[0]!.replace(/^\$\.?/, ""), message })) });
    }

    const [status, response] = Object.entries(operation.op.responses as Json).find(([s]) => s.startsWith("2"))! as [string, Json];
    const media = response.content;
    if (media["application/json"]) return json(Number(status), media["application/json"].example);
    if (media["text/html"]) return new Response(media["text/html"].example, { status: Number(status), headers: { "Content-Type": "text/html; charset=utf-8" } });
    if (media["image/png"]) return new Response(PNG_1X1, { status: Number(status), headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
    return new Response("%PDF-1.4\n% mock\n", { status: Number(status), headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
  };
}

if (import.meta.main) {
  const flag = process.argv.indexOf("--port");
  const esign = process.argv.includes("--esign");
  const port = flag === -1 ? (esign ? 4324 : 4323) : Number(process.argv[flag + 1]);
  const spec = loadSpec(resolve(import.meta.dir, "../.."));
  const openapi = esign ? spec.esign : spec.openapi;
  const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: createHandler(openapi, { idempotency: !esign }) });
  console.log(`Mock of ${openapi.info.title} ${openapi.info.version} on ${server.url}`);
}
