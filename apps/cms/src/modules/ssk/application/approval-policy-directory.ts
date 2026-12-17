/**
 * The approval flow, version by version (REQ-032, ALG-003 input): who decides a duty
 * order of each organisation level, in what order, under what condition.
 *
 * A flow is a VERSION: a draft is written with its steps, another administrator
 * publishes it with a first day of effect, and from then on it never changes (the
 * database refuses it, `sql/9008`). A duty order keeps the version it was submitted
 * under; a later version applies only to orders submitted after its day.
 *
 * Reads are narrowed to the organisation levels of the caller's scope (the database
 * lets any acting user read a row, so this is the API's own copy of the rule).
 */
import {
  encodeKeysetCursor,
  keysetCursorCreatedAtSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import type {
  PolicyStepInput,
  PolicyWriteInput
} from "../domain/version-validation";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";
import {
  classifyVersionError,
  levelInScope,
  lockVersionGroup,
  scopeOrgLevels,
  type VersionDbFailure
} from "./version-support";

export type ApprovalPolicyView = {
  id: string;
  orgLevel: string;
  version: number;
  status: string;
  effectiveFrom: string | null;
  draftedByMe: boolean;
  steps: PolicyStepInput[];
};

type PolicyRow = {
  id: string;
  org_level: string;
  version: number;
  status: string;
  effective_day: string | null;
  created_by: string;
  created_at_cursor?: string;
};

type StepRow = {
  policy_id: string;
  step_no: number;
  role_key: string;
  unit_source: string;
  condition: string;
  is_final: boolean;
  max_wait_work_days: number | null;
};

function toStep(row: StepRow): PolicyStepInput {
  return {
    stepNo: Number(row.step_no),
    roleKey: row.role_key as PolicyStepInput["roleKey"],
    unitSource: row.unit_source as PolicyStepInput["unitSource"],
    condition: row.condition as PolicyStepInput["condition"],
    isFinal: row.is_final,
    maxWaitWorkDays:
      row.max_wait_work_days === null ? null : Number(row.max_wait_work_days)
  };
}

const POLICY_COLUMNS = (tx: Bun.SQL) => tx`
  p.id, p.org_level, p.version, p.status, p.created_by,
  to_char(p.effective_from, 'YYYY-MM-DD') AS effective_day
`;

async function withSteps(
  tx: Bun.SQL,
  tenantId: string,
  actorId: string,
  rows: PolicyRow[]
): Promise<ApprovalPolicyView[]> {
  if (rows.length === 0) {
    return [];
  }

  const steps = (await tx`
    SELECT s.policy_id, s.step_no, s.role_key, s.unit_source, s.condition,
           s.is_final, s.max_wait_work_days
    FROM awcms_ssk_approval_policy_steps s
    WHERE s.tenant_id = ${tenantId}
      AND s.policy_id = ANY (${rows.map((row) => row.id)}::uuid[])
    ORDER BY s.policy_id, s.step_no
  `) as StepRow[];

  return rows.map((row) => ({
    id: row.id,
    orgLevel: row.org_level,
    version: Number(row.version),
    status: row.status,
    effectiveFrom: row.effective_day,
    draftedByMe: row.created_by === actorId,
    steps: steps.filter((step) => step.policy_id === row.id).map(toStep)
  }));
}

export type ApprovalPolicyFilters = { search: string | null; limit: number };

export async function listApprovalPolicies(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: ApprovalPolicyFilters,
  cursor: KeysetCursor | null
): Promise<{ items: ApprovalPolicyView[]; nextCursor: string | null }> {
  const scope = await scopeOrgLevels(tx, ctx);

  if (scope !== "all" && scope.size === 0) {
    return { items: [], nextCursor: null };
  }

  const levels = scope === "all" ? null : [...scope];
  const searchLike = filters.search ? likePattern(filters.search) : null;
  const cursorCreatedAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;

  const rows = (await tx`
    SELECT ${POLICY_COLUMNS(tx)},
           ${tx.unsafe(keysetCursorCreatedAtSql("p"))} AS created_at_cursor
    FROM awcms_ssk_approval_policies p
    WHERE p.tenant_id = ${ctx.tenantId}
      AND (${levels}::text[] IS NULL OR p.org_level = ANY (${levels}::text[]))
      AND (${searchLike}::text IS NULL
           OR p.org_level ILIKE ${searchLike}::text ESCAPE '\\'
           OR p.status ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorCreatedAt}::timestamptz IS NULL
           OR (p.created_at, p.id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ${filters.limit + 1}
  `) as PolicyRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];

  return {
    items: await withSteps(tx, ctx.tenantId, ctx.actorId, page),
    nextCursor:
      rows.length > filters.limit && last?.created_at_cursor
        ? encodeKeysetCursor(last.created_at_cursor, last.id)
        : null
  };
}

/** One version with no scope filter: for the row a write just made or an id the caller already proved. */
export async function readApprovalPolicy(
  tx: Bun.SQL,
  tenantId: string,
  actorId: string,
  policyId: string
): Promise<ApprovalPolicyView | null> {
  const rows = (await tx`
    SELECT ${POLICY_COLUMNS(tx)}
    FROM awcms_ssk_approval_policies p
    WHERE p.tenant_id = ${tenantId} AND p.id = ${policyId}::uuid
  `) as PolicyRow[];

  return (await withSteps(tx, tenantId, actorId, rows))[0] ?? null;
}

export type CreatePolicyOutcome =
  { outcome: "ok"; policy: ApprovalPolicyView } | { outcome: "scope_denied" };

export async function createApprovalPolicy(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: PolicyWriteInput
): Promise<CreatePolicyOutcome> {
  const scope = await scopeOrgLevels(tx, ctx);

  if (!levelInScope(scope, input.orgLevel)) {
    return { outcome: "scope_denied" };
  }

  await lockVersionGroup(tx, "policy", ctx.tenantId, input.orgLevel);

  let id: string | null = null;
  let failure: VersionDbFailure | null = null;

  try {
    id = await tx.savepoint(async (sp) => {
      const created = (await sp`
        INSERT INTO awcms_ssk_approval_policies (
          tenant_id, org_level, version, created_by
        )
        SELECT ${ctx.tenantId}, ${input.orgLevel},
               coalesce(max(p.version), 0) + 1, ${ctx.actorId}::uuid
        FROM awcms_ssk_approval_policies p
        WHERE p.tenant_id = ${ctx.tenantId} AND p.org_level = ${input.orgLevel}
        RETURNING id
      `) as { id: string }[];
      const policyId = created[0]!.id;

      for (const step of input.steps) {
        await sp`
          INSERT INTO awcms_ssk_approval_policy_steps (
            tenant_id, policy_id, step_no, role_key, unit_source, condition,
            is_final, max_wait_work_days
          )
          VALUES (
            ${ctx.tenantId}, ${policyId}::uuid, ${step.stepNo}, ${step.roleKey},
            ${step.unitSource}, ${step.condition}, ${step.isFinal},
            ${step.maxWaitWorkDays}
          )
        `;
      }

      return policyId;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyVersionError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure || !id) {
    return { outcome: "scope_denied" };
  }

  const policy = await readApprovalPolicy(tx, ctx.tenantId, ctx.actorId, id);

  if (!policy) {
    throw new Error("ssk: the approval flow draft just written cannot be read");
  }

  return { outcome: "ok", policy };
}

export type PublishPolicyOutcome =
  | { outcome: "ok"; policy: ApprovalPolicyView }
  | { outcome: "not_found" }
  | { outcome: "self_decision" }
  | { outcome: "state_conflict" }
  | { outcome: "final_step_invalid" }
  | { outcome: "effective_before_today" }
  | { outcome: "effective_before_previous"; previous: string | null }
  | { outcome: "scope_denied" };

export async function publishApprovalPolicy(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  policyId: string,
  effectiveFrom: string,
  today: string
): Promise<PublishPolicyOutcome> {
  const rows = (await tx`
    SELECT ${POLICY_COLUMNS(tx)}
    FROM awcms_ssk_approval_policies p
    WHERE p.tenant_id = ${ctx.tenantId} AND p.id = ${policyId}::uuid
  `) as PolicyRow[];
  const row = rows[0];
  const scope = await scopeOrgLevels(tx, ctx);

  // A version outside the caller's scope answers like one that does not exist.
  if (!row || !levelInScope(scope, row.org_level)) {
    return { outcome: "not_found" };
  }

  if (row.created_by === ctx.actorId) {
    return { outcome: "self_decision" };
  }

  if (row.status !== "draft") {
    return { outcome: "state_conflict" };
  }

  if (effectiveFrom < today) {
    return { outcome: "effective_before_today" };
  }

  let failure: VersionDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      const result = (await sp`
        UPDATE awcms_ssk_approval_policies
        SET status = 'published',
            effective_from = ${effectiveFrom}::date,
            published_by = ${ctx.actorId}::uuid,
            published_at = now()
        WHERE tenant_id = ${ctx.tenantId} AND id = ${policyId}::uuid
          AND status = 'draft'
        RETURNING id
      `) as { id: string }[];

      return result.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyVersionError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "SELF_DECISION":
        return { outcome: "self_decision" };
      case "FINAL_STEP_INVALID":
        return { outcome: "final_step_invalid" };
      case "VERSION_NOT_LATEST":
      case "VERSION_IMMUTABLE":
        return { outcome: "state_conflict" };
      case "EFFECTIVE_BEFORE_PREVIOUS":
        return {
          outcome: "effective_before_previous",
          previous: failure.previous
        };
      default:
        return { outcome: "scope_denied" };
    }
  }

  if (updated === 0) {
    return { outcome: "state_conflict" };
  }

  const policy = await readApprovalPolicy(
    tx,
    ctx.tenantId,
    ctx.actorId,
    policyId
  );

  return policy ? { outcome: "ok", policy } : { outcome: "not_found" };
}

/**
 * The version of the flow in force for an organisation level on a day: the
 * published one with the latest first day not after it, the highest version on a
 * tie. `null` when none is in force. This is what a submission pins its round to
 * (ALG-003); an order already submitted keeps the version it started with.
 *
 * Runs inside an actor context like every read of these tables: with no acting
 * user the database returns nothing.
 */
export async function resolveEffectivePolicy(
  tx: Bun.SQL,
  tenantId: string,
  orgLevel: string,
  onDay: string
): Promise<{ id: string; version: number } | null> {
  const rows = (await tx`
    SELECT p.id, p.version
    FROM awcms_ssk_approval_policies p
    WHERE p.tenant_id = ${tenantId}
      AND p.org_level = ${orgLevel}
      AND p.status = 'published'
      AND p.effective_from <= ${onDay}::date
    ORDER BY p.effective_from DESC, p.version DESC
    LIMIT 1
  `) as { id: string; version: number }[];

  return rows[0] ? { id: rows[0].id, version: Number(rows[0].version) } : null;
}
