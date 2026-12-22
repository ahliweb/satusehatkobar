/**
 * Every query of the `ssk` module that asks where somebody works uses the texts of
 * `employment-today.ts` (issue #254, ALG-007 item 6). The personnel module writes a
 * transfer or an ending before its day, so "the term without an end" and "no
 * `terminated_on`" answer for the last day recorded, not for today. Such a query looks
 * right and passes every test in which nothing lies ahead.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const RULE = "src/modules/ssk/application/employment-today.ts";

/** The TypeScript of the module, its routes, its screens and its commands. */
function sources(): { file: string; text: string }[] {
  const files = [
    "src/modules/ssk/**/*.ts",
    "src/pages/api/v1/ssk/**/*.ts",
    "src/pages/admin/ssk-*/**/*.astro",
    "src/pages/admin/ssk-*.astro",
    "scripts/ssk-*.ts"
  ].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(ROOT)]);

  return [...new Set(files)].sort().map((file) => ({
    file,
    text: readFileSync(path.join(ROOT, file), "utf8")
  }));
}

/** The files that match, without the one that holds the rule. */
function filesWith(pattern: RegExp): string[] {
  return sources()
    .filter(({ file, text }) => file !== RULE && pattern.test(text))
    .map(({ file }) => file);
}

describe("where somebody works is asked for today", () => {
  test("the scan sees the module, and the rule itself", () => {
    const files = sources().map(({ file }) => file);

    expect(files).toContain(RULE);
    expect(files.length).toBeGreaterThan(80);
  });

  test("no query decides by the ending that is recorded", () => {
    expect(filesWith(/\bterminated_on\b/)).toEqual([]);
  });

  test("a query that reads the terms takes the one of today", () => {
    const readers = filesWith(/\bawcms_hr_employment_terms\b/);

    expect(readers.length).toBeGreaterThan(4);
    expect(
      sources()
        .filter(({ file }) => readers.includes(file))
        .filter(({ text }) => !text.includes("tx.unsafe(TERM_TODAY)"))
        .map(({ file }) => file)
    ).toEqual([]);
    expect(filesWith(/\bt\.effective_to\s+IS\s+NULL\b/i)).toEqual([]);
  });
});
