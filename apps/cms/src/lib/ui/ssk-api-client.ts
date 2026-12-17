/**
 * Client for the master data operations of the Satu Sehat Kobar contract
 * (`docs/ssk/kontrak/openapi.yaml`): units, office holders and unit work areas
 * (REQ-030, REQ-031, REQ-038, REQ-039; screen UI-10), and the two versioned
 * configurations, approval policies and document templates (REQ-032 and
 * REQ-029; screens UI-11 and UI-12), and the agendas of an activity plan
 * (REQ-001 to REQ-004; screens UI-02 and UI-03).
 *
 * ## One small module, one base URL
 *
 * Every call goes to `${baseUrl}/api/v1/ssk/...`. The base URL is empty by
 * default (same origin, cookie session), and a development run or a test points
 * it at the contract mock (the repository-root mock `tools/ssk/mock.ts`) instead. Nothing here knows about
 * the server implementation: it speaks only the shapes the contract declares, so
 * the same client works against the mock (slice S1/02) and the real routes
 * (slices S1/03 and S1/04).
 *
 * ## Step-up
 *
 * `sskOfficeHolderAssign`, `sskOfficeHolderRevoke`, `sskApprovalPolicyPublish`
 * and `sskTemplatePublish` are step-up operations. When
 * one answers `STEP_UP_REQUIRED` and the caller supplied `askStepUpCode`, the
 * client asks for the authenticator code, verifies it at the platform endpoint
 * `POST /api/v1/auth/mfa/step-up` and sends the SAME request again once, with
 * the same `Idempotency-Key` (the key is derived from the request, so a replay
 * of a stored result is safe). A cancelled prompt or a refused code is a failure
 * value (`STEP_UP_CANCELLED`, `STEP_UP_FAILED`), and nothing has been written.
 *
 * Mutations go through `sendJsonRequest` of `admin-form-client.ts`, the one
 * mutation core of this app. Reads use a plain `fetch` because the core only
 * sends mutations. Neither throws: a failure is a value.
 */
import {
  sendJson,
  sendJsonRequest,
  type JsonMutationMethod
} from "./admin-form-client";
import { createIdempotencyKeySource } from "./admin-idempotency-key";
import { STEP_UP_CANCELLED, STEP_UP_FAILED } from "./commerce-stepup-client";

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

export type SskPolicyStepUnitSource =
  "own_unit" | "parent_unit" | "institution";
export const SSK_POLICY_UNIT_SOURCES: readonly SskPolicyStepUnitSource[] = [
  "own_unit",
  "parent_unit",
  "institution"
];

export type SskPolicyStepCondition = "always" | "has_cost" | "from_subunit";
export const SSK_POLICY_CONDITIONS: readonly SskPolicyStepCondition[] = [
  "always",
  "has_cost",
  "from_subunit"
];

/**
 * The offices a policy step may name. `commitment_officer` is in the contract's
 * `RoleKey` but cannot be appointed yet (the register stores five offices), so a
 * step that names it could never find a decider; the form does not offer it.
 */
export const SSK_POLICY_STEP_ROLES: readonly SskRoleKey[] = [
  "unit_head",
  "secretary",
  "admin_head",
  "finance_verifier",
  "final_approver"
];

/** The most steps a policy takes (`PolicyWrite.steps.maxItems`). */
export const SSK_POLICY_MAX_STEPS = 10;

export type SskPolicyStep = {
  stepNo: number;
  roleKey: SskRoleKey;
  unitSource: SskPolicyStepUnitSource;
  condition: SskPolicyStepCondition;
  isFinal: boolean;
  /** Working days a step may wait before it is marked late; null means the default. */
  maxWaitWorkDays: number | null;
};

export type SskVersionStatus = "draft" | "published" | "retired";

export type SskPolicy = {
  id: string;
  orgLevel: SskOrgLevel;
  version: number;
  status: SskVersionStatus;
  effectiveFrom: string | null;
  /** true when the reader drafted this version; the drafter cannot publish it (SOD-05). */
  draftedByMe: boolean;
  steps: SskPolicyStep[];
};

export type SskPolicyWrite = {
  orgLevel: SskOrgLevel;
  steps: SskPolicyStep[];
};

export type SskDocumentType = "st" | "spd";
export const SSK_DOCUMENT_TYPES: readonly SskDocumentType[] = ["st", "spd"];

export type SskTemplateBlockKind =
  | "letterhead"
  | "heading"
  | "text"
  | "field"
  | "members"
  | "destinations"
  | "itinerary"
  | "initials"
  | "signature";
export const SSK_TEMPLATE_BLOCK_KINDS: readonly SskTemplateBlockKind[] = [
  "letterhead",
  "heading",
  "text",
  "field",
  "members",
  "destinations",
  "itinerary",
  "initials",
  "signature"
];

/**
 * The closed list of values a `field` block may name
 * (`TemplateBlock.placeholder` of the contract). `tests/ssk-template-blocks.test.ts`
 * holds it equal to the contract.
 */
export const SSK_TEMPLATE_PLACEHOLDERS = [
  "document.number",
  "document.date",
  "document.place",
  "unit.name",
  "unit.address",
  "duty_order.basis",
  "duty_order.purpose",
  "duty_order.location",
  "duty_order.starts_on",
  "duty_order.ends_on",
  "signer.name",
  "signer.title",
  "signer.rank",
  "signer.employee_number"
] as const;
export type SskTemplatePlaceholder = (typeof SSK_TEMPLATE_PLACEHOLDERS)[number];

export type SskTemplateBlock = {
  kind: SskTemplateBlockKind;
  text?: string;
  placeholder?: SskTemplatePlaceholder;
};

export type SskTemplate = {
  id: string;
  documentType: SskDocumentType;
  version: number;
  status: SskVersionStatus;
  legalBasis: string;
  signerTitle: string | null;
  effectiveFrom: string | null;
  /** true when the reader drafted this version; the drafter cannot publish it (SOD-06). */
  draftedByMe: boolean;
  blocks: SskTemplateBlock[];
};

export type SskTemplateWrite = {
  documentType: SskDocumentType;
  legalBasis: string;
  signerTitle?: string | null;
  blocks: SskTemplateBlock[];
};

export type SskAgendaStatus =
  "draft" | "proposed" | "confirmed" | "cancelled" | "completed";
export const SSK_AGENDA_STATUSES: readonly SskAgendaStatus[] = [
  "draft",
  "proposed",
  "confirmed",
  "cancelled",
  "completed"
];

/** `UnitRef` of the contract: the unit an agenda belongs to. */
export type SskUnitRef = {
  id: string;
  name: string;
  orgLevel: SskOrgLevel;
  letterCode: string;
};

export type SskAgenda = {
  id: string;
  unit: SskUnitRef;
  title: string;
  description: string | null;
  /** An instant in UTC (`2027-02-08T01:00:00Z`); the screens show it in WIB. */
  startsAt: string;
  endsAt: string;
  locationText: string;
  regionCode: string | null;
  status: SskAgendaStatus;
  /** Duty orders of this agenda that are not rejected, cancelled or revoked. */
  activeDutyOrders: number;
  /** true when the reader created the agenda (SOD-07: its creator does not confirm it). */
  createdByMe: boolean;
  rowVersion: number;
};

export type SskAgendaWrite = {
  unitId: string;
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
  locationText: string;
  regionCode?: string | null;
  rowVersion?: number;
};

export type SskAgendaListQuery = {
  search?: string;
  cursor?: string;
  limit?: string;
  status?: string;
  /** A calendar day (`2027-02-01`) in WIB: the agenda ends on or after it. */
  from?: string;
  /** A calendar day in WIB: the agenda starts on or before it. */
  to?: string;
};

export type SskPage<T> = { items: T[]; nextCursor: string | null };

/** `OfficeCandidate` of the contract: an office that can still be registered as a unit. */
export type SskOfficeCandidate = {
  officeId: string;
  code: string;
  name: string;
  parentUnitId: string | null;
  parentUnitName: string | null;
};

/** `AccountCandidate` of the contract: an active account, by name only. */
export type SskAccountCandidate = { tenantUserId: string; name: string };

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
  /**
   * Asks the person for an authenticator code (a native dialog) and resolves with
   * it, or `null` when they cancel. Without it a step-up refusal is returned as is.
   */
  askStepUpCode?: () => Promise<string | null>;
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

  async function send<T>(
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

  async function write<T>(
    method: JsonMutationMethod,
    path: string,
    body: unknown,
    options_: { stepUp?: boolean } = {}
  ): Promise<SskApiResult<T>> {
    const first = await send<T>(method, path, body);

    if (
      first.ok ||
      first.code !== "STEP_UP_REQUIRED" ||
      !options_.stepUp ||
      !options.askStepUpCode
    ) {
      return first;
    }

    const code = await options.askStepUpCode();

    if (code === null) {
      return { ok: false, code: STEP_UP_CANCELLED, details: null };
    }

    // The platform endpoint, not an SSK operation: it raises the session to
    // `aal2` and stamps the step-up time that the SSK route then checks.
    const verified = await sendJson("POST", `${base}/api/v1/auth/mfa/step-up`, {
      code
    });

    if (!verified.ok) {
      return {
        ok: false,
        code: STEP_UP_FAILED,
        details: { reason: verified.errorCode }
      };
    }

    return send<T>(method, path, body);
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
      write<SskOfficeHolder>("POST", "/office-holders", body, {
        stepUp: true
      }),
    revokeOfficeHolder: (officeHolderId: string, reason: string) =>
      write<SskOfficeHolder>(
        "POST",
        `/office-holders/${encodeURIComponent(officeHolderId)}/revoke`,
        { reason },
        { stepUp: true }
      ),
    /** `sskOfficeSearch`: offices not yet registered as units, within the caller's scope. */
    searchOffices: (query?: { search?: string; limit?: string }) =>
      read<{ items: SskOfficeCandidate[] }>("/offices", compact(query)),
    /** `sskAccountSearch`: active accounts by name; `search` is required, 2 characters or more. */
    searchAccounts: (query: { search: string; limit?: string }) =>
      read<{ items: SskAccountCandidate[] }>("/accounts", compact(query)),
    listApprovalPolicies: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
    }) => read<SskPage<SskPolicy>>("/approval-policies", compact(query)),
    createApprovalPolicy: (body: SskPolicyWrite) =>
      write<SskPolicy>("POST", "/approval-policies", body),
    publishApprovalPolicy: (policyId: string, effectiveFrom: string) =>
      write<SskPolicy>(
        "POST",
        `/approval-policies/${encodeURIComponent(policyId)}/publish`,
        { effectiveFrom },
        { stepUp: true }
      ),
    listTemplates: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
    }) => read<SskPage<SskTemplate>>("/document-templates", compact(query)),
    createTemplate: (body: SskTemplateWrite) =>
      write<SskTemplate>("POST", "/document-templates", body),
    publishTemplate: (templateId: string, effectiveFrom: string) =>
      write<SskTemplate>(
        "POST",
        `/document-templates/${encodeURIComponent(templateId)}/publish`,
        { effectiveFrom },
        { stepUp: true }
      ),
    listAgendas: (query?: SskAgendaListQuery) =>
      read<SskPage<SskAgenda>>("/agendas", compact(query)),
    getAgenda: (agendaId: string) =>
      read<SskAgenda>(`/agendas/${encodeURIComponent(agendaId)}`),
    createAgenda: (body: SskAgendaWrite) =>
      write<SskAgenda>("POST", "/agendas", body),
    updateAgenda: (agendaId: string, body: SskAgendaWrite) =>
      write<SskAgenda>(
        "PATCH",
        `/agendas/${encodeURIComponent(agendaId)}`,
        body
      ),
    proposeAgenda: (agendaId: string, rowVersion: number) =>
      write<SskAgenda>(
        "POST",
        `/agendas/${encodeURIComponent(agendaId)}/propose`,
        { rowVersion }
      ),
    confirmAgenda: (agendaId: string, rowVersion: number) =>
      write<SskAgenda>(
        "POST",
        `/agendas/${encodeURIComponent(agendaId)}/confirm`,
        { rowVersion }
      ),
    returnAgenda: (agendaId: string, rowVersion: number, reason: string) =>
      write<SskAgenda>(
        "POST",
        `/agendas/${encodeURIComponent(agendaId)}/return`,
        { rowVersion, reason }
      ),
    cancelAgenda: (agendaId: string, rowVersion: number, reason: string) =>
      write<SskAgenda>(
        "POST",
        `/agendas/${encodeURIComponent(agendaId)}/cancel`,
        { rowVersion, reason }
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
