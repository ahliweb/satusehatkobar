/**
 * The letter templates, version by version (REQ-029): the form of the duty letter
 * (ST) and of the travel order (SPD).
 *
 * A template is a VERSION: a draft is written, another administrator publishes it
 * with a first day of effect, and from then on it never changes (the database
 * refuses it, `sql/9008`). A letter is issued with the version in force on its date
 * and keeps it; a later version applies only to letters dated after its day.
 *
 * The body is a list of structured blocks, never markup (THR-013): text with angle
 * brackets is refused here and again by the database.
 *
 * A template is the same form for the whole tenant, so any scope of the read
 * permission reaches every version of it.
 */
import {
  encodeKeysetCursor,
  keysetCursorCreatedAtSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import type {
  TemplateBlockInput,
  TemplateWriteInput
} from "../domain/version-validation";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";
import {
  classifyVersionError,
  hasAnyScope,
  lockVersionGroup,
  type VersionDbFailure
} from "./version-support";

export type DocumentTemplateView = {
  id: string;
  documentType: string;
  version: number;
  status: string;
  legalBasis: string;
  signerTitle: string | null;
  effectiveFrom: string | null;
  draftedByMe: boolean;
  blocks: TemplateBlockInput[];
};

type TemplateRow = {
  id: string;
  document_type: string;
  version: number;
  status: string;
  legal_basis: string;
  signer_title: string | null;
  effective_day: string | null;
  created_by: string;
  body: unknown;
  created_at_cursor?: string;
};

function blocksOf(body: unknown): TemplateBlockInput[] {
  const parsed = typeof body === "string" ? JSON.parse(body) : body;

  return Array.isArray(parsed) ? (parsed as TemplateBlockInput[]) : [];
}

function toView(row: TemplateRow, actorId: string): DocumentTemplateView {
  return {
    id: row.id,
    documentType: row.document_type,
    version: Number(row.version),
    status: row.status,
    legalBasis: row.legal_basis,
    signerTitle: row.signer_title,
    effectiveFrom: row.effective_day,
    draftedByMe: row.created_by === actorId,
    blocks: blocksOf(row.body)
  };
}

const TEMPLATE_COLUMNS = (tx: Bun.SQL) => tx`
  t.id, t.document_type, t.version, t.status, t.legal_basis, t.signer_title,
  t.created_by, t.body,
  to_char(t.effective_from, 'YYYY-MM-DD') AS effective_day
`;

export type DocumentTemplateFilters = { search: string | null; limit: number };

export async function listDocumentTemplates(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: DocumentTemplateFilters,
  cursor: KeysetCursor | null
): Promise<{ items: DocumentTemplateView[]; nextCursor: string | null }> {
  if (!hasAnyScope(ctx)) {
    return { items: [], nextCursor: null };
  }

  const searchLike = filters.search ? likePattern(filters.search) : null;
  const cursorCreatedAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;

  const rows = (await tx`
    SELECT ${TEMPLATE_COLUMNS(tx)},
           ${tx.unsafe(keysetCursorCreatedAtSql("t"))} AS created_at_cursor
    FROM awcms_ssk_document_templates t
    WHERE t.tenant_id = ${ctx.tenantId}
      AND (${searchLike}::text IS NULL
           OR t.document_type ILIKE ${searchLike}::text ESCAPE '\\'
           OR t.legal_basis ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorCreatedAt}::timestamptz IS NULL
           OR (t.created_at, t.id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY t.created_at DESC, t.id DESC
    LIMIT ${filters.limit + 1}
  `) as TemplateRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];

  return {
    items: page.map((row) => toView(row, ctx.actorId)),
    nextCursor:
      rows.length > filters.limit && last?.created_at_cursor
        ? encodeKeysetCursor(last.created_at_cursor, last.id)
        : null
  };
}

/** One version with no scope filter: for the row a write just made or an id the caller already proved. */
export async function readDocumentTemplate(
  tx: Bun.SQL,
  tenantId: string,
  actorId: string,
  templateId: string
): Promise<DocumentTemplateView | null> {
  const rows = (await tx`
    SELECT ${TEMPLATE_COLUMNS(tx)}
    FROM awcms_ssk_document_templates t
    WHERE t.tenant_id = ${tenantId} AND t.id = ${templateId}::uuid
  `) as TemplateRow[];

  return rows[0] ? toView(rows[0], actorId) : null;
}

export type CreateTemplateOutcome =
  | { outcome: "ok"; template: DocumentTemplateView }
  | { outcome: "scope_denied" };

export async function createDocumentTemplate(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: TemplateWriteInput
): Promise<CreateTemplateOutcome> {
  if (!hasAnyScope(ctx)) {
    return { outcome: "scope_denied" };
  }

  await lockVersionGroup(tx, "template", ctx.tenantId, input.documentType);

  let id: string | null = null;
  let failure: VersionDbFailure | null = null;

  try {
    id = await tx.savepoint(async (sp) => {
      const created = (await sp`
        INSERT INTO awcms_ssk_document_templates (
          tenant_id, document_type, version, body, legal_basis, signer_title,
          created_by
        )
        SELECT ${ctx.tenantId}, ${input.documentType},
               coalesce(max(t.version), 0) + 1,
               ${input.blocks}::jsonb, ${input.legalBasis},
               ${input.signerTitle}, ${ctx.actorId}::uuid
        FROM awcms_ssk_document_templates t
        WHERE t.tenant_id = ${ctx.tenantId}
          AND t.document_type = ${input.documentType}
        RETURNING id
      `) as { id: string }[];

      return created[0]!.id;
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

  const template = await readDocumentTemplate(
    tx,
    ctx.tenantId,
    ctx.actorId,
    id
  );

  if (!template) {
    throw new Error("ssk: the template draft just written cannot be read");
  }

  return { outcome: "ok", template };
}

export type PublishTemplateOutcome =
  | { outcome: "ok"; template: DocumentTemplateView }
  | { outcome: "not_found" }
  | { outcome: "self_decision" }
  | { outcome: "state_conflict" }
  | { outcome: "effective_before_today" }
  | { outcome: "effective_before_previous"; previous: string | null }
  | { outcome: "scope_denied" };

export async function publishDocumentTemplate(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  templateId: string,
  effectiveFrom: string,
  today: string
): Promise<PublishTemplateOutcome> {
  const rows = (await tx`
    SELECT ${TEMPLATE_COLUMNS(tx)}
    FROM awcms_ssk_document_templates t
    WHERE t.tenant_id = ${ctx.tenantId} AND t.id = ${templateId}::uuid
  `) as TemplateRow[];
  const row = rows[0];

  // A template outside the caller's scope answers like one that does not exist.
  if (!row || !hasAnyScope(ctx)) {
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
        UPDATE awcms_ssk_document_templates
        SET status = 'published',
            effective_from = ${effectiveFrom}::date,
            published_by = ${ctx.actorId}::uuid,
            published_at = now()
        WHERE tenant_id = ${ctx.tenantId} AND id = ${templateId}::uuid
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

  const template = await readDocumentTemplate(
    tx,
    ctx.tenantId,
    ctx.actorId,
    templateId
  );

  return template ? { outcome: "ok", template } : { outcome: "not_found" };
}

/**
 * The template in force for a letter type on a day: the published one with the
 * latest first day not after it, the highest version on a tie. `null` when none is
 * in force. A letter is issued with the version in force on its date and keeps it.
 *
 * Runs inside an actor context like every read of these tables: with no acting
 * user the database returns nothing.
 */
export async function resolveEffectiveTemplate(
  tx: Bun.SQL,
  tenantId: string,
  documentType: string,
  onDay: string
): Promise<{ id: string; version: number } | null> {
  const rows = (await tx`
    SELECT t.id, t.version
    FROM awcms_ssk_document_templates t
    WHERE t.tenant_id = ${tenantId}
      AND t.document_type = ${documentType}
      AND t.status = 'published'
      AND t.effective_from <= ${onDay}::date
    ORDER BY t.effective_from DESC, t.version DESC
    LIMIT 1
  `) as { id: string; version: number }[];

  return rows[0] ? { id: rows[0].id, version: Number(rows[0].version) } : null;
}
