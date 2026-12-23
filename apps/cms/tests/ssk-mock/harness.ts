/**
 * Bare pages that mount the Satu Sehat Kobar screens against the contract mock,
 * for development and for the Playwright suites of this folder: `/` is the units
 * screen (UI-10, `ssk-master-data.e2e.ts`), `/staff-positions` its rank and position
 * section (`ssk-staff-position.e2e.ts`), `/budget-codes` the shared list of funding
 * sources and account codes (UI-25, `ssk-budget-code.e2e.ts`), `/policies` the approval flow (UI-11)
 * and `/templates` the letter templates (UI-12, both in
 * `ssk-approval-template.e2e.ts`), `/agendas` the agenda list and calendar (UI-02)
 * and `/agenda?id=...` one agenda (UI-03, both in `ssk-agenda.e2e.ts`),
 * `/duty-orders` the duty order list (UI-04), `/duty-order?id=...` one duty order
 * (the wizard UI-05 and the detail UI-06) and `/duty-order-new?agendaId=...` the
 * form that starts a draft (all in `ssk-duty-order.e2e.ts`), `/approvals?task=...`
 * the approvals queue and review (UI-07) and `/home` the home screen (UI-01, both in
 * `ssk-approval-decision.e2e.ts`), `/documents` the letters list and number book
 * (UI-08), `/document-order?id=...` the letters of one duty order (UI-08) and
 * `/document-print?id=...` the print preview (UI-09), all three in
 * `ssk-document.e2e.ts`.
 *
 *   bun tests/ssk-mock/harness.ts [--port 4325]
 *
 * One origin serves the page, the bundled screen script and the API, and the API
 * is the in-process mock built from `docs/ssk/kontrak/openapi.yaml`. Serving the
 * API from the page's own origin is what lets the screen keep its default
 * same-origin base URL, and what avoids CORS differences from the admin. The pages
 * carry the platform's own security headers, so that a style or a script the content
 * policy refuses in the admin is refused here too.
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
import { buildSecurityHeaders } from "../../src/lib/security/security-headers";
import { buildSskAgendaText } from "../../src/lib/ui/ssk-agenda-text";
import { buildSskBudgetCodeText } from "../../src/lib/ui/ssk-budget-code-text";
import { buildSskDocumentText } from "../../src/lib/ui/ssk-document-text";
import { buildSskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";
import { buildSskUiText } from "../../src/lib/ui/ssk-master-data-text";
import { buildSskStaffPositionText } from "../../src/lib/ui/ssk-staff-position-text";
import { buildSskVersionedText } from "../../src/lib/ui/ssk-versioned-text";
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
    response?: { status: number; body: unknown; html?: boolean };
  }[] = [];
  const log: HarnessRequest[] = [];

  const bundle = async (entry: string): Promise<string> => {
    const built = await Bun.build({
      entrypoints: [join(CMS_ROOT, "tests/ssk-mock", entry)],
      target: "browser",
      minify: false
    });
    if (!built.success) throw new Error(`The ${entry} bundle did not build.`);

    return built.outputs[0]!.text();
  };
  const scripts = {
    "/entry.js": await bundle("harness-entry.ts"),
    "/staff-position-entry.js": await bundle("harness-staff-position-entry.ts"),
    "/budget-code-entry.js": await bundle("harness-budget-code-entry.ts"),
    "/policy-entry.js": await bundle("harness-policy-entry.ts"),
    "/template-entry.js": await bundle("harness-template-entry.ts"),
    "/agenda-entry.js": await bundle("harness-agenda-entry.ts"),
    "/agenda-detail-entry.js": await bundle("harness-agenda-detail-entry.ts"),
    "/duty-list-entry.js": await bundle("harness-duty-list-entry.ts"),
    "/duty-entry.js": await bundle("harness-duty-entry.ts"),
    "/duty-new-entry.js": await bundle("harness-duty-new-entry.ts"),
    "/approvals-entry.js": await bundle("harness-approvals-entry.ts"),
    "/home-entry.js": await bundle("harness-home-entry.ts"),
    "/documents-entry.js": await bundle("harness-documents-entry.ts"),
    "/document-order-entry.js": await bundle("harness-document-order-entry.ts"),
    "/document-print-entry.js": await bundle("harness-document-print-entry.ts")
  } as Record<string, string>;

  const css = ["tokens", "motion", "admin", "admin-screens"]
    .map((name) =>
      readFileSync(join(CMS_ROOT, "src/styles", `${name}.css`), "utf8")
    )
    .join("\n");
  const { t } = getTranslatorFor("id");
  const attr = (value: unknown): string =>
    JSON.stringify(value).replace(/'/g, "&#39;");
  const shell = (
    title: string,
    rootId: string,
    dictionary: unknown,
    script: string
  ): string => `<!doctype html>
<html lang="id" data-theme="light">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><link rel="stylesheet" href="/styles.css"></head>
<body><main id="main" class="admin-main"><h1>${title}</h1>
<div id="${rootId}" data-ui-text='${attr(dictionary)}'></div></main>
<script src="/__harness/probe.js"></script><script type="module" src="${script}"></script></body></html>`;
  const pages: Record<string, string> = {
    "/": shell(
      t("Units and office holders"),
      "ssk-master-data-root",
      buildSskUiText(t),
      "/entry.js"
    ),
    "/staff-positions": shell(
      t("Units and office holders"),
      "ssk-staff-position-root",
      buildSskStaffPositionText(t),
      "/staff-position-entry.js"
    ),
    "/budget-codes": shell(
      t("Funding sources and accounts"),
      "ssk-budget-code-root",
      buildSskBudgetCodeText(t),
      "/budget-code-entry.js"
    ),
    "/policies": shell(
      t("Approval flow"),
      "ssk-approval-root",
      buildSskVersionedText(t),
      "/policy-entry.js"
    ),
    "/templates": shell(
      t("Letter templates"),
      "ssk-template-root",
      buildSskVersionedText(t),
      "/template-entry.js"
    ),
    "/agendas": shell(
      t("Agendas"),
      "ssk-agenda-root",
      buildSskAgendaText(t),
      "/agenda-entry.js"
    ),
    "/agenda": shell(
      t("Agenda detail"),
      "ssk-agenda-detail-root",
      buildSskAgendaText(t),
      "/agenda-detail-entry.js"
    ),
    "/duty-orders": shell(
      t("Duty orders"),
      "ssk-duty-list-root",
      buildSskDutyOrderText(t),
      "/duty-list-entry.js"
    ),
    "/duty-order": shell(
      t("Duty order"),
      "ssk-duty-root",
      buildSskDutyOrderText(t),
      "/duty-entry.js"
    ),
    "/duty-order-new": shell(
      t("Create duty order"),
      "ssk-duty-root",
      buildSskDutyOrderText(t),
      "/duty-new-entry.js"
    ),
    "/approvals": shell(
      t("Approvals"),
      "ssk-approval-root",
      buildSskDutyOrderText(t),
      "/approvals-entry.js"
    ),
    "/home": shell(
      t("Satu Sehat Kobar"),
      "ssk-home-root",
      buildSskDutyOrderText(t),
      "/home-entry.js"
    ),
    "/documents": shell(
      t("Letters"),
      "ssk-doc-list-root",
      buildSskDocumentText(t),
      "/documents-entry.js"
    ),
    "/document-order": shell(
      t("Letters of a duty order"),
      "ssk-doc-issue-root",
      buildSskDocumentText(t),
      "/document-order-entry.js"
    ),
    "/document-print": shell(
      t("Print preview"),
      "ssk-print-root",
      buildSskDocumentText(t),
      "/document-print-entry.js"
    )
  };

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);

      if (pages[url.pathname])
        return new Response(pages[url.pathname], {
          headers: [
            ...buildSecurityHeaders({ isProduction: false }),
            ["Content-Type", "text/html; charset=utf-8"]
          ]
        });
      if (scripts[url.pathname])
        return new Response(scripts[url.pathname], {
          headers: { "Content-Type": "text/javascript" }
        });
      if (url.pathname === "/styles.css")
        return new Response(css, { headers: { "Content-Type": "text/css" } });
      if (url.pathname === "/__harness/probe.js") return new Response(readFileSync("/home/datarme/dataexclude/tmp/claude-tmp/claude-1001/-home-datarme-dataexclude-github-uunx-satusehatkobar/0a86f2dc-0387-4bd3-9eab-2ad2b946a967/scratchpad/probe-seen.js", "utf8"), { headers: { "Content-Type": "text/javascript" } });
      if (url.pathname === "/__harness/seen") { (await import("node:fs")).appendFileSync("/home/datarme/dataexclude/tmp/claude-tmp/claude-1001/-home-datarme-dataexclude-github-uunx-satusehatkobar/0a86f2dc-0387-4bd3-9eab-2ad2b946a967/scratchpad/seen.jsonl", (await request.text()) + "\n"); return new Response(null, { status: 204 }); }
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

      if (entry!.response?.html) {
        return new Response(String(entry!.response.body), {
          status: entry!.response.status,
          headers: { "Content-Type": "text/html; charset=utf-8" }
        });
      }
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
