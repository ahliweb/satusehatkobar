import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Checks the SSK deployment override (`ops/ssk/traefik.override.yaml`) and the
 * two per-environment example env files. The override is applied on top of
 * `compose.production.yaml`; these assertions pin what it promises: only `cms`
 * joins the shared proxy network, nothing publishes a host port, router names
 * come from a variable, and no example file carries a secret.
 *
 * The scanner override (`ops/ssk/clamav.override.yaml`, ADR-SSK-0008) is checked
 * the same way: the daemon parses files of strangers and its socket has no login,
 * so what it can reach, and who can reach it, is the protection. So is the bucket
 * override (`ops/ssk/object-store.override.yaml`, ADR-SSK-0015): the jobs may never
 * hold the pair of keys that writes.
 */

const REPO_ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const read = (rel) => readFileSync(join(REPO_ROOT, rel), "utf8");

const override = Bun.YAML.parse(read("ops/ssk/traefik.override.yaml"));
const scanner = Bun.YAML.parse(read("ops/ssk/clamav.override.yaml"));
const bucket = Bun.YAML.parse(read("ops/ssk/object-store.override.yaml"));
const base = Bun.YAML.parse(read("compose.production.yaml"));

/** Minimal dotenv parser: KEY=value lines, comments and blanks skipped. */
function parseEnv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    out[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  }
  return out;
}

const staging = parseEnv(read("ops/ssk/staging.env.example"));
const production = parseEnv(read("ops/ssk/production.env.example"));

const SECRET_NAME = /(PASSWORD|SECRET|TOKEN|KEY)/;
const PLACEHOLDER = /^<[a-z-]+>$/;

describe("ops/ssk/traefik.override.yaml", () => {
  test("only the override's own services exist in the template", () => {
    for (const name of Object.keys(override.services)) {
      expect(Object.keys(base.services)).toContain(name);
    }
  });

  test("only cms joins the coolify network, alongside the default one", () => {
    const joined = Object.entries(override.services)
      .filter(([, service]) => (service.networks ?? []).includes("coolify"))
      .map(([name]) => name);
    expect(joined).toEqual(["cms"]);
    expect(override.services.cms.networks).toContain("default");
  });

  test("coolify is an external network", () => {
    expect(override.networks.coolify.external).toBe(true);
  });

  test("the override publishes no host port", () => {
    for (const service of Object.values(override.services)) {
      expect(service.ports).toBeUndefined();
    }
    expect(read("ops/ssk/traefik.override.yaml")).not.toMatch(/^\s*ports:/m);
  });

  test("cms carries the required Traefik labels", () => {
    const labels = override.services.cms.labels;
    expect(labels).toContain("traefik.enable=true");
    expect(labels).toContain("traefik.docker.network=coolify");
    expect(labels.some((l) => l.endsWith(".entrypoints=https"))).toBe(true);
    expect(labels.some((l) => l.endsWith(".entrypoints=http"))).toBe(true);
    expect(
      labels.some((l) => l.endsWith(".tls.certresolver=letsencrypt")),
    ).toBe(true);
    expect(labels.some((l) => l.includes(".redirectscheme.scheme=https"))).toBe(
      true,
    );
  });

  test("the router rule matches the host from SSK_HOST", () => {
    const rules = override.services.cms.labels.filter((l) => /\.rule=/.test(l));
    expect(rules.length).toBe(2);
    for (const rule of rules) expect(rule).toContain("Host(`${SSK_HOST");
  });

  test("router, service and middleware names come from SSK_ROUTER", () => {
    const traefikNames = override.services.cms.labels
      .filter((l) => /^traefik\.http\.(routers|services|middlewares)\./.test(l))
      .map((l) => l.split(".")[3]);
    expect(traefikNames.length).toBeGreaterThan(0);
    for (const name of traefikNames) expect(name).toStartWith("${SSK_ROUTER");
  });

  test("the load balancer port is the one cms listens on", () => {
    const port = override.services.cms.labels.find((l) =>
      l.endsWith(".loadbalancer.server.port=4321"),
    );
    expect(port).toBeDefined();
    const dockerfile = read("apps/cms/Dockerfile.production");
    expect(dockerfile).toMatch(/^ENV PORT=4321$/m);
  });

  test("the project name is pinned and named resources derive from it", () => {
    expect(override.name).toContain("COMPOSE_PROJECT_NAME");
    for (const volume of Object.values(override.volumes)) {
      expect(volume.name).toContain("COMPOSE_PROJECT_NAME");
    }
    for (const service of Object.values(override.services)) {
      expect(service.container_name).toContain("COMPOSE_PROJECT_NAME");
    }
  });

  test("required variables fail fast", () => {
    const raw = read("ops/ssk/traefik.override.yaml");
    expect(raw).toContain("${SSK_HOST:?");
    expect(raw).toContain("${SSK_ROUTER:?");
    expect(raw).toContain("${COMPOSE_PROJECT_NAME:?");
  });
});

describe("ops/ssk/clamav.override.yaml", () => {
  const { clamav, jobs, "clamav-signatures": updater } = scanner.services;

  test("it adds the daemon and its updater and touches no service but jobs", () => {
    expect(Object.keys(scanner.services).sort()).toEqual([
      "clamav",
      "clamav-signatures",
      "jobs",
    ]);
    expect(Object.keys(base.services)).toContain("jobs");
    expect(Object.keys(base.services)).not.toContain("clamav");
    expect(Object.keys(base.services)).not.toContain("clamav-signatures");
  });

  test("the daemon is reached by jobs alone and has no way out; the updater reaches neither", () => {
    expect(clamav.networks).toEqual(["scan"]);
    expect(jobs.networks).toEqual(["default", "scan"]);
    expect(scanner.networks.scan.internal).toBe(true);
    expect(updater.networks).toEqual(["scan-updates"]);
    for (const service of [clamav, updater]) {
      expect(service.ports).toBeUndefined();
      expect(service.network_mode).toBeUndefined();
    }
    // Neither the template nor the other override puts a service on these networks.
    for (const service of [
      ...Object.values(base.services),
      ...Object.values(override.services),
    ]) {
      for (const network of service.networks ?? []) {
        expect(["scan", "scan-updates"]).not.toContain(network);
      }
    }
  });

  test("both are pinned and unprivileged, and share the 4 GiB the owner decided on", () => {
    for (const service of [clamav, updater]) {
      expect(service.image).toMatch(
        /^clamav\/clamav:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/,
      );
      expect(service.user).toBe("clamav");
      expect(service.read_only).toBe(true);
      expect(service.cap_drop).toEqual(["ALL"]);
      expect(service.security_opt).toEqual(["no-new-privileges:true"]);
    }
    expect(updater.image).toBe(clamav.image);
    expect(
      [clamav, updater].map((service) => service.deploy.resources.limits.memory),
    ).toEqual(["3G", "1G"]);
  });

  test("a daemon that dies ends its container, so that Docker starts it again", () => {
    expect(clamav.entrypoint).toEqual(["clamd", "--foreground"]);
    expect(clamav.restart).toBe("unless-stopped");
  });

  test("they run the configuration of this repository, and only the updater writes signatures", () => {
    const signatures = "ssk-clamav-signatures:/var/lib/clamav";

    expect(clamav.volumes).toEqual([
      "./ops/ssk/clamd.conf:/etc/clamav/clamd.conf:ro",
      `${signatures}:ro`,
    ]);
    expect(updater.volumes).toEqual([
      "./ops/ssk/freshclam.conf:/etc/clamav/freshclam.conf:ro",
      signatures,
    ]);
    expect(read("ops/ssk/clamd.conf")).toMatch(/^AlertExceedsMax yes$/m);
    expect(read("ops/ssk/freshclam.conf")).toMatch(
      /^DatabaseMirror database\.clamav\.net$/m,
    );
  });

  test("the scan job is told where the daemon is, and only the env files carry the age limit", () => {
    expect(jobs.environment.SSK_CLAMD_HOST).toBe(
      "${COMPOSE_PROJECT_NAME}-clamav",
    );
    expect(clamav.container_name).toMatch(
      /^\$\{COMPOSE_PROJECT_NAME:\?[^}]+\}-clamav$/,
    );
    expect(jobs.environment.SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS).toStartWith(
      "${SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS:?",
    );
    // Compose has no default. The examples carry the owner's decision of 2026-12-22 (OD-26).
    for (const env of [staging, production]) {
      expect(env.SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS).toBe("7");
    }
    expect(Object.values(scanner.volumes)[0].name).toContain(
      "COMPOSE_PROJECT_NAME",
    );
  });
});

describe("ops/ssk/object-store.override.yaml", () => {
  const { cms, jobs, ...others } = bucket.services;
  const sourceOf = (value) => value.match(/^\$\{([A-Z0-9_]+)/)[1];
  const sourcesOf = (service) =>
    Object.fromEntries(
      Object.entries(service.environment).map(([name, value]) => [
        name,
        sourceOf(value),
      ]),
    );
  const place = {
    SSK_FILE_STORE_S3_ENDPOINT: "SSK_FILE_STORE_S3_ENDPOINT",
    SSK_FILE_STORE_S3_BUCKET: "SSK_FILE_STORE_S3_BUCKET",
  };

  test("the web application alone gets the pair that writes", () => {
    expect(sourcesOf(cms)).toEqual({
      ...place,
      SSK_FILE_STORE_S3_ACCESS_KEY_ID: "SSK_FILE_STORE_S3_ACCESS_KEY_ID",
      SSK_FILE_STORE_S3_SECRET_ACCESS_KEY:
        "SSK_FILE_STORE_S3_SECRET_ACCESS_KEY",
    });
    expect(Object.keys(others)).toEqual(["jobs-dedicated"]);
    for (const service of [jobs, others["jobs-dedicated"]]) {
      expect(sourcesOf(service)).toEqual({
        ...place,
        SSK_FILE_STORE_S3_ACCESS_KEY_ID: "SSK_FILE_STORE_S3_READ_ACCESS_KEY_ID",
        SSK_FILE_STORE_S3_SECRET_ACCESS_KEY:
          "SSK_FILE_STORE_S3_READ_SECRET_ACCESS_KEY",
      });
    }
  });

  test("every value is required, and the example files name each one", () => {
    const raw = read("ops/ssk/object-store.override.yaml");
    const names = new Set(
      [...raw.matchAll(/\$\{([A-Z0-9_]+)/g)].map((m) => m[1]),
    );

    expect(names.size).toBe(6);
    for (const name of names) {
      expect(raw).toContain(`\${${name}:?`);
      for (const env of [staging, production]) {
        expect(env[name]).toMatch(PLACEHOLDER);
      }
    }
  });
});

describe("ops/ssk/*.env.example", () => {
  test("each file sets the right host, and the two stacks differ", () => {
    expect(staging.SSK_HOST).toBe("ssk-staging.dinkes.top");
    expect(production.SSK_HOST).toBe("ssk.dinkes.top");
    expect(staging.COMPOSE_PROJECT_NAME).toBe("ssk-staging");
    expect(production.COMPOSE_PROJECT_NAME).toBe("ssk-prod");
    expect(staging.SSK_ROUTER).not.toBe(production.SSK_ROUTER);
    expect(staging.AWCMS_ONE_CMS_IMAGE).not.toBe(
      production.AWCMS_ONE_CMS_IMAGE,
    );
    expect(staging.POSTGRES_DB).not.toBe(production.POSTGRES_DB);
  });

  test("the application URLs point at the stack's own host", () => {
    for (const env of [staging, production]) {
      expect(env.SITE_URL).toBe(`https://${env.SSK_HOST}`);
      expect(env.PUBLIC_AWCMS_ORIGIN).toBe(`https://${env.SSK_HOST}`);
    }
  });

  test("the runtime DSN uses awcms_app and the worker DSN uses awcms_worker", () => {
    for (const env of [staging, production]) {
      expect(env.DATABASE_URL).toStartWith("postgres://awcms_app:");
      expect(env.WORKER_DATABASE_URL).toStartWith("postgres://awcms_worker:");
      expect(env.SETUP_DATABASE_URL).toStartWith(
        `postgres://${env.POSTGRES_USER}:`,
      );
    }
  });

  test("every DSN names the stack's own database container, never the bare service name", () => {
    // cms also joins the shared Traefik network, where the bare name `postgres`
    // resolves to another service's database (found on the first staging install).
    for (const env of [staging, production]) {
      for (const key of [
        "DATABASE_URL",
        "WORKER_DATABASE_URL",
        "SETUP_DATABASE_URL",
      ]) {
        expect(new URL(env[key]).hostname).toBe(
          `${env.COMPOSE_PROJECT_NAME}-postgres`,
        );
      }
    }
  });

  test("every secret-looking value is a placeholder", () => {
    for (const env of [staging, production]) {
      for (const [name, value] of Object.entries(env)) {
        if (SECRET_NAME.test(name)) expect(value).toMatch(PLACEHOLDER);
        if (/^postgres:\/\//.test(value))
          expect(value).toContain(":<dibuat-di-server>@");
        // Nothing long and high-entropy anywhere, whatever the variable is called.
        expect(/^[A-Za-z0-9+/=_-]{24,}$/.test(value)).toBe(false);
      }
    }
  });

  test("every variable the template requires is covered", () => {
    const raw = read("compose.production.yaml");
    // `VAR` is the placeholder the template's own comments use.
    const required = new Set(
      [...raw.matchAll(/\$\{([A-Z_]+):\?/g)]
        .map((m) => m[1])
        .filter((name) => name !== "VAR"),
    );
    for (const env of [staging, production]) {
      for (const name of required) expect(Object.keys(env)).toContain(name);
    }
  });

  test("the files name no server, address or home path", () => {
    for (const file of [
      "traefik.override.yaml",
      "clamav.override.yaml",
      "clamd.conf",
      "freshclam.conf",
      "object-store.override.yaml",
      "staging.env.example",
      "production.env.example",
    ]) {
      expect(read(`ops/ssk/${file}`)).not.toMatch(
        /\/home\/|\b\d{1,3}(\.\d{1,3}){3}\b/,
      );
    }
  });
});
