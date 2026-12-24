/**
 * Reads the S1 operating signals of one tenant (S1/25; `docs/ssk/system-design.md`
 * section 9). Read-only and aggregate: every query returns counts and ages, never a row
 * of a person.
 *
 * It runs as the background role `awcms_worker` (no acting user), so what it can read is
 * decided by the database: the tenant isolation policy plus the column grants of `sql/9027`
 * on the SSK tables (`domain/database-grants.ts`), and the worker's own table privileges on
 * the platform's audit trail and domain event deliveries.
 *
 * All reads share one `REPEATABLE READ`, read-only snapshot. That matters for the number
 * ledger above all: an issuance writes a number and its letter in one transaction, so two
 * counts taken at different instants could straddle it and report a difference that never
 * existed. The ledger is read in one statement for the same reason.
 *
 * The lateness of a step is the lateness of the queue (`domain/approval-wait.ts`,
 * OD-07): the limit is the `max_wait_work_days` of the step of the flow the round was
 * formed from, or two working days when that is empty, in Monday to Friday days of
 * Asia/Jakarta, with no holiday calendar.
 */
import { withTenantOrThrow } from "../../../lib/database/tenant-context";
import { isStepLate } from "../domain/approval-wait";
import {
  SSK_ACCESS_DENIED_ACTIONS,
  SSK_METRIC_LIMITS,
  SSK_MEMBER_CONFLICT_AUDIT,
  type SskMetricSnapshot
} from "../domain/ssk-metrics";

type OpenStepRow = {
  opened_at: Date | string;
  max_wait_work_days: number | null;
};

type AgeRow = { n: number | string; age_seconds: number | string | null };

type DeniedRow = {
  max_per_user: number | string;
  users_at_limit: number | string;
};

type LedgerRow = { difference: number | string };

const toInt = (value: number | string | null | undefined): number =>
  Math.max(0, Math.trunc(Number(value ?? 0)) || 0);

/** Whole seconds, never negative: a clock that is a little behind must not report a negative age. */
const toSeconds = (value: number | string | null | undefined): number =>
  Math.max(0, Math.floor(Number(value ?? 0)) || 0);

/** The number of open steps that waited past their limit, and the age in seconds of the oldest open step. */
export function judgeOpenSteps(
  rows: readonly OpenStepRow[],
  now: Date
): { openSteps: number; lateOpenSteps: number; oldestAgeSeconds: number } {
  let late = 0;
  let oldest = 0;

  for (const row of rows) {
    const openedAt =
      row.opened_at instanceof Date ? row.opened_at : new Date(row.opened_at);
    const limit =
      row.max_wait_work_days === null ? null : Number(row.max_wait_work_days);

    if (isStepLate(openedAt, now, limit)) {
      late += 1;
    }

    oldest = Math.max(
      oldest,
      Math.floor((now.getTime() - openedAt.getTime()) / 1000)
    );
  }

  return {
    openSteps: rows.length,
    lateOpenSteps: late,
    oldestAgeSeconds: Math.max(0, oldest)
  };
}

export async function collectSskMetrics(
  sql: Bun.SQL,
  tenantId: string,
  now: Date = new Date()
): Promise<SskMetricSnapshot> {
  return withTenantOrThrow(
    sql,
    tenantId,
    async (tx) => {
      await tx.unsafe(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"
      );

      // The queue's own definition of an open step that someone is waiting on: the open
      // step of the current round of an order in review.
      const steps = (await tx`
        SELECT s.opened_at, ps.max_wait_work_days::int AS max_wait_work_days
        FROM awcms_ssk_approval_steps s
        JOIN awcms_ssk_duty_orders d
          ON d.tenant_id = s.tenant_id AND d.id = s.duty_order_id
        JOIN awcms_ssk_duty_order_rounds r
          ON r.tenant_id = s.tenant_id AND r.id = s.round_id
        LEFT JOIN awcms_ssk_approval_policy_steps ps
          ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
         AND ps.step_no = s.step_no
        WHERE s.tenant_id = ${tenantId}::uuid
          AND s.state = 'open'
          AND d.status = 'in_review'
          AND r.round_no = d.current_round
      `) as OpenStepRow[];

      // Only the files the scan still judges (`file-scan.ts`): that of a revoked letter
      // stays pending for good, and nobody waits for it (REQ-027).
      const scans = (await tx`
        SELECT count(*)::int AS n,
               extract(epoch FROM ${now}::timestamptz - min(f.created_at)) AS age_seconds
        FROM awcms_ssk_document_files f
        JOIN awcms_ssk_documents d
          ON d.tenant_id = f.tenant_id AND d.id = f.document_id
        WHERE f.tenant_id = ${tenantId}::uuid
          AND f.scan_status = 'pending'
          AND f.superseded_at IS NULL
          AND d.status IN ('issued', 'signed')
      `) as AgeRow[];

      const outbox = (await tx`
        SELECT count(*)::int AS n,
               extract(epoch FROM ${now}::timestamptz - min(created_at)) AS age_seconds
        FROM awcms_domain_event_deliveries
        WHERE tenant_id = ${tenantId}::uuid
          AND status = 'pending'
      `) as AgeRow[];

      const conflicts = (await tx`
        SELECT count(*)::int AS n, NULL::numeric AS age_seconds
        FROM awcms_audit_events
        WHERE tenant_id = ${tenantId}::uuid
          AND module_key = 'ssk'
          AND action = ${SSK_MEMBER_CONFLICT_AUDIT.action}
          AND attributes ->> 'reason' = ${SSK_MEMBER_CONFLICT_AUDIT.reason}
          AND created_at > ${now}::timestamptz - (${SSK_METRIC_LIMITS.memberConflictWindowSeconds}::int * interval '1 second')
          AND created_at <= ${now}::timestamptz
      `) as AgeRow[];

      // Per user inside the query: only the highest count and how many users reached the
      // limit leave it. A row with no actor is one bucket of its own.
      const denied = (await tx`
        WITH per_user AS (
          SELECT count(*)::int AS n
          FROM awcms_audit_events
          WHERE tenant_id = ${tenantId}::uuid
            AND module_key = 'ssk'
            AND action = ANY(string_to_array(${SSK_ACCESS_DENIED_ACTIONS.join(",")}::text, ','))
            AND created_at > ${now}::timestamptz - (${SSK_METRIC_LIMITS.accessDeniedWindowSeconds}::int * interval '1 second')
            AND created_at <= ${now}::timestamptz
          GROUP BY coalesce(actor_tenant_user_id::text, '-')
        )
        SELECT coalesce(max(n), 0)::int AS max_per_user,
               count(*) FILTER (WHERE n >= ${SSK_METRIC_LIMITS.accessDeniedPerUser})::int AS users_at_limit
        FROM per_user
      `) as DeniedRow[];

      // One number per letter and one letter per number (UNIQUE tenant_id, number_id). A
      // difference is a number nobody holds, a revoked letter whose number was not voided,
      // or a live letter whose number was.
      const ledger = (await tx`
        SELECT (
          (SELECT count(*) FROM awcms_ssk_document_numbers n
            WHERE n.tenant_id = ${tenantId}::uuid
              AND NOT EXISTS (
                SELECT 1 FROM awcms_ssk_documents d
                WHERE d.tenant_id = n.tenant_id AND d.number_id = n.id))
          + (SELECT count(*) FROM awcms_ssk_documents d
              JOIN awcms_ssk_document_numbers n
                ON n.tenant_id = d.tenant_id AND n.id = d.number_id
              WHERE d.tenant_id = ${tenantId}::uuid
                AND ((d.status = 'revoked') <> (n.status = 'void')))
        )::int AS difference
      `) as LedgerRow[];

      const judged = judgeOpenSteps(steps, now);

      return {
        openSteps: judged.openSteps,
        lateOpenSteps: judged.lateOpenSteps,
        oldestOpenStepAgeSeconds: judged.oldestAgeSeconds,
        pendingScans: toInt(scans[0]?.n),
        oldestPendingScanAgeSeconds: toSeconds(scans[0]?.age_seconds),
        pendingOutbox: toInt(outbox[0]?.n),
        oldestOutboxAgeSeconds: toSeconds(outbox[0]?.age_seconds),
        memberConflictsLastWeek: toInt(conflicts[0]?.n),
        accessDeniedMaxPerUser: toInt(denied[0]?.max_per_user),
        accessDeniedUsersAtLimit: toInt(denied[0]?.users_at_limit),
        ledgerDifference: toInt(ledger[0]?.difference)
      };
    },
    { workClass: "reporting" }
  );
}
