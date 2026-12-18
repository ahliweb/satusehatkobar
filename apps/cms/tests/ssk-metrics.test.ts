/**
 * The operating signals of Satu Sehat Kobar (S1/25, `docs/ssk/system-design.md`
 * section 9): the limits, the judgement, the merge of tenants, and the open-step count.
 * Pure; the queries are proved against a real database in
 * `tests/integration/ssk-metrics.integration.test.ts`.
 */
import { describe, expect, test } from "bun:test";

import { judgeOpenSteps } from "../src/modules/ssk/application/ssk-metrics";
import { SSK_AUDIT_ACTIONS } from "../src/modules/ssk/domain/ssk-audit";
import {
  SSK_ACCESS_DENIED_ACTIONS,
  SSK_METRIC_KEYS,
  SSK_METRIC_LIMITS,
  SSK_MEMBER_CONFLICT_AUDIT,
  SSK_SIGNAL_IDS,
  emptyMetricSnapshot,
  evaluateMetrics,
  mergeMetricSnapshots,
  type SskMetricSnapshot
} from "../src/modules/ssk/domain/ssk-metrics";

const snapshot = (
  patch: Partial<SskMetricSnapshot> = {}
): SskMetricSnapshot => ({
  ...emptyMetricSnapshot(),
  ...patch
});

describe("the limits are the ones of the system design", () => {
  test("15 minutes, 10 minutes, 20 reads in 10 minutes, a week", () => {
    expect(SSK_METRIC_LIMITS).toEqual({
      pendingScanSeconds: 900,
      outboxSeconds: 600,
      accessDeniedPerUser: 20,
      accessDeniedWindowSeconds: 600,
      memberConflictWindowSeconds: 604800
    });
  });

  test("the audit actions it counts exist in the audit vocabulary", () => {
    const actions: readonly string[] = Object.values(SSK_AUDIT_ACTIONS);

    for (const action of SSK_ACCESS_DENIED_ACTIONS) {
      expect(actions).toContain(action);
    }

    expect(SSK_MEMBER_CONFLICT_AUDIT.action).toBe(
      SSK_AUDIT_ACTIONS.dutyOrderSubmitRefused
    );
  });

  test("a snapshot holds exactly the keys that are reported", () => {
    const reported: string[] = [...SSK_METRIC_KEYS];

    expect(reported.sort()).toEqual(Object.keys(emptyMetricSnapshot()).sort());
  });
});

describe("evaluateMetrics", () => {
  test("a quiet system raises nothing and reports every signal", () => {
    const result = evaluateMetrics(emptyMetricSnapshot());

    expect(result.alerts).toEqual([]);
    expect(result.signals.map((signal) => signal.id)).toEqual([
      ...SSK_SIGNAL_IDS
    ]);
  });

  test("a signed scan alerts only past 15 minutes", () => {
    expect(
      evaluateMetrics(snapshot({ oldestPendingScanAgeSeconds: 900 })).alerts
    ).toEqual([]);
    expect(
      evaluateMetrics(snapshot({ oldestPendingScanAgeSeconds: 901 })).alerts
    ).toEqual(["scan_pending"]);
  });

  test("an old delivery alerts only past 10 minutes", () => {
    expect(
      evaluateMetrics(snapshot({ oldestOutboxAgeSeconds: 600 })).alerts
    ).toEqual([]);
    expect(
      evaluateMetrics(snapshot({ oldestOutboxAgeSeconds: 601 })).alerts
    ).toEqual(["outbox_old"]);
  });

  test("refused reads alert when one user reached 20", () => {
    expect(
      evaluateMetrics(
        snapshot({ accessDeniedMaxPerUser: 19, accessDeniedUsersAtLimit: 0 })
      ).alerts
    ).toEqual([]);
    expect(
      evaluateMetrics(
        snapshot({ accessDeniedMaxPerUser: 20, accessDeniedUsersAtLimit: 1 })
      ).alerts
    ).toEqual(["access_denied_burst"]);
  });

  test("any difference in the number ledger alerts, and a late step too", () => {
    expect(evaluateMetrics(snapshot({ ledgerDifference: 1 })).alerts).toEqual([
      "ledger_mismatch"
    ]);
    expect(evaluateMetrics(snapshot({ lateOpenSteps: 1 })).alerts).toEqual([
      "step_late"
    ]);
  });

  test("member conflicts are counted and never alert", () => {
    expect(
      evaluateMetrics(snapshot({ memberConflictsLastWeek: 5000 })).alerts
    ).toEqual([]);
  });

  test("several alerts come back in the order of the signals", () => {
    expect(
      evaluateMetrics(
        snapshot({ ledgerDifference: 2, oldestOutboxAgeSeconds: 9999 })
      ).alerts
    ).toEqual(["outbox_old", "ledger_mismatch"]);
  });
});

describe("mergeMetricSnapshots", () => {
  test("ages and the per-user maximum take the maximum, counts add up", () => {
    const merged = mergeMetricSnapshots([
      snapshot({
        openSteps: 2,
        lateOpenSteps: 1,
        oldestOpenStepAgeSeconds: 100,
        accessDeniedMaxPerUser: 4,
        accessDeniedUsersAtLimit: 0,
        pendingOutbox: 3
      }),
      snapshot({
        openSteps: 5,
        lateOpenSteps: 0,
        oldestOpenStepAgeSeconds: 700,
        accessDeniedMaxPerUser: 21,
        accessDeniedUsersAtLimit: 1,
        pendingOutbox: 1
      })
    ]);

    expect(merged).toMatchObject({
      openSteps: 7,
      lateOpenSteps: 1,
      oldestOpenStepAgeSeconds: 700,
      accessDeniedMaxPerUser: 21,
      accessDeniedUsersAtLimit: 1,
      pendingOutbox: 4
    });
  });

  test("no tenant is an empty snapshot", () => {
    expect(mergeMetricSnapshots([])).toEqual(emptyMetricSnapshot());
  });
});

describe("judgeOpenSteps (OD-07: two working days unless the flow says otherwise)", () => {
  // 2027-02-03 is a Wednesday, 09:00 in Jakarta is 02:00 UTC.
  const openedAt = new Date("2027-02-03T02:00:00Z");

  test("a step open one day is not late and an empty queue is zero", () => {
    expect(judgeOpenSteps([], openedAt)).toEqual({
      openSteps: 0,
      lateOpenSteps: 0,
      oldestAgeSeconds: 0
    });
    expect(
      judgeOpenSteps(
        [{ opened_at: openedAt, max_wait_work_days: null }],
        new Date("2027-02-04T02:00:00Z")
      )
    ).toEqual({ openSteps: 1, lateOpenSteps: 0, oldestAgeSeconds: 86400 });
  });

  test("the default limit is two working days: late only after the second day", () => {
    const rows = [{ opened_at: openedAt, max_wait_work_days: null }];

    expect(
      judgeOpenSteps(rows, new Date("2027-02-05T02:00:00Z")).lateOpenSteps
    ).toBe(0);
    expect(
      judgeOpenSteps(rows, new Date("2027-02-05T02:00:01Z")).lateOpenSteps
    ).toBe(1);
  });

  test("a weekend does not count", () => {
    // Friday 2027-02-05 plus two working days ends on Tuesday 2027-02-09.
    const friday = new Date("2027-02-05T02:00:00Z");
    const rows = [{ opened_at: friday, max_wait_work_days: null }];

    expect(
      judgeOpenSteps(rows, new Date("2027-02-08T20:00:00Z")).lateOpenSteps
    ).toBe(0);
    expect(
      judgeOpenSteps(rows, new Date("2027-02-09T02:00:01Z")).lateOpenSteps
    ).toBe(1);
  });

  test("the limit of the flow step wins over the default, and the oldest age is the maximum", () => {
    const result = judgeOpenSteps(
      [
        { opened_at: openedAt, max_wait_work_days: 5 },
        { opened_at: new Date("2027-02-04T02:00:00Z"), max_wait_work_days: 1 }
      ],
      new Date("2027-02-08T02:00:00Z")
    );

    // The first has waited 3 working days of its 5, the second 2 of its 1.
    expect(result.lateOpenSteps).toBe(1);
    expect(result.oldestAgeSeconds).toBe(5 * 86400);
  });

  test("a string timestamp from the driver is read, and a clock behind never gives a negative age", () => {
    expect(
      judgeOpenSteps(
        [{ opened_at: "2027-02-03T02:00:00Z", max_wait_work_days: null }],
        new Date("2027-02-03T01:00:00Z")
      ).oldestAgeSeconds
    ).toBe(0);
  });
});
