/**
 * Shared plumbing of the versioned records (approval flows and letter templates):
 * the translation of a database refusal into the contract's error code, the scope
 * of a write, and the version number of a new draft.
 */
import type { SskActorContext } from "./ssk-actor-context";

/** What a database refusal of the versioning guards means for the caller. */
export type VersionDbFailure =
  | { kind: "SELF_DECISION" }
  | { kind: "FINAL_STEP_INVALID" }
  | { kind: "VERSION_NOT_LATEST" }
  | { kind: "VERSION_IMMUTABLE" }
  | { kind: "EFFECTIVE_BEFORE_PREVIOUS"; previous: string | null }
  | { kind: "DUPLICATE_VERSION" }
  | { kind: "SCOPE_DENIED" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  detail?: string;
  constraint?: string;
};

/**
 * Reads a PostgreSQL error raised by the constraints and guards of `sql/9007` and
 * `sql/9008`. `null` for any other error, which the caller rethrows. Call it on an
 * error caught around a SAVEPOINT, so the transaction is still usable.
 */
export function classifyVersionError(error: unknown): VersionDbFailure | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const errno = String(pg.errno ?? "");
  const constraint = pg.constraint ?? "";
  const message = pg.message ?? "";
  const tag = /\[([A-Z_]+)\]/.exec(message)?.[1] ?? null;

  if (tag === "SELF_DECISION" || constraint.endsWith("_sod_check")) {
    return { kind: "SELF_DECISION" };
  }

  if (tag === "FINAL_STEP_INVALID") {
    return { kind: "FINAL_STEP_INVALID" };
  }

  if (tag === "VERSION_NOT_LATEST") {
    return { kind: "VERSION_NOT_LATEST" };
  }

  if (tag === "VERSION_IMMUTABLE" || tag === "VERSION_NOT_DRAFT") {
    return { kind: "VERSION_IMMUTABLE" };
  }

  if (tag === "EFFECTIVE_BEFORE_PREVIOUS") {
    return { kind: "EFFECTIVE_BEFORE_PREVIOUS", previous: pg.detail || null };
  }

  if (errno === "23505" && constraint.endsWith("_version_key")) {
    return { kind: "DUPLICATE_VERSION" };
  }

  // A row level security refusal of a write (42501): the scope does not reach the row.
  if (errno === "42501") {
    return { kind: "SCOPE_DENIED" };
  }

  return null;
}

/**
 * The organisation levels the caller's scope reaches, or `"all"` for the
 * all-units scope. A flow belongs to a level, so this is the reach of a flow.
 */
export async function scopeOrgLevels(
  tx: Bun.SQL,
  ctx: SskActorContext
): Promise<ReadonlySet<string> | "all"> {
  if (ctx.settings.scopeAll) {
    return "all";
  }

  if (ctx.visibility.unitIds.length === 0) {
    return new Set();
  }

  const rows = (await tx`
    SELECT DISTINCT u.org_level
    FROM awcms_ssk_units u
    WHERE u.tenant_id = ${ctx.tenantId}
      AND u.id = ANY (${ctx.visibility.unitIds as string[]}::uuid[])
  `) as { org_level: string }[];

  return new Set(rows.map((row) => row.org_level));
}

export function levelInScope(
  scope: ReadonlySet<string> | "all",
  orgLevel: string
): boolean {
  return scope === "all" || scope.has(orgLevel);
}

/** A template is the same form for the whole tenant: any scope at all reaches it. */
export function hasAnyScope(ctx: SskActorContext): boolean {
  return ctx.settings.scopeAll || ctx.visibility.unitIds.length > 0;
}

/**
 * Takes the lock that serialises two writers of one group: each draft reads the highest
 * version and writes the next one, and each logo ends the one that is in force. Released
 * at the end of the transaction.
 */
export async function lockVersionGroup(
  tx: Bun.SQL,
  kind: "policy" | "template" | "logo",
  tenantId: string,
  group: string
): Promise<void> {
  await tx`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${`ssk.${kind}:${tenantId}:${group}`}, 0)
    )
  `;
}

export function isoInstant(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return typeof value === "string" ? new Date(value).toISOString() : null;
}

/** A `date` column as `YYYY-MM-DD`, whatever shape the driver hands back. */
export function isoDay(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  return typeof value === "string" ? value.slice(0, 10) : null;
}
