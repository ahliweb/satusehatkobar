/**
 * The approval steps of a duty order as the API shows them: the steps of the round
 * under review, and the preview of the steps a submission would form (REQ-013,
 * REQ-014, REQ-015, REQ-018, REQ-040; ALG-003).
 *
 * The rule itself is not here. `awcms_ssk_approval_plan` of `sql/9016` decides which
 * steps exist, which are skipped and why, and who is planned to decide each; the
 * submission writes exactly its output, and the database refuses any other step.
 * This file reads that plan (before a submission) or the stored steps (after it) and
 * puts names on them.
 *
 * A step carries a role label and a unit name, never a person's title. The holder's
 * name comes from the profile of the account that holds the office; it is the name of
 * an official acting in an office, not personal data about a patient or an
 * applicant.
 */
import { roleLabel } from "../domain/ssk-labels";
import { resolveEffectivePolicy } from "./approval-policy-directory";
import type { ApprovalStepView } from "./duty-order-directory";
import type { SskActorContext } from "./ssk-actor-context";

type StepRow = {
  step_no: number;
  role_key: string;
  unit_name: string;
  state: string;
  skip_reason: string | null;
  capacity: string | null;
  holder_name: string | null;
  is_final: boolean | null;
  eligible: boolean | null;
};

function viewOf(row: StepRow): ApprovalStepView {
  return {
    stepNo: row.step_no,
    roleKey: row.role_key,
    roleLabel: roleLabel(row.role_key),
    unitName: row.unit_name,
    holderName: row.holder_name,
    capacity: row.capacity,
    state: row.state,
    skipReason: row.skip_reason,
    isFinal: row.is_final ?? row.role_key === "final_approver"
  };
}

/**
 * The steps of the round now under review (or the last round of a returned,
 * rejected or cancelled order), in step order. A decided step names who decided it and
 * a closed one who was planned when the round was formed. A step that is still to be
 * decided names who may decide it today: officials change after a submission, and the
 * decision reads the office again too (ALG-003; `sql/9018`). Nobody means that the
 * administrator has to appoint somebody.
 */
export async function readRoundSteps(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  roundNo: number
): Promise<ApprovalStepView[]> {
  const rows = (await tx`
    SELECT s.step_no::int AS step_no, s.role_key, o.office_name AS unit_name,
           s.state, s.skip_reason, ps.is_final,
           coalesce(dh.capacity, nh.capacity, ph.capacity) AS capacity,
           hp.display_name AS holder_name, NULL::boolean AS eligible
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = s.tenant_id AND d.id = s.duty_order_id
    JOIN awcms_ssk_units u ON u.tenant_id = s.tenant_id AND u.id = s.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
     AND ps.step_no = s.step_no
    LEFT JOIN awcms_ssk_approval_decisions dd
      ON dd.tenant_id = s.tenant_id AND dd.step_id = s.id
    LEFT JOIN awcms_ssk_office_holders dh
      ON dh.tenant_id = dd.tenant_id AND dh.id = dd.office_holder_id
    LEFT JOIN awcms_ssk_office_holders ph
      ON ph.tenant_id = s.tenant_id AND ph.id = s.planned_holder_id
     AND s.state = 'closed'
    LEFT JOIN LATERAL (
      SELECT h.tenant_user_id, h.capacity
      FROM awcms_ssk_office_holders h
      WHERE s.state IN ('open', 'waiting')
        AND h.tenant_id = s.tenant_id
        AND h.unit_id = s.unit_id AND h.role_key = s.role_key
        AND h.revoked_at IS NULL AND h.effective_from <= now()
        AND (h.effective_to IS NULL OR h.effective_to > now())
        AND h.tenant_user_id NOT IN (d.created_by, r.created_by)
        AND NOT EXISTS (
          SELECT 1 FROM awcms_ssk_duty_order_members m
          JOIN awcms_hr_employments e
            ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
          WHERE m.tenant_id = d.tenant_id AND m.duty_order_id = d.id
            AND e.tenant_user_id = h.tenant_user_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM awcms_ssk_approval_decisions od
          WHERE od.tenant_id = s.tenant_id AND od.round_id = s.round_id
            AND od.decided_by = h.tenant_user_id
        )
      ORDER BY (h.capacity = 'definitive'), h.effective_from, h.id
      LIMIT 1
    ) nh ON true
    LEFT JOIN awcms_tenant_users htu
      ON htu.tenant_id = s.tenant_id
     AND htu.id = coalesce(dh.tenant_user_id, nh.tenant_user_id,
                           ph.tenant_user_id)
    LEFT JOIN awcms_identities hi
      ON hi.tenant_id = htu.tenant_id AND hi.id = htu.identity_id
    LEFT JOIN awcms_profiles hp
      ON hp.tenant_id = hi.tenant_id AND hp.id = hi.profile_id
    WHERE s.tenant_id = ${ctx.tenantId}
      AND s.duty_order_id = ${dutyOrderId}::uuid
      AND r.round_no = ${roundNo}
    ORDER BY s.step_no
  `) as StepRow[];

  return rows.map(viewOf);
}

export type PreviewOutcome =
  | { outcome: "ok"; steps: ApprovalStepView[] }
  | { outcome: "policy_not_published" }
  | { outcome: "no_eligible_approver"; stepNo: number; roleKey: string };

/**
 * What a submission would form today, without writing anything: the flow in force
 * for the level of the order's unit and ALG-003 applied to it. Called only for an id
 * that `getDutyOrder` already returned.
 */
export async function previewApprovalSteps(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  orgLevel: string
): Promise<PreviewOutcome> {
  const today = (await tx`
    SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date)::text AS today
  `) as { today: string }[];
  const policy = await resolveEffectivePolicy(
    tx,
    ctx.tenantId,
    orgLevel,
    today[0]!.today
  );

  if (!policy) {
    return { outcome: "policy_not_published" };
  }

  const rows = (await tx`
    SELECT pl.r_step_no::int AS step_no, pl.r_role_key AS role_key,
           o.office_name AS unit_name, pl.r_state AS state,
           pl.r_skip_reason AS skip_reason, ps.is_final,
           h.capacity, hp.display_name AS holder_name,
           pl.r_eligible AS eligible
    FROM awcms_ssk_approval_plan(
      ${ctx.tenantId}::uuid, ${dutyOrderId}::uuid, ${policy.id}::uuid
    ) pl
    JOIN awcms_ssk_units u ON u.tenant_id = ${ctx.tenantId}::uuid AND u.id = pl.r_unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = ${ctx.tenantId}::uuid AND ps.policy_id = ${policy.id}::uuid
     AND ps.step_no = pl.r_step_no
    LEFT JOIN awcms_ssk_office_holders h
      ON h.tenant_id = ${ctx.tenantId}::uuid AND h.id = pl.r_holder_id
    LEFT JOIN awcms_tenant_users htu
      ON htu.tenant_id = h.tenant_id AND htu.id = h.tenant_user_id
    LEFT JOIN awcms_identities hi
      ON hi.tenant_id = htu.tenant_id AND hi.id = htu.identity_id
    LEFT JOIN awcms_profiles hp
      ON hp.tenant_id = hi.tenant_id AND hp.id = hi.profile_id
    ORDER BY pl.r_step_no
  `) as StepRow[];
  const blocked = rows.find((row) => row.eligible === false);

  if (blocked) {
    return {
      outcome: "no_eligible_approver",
      stepNo: blocked.step_no,
      roleKey: blocked.role_key
    };
  }

  return { outcome: "ok", steps: rows.map(viewOf) };
}
