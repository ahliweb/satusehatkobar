/**
 * Client for the master data operations of the Satu Sehat Kobar contract
 * (`docs/ssk/kontrak/openapi.yaml`): units, office holders and unit work areas
 * (REQ-030, REQ-031, REQ-038, REQ-039; screen UI-10).
 *
 * ## One small module, one base URL
 *
 * Every call goes to `${baseUrl}/api/v1/ssk/...`. The base URL is empty by
 * default (same origin, cookie session), and a development run or a test points
 * it at the contract mock (the repository-root mock `tools/ssk/mock.ts`) instead. Nothing here knows about
 * the server implementation: it speaks only the shapes the contract declares, so
 * the same client works against the mock now and the real routes later
 * (slice S1/04).
 *
 * Mutations go through `sendJsonRequest` of `admin-form-client.ts`, the one
 * mutation core of this app. Reads use a plain `fetch` because the core only
 * sends mutations. Neither throws: a failure is a value.
 */
import { sendJsonRequest, type JsonMutationMethod } from "./admin-form-client";
import { createIdempotencyKeySource } from "./admin-idempotency-key";

export type SskUnitKind =
  | "dinas"
  | "sekretariat"
  | "subbagian"
  | "bidang"
  | "puskesmas"
  | "tata_usaha_puskesmas"
  | "klaster"
  | "pustu"
  | "poskesdes"
  | "rumah_sakit"
  | "subbagian_tu_rs"
  | "seksi_rs"
  | "instalasi_farmasi"
  | "laboratorium_kesehatan"
  | "subbagian_tu_uptd";

export const SSK_UNIT_KINDS: readonly SskUnitKind[] = [
  "dinas",
  "sekretariat",
  "subbagian",
  "bidang",
  "puskesmas",
  "tata_usaha_puskesmas",
  "klaster",
  "pustu",
  "poskesdes",
  "rumah_sakit",
  "subbagian_tu_rs",
  "seksi_rs",
  "instalasi_farmasi",
  "laboratorium_kesehatan",
  "subbagian_tu_uptd"
];

export type SskOrgLevel = "dinas" | "puskesmas" | "rumah_sakit" | "uptd";
export const SSK_ORG_LEVELS: readonly SskOrgLevel[] = [
  "dinas",
  "puskesmas",
  "rumah_sakit",
  "uptd"
];

export type SskRoleKey =
  | "unit_head"
  | "secretary"
  | "admin_head"
  | "finance_verifier"
  | "final_approver"
  | "commitment_officer";
export const SSK_ROLE_KEYS: readonly SskRoleKey[] = [
  "unit_head",
  "secretary",
  "admin_head",
  "finance_verifier",
  "final_approver",
  "commitment_officer"
];

export type SskCapacity = "definitive" | "acting_vacant" | "acting_absent";
export const SSK_CAPACITIES: readonly SskCapacity[] = [
  "definitive",
  "acting_vacant",
  "acting_absent"
];

export type SskUnit = {
  id: string;
  officeId: string;
  parentUnitId: string | null;
  name: string;
  unitKind: SskUnitKind;
  orgLevel: SskOrgLevel;
  letterCode: string;
  letterheadAddress: string | null;
  letterheadContact: string | null;
  status: "active" | "inactive";
  rowVersion: number;
};

export type SskUnitWrite = {
  officeId: string;
  unitKind: SskUnitKind;
  orgLevel: SskOrgLevel;
  letterCode: string;
  letterheadAddress?: string | null;
  letterheadContact?: string | null;
  status?: "active" | "inactive";
  rowVersion?: number;
};

export type SskOfficeHolder = {
  id: string;
  unitId: string;
  unitName: string;
  roleKey: SskRoleKey;
  roleLabel: string;
  tenantUserId: string;
  holderName: string;
  capacity: SskCapacity;
  decreeRef: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  revokedAt: string | null;
};

export type SskOfficeHolderWrite = {
  unitId: string;
  roleKey: SskRoleKey;
  tenantUserId: string;
  capacity: SskCapacity;
  decreeRef: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
};

export type SskServiceAreas = {
  unitId: string;
  villages: { code: string; name: string }[];
  rowVersion: number;
};

export type SskPage<T> = { items: T[]; nextCursor: string | null };

export type SskApiFailure = {
  ok: false;
  /** The contract's stable error code; clients branch on it, never on the message. */
  code: string;
  details: Record<string, unknown> | null;
};
export type SskApiResult<T> = { ok: true; data: T } | SskApiFailure;

export type SskApiOptions = {
  /** Empty for same origin. A test or a development run passes the mock's origin. */
  baseUrl?: string;
  /** Sent with every request; the mock reads `X-Mock-Error` here. */
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
};

type Envelope = {
  success?: boolean;
  data?: unknown;
  error?: { code?: string; details?: unknown };
};

function failure(envelope: Envelope | null, fallback: string): SskApiFailure {
  const details = envelope?.error?.details;

  return {
    ok: false,
    code: envelope?.error?.code ?? fallback,
    details:
      details && typeof details === "object"
        ? (details as Record<string, unknown>)
        : null
  };
}

export function createSskApi(options: SskApiOptions = {}) {
  const base = (options.baseUrl ?? "").replace(/\/+$/, "");
  const extra = options.headers ?? {};
  const doFetch = options.fetchImpl ?? ((...args) => fetch(...args));
  // One key per distinct request body: pressing Save again after a lost
  // response replays instead of repeating (admin-idempotency-key.ts).
  const keyFor = createIdempotencyKeySource();

  async function read<T>(path: string, query?: Record<string, string>) {
    const search = new URLSearchParams(query ?? {}).toString();

    try {
      const response = await doFetch(
        `${base}/api/v1/ssk${path}${search ? `?${search}` : ""}`,
        { credentials: "same-origin", headers: { ...extra } }
      );
      const envelope = (await response
        .json()
        .catch(() => null)) as Envelope | null;

      if (response.ok && envelope?.success === true) {
        return { ok: true, data: envelope.data as T } as SskApiResult<T>;
      }

      return failure(envelope, "REQUEST_FAILED");
    } catch {
      return failure(null, "NETWORK_ERROR");
    }
  }

  async function write<T>(
    method: JsonMutationMethod,
    path: string,
    body: unknown
  ): Promise<SskApiResult<T>> {
    const result = await sendJsonRequest(
      method,
      `${base}/api/v1/ssk${path}`,
      body,
      { ...extra, "Idempotency-Key": keyFor({ method, path, body }) }
    );

    if (result.ok) {
      return { ok: true, data: result.payload?.data as T };
    }

    return failure(result.payload, result.errorCode ?? "REQUEST_FAILED");
  }

  return {
    listUnits: (query?: { search?: string; cursor?: string; limit?: string }) =>
      read<SskPage<SskUnit>>("/units", compact(query)),
    createUnit: (body: SskUnitWrite) => write<SskUnit>("POST", "/units", body),
    updateUnit: (unitId: string, body: SskUnitWrite) =>
      write<SskUnit>("PATCH", `/units/${encodeURIComponent(unitId)}`, body),
    listOfficeHolders: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
      unitId?: string;
      activeOn?: string;
    }) => read<SskPage<SskOfficeHolder>>("/office-holders", compact(query)),
    assignOfficeHolder: (body: SskOfficeHolderWrite) =>
      write<SskOfficeHolder>("POST", "/office-holders", body),
    revokeOfficeHolder: (officeHolderId: string, reason: string) =>
      write<SskOfficeHolder>(
        "POST",
        `/office-holders/${encodeURIComponent(officeHolderId)}/revoke`,
        { reason }
      ),
    getServiceAreas: (unitId: string) =>
      read<SskServiceAreas>(
        `/units/${encodeURIComponent(unitId)}/service-areas`
      ),
    replaceServiceAreas: (
      unitId: string,
      body: { villageCodes: string[]; rowVersion: number }
    ) =>
      write<SskServiceAreas>(
        "PUT",
        `/units/${encodeURIComponent(unitId)}/service-areas`,
        body
      )
  };
}

export type SskApi = ReturnType<typeof createSskApi>;

function compact(
  query: Record<string, string | undefined> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value) out[key] = value;
  }

  return out;
}
