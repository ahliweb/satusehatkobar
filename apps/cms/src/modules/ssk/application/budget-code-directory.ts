/**
 * The shared list of funding sources and account codes (REQ-079): reading it, filling it
 * from the dinas, and checking the codes of cost lines against it.
 *
 * Every SSK user of the tenant reads the whole list. Only a request whose scope holds a
 * unit of the dinas writes it: checked here first, so that the caller gets the contract's
 * answer, and again by the policies of `sql/9032`, which use the same expression.
 */
import type { FieldError } from "../domain/master-data-validation";
import {
  BUDGET_CODES_PER_KIND_MAX,
  unlistedBudgetCodes,
  type BudgetCodeKind,
  type BudgetCodeUpdateInput,
  type BudgetCodeWriteInput
} from "../domain/budget-code-validation";
import { classifyMasterDataError } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";

export type BudgetCodeView = {
  id: string;
  kind: BudgetCodeKind;
  code: string;
  name: string;
  status: "active" | "inactive";
  rowVersion: number;
};

type Row = {
  id: string;
  kind: BudgetCodeKind;
  code: string;
  name: string;
  status: "active" | "inactive";
  row_version: number;
};

function toView(row: Row): BudgetCodeView {
  return {
    id: row.id,
    kind: row.kind,
    code: row.code,
    name: row.name,
    status: row.status,
    rowVersion: row.row_version
  };
}

/** Funding sources first, then account codes, each by code; inactive entries included. */
export async function listBudgetCodes(
  tx: Bun.SQL,
  ctx: SskActorContext
): Promise<BudgetCodeView[]> {
  const rows = (await tx`
    SELECT c.id, c.kind, c.code, c.name, c.status, c.row_version
    FROM awcms_ssk_budget_codes c
    WHERE c.tenant_id = ${ctx.tenantId}
    ORDER BY c.kind DESC, lower(c.code) COLLATE "C", c.code COLLATE "C"
  `) as Row[];

  return rows.map(toView);
}

/** May the present request fill the list? True when its scope holds a unit of the dinas. */
export async function mayManageBudgetCodes(tx: Bun.SQL): Promise<boolean> {
  const [row] = (await tx`
    SELECT 'dinas' = ANY (awcms_ssk_scope_org_levels()) AS may
  `) as { may: boolean }[];

  return row!.may;
}

export type CreateBudgetCodeOutcome =
  | { outcome: "ok"; entry: BudgetCodeView }
  | { outcome: "duplicate_code" }
  | { outcome: "list_full" }
  | { outcome: "scope_denied" };

export async function createBudgetCode(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: BudgetCodeWriteInput
): Promise<CreateBudgetCodeOutcome> {
  if (!(await mayManageBudgetCodes(tx))) {
    return { outcome: "scope_denied" };
  }

  // Two entries added at the same moment may pass this together; the limit is technical.
  const [stored] = (await tx`
    SELECT count(*)::int AS n FROM awcms_ssk_budget_codes
    WHERE tenant_id = ${ctx.tenantId} AND kind = ${input.kind}
  `) as { n: number }[];

  if (stored!.n >= BUDGET_CODES_PER_KIND_MAX) {
    return { outcome: "list_full" };
  }

  try {
    const [row] = (await tx.savepoint(
      (sp) => sp`
        INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
        VALUES (${ctx.tenantId}, ${input.kind}, ${input.code}, ${input.name},
                ${ctx.actorId}::uuid)
        RETURNING id, kind, code, name, status, row_version
      `
    )) as Row[];

    return { outcome: "ok", entry: toView(row!) };
  } catch (error) {
    // tx-swallow-ok: the failed INSERT ran in a savepoint; a code that is taken is an answer.
    if (classifyMasterDataError(error)?.kind === "DUPLICATE_CODE") {
      return { outcome: "duplicate_code" };
    }

    throw error;
  }
}

export type UpdateBudgetCodeOutcome =
  | { outcome: "ok"; entry: BudgetCodeView }
  | { outcome: "duplicate_code" }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "scope_denied" };

export async function updateBudgetCode(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  id: string,
  input: BudgetCodeUpdateInput
): Promise<UpdateBudgetCodeOutcome> {
  if (!(await mayManageBudgetCodes(tx))) {
    return { outcome: "scope_denied" };
  }

  try {
    const [row] = (await tx.savepoint(
      (sp) => sp`
        UPDATE awcms_ssk_budget_codes
        SET name = ${input.name}, status = ${input.status}, row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${id}::uuid
          AND row_version = ${input.rowVersion}
        RETURNING id, kind, code, name, status, row_version
      `
    )) as Row[];

    if (row) {
      return { outcome: "ok", entry: toView(row) };
    }
  } catch (error) {
    // tx-swallow-ok: the failed UPDATE ran in a savepoint; an entry whose code is active
    // in another letter case stays off, which is an answer.
    if (classifyMasterDataError(error)?.kind === "DUPLICATE_CODE") {
      return { outcome: "duplicate_code" };
    }

    throw error;
  }

  const known = (await tx`
    SELECT 1 FROM awcms_ssk_budget_codes
    WHERE tenant_id = ${ctx.tenantId} AND id = ${id}::uuid
  `) as unknown[];

  return { outcome: known.length > 0 ? "stale" : "not_found" };
}

/** The cost lines that name a code which is not active on the list now, field by field. */
export async function findUnlistedCodes(
  tx: Bun.SQL,
  tenantId: string,
  lines: readonly { fundingSource: string; accountCode: string | null }[]
): Promise<FieldError[]> {
  if (lines.length === 0) {
    return [];
  }

  const listed = (await tx`
    SELECT c.kind, c.code FROM awcms_ssk_budget_codes c
    WHERE c.tenant_id = ${tenantId} AND c.status = 'active'
  `) as { kind: BudgetCodeKind; code: string }[];

  return unlistedBudgetCodes(lines, listed);
}
