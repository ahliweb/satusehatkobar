/**
 * The queue of an official and the decision on one step (REQ-016 to REQ-022; ALG-002,
 * ALG-003; contract operations `sskApprovalTaskList` and `sskApprovalDecide`).
 *
 * Two layers decide every move, and they agree:
 *   - this file checks each rule first, so the caller gets the contract's error code
 *     (a person who is not the holder of the step is told so, a stale hash is told it
 *     is stale);
 *   - the guards and policies of `sql/9018` repeat it for every role that can reach
 *     the tables. A refusal the database raises after this file allowed the move (a
 *     race: another request decided the step first) is classified from its tag and
 *     answered the same way.
 *
 * A decision is ONE transaction: the decision row, the move of its step, the opening
 * of the next step or the end of the review. The step row is locked first, so two
 * simultaneous decisions on it are settled by the lock and the second answers `409
 * ALREADY_DECIDED` (ALG-003 invariant). The authority is read again at the moment of
 * the decision, from the register of office holders, never from the plan made when
 * the round was formed: an official may change between the submission and the
 * decision (REQ-017). The holder row recorded with the decision is the proof of the
 * capacity (definitive, Plt or Plh) in which it was made; an acting holder is
 * preferred when the person holds more than one row for the step.
 */
import {
  encodeKeysetCursor,
  utcMicrosecondTextSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import { isStepLate } from "../domain/approval-wait";
import type { DecisionWriteInput } from "../domain/approval-decision-validation";
import { roleLabel } from "../domain/ssk-labels";
import {
  isoOrNull,
  scopePredicate,
  type DutyOrderItem,
  type DutyOrderStatus
} from "./duty-order-directory";
import {
  classifyDraftError,
  findAssignmentConflicts
} from "./duty-order-draft";
import type { SskActorContext } from "./ssk-actor-context";

export const APPROVAL_TASK_PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_APPROVAL_TASK_PAGE_SIZE = 25;

export type ApprovalTaskView = {
  id: string;
  dutyOrder: DutyOrderItem;
  stepNo: number;
  roleLabel: string;
  openedAt: string;
  isLate: boolean;
  contentSha256: string;
  hasOverlapWarning: boolean;
};

type TaskRow = {
  id: string;
  step_no: number;
  role_key: string;
  opened_at: unknown;
  opened_cursor: string;
  content_sha256: string;
  max_wait_work_days: number | null;
  order_id: string;
  tracking_code: string;
  title: string;
  unit_name: string;
  starts_on: string;
  ends_on: string;
  member_count: number;
  has_cost: boolean;
  status: DutyOrderStatus;
  last_decision_at: unknown;
};

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

function toDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

/**
 * The open steps that wait for the actor, oldest first (REQ-021, REQ-022). A step is
 * the actor's when they hold its office today and may decide it: not the creator, not
 * the submitter, not an executor and not someone who already decided in the round.
 * A step that was skipped is never open, so its officer sees no task for it
 * (TST-022-2), and a step that is only waiting is not shown until it opens.
 */
export async function listApprovalTasks(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: { search?: string; limit: number },
  cursor?: KeysetCursor,
  now: Date = new Date()
): Promise<{ items: ApprovalTaskView[]; nextCursor: string | null }> {
  const search = filters.search?.trim() ? filters.search.trim() : null;
  const searchLike = search ? likePattern(search) : null;
  const cursorAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;
  const actor = ctx.actorId;

  const rows = (await tx`
    SELECT s.id, s.step_no::int AS step_no, s.role_key, s.opened_at,
           ${tx.unsafe(utcMicrosecondTextSql("s.opened_at"))} AS opened_cursor,
           r.content_sha256, ps.max_wait_work_days::int AS max_wait_work_days,
           d.id AS order_id, d.tracking_code, d.title,
           o.office_name AS unit_name,
           to_char(d.starts_on, 'YYYY-MM-DD') AS starts_on,
           to_char(d.ends_on, 'YYYY-MM-DD') AS ends_on,
           (SELECT count(*)::int FROM awcms_ssk_duty_order_members m
             WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id)
             AS member_count,
           d.has_cost, d.status,
           (SELECT max(dd.created_at) FROM awcms_ssk_approval_decisions dd
             WHERE dd.tenant_id = s.tenant_id AND dd.round_id = s.round_id)
             AS last_decision_at
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = s.tenant_id AND d.id = s.duty_order_id
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
     AND ps.step_no = s.step_no
    WHERE s.tenant_id = ${ctx.tenantId}
      AND s.state = 'open'
      AND d.status = 'in_review'
      AND r.round_no = d.current_round
      AND ${scopePredicate(tx, ctx)}
      AND EXISTS (
        SELECT 1 FROM awcms_ssk_office_holders h
        WHERE h.tenant_id = s.tenant_id AND h.unit_id = s.unit_id
          AND h.role_key = s.role_key
          AND h.tenant_user_id = ${actor}::uuid
          AND h.revoked_at IS NULL AND h.effective_from <= now()
          AND (h.effective_to IS NULL OR h.effective_to > now())
      )
      AND d.created_by <> ${actor}::uuid
      AND r.created_by <> ${actor}::uuid
      AND NOT EXISTS (
        SELECT 1 FROM awcms_ssk_duty_order_members m
        JOIN awcms_hr_employments e
          ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
        WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id
          AND e.tenant_user_id = ${actor}::uuid
      )
      AND NOT EXISTS (
        SELECT 1 FROM awcms_ssk_approval_decisions dd
        WHERE dd.tenant_id = s.tenant_id AND dd.round_id = s.round_id
          AND dd.decided_by = ${actor}::uuid
      )
      AND (${search}::text IS NULL
           OR lower(d.tracking_code) = lower(${search}::text)
           OR d.title ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorAt}::timestamptz IS NULL
           OR (s.opened_at, s.id) > (${cursorAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY s.opened_at ASC, s.id ASC
    LIMIT ${filters.limit + 1}
  `) as TaskRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];
  const items: ApprovalTaskView[] = [];

  for (const row of page) {
    items.push({
      id: row.id,
      dutyOrder: {
        id: row.order_id,
        trackingCode: row.tracking_code,
        title: row.title,
        unitName: row.unit_name,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
        memberCount: row.member_count,
        hasCost: row.has_cost,
        status: row.status,
        activeRoleLabel: roleLabel(row.role_key),
        lastDecisionAt: isoOrNull(row.last_decision_at)
      },
      stepNo: row.step_no,
      roleLabel: roleLabel(row.role_key),
      openedAt: toDate(row.opened_at).toISOString(),
      isLate: isStepLate(toDate(row.opened_at), now, row.max_wait_work_days),
      contentSha256: row.content_sha256,
      hasOverlapWarning: await hasOverlap(tx, ctx.tenantId, row)
    });
  }

  return {
    items,
    nextCursor:
      rows.length > filters.limit && last
        ? encodeKeysetCursor(last.opened_cursor, last.id)
        : null
  };
}

/**
 * True when an executor of the order is also on another submitted order on the same
 * days (ALG-005): a warning for the official, never a block here, because the block
 * for two orders with a cost was already refused at submission.
 */
async function hasOverlap(
  tx: Bun.SQL,
  tenantId: string,
  row: TaskRow
): Promise<boolean> {
  const members = (await tx`
    SELECT m.employment_id AS id
    FROM awcms_ssk_duty_order_members m
    WHERE m.tenant_id = ${tenantId} AND m.duty_order_id = ${row.order_id}::uuid
  `) as { id: string }[];
  const conflicts = await findAssignmentConflicts(tx, tenantId, {
    employmentIds: members.map((member) => member.id),
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    hasCost: row.has_cost,
    ignoreDutyOrderId: row.order_id
  });

  return conflicts.length > 0;
}

// --- the decision -------------------------------------------------------------------------

export type DecideOutcome =
  | {
      outcome: "ok";
      dutyOrderId: string;
      stepNo: number;
      roleKey: string;
      capacity: string;
      round: number;
      dutyOrderStatus: DutyOrderStatus;
      nextRoleLabel: string | null;
    }
  | { outcome: "not_found" }
  | { outcome: "stale_round" }
  | { outcome: "already_decided" }
  | { outcome: "self_decision" }
  | { outcome: "not_office_holder" }
  | { outcome: "reason_required" };

type LockedStep = {
  id: string;
  round_id: string;
  step_no: number;
  role_key: string;
  unit_id: string;
  state: string;
  duty_order_id: string;
  order_status: string;
  current_round: number;
  row_version: number;
  created_by: string;
  round_creator: string;
  round_no: number;
  content_sha256: string;
};

const STEP_STATE_OF = {
  approve: "approved",
  return: "returned",
  reject: "rejected"
} as const;

const ORDER_STATUS_OF = {
  return: "returned",
  reject: "rejected"
} as const;

/**
 * Records one decision on one step and moves the review on (REQ-016, REQ-017,
 * REQ-018, REQ-019). Called inside the request's transaction with the actor context
 * of `ssk.duty_decisions.approve` (a rejection also needs `ssk.duty_decisions.reject`,
 * checked by the route).
 */
export async function decideApprovalStep(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  taskId: string,
  input: DecisionWriteInput
): Promise<DecideOutcome> {
  // The order row is locked first, then the step: the cancellation locks the order
  // and then closes its steps, so the same order of locks here cannot deadlock with
  // it. The first read only finds which order the step belongs to, in the scope of
  // the actor.
  const owner = (await tx`
    SELECT s.duty_order_id
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = s.tenant_id AND d.id = s.duty_order_id
    WHERE s.tenant_id = ${ctx.tenantId} AND s.id = ${taskId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as { duty_order_id: string }[];

  if (!owner[0]) {
    return { outcome: "not_found" };
  }

  await tx`
    SELECT d.id FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${owner[0].duty_order_id}::uuid
    FOR UPDATE
  `;

  const locked = (await tx`
    SELECT s.id, s.round_id, s.step_no::int AS step_no, s.role_key, s.unit_id,
           s.state, d.id AS duty_order_id, d.status AS order_status,
           d.current_round::int AS current_round, d.row_version,
           d.created_by, r.created_by AS round_creator,
           r.round_no::int AS round_no, r.content_sha256
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = s.tenant_id AND d.id = s.duty_order_id
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    WHERE s.tenant_id = ${ctx.tenantId} AND s.id = ${taskId}::uuid
    FOR UPDATE OF s
  `) as LockedStep[];
  const step = locked[0];

  if (!step) {
    return { outcome: "not_found" };
  }

  if (
    step.state === "approved" ||
    step.state === "returned" ||
    step.state === "rejected"
  ) {
    return { outcome: "already_decided" };
  }

  if (
    step.state !== "open" ||
    step.order_status !== "in_review" ||
    step.round_no !== step.current_round ||
    step.content_sha256 !== input.contentSha256
  ) {
    return { outcome: "stale_round" };
  }

  // The authority, read now: the office of the step, in force today, held by the
  // actor. An acting holder is preferred to a definitive one.
  const holders = (await tx`
    SELECT h.id, h.capacity
    FROM awcms_ssk_office_holders h
    WHERE h.tenant_id = ${ctx.tenantId}
      AND h.tenant_user_id = ${ctx.actorId}::uuid
      AND h.role_key = ${step.role_key} AND h.unit_id = ${step.unit_id}::uuid
      AND h.revoked_at IS NULL AND h.effective_from <= now()
      AND (h.effective_to IS NULL OR h.effective_to > now())
    ORDER BY (h.capacity = 'definitive') ASC, h.effective_from DESC
    LIMIT 1
  `) as { id: string; capacity: string }[];
  const holder = holders[0];

  if (!holder) {
    return { outcome: "not_office_holder" };
  }

  let failure: ReturnType<typeof classifyDraftError> = null;

  try {
    await tx.savepoint(async (sp) => {
      await sp`
        INSERT INTO awcms_ssk_approval_decisions
          (tenant_id, round_id, step_id, decided_by, office_holder_id,
           decision, reason, content_sha256, created_by)
        VALUES (${ctx.tenantId}, ${step.round_id}::uuid, ${step.id}::uuid,
                ${ctx.actorId}::uuid, ${holder.id}::uuid, ${input.decision},
                ${input.reason}, ${input.contentSha256}, ${ctx.actorId}::uuid)
      `;

      await sp`
        UPDATE awcms_ssk_approval_steps
        SET state = ${STEP_STATE_OF[input.decision]}
        WHERE tenant_id = ${ctx.tenantId} AND id = ${step.id}::uuid
      `;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyDraftError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "SELF_DECISION":
        return { outcome: "self_decision" };
      case "NOT_OFFICE_HOLDER":
        return { outcome: "not_office_holder" };
      case "ALREADY_DECIDED":
        return { outcome: "already_decided" };
      case "STALE_ROUND":
      case "STATE_CONFLICT":
        return { outcome: "stale_round" };
      case "REASON_REQUIRED":
        return { outcome: "reason_required" };
      case "SCOPE_DENIED":
        return { outcome: "not_found" };
      default:
        throw new Error(`Unexpected refusal of a decision: ${failure.kind}`);
    }
  }

  let dutyOrderStatus: DutyOrderStatus = "in_review";
  let nextRoleLabel: string | null = null;

  if (input.decision === "approve") {
    const next = (await tx`
      SELECT s.id, s.role_key
      FROM awcms_ssk_approval_steps s
      WHERE s.tenant_id = ${ctx.tenantId} AND s.round_id = ${step.round_id}::uuid
        AND s.state = 'waiting'
      ORDER BY s.step_no
      LIMIT 1
      FOR UPDATE
    `) as { id: string; role_key: string }[];

    if (next[0]) {
      await tx`
        UPDATE awcms_ssk_approval_steps
        SET state = 'open', opened_at = now()
        WHERE tenant_id = ${ctx.tenantId} AND id = ${next[0].id}::uuid
      `;
      nextRoleLabel = roleLabel(next[0].role_key);
    } else {
      await tx`
        UPDATE awcms_ssk_duty_orders
        SET status = 'approved', row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${step.duty_order_id}::uuid
      `;
      dutyOrderStatus = "approved";
    }
  } else {
    const status = ORDER_STATUS_OF[input.decision];

    await tx`
      UPDATE awcms_ssk_duty_orders
      SET status = ${status}, row_version = row_version + 1
      WHERE tenant_id = ${ctx.tenantId} AND id = ${step.duty_order_id}::uuid
    `;
    dutyOrderStatus = status;
  }

  return {
    outcome: "ok",
    dutyOrderId: step.duty_order_id,
    stepNo: step.step_no,
    roleKey: step.role_key,
    capacity: holder.capacity,
    round: step.round_no,
    dutyOrderStatus,
    nextRoleLabel
  };
}
