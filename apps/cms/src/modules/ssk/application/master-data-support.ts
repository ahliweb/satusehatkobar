/**
 * Shared plumbing of the master data routes (units, office holders, work areas):
 * paging parameters, the capped JSON body, the `Idempotency-Key` handling, the
 * write rate limit, the step-up gate, and the translation of a database refusal
 * into the contract's error code.
 */
import {
  bodyTooLargeResponse,
  readCappedBytes
} from "../../../lib/security/request-body-limit";
import { checkRateLimit } from "../../../lib/security/rate-limit";
import { fail, jsonResponse } from "../../_shared/api-response";
import {
  computeRequestHash,
  findIdempotencyRecord,
  saveIdempotencyRecord,
  userIdempotencyActor
} from "../../_shared/idempotency";
import {
  decodeKeysetCursor,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import { requireStepUp } from "../../identity-access/application/mfa-session-assurance";
import {
  MASTER_DATA_MESSAGES,
  type FieldError,
  type Validated
} from "../domain/master-data-validation";
import { checkBodyTexts, checkText } from "../domain/text-input";

/** The largest body a master data write takes. The biggest one, 100 village codes, is about 2 KiB. */
export const MASTER_DATA_BODY_LIMIT_BYTES = 16 * 1024;

export const MASTER_DATA_PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_MASTER_DATA_PAGE_SIZE = 25;
const SEARCH_MAX_LENGTH = 100;

/**
 * PROVISIONAL technical ceiling for one signed-in person's master data writes
 * per minute. It exists so that a runaway client cannot hammer the register; it
 * is not a product decision. No value is decided by the owner, and none is
 * invented as policy here: the number is a safety margin well above what an
 * administrator types by hand, and it is listed as an open item in the S1/03
 * report so the owner can set the real one.
 */
export const MASTER_DATA_WRITE_RATE_LIMIT = {
  maxAttempts: 60,
  windowMs: 60_000
} as const;

export type ListParams = {
  search: string | null;
  limit: number;
  cursor: KeysetCursor | null;
};

/** The words of a list's `search`, `null` for none, or the 400 to answer with. */
export function readSearch(url: URL): string | null | Response {
  const { text, errors } = checkText(
    "search",
    url.searchParams.get("search") ?? ""
  );

  if (errors.length > 0) {
    return validationFailed(errors);
  }

  if (text.length > SEARCH_MAX_LENGTH) {
    return validationFailed([
      { field: "search", message: MASTER_DATA_MESSAGES.textTooLong }
    ]);
  }

  return text.trim() || null;
}

/** `search`, `limit` and `cursor` of the list operations, or the 400 to answer with. */
export function parseListParams(url: URL): ListParams | Response {
  const search = readSearch(url);
  const limitText = url.searchParams.get("limit");
  const cursorText = url.searchParams.get("cursor");

  if (search instanceof Response) {
    return search;
  }

  let limit: number = DEFAULT_MASTER_DATA_PAGE_SIZE;

  if (limitText) {
    const parsed = Number(limitText);

    if (!(MASTER_DATA_PAGE_SIZES as readonly number[]).includes(parsed)) {
      return fail(400, "VALIDATION_ERROR", "limit must be 10, 25 or 50.");
    }

    limit = parsed;
  }

  const cursor = cursorText ? decodeKeysetCursor(cursorText) : null;

  if (cursorText && !cursor) {
    return fail(400, "VALIDATION_ERROR", "cursor is not valid.");
  }

  return { search, limit, cursor };
}

/** `%` and `_` in a search term are literal characters. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export function readIdempotencyKey(request: Request): string | Response {
  const key = request.headers.get("idempotency-key");

  if (!key || key.length > 255) {
    return fail(
      400,
      "IDEMPOTENCY_REQUIRED",
      "Idempotency-Key header is required (at most 255 characters)."
    );
  }

  return key;
}

/** A 400 with the contract's `details.fields`. */
export function validationFailed(errors: readonly FieldError[]): Response {
  return fail(
    400,
    "VALIDATION_ERROR",
    "Request is invalid.",
    {},
    { fields: errors }
  );
}

/**
 * The key, then the capped and validated JSON body. The cap is the master data
 * operations' 16 KB unless the caller names a larger one (the cost lines of a duty
 * order, up to 300 rows). Every text in the body is checked first and handed on in the
 * form it is stored in (REQ-081), so no operation can forget to.
 */
export async function prepareWrite<T>(
  request: Request,
  validate: (raw: unknown) => Validated<T>,
  limitBytes: number = MASTER_DATA_BODY_LIMIT_BYTES
): Promise<{ idempotencyKey: string; input: T } | Response> {
  const idempotencyKey = readIdempotencyKey(request);

  if (idempotencyKey instanceof Response) {
    return idempotencyKey;
  }

  const read = await readCappedBytes(request, limitBytes);

  if (read.tooLarge) {
    return bodyTooLargeResponse(limitBytes);
  }

  let raw: unknown = null;

  if (read.bytes.length > 0) {
    try {
      // `fatal`: bytes that are not UTF-8 are an error, not a replacement character.
      raw = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(read.bytes)
      );
    } catch {
      return fail(400, "VALIDATION_ERROR", "Request body must be valid JSON.");
    }
  }

  const texts = checkBodyTexts(raw);
  const validation = validate(texts.value);

  if (validation.valid && texts.errors.length === 0) {
    return { idempotencyKey, input: validation.value };
  }

  // A field with a hidden character breaks its other rules because of it: one reason is enough.
  const named = new Set(texts.errors.map((error) => error.field));
  const others = validation.valid
    ? []
    : validation.errors.filter((error) => !named.has(error.field));

  return validationFailed([...texts.errors, ...others]);
}

/** `429 RATE_LIMITED` with `Retry-After`, or `null` when the person is within the ceiling. */
export function writeRateLimitRefusal(
  scope: string,
  tenantId: string,
  tenantUserId: string
): Response | null {
  const result = checkRateLimit(
    `ssk:${scope}:${tenantId}:${tenantUserId}`,
    MASTER_DATA_WRITE_RATE_LIMIT
  );

  return result.allowed
    ? null
    : fail(
        429,
        "RATE_LIMITED",
        "Too many requests. Try again shortly.",
        {},
        undefined,
        { "retry-after": String(result.retryAfterSec) }
      );
}

/**
 * The step-up gate of an accountable act (THR-003): `null` when the session holds
 * a fresh second-factor proof, otherwise the platform's `403 STEP_UP_REQUIRED`
 * (or `401` when there is no session). Nothing has been written when it refuses.
 */
export async function stepUpRefusal(
  tx: Bun.SQL,
  tenantId: string,
  tokenHash: string,
  now: Date
): Promise<Response | null> {
  const gate = await requireStepUp(tx, tenantId, tokenHash, now);

  return gate.ok ? null : gate.denied;
}

/**
 * Runs `produce` at most once per `(scope, Idempotency-Key, acting person)`: the
 * same key with the same request replays, the same key with another request is
 * `409 IDEMPOTENCY_CONFLICT`, an unseen key runs. A refusal is not stored.
 *
 * `store` picks what is kept for the replay and `replay` rebuilds the response
 * from it. Responses that name a person (the office holder register) keep only
 * the id and are rebuilt from the register on replay, because the idempotency
 * table outlives the person's own record and must not hold their name.
 */
export async function runIdempotent<TStored>(
  tx: Bun.SQL,
  input: {
    tenantId: string;
    scope: string;
    idempotencyKey: string;
    actorTenantUserId: string;
    requestPayload: unknown;
    produce: () => Promise<
      { status: number; data: unknown; stored: TStored } | Response
    >;
    replay: (status: number, stored: TStored) => Promise<Response>;
  }
): Promise<Response> {
  const requestHash = computeRequestHash({
    actor: input.actorTenantUserId,
    request: input.requestPayload
  });
  const actor = userIdempotencyActor(input.actorTenantUserId);
  const existing = await findIdempotencyRecord(
    tx,
    input.tenantId,
    input.scope,
    input.idempotencyKey,
    actor
  );

  if (existing) {
    if (existing.requestHash !== requestHash) {
      return fail(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was already used with a different request."
      );
    }

    return input.replay(
      existing.responseStatus,
      existing.responseBody as TStored
    );
  }

  const produced = await input.produce();

  if (produced instanceof Response) {
    return produced;
  }

  await saveIdempotencyRecord(
    tx,
    input.tenantId,
    input.scope,
    input.idempotencyKey,
    actor,
    requestHash,
    produced.status,
    produced.stored
  );

  return jsonResponse(
    { success: true as const, data: produced.data, meta: {} },
    { status: produced.status }
  );
}

/** What a database refusal of the master data guards means for the caller. */
export type MasterDataDbFailure =
  | { kind: "PARENT_NOT_ALLOWED"; allowedParents: string[] }
  | { kind: "HIERARCHY_CYCLE" }
  | { kind: "DUPLICATE_CODE" }
  | { kind: "DUPLICATE_OFFICE" }
  | { kind: "HOLDER_OVERLAP" }
  | { kind: "AREA_TAKEN" }
  | { kind: "OUTSIDE_PARENT_AREA"; villageCode: string | null }
  | { kind: "AREA_IN_USE_BY_CHILD"; villageCode: string | null }
  | { kind: "UNIT_INACTIVE" }
  | { kind: "SCOPE_DENIED" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  detail?: string;
  constraint?: string;
};

function tagOf(message: string): string | null {
  return /\[([A-Z_]+)\]/.exec(message)?.[1] ?? null;
}

/**
 * Reads a PostgreSQL error raised by the master data constraints and guards
 * (`sql/9004`, `sql/9005`). `null` for any other error, which the caller rethrows.
 * Call it on an error caught around a SAVEPOINT, so the transaction is still usable.
 */
export function classifyMasterDataError(
  error: unknown
): MasterDataDbFailure | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const errno = String(pg.errno ?? "");
  const constraint = pg.constraint ?? "";
  const message = pg.message ?? "";
  const tag = tagOf(message);

  if (errno === "23P01" && constraint.includes("definitive_overlap")) {
    return { kind: "HOLDER_OVERLAP" };
  }

  if (errno === "23505") {
    // Two open-ended definitive terms: the same overlap, caught by the older unique index.
    if (constraint === "awcms_ssk_office_holders_open_definitive_key") {
      return { kind: "HOLDER_OVERLAP" };
    }

    if (
      constraint === "awcms_ssk_units_letter_code_key" ||
      constraint === "awcms_ssk_budget_codes_code_key" ||
      constraint === "awcms_ssk_budget_codes_active_code_key"
    ) {
      return { kind: "DUPLICATE_CODE" };
    }

    if (constraint === "awcms_ssk_units_office_key") {
      return { kind: "DUPLICATE_OFFICE" };
    }

    if (constraint.includes("puskesmas_village")) {
      return { kind: "AREA_TAKEN" };
    }
  }

  if (tag === "PARENT_NOT_ALLOWED") {
    return {
      kind: "PARENT_NOT_ALLOWED",
      allowedParents: (pg.detail ?? "")
        .split(",")
        .filter((part) => part.length > 0)
    };
  }

  if (tag === "HIERARCHY_CYCLE") {
    return { kind: "HIERARCHY_CYCLE" };
  }

  if (tag === "OUTSIDE_PARENT_AREA") {
    return { kind: "OUTSIDE_PARENT_AREA", villageCode: pg.detail || null };
  }

  if (tag === "AREA_IN_USE_BY_CHILD") {
    return { kind: "AREA_IN_USE_BY_CHILD", villageCode: pg.detail || null };
  }

  if (tag === "UNIT_INACTIVE") {
    return { kind: "UNIT_INACTIVE" };
  }

  // A row level security refusal of a write (42501): the scope does not reach the row.
  if (errno === "42501") {
    return { kind: "SCOPE_DENIED" };
  }

  return null;
}

/** Rebuilds the stored success envelope of a replayed write. */
export function replayJson(status: number, data: unknown): Response {
  return jsonResponse({ success: true as const, data, meta: {} }, { status });
}

export function notFound(): Response {
  return fail(404, "NOT_FOUND", "Resource not found.");
}

export function accessDenied(): Response {
  return fail(403, "ACCESS_DENIED", "You are not authorised to do this.");
}
