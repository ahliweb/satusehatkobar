/**
 * A bare page that mounts the Satu Sehat Kobar units screen (UI-10) against the
 * contract mock, for development and for `ssk-master-data.e2e.ts`.
 *
 *   bun tests/ssk-mock/harness.ts [--port 4325]
 *
 * One origin serves the page, the bundled screen script and the API, and the API
 * is the in-process mock built from `docs/ssk/kontrak/openapi.yaml`. Serving the
 * API from the page's own origin is what lets the screen keep its default
 * same-origin base URL, and what avoids CORS and CSP differences from the admin.
 *
 * It is a test and development aid, not product code: the real page is
 * `src/pages/admin/ssk-units.astro`, which has the admin layout and the real
 * session. The harness shares everything below the layout (the controller, the
 * client, the text, the admin stylesheets) and nothing else.
 *
 * `POST /__harness/force` with `{ "method": "POST", "path": "/api/v1/ssk/units",
 * "code": "DUPLICATE_CODE" }` makes the next matching request carry
 * `X-Mock-Error`, because the mock keeps no state and an error scenario is
 * otherwise unreachable. An entry with `response: { status, body }` instead
 * answers that envelope as it is, for an error the contract has no example of
 * (an error variant with other `details`). `GET /__harness/log` lists the
 * requests the mock saw.
 *
 * The step-up verification is a PLATFORM endpoint, not an SSK operation, so the
 * contract mock does not serve it. The harness stands in for it:
 * `POST /api/v1/auth/mfa/step-up` accepts the code `123456` and refuses any other
 * with `400 INVALID_CODE`, and the request is recorded in the log.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { getTranslatorFor } from "../../src/lib/i18n";
import { buildSskUiText } from "../../src/lib/ui/ssk-master-data-text";
import { createHandler } from "../../../../tools/ssk/mock";
import { loadSpec } from "../../../../tools/ssk/lib";

const CMS_ROOT = resolve(import.meta.dir, "../..");
const REPO_ROOT = resolve(CMS_ROOT, "../..");

export type HarnessRequest = {
  method: string;
  path: string;
  query: string;
  body: unknown;
  idempotencyKey: string | null;
};

export async function startHarness(port = 0) {
  const handler = createHandler(loadSpec(REPO_ROOT).openapi);
  const forced: {
    method: string;
    path: string;
    code?: string;
    response?: { status: number; body: unknown };
  }[] = [];
  const log: HarnessRequest[] = [];

  const built = await Bun.build({
    entrypoints: [join(CMS_ROOT, "tests/ssk-mock/harness-entry.ts")],
    target: "browser",
    minify: false
  });
  if (!built.success) throw new Error("The harness bundle did not build.");
  const script = await built.outputs[0]!.text();

  const css = ["tokens", "motion", "admin", "admin-screens"]
    .map((name) =>
      readFileSync(join(CMS_ROOT, "src/styles", `${name}.css`), "utf8")
    )
    .join("\n");
  const { t } = getTranslatorFor("id");
  const text = JSON.stringify(buildSskUiText(t));
  const page = `<!doctype html>
<html lang="id" data-theme="light">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Unit dan pejabat</title><link rel="stylesheet" href="/styles.css"></head>
<body><main id="main" class="admin-main"><h1>${t("Units and office holders")}</h1>
<div id="ssk-master-data-root" data-ui-text='${text.replace(/'/g, "&#39;")}'></div></main>
<script type="module" src="/entry.js"></script></body></html>`;

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);

      if (url.pathname === "/")
        return new Response(page, {
          headers: { "Content-Type": "text/html; charset=utf-8" }
        });
      if (url.pathname === "/entry.js")
        return new Response(script, {
          headers: { "Content-Type": "text/javascript" }
        });
      if (url.pathname === "/styles.css")
        return new Response(css, { headers: { "Content-Type": "text/css" } });
      if (url.pathname === "/__harness/log") return Response.json(log);
      if (url.pathname === "/__harness/reset") {
        forced.length = 0;
        log.length = 0;

        return Response.json({ ok: true });
      }
      if (url.pathname === "/__harness/force" && request.method === "POST") {
        forced.push((await request.json()) as (typeof forced)[number]);

        return Response.json({ ok: true });
      }
      if (
        url.pathname === "/api/v1/auth/mfa/step-up" &&
        request.method === "POST"
      ) {
        const body = (await request.json().catch(() => null)) as {
          code?: string;
        } | null;
        log.push({
          method: request.method,
          path: url.pathname,
          query: "",
          body,
          idempotencyKey: null
        });

        return body?.code === "123456"
          ? Response.json({
              success: true,
              data: { assuranceLevel: "aal2", rotated: false },
              meta: { correlationId: "corr-harness" }
            })
          : Response.json(
              {
                success: false,
                error: { code: "INVALID_CODE", message: "Invalid code." },
                meta: { correlationId: "corr-harness" }
              },
              { status: 400 }
            );
      }
      if (!url.pathname.startsWith("/api/v1/ssk/"))
        return new Response("Not found", { status: 404 });

      const body =
        request.method === "GET"
          ? undefined
          : await request
              .clone()
              .json()
              .catch(() => null);
      log.push({
        method: request.method,
        path: url.pathname,
        query: url.search,
        body,
        idempotencyKey: request.headers.get("Idempotency-Key")
      });

      const index = forced.findIndex(
        (entry) =>
          entry.method === request.method && entry.path === url.pathname
      );
      if (index === -1) return handler(request);

      const [entry] = forced.splice(index, 1);

      if (entry!.response) {
        return Response.json(entry!.response.body, {
          status: entry!.response.status
        });
      }

      const headers = new Headers(request.headers);
      headers.set("X-Mock-Error", entry!.code ?? "");

      return handler(
        new Request(request.url, {
          method: request.method,
          headers,
          body: request.method === "GET" ? undefined : JSON.stringify(body)
        })
      );
    }
  });

  return {
    origin: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true)
  };
}

if (import.meta.main) {
  const flag = process.argv.indexOf("--port");
  const harness = await startHarness(
    flag === -1 ? 4325 : Number(process.argv[flag + 1])
  );
  console.log(`Units screen on the contract mock: ${harness.origin}/`);
}
