#!/usr/bin/env bun
/**
 * build-prototype.ts — bundle design/prototype/src into one standalone page.
 *
 *   bun run ssk:prototype            write design/prototype/index.html
 *   bun run ssk:prototype --check    fail when the committed page is stale
 *
 * The page embeds its styles, script and one font, so that a moderator can
 * open it from a memory stick on an office computer without a network.
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const source = join(root, "design/prototype/src");
const output = join(root, "design/prototype/index.html");

export async function buildPrototype(): Promise<string> {
  const bundle = await Bun.build({ entrypoints: [join(source, "app.js")], format: "iife", target: "browser", minify: { whitespace: true } });
  if (!bundle.success) throw new AggregateError(bundle.logs, "The prototype bundle failed.");
  const script = (await bundle.outputs[0]!.text()).replaceAll("</script", "<\\/script");
  const tokens = readFileSync(join(root, "apps/cms/src/styles/tokens.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face\s*\{[^}]*\}/g, "").replace(/\n\s*\n+/g, "\n");
  const font = readFileSync(join(root, "apps/cms/public/fonts/public-sans-latin.woff2")).toString("base64");
  const face = `@font-face{font-family:"Public Sans";font-weight:300 800;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}`;
  const style = `\n${face}\n${tokens}\n${readFileSync(join(source, "prototype.css"), "utf8")}`;
  // Hashes rather than 'unsafe-inline': an injected handler or script cannot run.
  const sha = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
  const policy = `default-src 'none'; script-src ${sha(script)}; style-src ${sha(style)}; font-src data:; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="id" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="robots" content="noindex">
<title>Prototipe Satu Sehat Kobar</title>
<style>${style}</style>
</head>
<body>
<div id="app"></div>
<dialog id="dialog"></dialog>
<div id="toast" class="toast hidden" role="status" aria-live="polite"></div>
<noscript>Prototipe ini memerlukan JavaScript.</noscript>
<script>${script}</script>
</body>
</html>
`;
}

if (import.meta.main) {
  const page = await buildPrototype();
  if (process.argv.includes("--check")) {
    const current = readFileSync(output, "utf8") === page;
    console.log(current ? "The prototype is current." : "The prototype is stale: run bun run ssk:prototype");
    process.exit(current ? 0 : 1);
  }
  writeFileSync(output, page);
  console.log(`Wrote design/prototype/index.html (${(page.length / 1024).toFixed(0)} KiB)`);
}
