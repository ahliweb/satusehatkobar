/**
 * The `local-ci/e2e-ssk` runner's pure helpers (issue #207). No docker, no
 * network, no browser: the spec discovery, the verdict on a Playwright run, the
 * database logins of the app server, and what the mock suite's configuration does
 * with a test that fails.
 */
import { afterEach, beforeEach, describe, test } from "bun:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../tools/ci/lib/exec.ts";
import {
  listSskAdminSpecs,
  loginProblem,
  passedCount,
  serverEnv,
  skippedCount,
  suiteVerdict
} from "../tools/ci/runners/e2e-ssk.ts";
import { removeTempTree } from "./support/temp-tree.mjs";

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

  test("suiteVerdict names the tests that passed only on the repeat, and accepts them", () => {
    const flaky = "  1 flaky\n    ssk-agenda.e2e.ts:690:3 › opens\n  613 passed (7.5m)\n";
    assert.deepEqual(suiteVerdict({ exitCode: 0, stdout: flaky, stderr: "" }), {
      ok: true,
      counts: "613 passed, 1 flaky, 0 skipped"
    });
  });

  test("suiteVerdict refuses a failed run, a skipped test and a run without a passed test", () => {
    const verdict = (exitCode, stdout) => suiteVerdict({ exitCode, stdout, stderr: "" });
    assert.deepEqual(verdict(0, "  41 passed (2.1m)\n"), { ok: true, counts: "41 passed, 0 flaky, 0 skipped" });
    assert.equal(verdict(1, "  1 failed\n  40 passed (2.1m)\n").ok, false);
    assert.equal(verdict(0, "  1 skipped\n  40 passed (2.1m)\n").ok, false);
    assert.equal(verdict(0, "").ok, false);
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

  test("the app server gets the logins of a real server, and keeps none of the owner's", () => {
    const owner = "postgres://awcms:owner@127.0.0.1:5432/awcms";
    const leg = { PORT: "4321", DATABASE_URL: owner, WORKER_DATABASE_URL: owner, SETUP_DATABASE_URL: owner };
    assert.deepEqual(serverEnv(leg, (role) => `postgres://${role}@db`), {
      PORT: "4321",
      DATABASE_URL: "postgres://awcms_app@db",
      WORKER_DATABASE_URL: "postgres://awcms_worker@db",
      SETUP_DATABASE_URL: ""
    });
  });

  test("a server that is connected as anyone but the web role is refused by name", () => {
    assert.equal(loginProblem(["awcms_app"]), null);
    assert.match(loginProblem(["awcms"]), /connected to the database as awcms, not as awcms_app/);
    assert.match(loginProblem(["awcms_app", "awcms"]), /connected to the database as awcms, not as awcms_app/);
    assert.match(loginProblem([]), /no database connection/);
  });
});

/**
 * Chromium ends a running request with `net::ERR_NETWORK_CHANGED` when a network interface of the
 * host comes or goes, and other jobs on the CI host create and remove Docker networks all day. A
 * test of the mock suite then fails without a fault in the screen. These cases run throwaway tests,
 * which open no page, with the suite's own configuration.
 */
describe("apps/cms/tests/ssk-mock/playwright.config.ts in CI", () => {
  const BUDGET_MS = 60_000;
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ssk-mock-config-"));
    symlinkSync(join(cmsDir, "node_modules"), join(dir, "node_modules"));
    writeFileSync(
      join(dir, "playwright.config.ts"),
      `import config from ${JSON.stringify(join(cmsDir, "tests/ssk-mock/playwright.config.ts"))};\n` +
        'export default { ...config, testDir: "." };\n'
    );
  });
  afterEach(() => removeTempTree(dir));

  const runSpec = (body) => {
    writeFileSync(join(dir, "probe.e2e.ts"), `import { expect, test } from "@playwright/test";\n${body}\n`);
    const config = join(dir, "playwright.config.ts");
    return run(
      ["bun", "--bun", "playwright", "test", "-c", config, "--reporter=list", `--output=${join(dir, "results")}`],
      { cwd: cmsDir, env: { ...process.env, CI: "true" }, timeoutMs: BUDGET_MS }
    );
  };

  test(
    "a test that fails once is repeated, counted as flaky, and leaves the trace of its failure",
    async () => {
      const result = await runSpec(`
        test("passes", () => {});
        test("passes only on the repeat", ({}, testInfo) => expect(testInfo.retry).toBe(1));`);
      assert.deepEqual(suiteVerdict(result), { ok: true, counts: "1 passed, 1 flaky, 0 skipped" });
      const kept = readdirSync(join(dir, "results"), { recursive: true });
      assert.equal(kept.filter((name) => name.endsWith("trace.zip")).length, 1);
    },
    BUDGET_MS
  );

  test(
    "a test that fails twice fails the run",
    async () => {
      const result = await runSpec(`
        test("passes", () => {});
        test("never passes", () => expect(1).toBe(2));`);
      assert.deepEqual(suiteVerdict(result), { ok: false, counts: "1 passed, 0 flaky, 0 skipped" });
    },
    BUDGET_MS
  );

  test(
    "a stray test.only fails the run instead of hiding the other tests",
    async () => {
      const result = await runSpec(`
        test("hidden", () => {});
        test.only("left in by mistake", () => {});`);
      assert.equal(suiteVerdict(result).ok, false);
      assert.match(result.stdout + result.stderr, /forbidOnly/);
    },
    BUDGET_MS
  );
});
