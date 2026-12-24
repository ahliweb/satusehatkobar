/**
 * runners/e2e-ssk.ts — the `local-ci/e2e-ssk` leg (issue #207).
 *
 * `check-cms` runs `bun test`, which never loads `*.e2e.ts`, and the `e2e-*`
 * legs drive `apps/storefront` only, so nothing ran the Satu Sehat Kobar
 * browser suites. This leg runs both:
 *
 *   1. The contract-mock suite (`apps/cms/tests/ssk-mock/`). It needs no
 *      database and no app: its harness starts itself.
 *   2. The admin e2e specs (`apps/cms/tests/e2e/admin-ssk-*.e2e.ts`) against a
 *      built `apps/cms`, started on a free loopback port, over a disposable
 *      `postgres:18.7` that this leg migrates. The tenant comes from the real
 *      `POST /api/v1/setup/initialize`, as in upstream's `e2e-smoke` job. The app
 *      logs in to the database as a real server does, so row level security and the
 *      column grants apply to every page; the specs keep the owner's login for what
 *      they write themselves.
 *
 * Ownership and cleanup: the container is named uniquely, labelled with
 * `ci-lokal.run` when that variable is set, and removed (with its anonymous
 * volume) in a `finally` and on SIGINT/SIGTERM. The app server is a child this
 * leg spawned itself, in its own process group, and only that group is
 * signalled. Nothing else is ever stopped or removed.
 *
 * The leg fails closed: any setup step that does not succeed fails the leg,
 * and so does a run that finds no `admin-ssk-*.e2e.ts` spec, no passed test, or
 * any skipped test: a spec that skips itself when its environment is missing
 * (the documents spec needs `SSK_FILE_STORE_DIR`) would otherwise pass unseen.
 * An app that is connected to the database as anyone but the web role fails it too.
 * The leg gives the app and the specs one private file store, created in the
 * system temp directory and removed with the container.
 *
 * The app runs with the second factor switched on, as the installation guide asks
 * of a server (REQ-077). With it off, every refusal says `enrolment_unavailable` and
 * My account offers no enrolment, so the specs would pass on a state in which no
 * server may be released.
 */
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeFailure, run, runOrThrow, stepBudgetMs, type RunResult } from "../lib/exec.ts";
import { freePort } from "../lib/net.ts";
import { redact } from "../lib/redact.ts";
import type { LegContext, LegOutcome } from "../lib/types.ts";

const POSTGRES_USER = "awcms";
const POSTGRES_PASSWORD = "awcms_local_ci_password";
const POSTGRES_DB = "awcms";

/** Wall-clock budgets in minutes (each scaled by LOCAL_CI_TIMEOUT_SCALE); they end a HUNG step, not a slow one. */
const BUDGET_MINUTES = {
  install: 20,
  browserInstall: 20,
  // As long as the page tests: the suite grows with every screen, and a busy host needs 1.6 s a test.
  mock: 60,
  dockerRun: 5,
  migrate: 20,
  psql: 5,
  build: 30,
  e2e: 60
} as const;

/** The roles the installation guide gives a server (docs/ssk/penerapan.md); the migrations create both without a login. */
const WEB_ROLE = "awcms_app";
const WORKER_ROLE = "awcms_worker";

const READY_ATTEMPTS = 60;
const PROBE_PATH = "/__e2e_probe";
const SETUP_PATH = "/api/v1/setup/initialize";

/** The throwaway owner of the disposable tenant; never a real credential. */
const OWNER = {
  loginIdentifier: "e2e-owner@example.test",
  password: "e2e-password-123",
  officeCode: "HQ-E2E"
} as const;

/** `N <word>` from Playwright's summary lines, or 0 when absent. */
function summaryCount(output: string, word: "passed" | "flaky" | "skipped"): number {
  const match = new RegExp(`(\\d+)\\s+${word}\\b`).exec(output);
  return match ? Number.parseInt(match[1], 10) : 0;
}

export function passedCount(output: string): number {
  return summaryCount(output, "passed");
}

export function skippedCount(output: string): number {
  return summaryCount(output, "skipped");
}

/**
 * The verdict on one Playwright run. A test that failed and then passed on the repeat (`flaky`)
 * does not fail the leg, but the summary counts it, so that a repeat is never silent.
 */
export function suiteVerdict(result: RunResult): { ok: boolean; counts: string } {
  const output = result.stdout + result.stderr;
  const passed = passedCount(output);
  const skipped = skippedCount(output);
  return {
    ok: result.exitCode === 0 && passed > 0 && skipped === 0,
    counts: `${passed} passed, ${summaryCount(output, "flaky")} flaky, ${skipped} skipped`
  };
}

/** Repo-relative paths of the SSK admin e2e specs, sorted. */
export function listSskAdminSpecs(cmsDir: string): string[] {
  const dir = join(cmsDir, "tests", "e2e");
  return readdirSync(dir)
    .filter((name) => /^admin-ssk-.+\.e2e\.ts$/.test(name))
    .sort()
    .map((name) => `tests/e2e/${name}`);
}

type Env = Record<string, string | undefined>;

/**
 * The environment of the app server: the leg's own, with the database logins the installation
 * guide asks of a server. The owner of the database is a superuser, for whom no row level security
 * policy and no column grant counts: with that login, a page passes that a real server refuses.
 * The setup login stays empty, as in the guide, and empty counts as unset.
 */
export function serverEnv(env: Env, databaseUrl: (role: string) => string): Env {
  return {
    ...env,
    DATABASE_URL: databaseUrl(WEB_ROLE),
    WORKER_DATABASE_URL: databaseUrl(WORKER_ROLE),
    SETUP_DATABASE_URL: ""
  };
}

/** What is wrong with the roles the app server is connected as, or null when it is the web role alone. */
export function loginProblem(roles: string[]): string | null {
  const others = roles.filter((role) => role !== WEB_ROLE);
  if (others.length > 0) return `the app is connected to the database as ${others.join(", ")}, not as ${WEB_ROLE}`;
  return roles.length > 0 ? null : "the app has no database connection to check";
}

export async function runE2eSskLeg(context: string, ctx: LegContext): Promise<LegOutcome> {
  const start = performance.now();
  const { worktreeRoot, evidenceDir } = ctx;
  const log = (name: string) => join(evidenceDir, `${name}.log`);
  const cmsDir = join(worktreeRoot, "apps", "cms");
  const containerName = `ssk-ci-e2e-ssk-${randomBytes(4).toString("hex")}`;
  // The private file store of the SSK signed scans (SSK_FILE_STORE_DIR). The app and
  // the documents spec must share it; this leg creates it and removes only it.
  const fileStoreDir = mkdtempSync(join(tmpdir(), "ssk-ci-e2e-ssk-files-"));

  let containerStarted = false;
  let serverPid: number | undefined;

  const stopServer = () => {
    if (serverPid === undefined) return;
    // The server was spawned detached by this leg, so its pid is its own group id.
    try {
      process.kill(-serverPid, "SIGTERM");
    } catch {
      // already gone
    }
    serverPid = undefined;
  };
  const removeContainer = () => {
    if (!containerStarted) return;
    containerStarted = false;
    // `-v`: postgres:18.7 declares a VOLUME, so without it every run leaves an anonymous volume.
    Bun.spawnSync(["docker", "rm", "-f", "-v", containerName], { stdout: "ignore", stderr: "ignore" });
  };
  const onSignal = () => {
    stopServer();
    removeContainer();
    process.exit(1);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  const fail = (summary: string): LegOutcome => ({
    context,
    ok: false,
    summary: summary.slice(0, 140),
    durationMs: performance.now() - start,
    evidenceDir
  });
  // One command as the owner of the disposable database; its answer is one bare line per row.
  const psql = (name: string, sql: string) =>
    run(["docker", "exec", containerName, "psql", "-U", POSTGRES_USER, "-d", POSTGRES_DB, "-XAt", "-c", sql], {
      logFile: log(name),
      timeoutMs: stepBudgetMs(BUDGET_MINUTES.psql)
    });

  try {
    const specs = listSskAdminSpecs(cmsDir);
    if (specs.length === 0) return fail("no apps/cms/tests/e2e/admin-ssk-*.e2e.ts spec found");

    const install = await run(["bun", "install", "--frozen-lockfile"], {
      cwd: worktreeRoot,
      logFile: log("bun-install"),
      timeoutMs: stepBudgetMs(BUDGET_MINUTES.install)
    });
    if (install.exitCode !== 0) return fail(describeFailure("bun install", install));

    // Chromium only, never --with-deps (needs root this host does not grant).
    // An operator-provided browser (PLAYWRIGHT_CHROMIUM_EXECUTABLE) skips the download.
    if (!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) {
      const browser = await run(["bun", "--bun", "playwright", "install", "chromium"], {
        cwd: cmsDir,
        logFile: log("playwright-install"),
        timeoutMs: stepBudgetMs(BUDGET_MINUTES.browserInstall)
      });
      if (browser.exitCode !== 0) return fail(describeFailure("playwright install chromium", browser));
    }

    // 1. The mock suite: no database, no app.
    const mock = await run(
      [
        "bun",
        "--bun",
        "playwright",
        "test",
        "-c",
        "tests/ssk-mock/playwright.config.ts",
        "--reporter=list",
        "--output=test-results/ssk-mock"
      ],
      {
        cwd: cmsDir,
        env: { ...process.env, PLAYWRIGHT_HTML_OPEN: "never" },
        logFile: log("ssk-mock"),
        timeoutMs: stepBudgetMs(BUDGET_MINUTES.mock)
      }
    );
    const mockVerdict = suiteVerdict(mock);

    // 2. The admin e2e specs against a real database and a built app.
    const port = await freePort();
    const dbPort = await freePort();
    const dockerArgs = [
      "docker",
      "run",
      "-d",
      "--name",
      containerName,
      "--label",
      "ssk-ci.leg=e2e-ssk",
      ...(process.env.CI_LOKAL_RUN_ID ? ["--label", `ci-lokal.run=${process.env.CI_LOKAL_RUN_ID}`] : []),
      ...(process.env.CI_LOKAL_CPUS ? [`--cpus=${process.env.CI_LOKAL_CPUS}`] : []),
      "-e",
      `POSTGRES_USER=${POSTGRES_USER}`,
      "-e",
      `POSTGRES_PASSWORD=${POSTGRES_PASSWORD}`,
      "-e",
      `POSTGRES_DB=${POSTGRES_DB}`,
      "-p",
      `127.0.0.1:${dbPort}:5432`,
      "postgres:18.7"
    ];
    await runOrThrow(dockerArgs, { logFile: log("docker-run"), timeoutMs: stepBudgetMs(BUDGET_MINUTES.dockerRun) });
    containerStarted = true;

    if (!(await waitForPostgres(containerName))) return fail("postgres:18.7 did not become ready in time");

    const databaseUrl = (role: string) => `postgres://${role}:${POSTGRES_PASSWORD}@127.0.0.1:${dbPort}/${POSTGRES_DB}`;
    const baseUrl = `http://127.0.0.1:${port}`;
    const appEnv: Env = {
      ...process.env,
      DATABASE_URL: databaseUrl(POSTGRES_USER),
      HOST: "127.0.0.1",
      PORT: String(port),
      APP_URL: baseUrl,
      E2E_BASE_URL: baseUrl,
      E2E_LOGIN_IDENTIFIER: OWNER.loginIdentifier,
      E2E_PASSWORD: OWNER.password,
      E2E_OFFICE_CODE: OWNER.officeCode,
      SSK_FILE_STORE_DIR: fileStoreDir,
      AUTH_MFA_ENABLED: "true",
      // Made for this run; it protects nothing but the disposable database.
      AUTH_MFA_SECRET_ENCRYPTION_KEY: randomBytes(32).toString("base64")
    };

    const migrate = await run(["bun", "run", "db:migrate"], {
      cwd: cmsDir,
      env: appEnv,
      logFile: log("migrate"),
      timeoutMs: stepBudgetMs(BUDGET_MINUTES.migrate)
    });
    if (migrate.exitCode !== 0) return fail(describeFailure("db:migrate", migrate));

    const logins = await psql(
      "database-logins",
      [WEB_ROLE, WORKER_ROLE].map((role) => `ALTER ROLE ${role} LOGIN PASSWORD '${POSTGRES_PASSWORD}';`).join(" ")
    );
    if (logins.exitCode !== 0) return fail(describeFailure("the logins of the app", logins));

    const build = await run(["bun", "run", "build"], {
      cwd: cmsDir,
      env: appEnv,
      logFile: log("build"),
      timeoutMs: stepBudgetMs(BUDGET_MINUTES.build)
    });
    if (build.exitCode !== 0) return fail(describeFailure("apps/cms build", build));

    const serverLog = log("server");
    const server = Bun.spawn(["bun", "./dist/standalone-entry.mjs"], {
      cwd: cmsDir,
      env: serverEnv(appEnv, databaseUrl) as Record<string, string>,
      stdin: "ignore",
      stdout: Bun.file(serverLog),
      stderr: Bun.file(serverLog),
      detached: true
    });
    serverPid = server.pid;

    const ready = await waitForServer(baseUrl, () => server.exitCode);
    if (!ready.ok) return fail(ready.detail);

    const setup = await fetch(`${baseUrl}${SETUP_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantCode: "e2e",
        tenantName: "E2E Tenant",
        officeCode: OWNER.officeCode,
        officeName: "E2E Head Office",
        ownerDisplayName: "E2E Owner",
        ownerLoginIdentifier: OWNER.loginIdentifier,
        ownerPassword: OWNER.password
      }),
      signal: AbortSignal.timeout(60_000)
    });
    const setupBody = (await setup.json().catch(() => null)) as { data?: { tenantId?: unknown } } | null;
    const tenantId = setupBody?.data?.tenantId;
    if (typeof tenantId !== "string" || tenantId === "") {
      return fail(`setup/initialize did not return a tenantId (status ${setup.status})`);
    }

    // No spec has run yet, so every other connection is the app's.
    const connected = await psql(
      "app-connections",
      "SELECT DISTINCT usename FROM pg_stat_activity " +
        "WHERE datname = current_database() AND backend_type = 'client backend' AND pid <> pg_backend_pid()"
    );
    if (connected.exitCode !== 0) return fail(describeFailure("the look at the app's connections", connected));
    const problem = loginProblem(connected.stdout.split("\n").filter(Boolean));
    if (problem) return fail(problem);

    // `--project=write --no-deps`: the SSK specs belong to the write wave and seed
    // their own sessions, so the owner login project is not needed.
    const e2e = await run(
      [
        "bun",
        "--bun",
        "playwright",
        "test",
        "--project=write",
        "--no-deps",
        "--reporter=list,html",
        "--output=test-results/e2e-ssk",
        ...specs
      ],
      {
        cwd: cmsDir,
        env: {
          ...appEnv,
          E2E_TENANT_ID: tenantId,
          PLAYWRIGHT_HTML_OPEN: "never",
          PLAYWRIGHT_HTML_REPORT: join(evidenceDir, "playwright-report-admin")
        },
        logFile: log("ssk-admin-e2e"),
        timeoutMs: stepBudgetMs(BUDGET_MINUTES.e2e)
      }
    );
    const e2eVerdict = suiteVerdict(e2e);

    // The traces of both suites: `ssk-mock/` and `e2e-ssk/`.
    const traces = join(cmsDir, "test-results");
    if (existsSync(traces)) cpSync(traces, join(evidenceDir, "test-results"), { recursive: true });

    const parts = [
      `mock ${mockVerdict.ok ? "green" : "FAILED"} (${mockVerdict.counts})`,
      `admin e2e ${e2eVerdict.ok ? "green" : "FAILED"} (${e2eVerdict.counts}, ${specs.length} files)`
    ];
    const ok = mockVerdict.ok && e2eVerdict.ok;
    const durationMs = performance.now() - start;
    return {
      context,
      ok,
      summary: (ok ? parts.join("; ") : `${parts.join("; ")} - logs in ${evidenceDir}`).slice(0, 140),
      durationMs,
      evidenceDir
    };
  } catch (error) {
    return fail((error as Error).message.split("\n")[0]);
  } finally {
    stopServer();
    removeContainer();
    rmSync(fileStoreDir, { recursive: true, force: true });
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    // The server log was written by the child directly; redact it like every other log.
    const serverLog = join(evidenceDir, "server.log");
    if (existsSync(serverLog)) writeFileSync(serverLog, redact(readFileSync(serverLog, "utf8")));
  }
}

async function waitForServer(
  baseUrl: string,
  exitCode: () => number | null
): Promise<{ ok: true } | { ok: false; detail: string }> {
  for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
    if (exitCode() !== null) return { ok: false, detail: `the app server exited early with code ${exitCode()}` };
    try {
      const response = await fetch(`${baseUrl}${PROBE_PATH}`, { signal: AbortSignal.timeout(3000) });
      if (response.status === 404) return { ok: true };
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return { ok: false, detail: `the app server never became ready on ${baseUrl}` };
}

/**
 * Asks over TCP. On its first start the image runs a temporary server that answers on the socket
 * alone and then stops it, so a yes from the socket can come just before a moment without a server.
 */
async function waitForPostgres(containerName: string, attempts = 60): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    const result = Bun.spawnSync(
      ["docker", "exec", containerName, "pg_isready", "-h", "127.0.0.1", "-U", POSTGRES_USER, "-d", POSTGRES_DB],
      { stdout: "ignore", stderr: "ignore" }
    );
    if (result.exitCode === 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}
