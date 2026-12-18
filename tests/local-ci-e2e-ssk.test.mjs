/**
 * The `local-ci/e2e-ssk` runner's pure helpers (issue #207). No docker, no
 * network: the spec discovery and the Playwright summary parser only.
 */
import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { passedCount, skippedCount, listSskAdminSpecs } from "../tools/ci/runners/e2e-ssk.ts";

const cmsDir = new URL("../apps/cms", import.meta.url).pathname;

describe("tools/ci/runners/e2e-ssk.ts", () => {
  test("passedCount reads Playwright's summary line and is 0 without one", () => {
    assert.equal(passedCount("  3 skipped\n  41 passed (2.1m)\n"), 41);
    assert.equal(passedCount("  1 failed\n  2 passed (5s)"), 2);
    assert.equal(passedCount("Error: browser not found"), 0);
  });

  test("skippedCount reads Playwright's summary line, because a skipped spec fails the leg", () => {
    assert.equal(skippedCount("  9 skipped\n  39 passed (28.6s)\n"), 9);
    assert.equal(skippedCount("  41 passed (2.1m)"), 0);
  });

  test("the admin spec list is every admin-ssk-*.e2e.ts and only those", () => {
    const specs = listSskAdminSpecs(cmsDir);
    assert.ok(specs.length > 0, "the leg would fail closed on an empty list");
    for (const spec of specs) {
      assert.match(spec, /^tests\/e2e\/admin-ssk-.+\.e2e\.ts$/);
      assert.ok(existsSync(`${cmsDir}/${spec}`));
    }
    const onDisk = readdirSync(`${cmsDir}/tests/e2e`).filter((n) => /^admin-ssk-.+\.e2e\.ts$/.test(n));
    assert.equal(specs.length, onDisk.length);
  });

  test("the mock suite config the leg runs exists", () => {
    assert.ok(existsSync(`${cmsDir}/tests/ssk-mock/playwright.config.ts`));
  });
});
