/**
 * A screen that depends on a permission needing a second factor says so (OD-11,
 * REQ-077).
 *
 * The platform refuses such a permission to an account without an enrolled
 * factor. On a screen that refusal looks like a missing permission: the entry
 * says "not allowed", or a control is simply absent. Each SSK admin page that
 * asks for one of those permissions therefore renders `SskSecondFactorNotice`:
 *
 *   - the entry permission needs the factor: the `screen` variant, shown when
 *     `loadAdminScreen` denied the entry with `MFA_ENROLMENT_REQUIRED`. It
 *     carries the screen's own `-denied` id, because it is still a refusal and
 *     the platform's deny-path checks look for that hook;
 *   - an affordance needs it: the `actions` variant, shown when
 *     `lacksRequiredSecondFactor` says the account holds one of THIS screen's
 *     flagged permissions and has no factor. The page passes those permissions,
 *     and they must be exactly the flagged ones its own guards ask for: an
 *     official who opens the unit screen holds none of them, and a notice there
 *     would promise controls that enrolling does not reveal.
 *
 * This is a source contract: it reads the pages, so a new screen with a control
 * behind such a permission fails here until it carries the notice. What the
 * notice looks like to a person is proved by
 * `tests/e2e/admin-ssk-decisions.e2e.ts` (TST-077-1 at the screen).
 *
 * The same refusal can also arrive after a screen was opened, when the factor was
 * reset or switched off meanwhile. The client screens word it by its code, and
 * the second part of this file holds them to that: "try again" is the one thing
 * that does not help there.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  agendaFailureText,
  type Say as SayAgenda
} from "../src/lib/ui/ssk-agenda-form";
import type { SskApiFailure } from "../src/lib/ui/ssk-api-client";
import { dutyOrderFailureText } from "../src/lib/ui/ssk-duty-order-failure";
import type { SayDutyOrder } from "../src/lib/ui/ssk-duty-order-text";
import { failureText, type FailureWords } from "../src/lib/ui/ssk-ui-kit";
import { MFA_ENROLMENT_REQUIRED_CODE } from "../src/modules/identity-access/domain/mfa-enrolment-refusal";
import { SSK_MFA_ENROLMENT_PERMISSION_KEYS } from "../src/modules/ssk/domain/ssk-permissions";

const PAGES_DIR = "src/pages/admin";
const GUARD =
  /moduleKey:\s*"ssk",\s*activityCode:\s*"([a-z_]+)",\s*action:\s*"([a-z_]+)"/g;
const ENTRY_GUARD =
  /authorize:\s*\{\s*moduleKey:\s*"ssk",\s*activityCode:\s*"([a-z_]+)",\s*action:\s*"([a-z_]+)"/;

type Page = {
  path: string;
  source: string;
  entry: string | null;
  /** Every guard the page writes out, its entry included. */
  guards: string[];
  flagged: string[];
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);

    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".astro")) out.push(path);
  }

  return out;
}

function sskPages(): Page[] {
  return walk(PAGES_DIR)
    .filter((path) => path.slice(PAGES_DIR.length + 1).startsWith("ssk-"))
    .map((path) => {
      const source = readFileSync(path, "utf8");
      const entry = ENTRY_GUARD.exec(source);
      const keys = [...source.matchAll(GUARD)].map(
        (match) => `ssk.${match[1]}.${match[2]}`
      );

      return {
        path,
        source,
        entry: entry ? `ssk.${entry[1]}.${entry[2]}` : null,
        guards: keys,
        flagged: keys.filter((key) =>
          SSK_MFA_ENROLMENT_PERMISSION_KEYS.has(key)
        )
      };
    });
}

/** The `screen` variant, carrying the id of the screen's denied state. */
const SCREEN_NOTICE =
  /<SskSecondFactorNotice\s+variant="screen"\s+id="[a-z0-9-]+-denied"/;

/** The call a page makes to learn whether to show the `actions` variant. */
const SCREEN_READ =
  /lacksRequiredSecondFactor\(\s*tx,\s*ssr,\s*\[([^\]]*)\]\s*\)/;

/** The permissions a page asks `lacksRequiredSecondFactor` about, or null when it does not ask. */
function askedAbout(source: string): string[] | null {
  const call = SCREEN_READ.exec(source);

  if (!call) return null;

  return [...call[1]!.matchAll(/"([a-z_.]+)"/g)].map((key) => key[1]!).sort();
}

const ownFlagged = (page: Page) => [...new Set(page.flagged)].sort();

const needsFactorAtEntry = (page: Page) =>
  page.entry !== null && SSK_MFA_ENROLMENT_PERMISSION_KEYS.has(page.entry);

describe("ssk second factor notice on the admin screens (OD-11, REQ-077)", () => {
  const pages = sskPages();

  test("the scan finds the screens and their permissions", () => {
    expect(pages.length).toBeGreaterThanOrEqual(12);
    expect(pages.filter((page) => page.entry === null)).toEqual([]);
    expect(pages.filter(needsFactorAtEntry).length).toBeGreaterThan(0);
    expect(
      pages.filter(
        (page) => page.flagged.length > 0 && !needsFactorAtEntry(page)
      ).length
    ).toBeGreaterThan(0);
  });

  test("every guard of a screen is written out, so the scan cannot miss one", () => {
    // A guard passed as a constant, or with its keys in another order, would not be
    // read above, and its screen would pass without the notice.
    const unread = pages
      .filter(
        (page) =>
          page.guards.length !==
          1 + [...page.source.matchAll(/\bcan\(/g)].length
      )
      .map((page) => page.path);

    expect(unread).toEqual([]);
  });

  test("a screen whose entry needs the factor says so instead of 'not allowed', on its denied hook", () => {
    const missing = pages
      .filter(needsFactorAtEntry)
      .filter(
        (page) =>
          !page.source.includes("MFA_ENROLMENT_REQUIRED_CODE") ||
          !SCREEN_NOTICE.test(page.source)
      )
      .map((page) => page.path);

    expect(missing).toEqual([]);
  });

  test("a screen that hides a control for want of the factor says so, and asks about its own controls only", () => {
    const wrong = pages
      .filter((page) => page.flagged.length > 0 && !needsFactorAtEntry(page))
      .filter((page) => {
        const asked = askedAbout(page.source);

        return (
          asked === null ||
          asked.join() !== ownFlagged(page).join() ||
          !page.source.includes('<SskSecondFactorNotice variant="actions"')
        );
      })
      .map(
        (page) =>
          `${page.path}: guards ask for ${ownFlagged(page).join(", ")}; the screen read asks about ${askedAbout(page.source)?.join(", ") ?? "nothing"}`
      );

    expect(wrong).toEqual([]);
  });

  test("no other screen shows the notice", () => {
    const extra = pages
      .filter((page) => page.flagged.length === 0)
      .filter((page) => page.source.includes("SskSecondFactorNotice"))
      .map((page) => page.path);

    expect(extra).toEqual([]);
  });
});

describe("a second factor refusal that reaches an open SSK screen (REQ-077)", () => {
  const UI_DIR = "src/lib/ui";
  const refusal: SskApiFailure = {
    ok: false,
    code: MFA_ENROLMENT_REQUIRED_CODE,
    details: { reason: "not_enrolled" }
  };
  /** Answers the key it was asked for, so a test sees which sentence was chosen. */
  const keyOf = (key: string) => key;

  test("the shared functions choose the sentence that points to My account", () => {
    const words: FailureWords = {
      accessDenied: "accessDenied",
      secondFactor: "secondFactor",
      stepUp: "stepUp",
      stepUpCancelled: "stepUpCancelled",
      stepUpNotActive: "stepUpNotActive",
      stepUpLocked: "stepUpLocked",
      stepUpFailed: "stepUpFailed",
      rate: "rate",
      notFound: "notFound",
      stateConflict: "stateConflict",
      idempotency: "idempotency",
      selfDecision: "selfDecision",
      generic: "generic"
    };

    expect(failureText(refusal, words)).toBe("secondFactor");
    expect(agendaFailureText(refusal, keyOf as SayAgenda)).toBe(
      "errSecondFactor"
    );
    expect(dutyOrderFailureText(refusal, keyOf as SayDutyOrder)).toBe(
      "errSecondFactor"
    );
  });

  test("every client module that words a refused action words this one too", () => {
    const wording = readdirSync(UI_DIR)
      .filter((name) => /^ssk-.*\.ts$/.test(name))
      .map((name) => ({
        name,
        source: readFileSync(join(UI_DIR, name), "utf8")
      }))
      .filter((file) => file.source.includes('case "ACCESS_DENIED":'));

    expect(wording.length).toBeGreaterThanOrEqual(4);
    expect(
      wording
        .filter(
          (file) =>
            !file.source.includes(`case "${MFA_ENROLMENT_REQUIRED_CODE}":`)
        )
        .map((file) => file.name)
    ).toEqual([]);
  });
});
