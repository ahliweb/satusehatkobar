#!/usr/bin/env bun
/**
 * spec.ts — check the Satu Sehat Kobar specification and write its catalog.
 *
 *   bun run ssk:spec            check, then write docs/ssk/katalog/*.md
 *   bun run ssk:spec:check      check, and fail when the catalog is stale
 *
 * Exit codes: 0 consistent, 1 findings or a stale catalog.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CATALOG, checkSpec, counts, loadSpec, renderCatalog } from "./lib.ts";

const root = resolve(import.meta.dir, "../..");
const checkOnly = process.argv.includes("--check");
const spec = loadSpec(root);
const findings = checkSpec(spec);

for (const [name, content] of Object.entries(renderCatalog(spec))) {
  const path = join(root, CATALOG, name);
  if (checkOnly) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) findings.push(`${CATALOG}/${name} is stale: run bun run ssk:spec`);
  } else {
    mkdirSync(join(root, CATALOG), { recursive: true });
    writeFileSync(path, content);
  }
}

for (const finding of findings) console.error(`FINDING ${finding}`);
console.log(Object.entries(counts(spec)).map(([k, v]) => `${k}=${v}`).join(" "));
console.log(findings.length ? `${findings.length} finding(s)` : "Specification is consistent.");
process.exit(findings.length ? 1 : 0);
