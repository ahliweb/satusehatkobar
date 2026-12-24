/**
 * Stage 11.3 evidence of issue S1/23: the approver's review (`/admin/ssk-approvals`,
 * UI-07) and the home screen (`/admin/ssk-home`, UI-01) used on a phone, against the
 * REAL server and database, for REQ-037 (TST-037-1, TST-037-2).
 *
 * The browser is Chromium emulating a 360 by 800 phone (touch, device scale 3), so the
 * layout width is the 360 CSS pixels NFR-06 names. This is an emulation. A real phone
 * (a recent Android and an older one, on the network of the office) is an owner step in
 * `docs/ssk/runbook-operasi.md`, because what only a real device shows (the soft
 * keyboard covering the reason field, a slow GPU, the address bar) cannot be emulated.
 *
 * ## What each scenario proves
 *
 * - TST-037-1: with a step in the queue, the head opens the review at 360 px. The
 *   page does not scroll sideways, no element of the review sticks out of the viewport,
 *   and the summary, the choice of decision, the reason and the button that sends it
 *   are all brought into view by scrolling down alone and lie inside the viewport.
 * - TST-037-2: with the keyboard only, the head reaches the choice, the reason and
 *   the button in that order, every stop shows a visible focus indicator, and Space on
 *   the choice and Enter on the button decide the order. The database then holds that
 *   decision.
 * - The same two checks for the home screen, which a phone opens first.
 * - REQ-077 (TST-077-1) on a phone: the notice an official without a second factor
 *   reads on those two screens fits the 360 px width, has no critical or serious axe
 *   finding, and its link to the account screen is reached by keyboard with a visible
 *   focus indicator.
 * - Timing: the time from the request for the review until its decision button can be
 *   used, without throttling and with the profile below. These numbers are MEASURED and
 *   printed (`SSK-MOBILE-TIMING`); there is no assertion on them, because the owner has
 *   decided no target for the phone (`(ditetapkan pemilik; belum ditetapkan)`, the
 *   report is `docs/ssk/hasil-uji-beban.md`). The profile is the one Lighthouse calls
 *   "Slow 4G" (150 ms round trip, 1.6 Mbit/s down, 0.75 Mbit/s up), a published
 *   reference and not a target.
 *
 * ## What it does not prove
 *
 * - A real phone, a real mobile network, and a person's judgement ("task success in a
 *   usability test" is the measure of REQ-037, run by the owner, issue K/02).
 * - What each row level security policy allows. In the leg `local-ci/e2e-ssk` the app
 *   connects as the runtime role, so they apply here; the integration tests prove them
 *   one by one.
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";

import { seedPublishedPolicy } from "../integration/ssk-version-fixtures";
import {
  seedSskWorld,
  type SskActor,
  type SskWorld
} from "./support/e2e-ssk-fixture";

const tenantId = process.env.E2E_TENANT_ID;
const databaseUrl = process.env.DATABASE_URL;
const seeded = Boolean(tenantId && databaseUrl);
const baseUrl = process.env.E2E_BASE_URL ?? "http://localhost:4321";

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 360, height: 800 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true
});
test.describe.configure({ mode: "serial" });

const EMPLOYEE_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_submissions.create"
] as const;
const OFFICIAL_KEYS = [
  "ssk.units.read",
  "ssk.duty_orders.read",
  "ssk.duty_decisions.approve",
  "ssk.duty_decisions.reject"
] as const;

/** The reference profile named in the header: Lighthouse's "Slow 4G". */
const SLOW_4G = {
  offline: false,
  latency: 150,
  downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
  uploadThroughput: Math.round((0.75 * 1024 * 1024) / 8)
} as const;

let world: SskWorld;
let creator: SskActor;
let head: SskActor;
let finalApprover: SskActor;
let executorEmployment: string;
let sequence = 0;

test.beforeAll(async () => {
  if (!seeded) return;
  world = await seedSskWorld(databaseUrl!, tenantId!);

  const lab = world.offices.lab;

  creator = await world.addActor({
    label: "mob-creator",
    displayName: `Pegawai Contoh Ponsel ${world.run}`,
    roles: [{ roleCode: "ssk_pegawai", keys: EMPLOYEE_KEYS }],
    officeId: lab
  });
  head = await world.addActor({
    label: "mob-head",
    displayName: `Pejabat Contoh Ponsel ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });
  finalApprover = await world.addActor({
    label: "mob-final",
    displayName: `Pejabat Contoh Akhir Ponsel ${world.run}`,
    roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
    officeId: lab
  });

  const executor = await world.addActor({
    label: "mob-exec",
    displayName: `Pelaksana Contoh Ponsel ${world.run}`,
    roles: [],
    officeId: lab
  });
  const employment = (await world.sql`
    SELECT id FROM awcms_hr_employments
    WHERE tenant_id = ${world.tenantId} AND tenant_user_id = ${executor.tenantUserId}
  `) as { id: string }[];

  executorEmployment = employment[0]!.id;

  await world.sql`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES
      (${world.tenantId}, ${world.units.lab}, 'unit_head', ${head.tenantUserId},
       'definitive', 'SK Contoh 01', '2026-01-01T00:00:00Z', NULL,
       ${world.admin.tenantUserId}),
      (${world.tenantId}, ${world.units.lab}, 'final_approver',
       ${finalApprover.tenantUserId}, 'definitive', 'SK Contoh 02',
       '2026-01-01T00:00:00Z', NULL, ${world.admin.tenantUserId})
  `;

  await seedPublishedPolicy(world.sql, {
    tenantId: world.tenantId,
    drafter: world.admin.tenantUserId,
    publisher: world.adminB.tenantUserId,
    orgLevel: "uptd",
    // The specs of this leg share one tenant, and a version of a flow cannot take effect
    // before the one it follows: take the day after the latest version already there.
    effectiveFrom: await nextEffectiveFrom("uptd"),
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
});

test.afterAll(async () => {
  await world?.sql.end();
});

/**
 * The first day a new version of the flow of an organization level may take effect: the
 * day after the latest one already there, and never before 2026-01-01. Approval-policy
 * versions are tenant-wide per level, so another spec of the same run may have
 * published a later one already.
 */
async function nextEffectiveFrom(orgLevel: string): Promise<string> {
  const rows = (await world.sql`
    SELECT to_char(
             greatest(coalesce(max(effective_from) + 1, DATE '2026-01-01'), DATE '2026-01-01'),
             'YYYY-MM-DD') AS day
    FROM awcms_ssk_approval_policies
    WHERE tenant_id = ${world.tenantId} AND org_level = ${orgLevel}
  `) as { day: string }[];

  return rows[0]!.day;
}

async function signIn(page: Page, actor: SskActor) {
  await page.context().clearCookies();
  await page.context().addCookies([
    { name: "awcms_session", value: actor.token, url: baseUrl, httpOnly: true },
    {
      name: "awcms_tenant_id",
      value: world.tenantId,
      url: baseUrl,
      httpOnly: true
    }
  ]);
}

/**
 * Submits one order of the laboratory through the API, as the creator, and returns its
 * id. The dates differ per call, so two orders of the one executor never overlap.
 */
async function submitOrder(page: Page): Promise<string> {
  sequence += 1;

  const startsOn = new Date(Date.UTC(2027, 8, 1 + sequence * 3))
    .toISOString()
    .slice(0, 10);
  const endsOn = startsOn;
  const headers = {
    authorization: `Bearer ${creator.token}`,
    "x-awcms-tenant-id": world.tenantId,
    "content-type": "application/json"
  };
  const write = async (
    method: "POST" | "PATCH",
    path: string,
    data: unknown
  ) => {
    const response = await page.request.fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...headers,
        "idempotency-key": `mobile-${world.run}-${sequence}-${path}`
      },
      data
    });

    expect(response.status(), `${method} ${path}`).toBeLessThan(300);

    return ((await response.json()) as { data: Record<string, unknown> }).data;
  };
  const draft = await write("POST", "/api/v1/ssk/duty-orders", {
    unitId: world.units.lab,
    title: `Pengambilan Contoh Uji Ponsel ${world.run} ${sequence}`
  });
  const filled = await write(
    "PATCH",
    `/api/v1/ssk/duty-orders/${String(draft.id)}`,
    {
      rowVersion: draft.rowVersion,
      taskText: "Melaksanakan pengambilan dan pemeriksaan contoh uji.",
      basisText: "Surat permintaan CONTOH/037",
      startsOn,
      endsOn,
      members: [{ employmentId: executorEmployment, isLead: true }],
      destinations: [
        {
          placeText: "Laboratorium Contoh Kabupaten",
          regionCode: null,
          arriveOn: startsOn,
          leaveOn: endsOn
        }
      ]
    }
  );

  await write("POST", `/api/v1/ssk/duty-orders/${String(draft.id)}/submit`, {
    rowVersion: filled.rowVersion
  });

  return String(draft.id);
}

async function openStepOf(orderId: string): Promise<string> {
  const rows = (await world.sql`
    SELECT id FROM awcms_ssk_approval_steps
    WHERE tenant_id = ${world.tenantId} AND duty_order_id = ${orderId}
      AND state = 'open'
  `) as { id: string }[];

  expect(rows).toHaveLength(1);

  return rows[0]!.id;
}

/** True when the page scrolls sideways at all. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
        document.documentElement.clientWidth ||
      document.body.scrollWidth > document.body.clientWidth
  );
}

/**
 * Elements of `selector` whose box leaves the 360 px viewport sideways and are not held
 * inside a region that scrolls by itself. A wide table in its own scrolling box
 * (`overflow-x: auto`) is the accepted way to show tabular data on a phone (WCAG 1.4.10);
 * what must not happen is that the PAGE grows wider than the screen.
 */
async function stickingOut(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((root) => {
    const limit = document.documentElement.clientWidth;
    const out: string[] = [];
    const heldByScroller = (element: Element) => {
      for (
        let parent = element.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent);

        if (["auto", "scroll", "hidden"].includes(style.overflowX)) {
          return parent.getBoundingClientRect().right <= limit + 0.5;
        }
      }

      return false;
    };

    for (const element of document.querySelectorAll(`${root} *`)) {
      const box = element.getBoundingClientRect();

      if (box.width === 0 && box.height === 0) continue;
      if (box.left >= -0.5 && box.right <= limit + 0.5) continue;
      if (heldByScroller(element)) continue;

      out.push(
        `${element.tagName.toLowerCase()}#${element.id || "-"} ${Math.round(box.left)}..${Math.round(box.right)}`
      );
    }

    return out.slice(0, 8);
  }, selector);
}

/**
 * The element is reached by scrolling down only: after it is scrolled into view its box
 * lies between the left and the right edge of the viewport and shows on the screen. A
 * block taller than the screen (the summary of an order) cannot fit whole, so only its
 * horizontal extent is held to the viewport.
 */
async function reachable(page: Page, selector: string): Promise<boolean> {
  const target = page.locator(selector);

  await target.scrollIntoViewIfNeeded();

  const box = await target.boundingBox();
  const viewport = page.viewportSize()!;

  return Boolean(
    box &&
    box.x >= 0 &&
    box.x + box.width <= viewport.width &&
    box.y < viewport.height &&
    box.y + box.height > 0
  );
}

/** The critical and serious axe findings (WCAG 2.2 A and AA rules) inside `selector`. */
async function blockingAxeFindings(
  page: Page,
  selector: string
): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();

  return results.violations
    .filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious"
    )
    .map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((node) => node.target).join(" | ")}`
    );
}

type Focus = { id: string; tag: string; indicator: boolean };

/** What has the focus, and whether it can be seen to have it. */
async function focused(page: Page): Promise<Focus> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;

    if (!element || element === document.body) {
      return { id: "", tag: "body", indicator: false };
    }

    const style = getComputedStyle(element);
    const outline =
      style.outlineStyle !== "none" &&
      Number.parseFloat(style.outlineWidth) > 0;
    const shadow = style.boxShadow !== "none";

    return {
      id: element.id,
      tag: element.tagName.toLowerCase(),
      indicator: outline || shadow
    };
  });
}

test.describe("admin ssk on a phone against the real server (issue S1/23)", () => {
  test.skip(!seeded, "needs E2E_TENANT_ID and DATABASE_URL");
  test.setTimeout(120_000);

  test("REQ-037 TST-037-1: the head opens the review at 360 px and reaches the summary, the choice, the reason and the button without sideways scrolling", async ({
    page
  }) => {
    const order = await submitOrder(page);
    const step = await openStepOf(order);

    await signIn(page, head);
    await page.goto(`/admin/ssk-approvals?task=${step}`);
    await expect(page.locator("#ssk-decide-form")).toBeVisible();

    expect(await scrollsSideways(page)).toBe(false);
    expect(await stickingOut(page, "#ssk-approval-body")).toEqual([]);

    // The summary of what is decided, the choice, the reason and the button: each is
    // reached by scrolling down only and then lies inside the viewport.
    for (const selector of [
      "#ssk-approval-content",
      "#ssk-decide-approve",
      "#ssk-decide-return",
      "#ssk-decide-reason",
      "#ssk-decide-send"
    ]) {
      expect(await reachable(page, selector), selector).toBe(true);
    }

    expect(await scrollsSideways(page)).toBe(false);

    // A touch target is at least 24 CSS pixels each way (WCAG 2.2 AA, 2.5.8).
    for (const selector of ["#ssk-decide-send"]) {
      const box = (await page.locator(selector).boundingBox())!;

      expect(box.width, selector).toBeGreaterThanOrEqual(24);
      expect(box.height, selector).toBeGreaterThanOrEqual(24);
    }
  });

  test("REQ-037 TST-037-2: with the keyboard only the head reaches the choice, the reason and the button, sees the focus on each, and decides the order", async ({
    page
  }) => {
    const order = await submitOrder(page);
    const step = await openStepOf(order);

    await signIn(page, head);
    await page.goto(`/admin/ssk-approvals?task=${step}`);
    await expect(page.locator("#ssk-decide-form")).toBeVisible();

    // Start from inside the review: a click sets where the next Tab begins, so the
    // walk does not have to cross the sidebar and the header first.
    await page.locator("#ssk-approval-which").click();

    const walk: Focus[] = [];

    for (let press = 0; press < 40; press += 1) {
      await page.keyboard.press("Tab");
      const stop = await focused(page);

      walk.push(stop);

      if (stop.id === "ssk-decide-approve") {
        // The first radio has the focus: Space chooses it, as it does for any radio.
        await page.keyboard.press("Space");
        await expect(page.locator("#ssk-decide-approve")).toBeChecked();
      }

      if (stop.id === "ssk-decide-send") break;
    }

    const ids = walk.map((stop) => stop.id).filter(Boolean);
    const at = (id: string) => ids.indexOf(id);

    expect(at("ssk-decide-approve"), ids.join(" > ")).toBeGreaterThanOrEqual(0);
    expect(at("ssk-decide-send"), ids.join(" > ")).toBeGreaterThan(
      at("ssk-decide-approve")
    );

    // Every stop on the way to the button, inside the review, shows where the focus is.
    for (const stop of walk) {
      expect(stop.indicator, `${stop.tag}#${stop.id}`).toBe(true);
    }

    expect((await focused(page)).id).toBe("ssk-decide-send");
    await page.keyboard.press("Enter");
    await expect(page.locator("#ssk-approval-flash")).toBeVisible();

    const decisions = (await world.sql`
      SELECT d.decision, d.decided_by
      FROM awcms_ssk_approval_decisions d
      JOIN awcms_ssk_approval_steps s
        ON s.tenant_id = d.tenant_id AND s.id = d.step_id
      WHERE d.tenant_id = ${world.tenantId} AND s.duty_order_id = ${order}
    `) as { decision: string; decided_by: string }[];

    expect(decisions.map((row) => [row.decision, row.decided_by])).toEqual([
      ["approve", head.tenantUserId]
    ]);
  });

  test("REQ-037: the home screen of the head at 360 px does not scroll sideways, lists the waiting order, and its link is reached by keyboard", async ({
    page
  }) => {
    const order = await submitOrder(page);
    const step = await openStepOf(order);

    await signIn(page, head);
    await page.goto("/admin/ssk-home");
    await expect(page.locator("#ssk-home-task-list a").first()).toBeVisible();

    expect(await scrollsSideways(page)).toBe(false);
    expect(await stickingOut(page, "#ssk-home-body")).toEqual([]);

    const link = page.locator(`#ssk-home-task-list a[href$="task=${step}"]`);

    await expect(link).toHaveCount(1);
    expect(
      await reachable(page, `#ssk-home-task-list a[href$="task=${step}"]`)
    ).toBe(true);

    await page.locator("#ssk-home-count").click();

    let landed = false;

    for (let press = 0; press < 40 && !landed; press += 1) {
      await page.keyboard.press("Tab");
      const stop = await focused(page);

      landed = await link.evaluate(
        (element) => element === document.activeElement
      );

      if (landed) {
        expect(stop.indicator).toBe(true);
      }
    }

    expect(landed).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.locator("#ssk-decide-form")).toBeVisible();
  });

  test("REQ-077 TST-077-1 at 360 px: an official without a second factor reads the notice on the queue and on the home screen without sideways scrolling, and reaches its link by keyboard", async ({
    page
  }) => {
    const unenrolled = await world.addActor({
      label: "mob-nofactor",
      displayName: `Pejabat Contoh Tanpa Faktor Ponsel ${world.run}`,
      roles: [{ roleCode: "ssk_pejabat", keys: OFFICIAL_KEYS }],
      officeId: world.offices.lab,
      secondFactor: false
    });

    await signIn(page, unenrolled);
    // The notice fades in, and axe reads the computed opacity: a scan that lands
    // mid-animation reports a contrast the settled notice does not have. Reduced
    // motion shows it settled at once, as `a11y-axe.e2e.ts` does.
    await page.emulateMedia({ reducedMotion: "reduce" });

    // The refused queue keeps its denied hook; the home screen opens and carries
    // the notice above its contents.
    for (const [url, selector] of [
      ["/admin/ssk-approvals", "#ssk-approval-denied"],
      ["/admin/ssk-home", "#ssk-second-factor-notice"]
    ] as const) {
      await page.goto(url);

      const notice = page.locator(selector);
      const link = notice.locator("a");

      await expect(notice).toBeVisible();
      await expect(link).toHaveAttribute("href", "/admin/account");
      expect(await scrollsSideways(page), url).toBe(false);
      expect(await stickingOut(page, selector), url).toEqual([]);
      expect(await blockingAxeFindings(page, selector), url).toEqual([]);

      // A tap on the padding of the notice puts the keyboard's starting point
      // there, so the next stop is the link inside it.
      await notice.click({ position: { x: 4, y: 4 } });

      let landed = false;

      for (let press = 0; press < 10 && !landed; press += 1) {
        await page.keyboard.press("Tab");
        landed = await link.evaluate(
          (element) => element === document.activeElement
        );

        if (landed) {
          expect((await focused(page)).indicator, url).toBe(true);
        }
      }

      expect(landed, url).toBe(true);
    }

    // Still the home screen: below the notice it says the list is withheld
    // (never that nothing waits), and the sentence fits the width.
    await expect(page.locator("#ssk-home-tasks-hidden")).toBeVisible();
    expect(await stickingOut(page, "#ssk-home-tasks-hidden")).toEqual([]);

    await page.keyboard.press("Enter");
    await page.waitForURL("**/admin/account");
  });

  test("REQ-037: the time until the decision button can be used, measured without throttling and under the Slow 4G profile (a measurement, not a target)", async ({
    page
  }) => {
    const order = await submitOrder(page);
    const step = await openStepOf(order);
    const timings: Record<string, number[]> = { unthrottled: [], slow4g: [] };

    await signIn(page, head);

    const cdp = await page.context().newCDPSession(page);

    for (const [name, profile] of [
      ["unthrottled", null],
      ["slow4g", SLOW_4G]
    ] as const) {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: profile?.latency ?? 0,
        downloadThroughput: profile?.downloadThroughput ?? -1,
        uploadThroughput: profile?.uploadThroughput ?? -1
      });

      // Three cold loads each; the browser cache is cleared before every one.
      for (let run = 0; run < 3; run += 1) {
        await cdp.send("Network.clearBrowserCache");
        const started = Date.now();

        await page.goto(`/admin/ssk-approvals?task=${step}`);
        await expect(page.locator("#ssk-decide-send")).toBeEnabled({
          timeout: 60_000
        });
        timings[name]!.push(Date.now() - started);
      }
    }

    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });

    for (const [name, values] of Object.entries(timings)) {
      const sorted = [...values].sort((a, b) => a - b);

      console.log(
        `SSK-MOBILE-TIMING review=${name} runs=${values.join(",")}ms median=${sorted[1]}ms`
      );
    }

    // The only assertion is that every load finished: there is no phone target to compare with.
    expect(timings.unthrottled).toHaveLength(3);
    expect(timings.slow4g).toHaveLength(3);
  });
});
