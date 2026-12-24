/**
 * Duty order (ST) reads: list, detail and timeline (issue S1/01; contract
 * operations `sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline` in
 * `docs/ssk/kontrak/openapi.yaml`).
 *
 * Every function takes the context of `enterSskActorContext` and adds the scope
 * predicate to its own SQL. That is the API's copy of the rule; the database
 * policies of `sql/9002` are the second copy, and a read that the API let
 * through but the policy refuses simply returns no row. The two are written to
 * agree, and `tests/integration/ssk-rls.integration.test.ts` runs the same query
 * with and without the policies to prove it.
 *
 * The list returns no person at all. The detail returns the executors with the
 * name read from the workforce register and the employee number MASKED (REQ-035),
 * and the destinations (`duty-order-parts.ts`); it never returns a cost figure
 * (REQ-034; the cost lines have their own operation and permission). The timeline
 * names the officials of the approval steps (`duty-order-approval.ts`); whoever caused
 * an event is named by the kind of actor only (`domain/ssk-labels.ts`).
 */
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  utcMicrosecondTextSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import type { SskVisibility } from "../domain/scope";
import { roleLabel, SSK_TIMELINE_TEXT } from "../domain/ssk-labels";
import { readRoundSteps } from "./duty-order-approval";
import {
  readDestinations,
  readMembers,
  type DestinationView,
  type MemberView
} from "./duty-order-parts";
import {
  reachOf,
  withinOrders,
  type SskActorContext
} from "./ssk-actor-context";

export const DUTY_ORDER_STATUSES = [
  "draft",
  "in_review",
  "returned",
  "approved",
  "issued",
  "signed",
  "rejected",
  "cancelled",
  "revoked"
] as const;

export type DutyOrderStatus = (typeof DUTY_ORDER_STATUSES)[number];

export const DUTY_ORDER_PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_DUTY_ORDER_PAGE_SIZE = 25;

export function parseDutyOrderCursor(cursor: string): KeysetCursor | null {
  return decodeKeysetCursor(cursor);
}

export type DutyOrderItem = {
  id: string;
  trackingCode: string;
  title: string;
  unitName: string;
  startsOn: string;
  endsOn: string;
  memberCount: number;
  hasCost: boolean;
  status: DutyOrderStatus;
  activeRoleLabel: string | null;
  /** The last decision of the present round: when `returned` or `approved` began. */
  lastDecisionAt: string | null;
};

export type DutyOrder = {
  id: string;
  trackingCode: string;
  unit: { id: string; name: string; orgLevel: string; letterCode: string };
  agendaId: string | null;
  /** The days of that agenda (Asia/Jakarta), from the copy the order keeps (REQ-005). */
  agendaPeriod: { startsOn: string; endsOn: string } | null;
  title: string;
  taskText: string;
  basisText: string | null;
  startsOn: string;
  endsOn: string;
  members: MemberView[];
  destinations: DestinationView[];
  hasCost: boolean;
  status: DutyOrderStatus;
  currentRound: number;
  activeStep: { stepNo: number; roleLabel: string; openedAt: string } | null;
  /** Only its creator changes, submits and cancels an order; an executor reads it. */
  createdByMe: boolean;
  rowVersion: number;
};

export type ApprovalStepView = {
  stepNo: number;
  roleKey: string;
  roleLabel: string;
  unitName: string;
  holderName: string | null;
  capacity: string | null;
  state: string;
  skipReason: string | null;
  isFinal: boolean;
};

export type TimelineEventView = {
  at: string;
  kind:
    | "created"
    | "submitted"
    | "decision"
    | "issued"
    | "signed"
    | "revoked"
    | "cancelled";
  round: number | null;
  actorLabel: string;
  summary: string;
  reason: string | null;
};

export type DutyOrderFilters = {
  search?: string;
  status?: DutyOrderStatus;
  mine: boolean;
  /** Only the orders that wait for the caller (REQ-082). */
  awaitingMe?: boolean;
  limit: number;
};

/** The API's copy of the duty order policy, spliced into each query. */
export function scopePredicate(tx: Bun.SQL, ctx: SskActorContext) {
  const s = ctx.settings;

  return tx`(
    ${s.scopeAll}::boolean
    OR d.unit_id IN (
      SELECT unnest(string_to_array(nullif(${s.scopeUnits}::text, ''), ',')::uuid[])
    )
    OR d.id IN (
      SELECT unnest(string_to_array(nullif(${s.scopeDutyOrders}::text, ''), ',')::uuid[])
    )
    OR (${s.scopeOwn}::boolean AND d.created_by = ${ctx.actorId}::uuid)
  )`;
}

/** The orders that another permission of the caller reaches by its unit or its creator. */
function withinReach(tx: Bun.SQL, ctx: SskActorContext, reach: SskVisibility) {
  return tx`(
    ${reach.all}::boolean
    OR d.unit_id = ANY (${reach.unitIds as string[]}::uuid[])
    OR (${reach.own}::boolean AND d.created_by = ${ctx.actorId}::uuid)
  )`;
}

/** The orders that the caller created or travels on. */
function concernsCaller(tx: Bun.SQL, ctx: SskActorContext) {
  return tx`(
    d.created_by = ${ctx.actorId}::uuid
    OR EXISTS (
      SELECT 1 FROM awcms_ssk_duty_order_members m
      JOIN awcms_hr_employments e
        ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
      WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id
        AND e.tenant_user_id = ${ctx.actorId}::uuid)
  )`;
}

/**
 * The orders on which the caller has the next move (REQ-082): one that was sent back, for
 * its creator, and an approved one, for whoever may issue its letters. An operator who
 * decided on it, in whichever round, may not (SOD-04). The step that waits for an official
 * has its own list (`approval-tasks.ts`).
 */
function awaitsCaller(tx: Bun.SQL, ctx: SskActorContext) {
  return tx`(
    (d.status = 'returned'
      AND d.created_by = ${ctx.actorId}::uuid
      AND ${withinReach(tx, ctx, reachOf(ctx, "ssk.duty_orders.update"))})
    OR (d.status = 'approved'
      AND ${withinReach(tx, ctx, reachOf(ctx, "ssk.documents.publish"))}
      AND NOT EXISTS (
        SELECT 1
        FROM awcms_ssk_duty_order_rounds r
        JOIN awcms_ssk_approval_decisions dd
          ON dd.tenant_id = r.tenant_id AND dd.round_id = r.id
        WHERE r.tenant_id = d.tenant_id AND r.duty_order_id = d.id
          AND dd.decided_by = ${ctx.actorId}::uuid))
  )`;
}

/** `%` and `_` in a search term are literal characters. */
function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export function isoOrNull(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return typeof value === "string" ? new Date(value).toISOString() : null;
}

type ItemRow = {
  id: string;
  tracking_code: string;
  title: string;
  unit_name: string;
  starts_on: string;
  ends_on: string;
  member_count: number;
  has_cost: boolean;
  status: DutyOrderStatus;
  active_role_key: string | null;
  last_decision_at: unknown;
};

/** When the last decision of the order's present round was taken. */
function lastDecisionAt(tx: Bun.SQL) {
  return tx`(
    SELECT max(dd.created_at)
    FROM awcms_ssk_duty_order_rounds r
    JOIN awcms_ssk_approval_decisions dd
      ON dd.tenant_id = r.tenant_id AND dd.round_id = r.id
    WHERE r.tenant_id = d.tenant_id AND r.duty_order_id = d.id
      AND r.round_no = d.current_round
  )`;
}

/** What a list shows of these orders, in the order of the ids. */
async function readItems(
  tx: Bun.SQL,
  ctx: SskActorContext,
  ids: string[]
): Promise<DutyOrderItem[]> {
  const rows = (await tx`
    SELECT d.id, d.tracking_code, d.title, o.office_name AS unit_name,
           to_char(d.starts_on, 'YYYY-MM-DD') AS starts_on,
           to_char(d.ends_on, 'YYYY-MM-DD') AS ends_on,
           (SELECT count(*)::int FROM awcms_ssk_duty_order_members m
             WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id)
             AS member_count,
           d.has_cost, d.status,
           (SELECT s.role_key FROM awcms_ssk_approval_steps s
             WHERE s.tenant_id = d.tenant_id AND s.duty_order_id = d.id
               AND s.state = 'open'
             ORDER BY s.created_at DESC LIMIT 1) AS active_role_key,
           ${lastDecisionAt(tx)} AS last_decision_at
    FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS page (id, place)
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = ${ctx.tenantId} AND d.id = page.id
    JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    ORDER BY page.place
  `) as ItemRow[];

  return rows.map((row) => ({
    id: row.id,
    trackingCode: row.tracking_code,
    title: row.title,
    unitName: row.unit_name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    memberCount: row.member_count,
    hasCost: row.has_cost,
    status: row.status,
    activeRoleLabel: row.active_role_key
      ? roleLabel(row.active_role_key)
      : null,
    lastDecisionAt: isoOrNull(row.last_decision_at)
  }));
}

/**
 * The orders in the caller's scope, newest first. With `awaitingMe` only those that wait
 * for the caller, the longest wait first.
 *
 * It first finds which orders are on the page and then reads what it shows of them
 * (`withinOrders` says why).
 */
export async function listDutyOrders(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: DutyOrderFilters,
  cursor?: KeysetCursor
): Promise<{ items: DutyOrderItem[]; nextCursor: string | null }> {
  const search = filters.search?.trim() ? filters.search.trim() : null;
  const searchLike = search ? likePattern(search) : null;
  const status = filters.status ?? null;
  const awaitingMe = filters.awaitingMe ?? false;
  const cursorAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;
  const order = awaitingMe
    ? {
        join: tx`CROSS JOIN LATERAL (SELECT ${lastDecisionAt(tx)} AS last_decision_at) ld`,
        by: tx`ld.last_decision_at ASC, d.id ASC`,
        cursor: "ld.last_decision_at",
        after: tx`(ld.last_decision_at, d.id) > (${cursorAt}::timestamptz, ${cursorId}::uuid)`
      }
    : {
        join: tx``,
        by: tx`d.created_at DESC, d.id DESC`,
        cursor: "d.created_at",
        after: tx`(d.created_at, d.id) < (${cursorAt}::timestamptz, ${cursorId}::uuid)`
      };

  const found = (await tx`
    SELECT d.id,
           ${tx.unsafe(utcMicrosecondTextSql(order.cursor))} AS page_cursor
    FROM awcms_ssk_duty_orders d
    ${order.join}
    WHERE d.tenant_id = ${ctx.tenantId}
      AND ${scopePredicate(tx, ctx)}
      AND (${status}::text IS NULL OR d.status = ${status}::text)
      AND (${search}::text IS NULL
           OR lower(d.tracking_code) = lower(${search}::text)
           OR d.title ILIKE ${searchLike}::text ESCAPE '\\')
      ${filters.mine ? tx`AND ${concernsCaller(tx, ctx)}` : tx``}
      ${awaitingMe ? tx`AND ${awaitsCaller(tx, ctx)}` : tx``}
      AND (${cursorAt}::timestamptz IS NULL OR ${order.after})
    ORDER BY ${order.by}
    LIMIT ${filters.limit + 1}
  `) as { id: string; page_cursor: string }[];
  const page = found.slice(0, filters.limit);
  const last = page[page.length - 1];
  const ids = page.map((row) => row.id);

  return {
    items: await withinOrders(tx, ctx, ids, () => readItems(tx, ctx, ids)),
    nextCursor:
      found.length > filters.limit && last
        ? encodeKeysetCursor(last.page_cursor, last.id)
        : null
  };
}

type DetailRow = {
  id: string;
  tracking_code: string;
  unit_id: string;
  unit_name: string;
  org_level: string;
  letter_code: string;
  agenda_id: string | null;
  agenda_starts_on: string | null;
  agenda_ends_on: string | null;
  title: string;
  task_text: string;
  basis_text: string | null;
  starts_on: string;
  ends_on: string;
  has_cost: boolean;
  status: DutyOrderStatus;
  current_round: number;
  created_by: string;
  row_version: number;
  active_step_no: number | null;
  active_role_key: string | null;
  active_opened_at: unknown;
};

/** One duty order if it is in the actor's scope, otherwise `null` (the caller answers 404). */
export async function getDutyOrder(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<DutyOrder | null> {
  const rows = (await tx`
    SELECT d.id, d.tracking_code, d.unit_id, o.office_name AS unit_name,
           u.org_level, u.letter_code, d.agenda_id,
           to_char((d.agenda_snapshot->>'startsAt')::timestamptz
                     AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS agenda_starts_on,
           to_char((d.agenda_snapshot->>'endsAt')::timestamptz
                     AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS agenda_ends_on,
           d.title, d.task_text, d.basis_text,
           to_char(d.starts_on, 'YYYY-MM-DD') AS starts_on,
           to_char(d.ends_on, 'YYYY-MM-DD') AS ends_on,
           d.has_cost, d.status, d.current_round::int AS current_round,
           d.created_by, d.row_version,
           st.step_no AS active_step_no, st.role_key AS active_role_key,
           st.opened_at AS active_opened_at
    FROM awcms_ssk_duty_orders d
    JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN LATERAL (
      SELECT s.step_no, s.role_key, s.opened_at
      FROM awcms_ssk_approval_steps s
      WHERE s.tenant_id = d.tenant_id AND s.duty_order_id = d.id
        AND s.state = 'open'
      ORDER BY s.created_at DESC LIMIT 1
    ) st ON true
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as DetailRow[];
  const row = rows[0];

  if (!row) {
    return null;
  }

  const openedAt = isoOrNull(row.active_opened_at);

  return {
    id: row.id,
    trackingCode: row.tracking_code,
    unit: {
      id: row.unit_id,
      name: row.unit_name,
      orgLevel: row.org_level,
      letterCode: row.letter_code
    },
    agendaId: row.agenda_id,
    agendaPeriod:
      row.agenda_starts_on && row.agenda_ends_on
        ? { startsOn: row.agenda_starts_on, endsOn: row.agenda_ends_on }
        : null,
    title: row.title,
    taskText: row.task_text,
    basisText: row.basis_text,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    members: await readMembers(tx, ctx.tenantId, row.id),
    destinations: await readDestinations(tx, ctx.tenantId, row.id),
    hasCost: row.has_cost,
    status: row.status,
    currentRound: row.current_round,
    activeStep:
      row.active_step_no !== null && row.active_role_key && openedAt
        ? {
            stepNo: row.active_step_no,
            roleLabel: roleLabel(row.active_role_key),
            openedAt
          }
        : null,
    createdByMe: row.created_by === ctx.actorId,
    rowVersion: row.row_version
  };
}

type EventRow = {
  at: unknown;
  kind: TimelineEventView["kind"];
  round: number | null;
  decision: string | null;
  reason: string | null;
  role_key: string | null;
};

/**
 * The steps of the round under review, the events of every round and the sections
 * that changed in that round, oldest event first (REQ-013, REQ-020). Called only for
 * an id `getDutyOrder` already returned, so the scope was checked; the policies
 * check it again on every table read here. The decisions of earlier rounds stay in
 * the events.
 *
 * An event is a change of the order's status, so its letters are read from the ST
 * alone: the SPDs are issued with it, and the scan or the revocation of one of them leaves
 * the order as it is. It is signed once, by the first clean scan of the ST; a better scan
 * that takes its place later is no event.
 */
export async function getDutyOrderTimeline(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<{
  steps: ApprovalStepView[];
  events: TimelineEventView[];
  changedSections: string[];
}> {
  const current = (await tx`
    SELECT d.current_round::int AS current_round,
           coalesce(
             (SELECT r.changed_sections FROM awcms_ssk_duty_order_rounds r
               WHERE r.tenant_id = d.tenant_id AND r.duty_order_id = d.id
                 AND r.round_no = d.current_round),
             '{}'::text[]
           ) AS changed_sections
    FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
  `) as { current_round: number; changed_sections: string[] }[];
  const steps =
    current[0] && current[0].current_round > 0
      ? await readRoundSteps(tx, ctx, dutyOrderId, current[0].current_round)
      : [];

  // A time here is the start of a transaction, so a revocation that waited for the scan
  // can carry the earlier one. Nothing follows a cancellation or a revocation.
  const eventRows = (await tx`
    SELECT e.* FROM (
    SELECT d.created_at AS at, 'created'::text AS kind, NULL::int AS round,
           NULL::text AS decision, NULL::text AS reason, NULL::text AS role_key
    FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
    UNION ALL
    SELECT r.created_at, 'submitted', r.round_no::int, NULL, NULL, NULL
    FROM awcms_ssk_duty_order_rounds r
    WHERE r.tenant_id = ${ctx.tenantId} AND r.duty_order_id = ${dutyOrderId}::uuid
    UNION ALL
    SELECT dd.created_at, 'decision', r.round_no::int, dd.decision, dd.reason,
           s.role_key
    FROM awcms_ssk_approval_decisions dd
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = dd.tenant_id AND r.id = dd.round_id
    JOIN awcms_ssk_approval_steps s
      ON s.tenant_id = dd.tenant_id AND s.id = dd.step_id
    WHERE dd.tenant_id = ${ctx.tenantId}
      AND r.duty_order_id = ${dutyOrderId}::uuid
    UNION ALL
    SELECT d.cancelled_at, 'cancelled', NULL, NULL, d.cancel_reason, NULL
    FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND d.cancelled_at IS NOT NULL
    UNION ALL
    SELECT doc.created_at, 'issued', NULL, NULL, NULL, NULL
    FROM awcms_ssk_documents doc
    WHERE doc.tenant_id = ${ctx.tenantId}
      AND doc.duty_order_id = ${dutyOrderId}::uuid
      AND doc.document_type = 'st'
    UNION ALL
    SELECT min(f.scanned_at), 'signed', NULL, NULL, NULL, NULL
    FROM awcms_ssk_document_files f
    JOIN awcms_ssk_documents doc
      ON doc.tenant_id = f.tenant_id AND doc.id = f.document_id
    WHERE f.tenant_id = ${ctx.tenantId}
      AND doc.duty_order_id = ${dutyOrderId}::uuid
      AND doc.document_type = 'st' AND f.scan_status = 'clean'
    HAVING count(*) > 0
    UNION ALL
    SELECT doc.revoked_at, 'revoked', NULL, NULL, doc.revoke_reason,
           'final_approver'
    FROM awcms_ssk_documents doc
    WHERE doc.tenant_id = ${ctx.tenantId}
      AND doc.duty_order_id = ${dutyOrderId}::uuid
      AND doc.document_type = 'st' AND doc.revoked_at IS NOT NULL
    ) e
    ORDER BY e.kind IN ('cancelled', 'revoked'), e.at, e.kind
  `) as EventRow[];

  return {
    steps,
    changedSections: current[0]?.changed_sections ?? [],
    events: eventRows.map((row) => {
      const text = SSK_TIMELINE_TEXT;
      const at = isoOrNull(row.at) ?? new Date(0).toISOString();

      switch (row.kind) {
        case "decision": {
          const decision = (row.decision ?? "approve") as
            "approve" | "return" | "reject";

          return {
            at,
            kind: "decision" as const,
            round: row.round,
            actorLabel: row.role_key
              ? roleLabel(row.role_key)
              : "Pejabat penyetuju",
            summary: text.decision[decision],
            reason: row.reason
          };
        }
        case "submitted":
          return {
            at,
            kind: "submitted" as const,
            round: row.round,
            actorLabel: text.submitted.actor,
            summary: text.submitted.summary,
            reason: null
          };
        case "cancelled":
          return {
            at,
            kind: "cancelled" as const,
            round: null,
            actorLabel: text.cancelled.actor,
            summary: text.cancelled.summary,
            reason: row.reason
          };
        case "issued":
          return {
            at,
            kind: "issued" as const,
            round: null,
            actorLabel: text.issued.actor,
            summary: text.issued.summary,
            reason: null
          };
        case "signed":
          return {
            at,
            kind: "signed" as const,
            round: null,
            actorLabel: text.signed.actor,
            summary: text.signed.summary,
            reason: null
          };
        case "revoked":
          return {
            at,
            kind: "revoked" as const,
            round: null,
            actorLabel: roleLabel(row.role_key!),
            summary: text.revoked.summary,
            reason: row.reason
          };
        default:
          return {
            at,
            kind: "created" as const,
            round: null,
            actorLabel: text.created.actor,
            summary: text.created.summary,
            reason: null
          };
      }
    })
  };
}
