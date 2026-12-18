/**
 * `ops/ssk-backup-age-check.sh` (S1/25): the age of the last good backup, alert past 26
 * hours (`docs/ssk/system-design.md` section 9).
 *
 * The shipped shell is executed for real against a temporary folder whose marker file has
 * a chosen modification time. Nothing here needs a database or a server.
 */
import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  utimesSync,
  existsSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  import.meta.dirname,
  "../ops/ssk-backup-age-check.sh"
);
const created: string[] = [];

function workspace() {
  const dir = mkdtempSync(path.join(tmpdir(), "ssk-backup-age-"));

  created.push(dir);

  return dir;
}

afterAll(() => {
  for (const dir of created) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A marker last written `hours` hours ago. */
function markerAged(dir: string, hours: number | null) {
  const marker = path.join(dir, ".last-object-count");

  if (hours === null) {
    return marker;
  }

  writeFileSync(marker, "1234\n");

  const when = new Date(Date.now() - hours * 3600 * 1000);

  utimesSync(marker, when, when);

  return marker;
}

function run(dir: string, env: Record<string, string> = {}) {
  const result = Bun.spawnSync(["bash", SCRIPT], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: dir,
      AWCMS_BACKUP_DEST: dir,
      ...env
    },
    stdout: "pipe",
    stderr: "pipe"
  });

  return {
    code: result.exitCode,
    out: `${result.stdout.toString()}${result.stderr.toString()}`
  };
}

describe("the age of the last good backup", () => {
  test("a fresh backup passes", () => {
    const dir = workspace();

    markerAged(dir, 1);

    const result = run(dir);

    expect(result.code).toBe(0);
    expect(result.out).toContain("within the limit of 26");
  });

  test("25 hours passes and 27 hours fails, with the age in the message", () => {
    const fresh = workspace();
    const stale = workspace();

    markerAged(fresh, 25);
    markerAged(stale, 27);

    expect(run(fresh).code).toBe(0);

    const result = run(stale);

    expect(result.code).toBe(1);
    expect(result.out).toContain("27 hours old, past the limit of 26");
  });

  test("the limit is a setting and 26 is its default", () => {
    const dir = workspace();

    markerAged(dir, 5);

    expect(run(dir, { SSK_BACKUP_MAX_AGE_HOURS: "4" }).code).toBe(1);
    expect(run(dir, { SSK_BACKUP_MAX_AGE_HOURS: "6" }).code).toBe(0);
  });

  test("no marker means no good backup is recorded, and the check fails", () => {
    const dir = workspace();
    const result = run(dir);

    expect(result.code).toBe(1);
    expect(result.out).toContain("no good backup is recorded");
  });

  test("a limit that is not a whole number of hours fails closed", () => {
    const dir = workspace();

    markerAged(dir, 1);

    for (const value of ["abc", "0", "-3", "2.5"]) {
      expect(run(dir, { SSK_BACKUP_MAX_AGE_HOURS: value }).code).toBe(1);
    }
  });
});

describe("alert discipline", () => {
  function hook(dir: string) {
    const lib = path.join(dir, "notify.sh");
    const sent = path.join(dir, "sent.log");

    writeFileSync(lib, `notify_telegram() { echo "$1" >> "${sent}"; }\n`);

    return {
      env: { AWCMS_NOTIFY_LIB: lib },
      sent: () =>
        existsSync(sent) ? readFileSync(sent, "utf8").trim().split("\n") : []
    };
  }

  test("the first failure alerts once, repeats stay quiet, recovery alerts once", () => {
    const dir = workspace();
    const notify = hook(dir);

    markerAged(dir, 30);
    expect(run(dir, notify.env).code).toBe(1);
    expect(run(dir, notify.env).code).toBe(1);
    expect(notify.sent()).toEqual(["SSK backup is stale"]);

    markerAged(dir, 1);
    expect(run(dir, notify.env).code).toBe(0);
    expect(run(dir, notify.env).code).toBe(0);
    expect(notify.sent()).toEqual([
      "SSK backup is stale",
      "SSK backup recovered"
    ]);
  });

  test("with no library the verdict is only logged: nothing is sent and nothing breaks", () => {
    const dir = workspace();

    markerAged(dir, 30);

    const result = run(dir);

    expect(result.code).toBe(1);
    expect(result.out).toContain("past the limit");
  });

  test("an unreadable library path is ignored", () => {
    const dir = workspace();

    markerAged(dir, 30);

    expect(
      run(dir, { AWCMS_NOTIFY_LIB: path.join(dir, "missing.sh") }).code
    ).toBe(1);
  });
});

describe("the script itself", () => {
  const source = readFileSync(SCRIPT, "utf8");

  test("it names no channel, recipient, token or address", () => {
    expect(source).not.toMatch(/https?:\/\//);
    expect(source).not.toMatch(
      /api\.telegram|chat_id|bot[0-9]|@[a-z0-9-]+\.[a-z]{2,}/i
    );
  });

  test("it reads the marker the backup script writes only after a verified dump", () => {
    const backup = readFileSync(
      path.resolve(import.meta.dirname, "../ops/backup-awcms.sh"),
      "utf8"
    );

    expect(backup).toContain('LAST_COUNT_FILE="${DEST}/.last-object-count"');
    expect(source).toContain('MARKER="${DEST}/.last-object-count"');
  });
});
