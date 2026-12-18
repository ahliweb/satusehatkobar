/**
 * What the S1 operating signals are and when each one raises an alert (S1/25;
 * `docs/ssk/system-design.md` section 9).
 *
 * Pure: no database, no clock, no I/O. `application/ssk-metrics.ts` reads the numbers,
 * this file judges them, `scripts/ssk-metrics-check.ts` reports them.
 *
 * Privacy (REQ-035, system design section 9: "metrics carry no name, NIP or employee
 * ID"): a snapshot holds counts and ages and nothing else. The one signal that is per
 * person in the specification, refused reads per user, is reduced inside the query to
 * two numbers (the highest count of any one user, and how many users reached the limit)
 * so no identifier ever reaches this file, a log line or a metric label.
 *
 * Not here, on purpose:
 *   - the lateness limit of a step is read from its approval flow (`max_wait_work_days`,
 *     OD-07, default two working days) by the caller, because it varies per step;
 *   - the p95 read time (NFR-01) is a quantile of the platform's own
 *     `http_request_duration_ms` histogram, which a scraper computes; a single run of a
 *     job cannot (see `docs/ssk/runbook-operasi.md`);
 *   - the age of the last good backup lives on the host, outside the database and the
 *     jobs container (`ops/ssk-backup-age-check.sh`);
 *   - the SRIKANDI queue and `unknown` signatures belong to slice E2 and do not exist.
 */

/** The limits of section 9 of the system design. They are values of the specification, not settings. */
export const SSK_METRIC_LIMITS = {
  /** An unscanned signed file older than this means the scanner or the worker is dead. */
  pendingScanSeconds: 15 * 60,
  /** A pending domain event delivery older than this means the worker is dead. */
  outboxSeconds: 10 * 60,
  /** Refused reads by one user inside the window: 20 or more is a probe. */
  accessDeniedPerUser: 20,
  accessDeniedWindowSeconds: 10 * 60,
  /** `MEMBER_CONFLICT` refusals are counted over a week and never alert (REQ-010 value). */
  memberConflictWindowSeconds: 7 * 24 * 60 * 60
} as const;

/** Every number a run reads for one tenant. Counts are whole numbers, ages are seconds. */
export type SskMetricSnapshot = {
  openSteps: number;
  /** Open steps that waited past the limit of their flow step (OD-07). */
  lateOpenSteps: number;
  oldestOpenStepAgeSeconds: number;
  pendingScans: number;
  oldestPendingScanAgeSeconds: number;
  pendingOutbox: number;
  oldestOutboxAgeSeconds: number;
  memberConflictsLastWeek: number;
  /** The most refused reads of any one user in the window. */
  accessDeniedMaxPerUser: number;
  /** How many users reached the limit in the window. */
  accessDeniedUsersAtLimit: number;
  /** Numbers without a document, plus documents and numbers that disagree on revocation. */
  ledgerDifference: number;
};

export const SSK_METRIC_KEYS = [
  "openSteps",
  "lateOpenSteps",
  "oldestOpenStepAgeSeconds",
  "pendingScans",
  "oldestPendingScanAgeSeconds",
  "pendingOutbox",
  "oldestOutboxAgeSeconds",
  "memberConflictsLastWeek",
  "accessDeniedMaxPerUser",
  "accessDeniedUsersAtLimit",
  "ledgerDifference"
] as const satisfies readonly (keyof SskMetricSnapshot)[];

export function emptyMetricSnapshot(): SskMetricSnapshot {
  return {
    openSteps: 0,
    lateOpenSteps: 0,
    oldestOpenStepAgeSeconds: 0,
    pendingScans: 0,
    oldestPendingScanAgeSeconds: 0,
    pendingOutbox: 0,
    oldestOutboxAgeSeconds: 0,
    memberConflictsLastWeek: 0,
    accessDeniedMaxPerUser: 0,
    accessDeniedUsersAtLimit: 0,
    ledgerDifference: 0
  };
}

/** Ages and the per-user maximum merge as a maximum, counts as a sum. */
const MAX_KEYS: ReadonlySet<keyof SskMetricSnapshot> = new Set([
  "oldestOpenStepAgeSeconds",
  "oldestPendingScanAgeSeconds",
  "oldestOutboxAgeSeconds",
  "accessDeniedMaxPerUser"
]);

/** The snapshot of several tenants as one: what an operator of a shared deployment reads. */
export function mergeMetricSnapshots(
  snapshots: readonly SskMetricSnapshot[]
): SskMetricSnapshot {
  const total = emptyMetricSnapshot();

  for (const snapshot of snapshots) {
    for (const key of SSK_METRIC_KEYS) {
      total[key] = MAX_KEYS.has(key)
        ? Math.max(total[key], snapshot[key])
        : total[key] + snapshot[key];
    }
  }

  return total;
}

/** The alerting signals. `member_conflicts` is reported but has no alert. */
export const SSK_SIGNAL_IDS = [
  "step_late",
  "scan_pending",
  "outbox_old",
  "access_denied_burst",
  "ledger_mismatch"
] as const;

export type SskSignalId = (typeof SSK_SIGNAL_IDS)[number];

export type SskSignal = {
  id: SskSignalId;
  alert: boolean;
  /** The reading the alert is judged on, in the unit of the limit. */
  value: number;
  /** The limit, or null while the owner has set none. */
  limit: number | null;
  unit: "steps" | "seconds" | "reads" | "numbers";
};

export type SskMetricEvaluation = {
  signals: SskSignal[];
  alerts: SskSignalId[];
};

/**
 * Judges a snapshot against the limits.
 *
 * - A late step alerts when at least one open step passed its limit (the age of the
 *   oldest open step is reported next to it, but the limit differs per step, so the
 *   judgement is the caller's count of late steps).
 * - Ages alert when they are strictly over the limit, as the specification says "umur
 *   ... 15 menit" and "10 menit".
 * - Refused reads alert when one user reached 20 inside the window ("20 dalam 10 menit").
 * - The ledger alerts on any difference ("lebih dari 0").
 */
export function evaluateMetrics(
  snapshot: SskMetricSnapshot
): SskMetricEvaluation {
  const signals: SskSignal[] = [
    {
      id: "step_late",
      alert: snapshot.lateOpenSteps > 0,
      value: snapshot.lateOpenSteps,
      limit: 0,
      unit: "steps"
    },
    {
      id: "scan_pending",
      alert:
        snapshot.oldestPendingScanAgeSeconds >
        SSK_METRIC_LIMITS.pendingScanSeconds,
      value: snapshot.oldestPendingScanAgeSeconds,
      limit: SSK_METRIC_LIMITS.pendingScanSeconds,
      unit: "seconds"
    },
    {
      id: "outbox_old",
      alert: snapshot.oldestOutboxAgeSeconds > SSK_METRIC_LIMITS.outboxSeconds,
      value: snapshot.oldestOutboxAgeSeconds,
      limit: SSK_METRIC_LIMITS.outboxSeconds,
      unit: "seconds"
    },
    {
      id: "access_denied_burst",
      alert: snapshot.accessDeniedUsersAtLimit > 0,
      value: snapshot.accessDeniedMaxPerUser,
      limit: SSK_METRIC_LIMITS.accessDeniedPerUser,
      unit: "reads"
    },
    {
      id: "ledger_mismatch",
      alert: snapshot.ledgerDifference > 0,
      value: snapshot.ledgerDifference,
      limit: 0,
      unit: "numbers"
    }
  ];

  return {
    signals,
    alerts: signals.filter((signal) => signal.alert).map((signal) => signal.id)
  };
}

/**
 * The audit actions that count as a refused read (ACCESS_DENIED): the same answer as a
 * missing id, written when an actor asks for a duty order or a letter outside their scope.
 */
export const SSK_ACCESS_DENIED_ACTIONS = [
  "ssk.duty_order.read_denied",
  "ssk.document.read_denied"
] as const;

/** The audit action and reason code of a refused submission because of a member conflict. */
export const SSK_MEMBER_CONFLICT_AUDIT = {
  action: "ssk.duty_order.submit_refused",
  reason: "member_conflict"
} as const;
