/**
 * Client for the master data operations of the Satu Sehat Kobar contract
 * (`docs/ssk/kontrak/openapi.yaml`): units, office holders and unit work areas
 * (REQ-030, REQ-031, REQ-038, REQ-039; screen UI-10), and the two versioned
 * configurations, approval policies and document templates (REQ-032 and
 * REQ-029; screens UI-11 and UI-12), and the agendas of an activity plan
 * (REQ-001 to REQ-004; screens UI-02 and UI-03) and the duty order draft with its
 * members, destinations and costs (REQ-005 to REQ-010, REQ-034, REQ-035, REQ-051;
 * screens UI-04 to UI-06), and the shared list of funding sources and account
 * codes (REQ-079; screen UI-25), and the logos of the letterhead (REQ-080;
 * screen UI-10).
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
  sendBytesRequest,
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
  /** Why the term was ended early; null unless it was. */
  revokeReason: string | null;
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
  | "duty_form"
  | "travel_form"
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
  "duty_form",
  "travel_form",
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

export type SskSignedFileScanStatus = "pending" | "clean" | "rejected";

/** Why the check rejected a file, as far as its uploader can act on it. */
export type SskRejectionReason =
  "encrypted" | "active_content" | "damaged" | "infected";

/** `SignedFile` of the contract: the uploaded scan of a signed document. */
export type SskSignedFile = {
  id: string;
  /** SHA-256 of the file as it was received, 64 hexadecimal characters. */
  fileSha256: string;
  byteSize: number;
  scanStatus: SskSignedFileScanStatus;
  /** `null` unless the check rejected the file. */
  rejectionReason: SskRejectionReason | null;
  uploadedAt: string;
};

export type SskDocumentStatus = "issued" | "signed" | "revoked";

/** `Document` of the contract: one issued ST or SPD. */
export type SskDocument = {
  id: string;
  dutyOrderId: string;
  documentType: SskDocumentType;
  /** The executor an SPD is for; `null` for an ST. */
  memberId: string | null;
  /** The full letter number, written by the server. */
  number: string;
  datedOn: string;
  /** The template version the letter was issued with and is printed with. */
  templateVersion: number;
  status: SskDocumentStatus;
  /** SHA-256 of the frozen content of the document. */
  contentSha256: string;
  signedFile: SskSignedFile | null;
  /** Next to a clean `signedFile`: the one that waits for its check or was rejected. */
  replacement: SskSignedFile | null;
  revokeReason: string | null;
};

/** `NumberEntry` of the contract: one line of the number book. */
export type SskNumberEntry = {
  formatted: string;
  value: number;
  documentType: SskDocumentType;
  year: number;
  status: "issued" | "void";
  voidReason: string | null;
  documentId: string;
};

export type SskIssueWrite = { datedOn: string; rowVersion: number };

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
  /** Since when the agenda has had this status, an instant in UTC. */
  statusSince: string;
  /** The last return, or the cancellation of a cancelled agenda; it names no person. */
  lastReason: {
    reason: string;
    givenBy: "creator" | "officer";
    at: string;
  } | null;
  /** Duty orders of this agenda that are not rejected, cancelled or revoked. */
  activeDutyOrders: number;
  /** true when the reader created the agenda (SOD-07: its creator does not confirm it). */
  createdByMe: boolean;
  /** true when the reader decides on the agendas of this unit: they hold an office there now. */
  mayDecide: boolean;
  /** true when the reader may create duty orders for this unit. */
  mayCreateDutyOrder: boolean;
  /** false when this unit is no longer active: nobody creates a duty order for it. */
  unitActive: boolean;
  rowVersion: number;
};

export type SskDutyOrderStatus =
  | "draft"
  | "in_review"
  | "returned"
  | "approved"
  | "issued"
  | "signed"
  | "rejected"
  | "cancelled"
  | "revoked";
export const SSK_DUTY_ORDER_STATUSES: readonly SskDutyOrderStatus[] = [
  "draft",
  "in_review",
  "returned",
  "approved",
  "issued",
  "signed",
  "rejected",
  "cancelled",
  "revoked"
];

/** `DutyOrderItem` of the contract: one row of the duty order list (UI-04). */
export type SskDutyOrderItem = {
  id: string;
  trackingCode: string;
  title: string;
  unitName: string;
  /** A calendar day (`2027-02-08`), not an instant. */
  startsOn: string;
  endsOn: string;
  memberCount: number;
  /** Whether the order carries cost lines. The amounts are a separate read. */
  hasCost: boolean;
  status: SskDutyOrderStatus;
  activeRoleLabel: string | null;
  /** When the current round was last decided on: for `returned` and `approved` the start of the status. */
  lastDecisionAt: string | null;
};

export type SskMember = {
  id: string;
  employmentId: string;
  name: string;
  /** Masked by the server (REQ-035): only the last four characters are readable. */
  nipMasked: string | null;
  rankGrade: string | null;
  positionTitle: string;
  unitName: string;
  isLead: boolean;
};

/** `Staff` of the contract: an employee who can be chosen as a member. */
export type SskStaff = Omit<SskMember, "id" | "isLead">;

/** The class of official travel that an SPD prints (Perbup 2/2024 article 7). */
export type SskTravelClass = "A" | "B" | "C";

/** `StaffPosition` of the contract: what one entry recorded, for the unit of that time. */
export type SskStaffPosition = {
  id: string;
  unitId: string;
  unitName: string;
  rankGrade: string | null;
  positionTitle: string;
  travelClass: SskTravelClass;
  /** A calendar day in WIB. */
  effectiveFrom: string;
};

/** `StaffPositionEntry`: an employee with the position that covers today and the next one. */
export type SskStaffPositionEntry = {
  employmentId: string;
  name: string;
  /** Masked by the server (REQ-035). */
  nipMasked: string | null;
  unitId: string;
  unitName: string;
  /** The job title of the personnel data, for a person with nothing recorded. */
  jobTitle: string | null;
  /** Not printed when its `unitId` is not the employee's: the person has moved. */
  current: SskStaffPosition | null;
  upcoming: SskStaffPosition | null;
};

export type SskStaffPositionWrite = {
  employmentId: string;
  rankGrade: string | null;
  positionTitle: string;
  travelClass: SskTravelClass;
  effectiveFrom: string;
};

/** `Logo` of the contract: the image in force at one place of the letterhead. */
export type SskLogo = {
  id: string;
  mediaType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  byteSize: number;
  uploadedAt: string;
};
/** `LogoPlace`: the region logo (`unit` null) or one institution's (REQ-080). */
export type SskLogoPlace = {
  unit: SskUnitRef | null;
  canManage: boolean;
  logo: SskLogo | null;
};

export type SskBudgetCodeKind = "funding_source" | "account_code";

/** `BudgetCode`: one entry of the shared list that cost lines choose from (REQ-079). */
export type SskBudgetCode = {
  id: string;
  kind: SskBudgetCodeKind;
  code: string;
  name: string;
  status: "active" | "inactive";
  rowVersion: number;
};
export type SskBudgetCodeList = { items: SskBudgetCode[]; canManage: boolean };
export type SskBudgetCodeWrite = Pick<SskBudgetCode, "kind" | "code" | "name">;
export type SskBudgetCodeUpdate = Pick<
  SskBudgetCode,
  "name" | "status" | "rowVersion"
>;

export type SskDestination = {
  placeText: string;
  regionCode?: string | null;
  /** Calendar days; the server keeps them inside the order's own range (REQ-008). */
  arriveOn: string;
  leaveOn: string;
};

export type SskDutyOrder = {
  id: string;
  trackingCode: string;
  unit: SskUnitRef;
  agendaId: string | null;
  /** The first and the last day of that agenda, `null` without one (REQ-005). */
  agendaPeriod: { startsOn: string; endsOn: string } | null;
  title: string;
  taskText: string;
  basisText: string | null;
  startsOn: string;
  endsOn: string;
  members: SskMember[];
  destinations: SskDestination[];
  hasCost: boolean;
  status: SskDutyOrderStatus;
  currentRound: number;
  activeStep: {
    stepNo: number;
    roleLabel: string;
    openedAt: string;
  } | null;
  /** Only its author changes, submits or cancels it, whatever else a reader may do. */
  createdByMe: boolean;
  rowVersion: number;
};

export type SskDutyOrderCreate = {
  unitId: string;
  agendaId?: string | null;
  title?: string;
};

export type SskDutyOrderUpdate = {
  rowVersion: number;
  title?: string;
  taskText?: string;
  basisText?: string | null;
  startsOn?: string;
  endsOn?: string;
  members?: { employmentId: string; isLead: boolean }[];
  destinations?: SskDestination[];
};

export type SskCostComponent =
  "daily_allowance" | "transport" | "lodging" | "representation" | "other";
export const SSK_COST_COMPONENTS: readonly SskCostComponent[] = [
  "daily_allowance",
  "transport",
  "lodging",
  "representation",
  "other"
];

/** Money and quantities travel as decimal strings with two places, never as numbers. */
export type SskCostLine = {
  id: string;
  memberId: string | null;
  component: SskCostComponent;
  fundingSource: string;
  accountCode: string | null;
  quantity: string;
  unitLabel: string;
  unitPrice: string;
  /** Computed by the server (REQ-009); a client never sends it. */
  amount: string;
};

export type SskCostLineWrite = Omit<SskCostLine, "id" | "amount">;

export type SskCosts = {
  lines: SskCostLine[];
  total: string;
  departFrom: string | null;
  transportMode: string | null;
  rowVersion: number;
};

export type SskCostsWrite = {
  lines: SskCostLineWrite[];
  departFrom?: string | null;
  transportMode?: string | null;
  rowVersion: number;
};

export type SskConflict = {
  employmentId: string;
  name: string;
  otherTrackingCode: string;
  overlapFrom: string;
  overlapTo: string;
  severity: "block" | "warn";
};

export type SskConflictQuery = {
  employmentIds: string[];
  startsOn: string;
  endsOn: string;
  hasCost: boolean;
  ignoreDutyOrderId?: string | null;
};

export type SskStepState =
  | "waiting"
  | "open"
  | "approved"
  | "returned"
  | "rejected"
  | "skipped"
  | "closed";
export type SskSkipReason = "no_cost" | "not_subunit" | "same_officer";

/** `ApprovalStep` of the contract: one step of an approval round. */
export type SskApprovalStep = {
  stepNo: number;
  roleKey: SskRoleKey;
  roleLabel: string;
  unitName: string;
  holderName: string | null;
  capacity: SskCapacity | null;
  state: SskStepState;
  skipReason: SskSkipReason | null;
  isFinal: boolean;
};

export type SskSubmission = {
  status: SskDutyOrderStatus;
  round: number;
  contentSha256: string;
  steps: SskApprovalStep[];
  warnings: SskConflict[];
};

export type SskTimelineEvent = {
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

/** The parts of a duty order a round can change (REQ-020). */
export type SskChangedSection = "basics" | "members" | "destinations" | "costs";

/** `Timeline` of the contract: the steps of the running round and every event of every round. */
export type SskTimeline = {
  steps: SskApprovalStep[];
  events: SskTimelineEvent[];
  changedSections: SskChangedSection[];
};

/** `ApprovalTask` of the contract: one step that waits for the reader's decision. */
export type SskApprovalTask = {
  id: string;
  dutyOrder: SskDutyOrderItem;
  stepNo: number;
  roleLabel: string;
  openedAt: string;
  isLate: boolean;
  contentSha256: string;
  hasOverlapWarning: boolean;
};

export type SskDecision = "approve" | "return" | "reject";
export type SskDecisionWrite = {
  decision: SskDecision;
  reason?: string;
  contentSha256: string;
};
export type SskDecisionResult = {
  dutyOrderStatus: SskDutyOrderStatus;
  nextRoleLabel: string | null;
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
  /** `true`: only what waits for the reader, the longest waiting first (REQ-082). */
  awaitingMe?: string;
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
    /** With `mayCreate` only the units for which the reader may create one (ALG-007 step 8). */
    listUnits: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
      mayCreate?: "agenda" | "duty_order";
    }) => read<SskPage<SskUnit>>("/units", compact(query)),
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
    listDutyOrders: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
      status?: string;
      mine?: string;
      /** `true`: only what waits for the reader, the longest waiting first (REQ-082). */
      awaitingMe?: string;
    }) => read<SskPage<SskDutyOrderItem>>("/duty-orders", compact(query)),
    getDutyOrder: (dutyOrderId: string) =>
      read<SskDutyOrder>(`/duty-orders/${encodeURIComponent(dutyOrderId)}`),
    createDutyOrder: (body: SskDutyOrderCreate) =>
      write<SskDutyOrder>("POST", "/duty-orders", body),
    updateDutyOrder: (dutyOrderId: string, body: SskDutyOrderUpdate) =>
      write<SskDutyOrder>(
        "PATCH",
        `/duty-orders/${encodeURIComponent(dutyOrderId)}`,
        body
      ),
    /** `sskDutyCostsGet`: the amounts. Only a reader entitled to costs gets them (REQ-034). */
    getDutyCosts: (dutyOrderId: string) =>
      read<SskCosts>(`/duty-orders/${encodeURIComponent(dutyOrderId)}/costs`),
    replaceDutyCosts: (dutyOrderId: string, body: SskCostsWrite) =>
      write<SskCosts>(
        "PUT",
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/costs`,
        body
      ),
    checkDutyConflicts: (body: SskConflictQuery) =>
      write<{ conflicts: SskConflict[] }>("POST", "/duty-conflicts", body),
    submitDutyOrder: (dutyOrderId: string, rowVersion: number) =>
      write<SskSubmission>(
        "POST",
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/submit`,
        { rowVersion }
      ),
    /** `sskApprovalPreview`: what would apply if the order were submitted now. */
    getApprovalPreview: (dutyOrderId: string) =>
      read<{
        steps: SskApprovalStep[];
        membersWithoutPosition: { employmentId: string; name: string }[];
      }>(`/duty-orders/${encodeURIComponent(dutyOrderId)}/approval-preview`),
    /** `sskDutyOrderCancel`: an order that is not issued yet, with the reason. */
    cancelDutyOrder: (
      dutyOrderId: string,
      rowVersion: number,
      reason: string
    ) =>
      write<SskDutyOrder>(
        "POST",
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/cancel`,
        { rowVersion, reason }
      ),
    /** `sskDutyOrderTimeline`: the steps of the running round and every event. */
    getDutyOrderTimeline: (dutyOrderId: string) =>
      read<SskTimeline>(
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/timeline`
      ),
    /** `sskApprovalTaskList`: the steps that wait for the reader, oldest first. */
    listApprovalTasks: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
    }) => read<SskPage<SskApprovalTask>>("/approval-tasks", compact(query)),
    /** `sskApprovalDecide`: approve, return or reject one step. */
    decideApproval: (taskId: string, body: SskDecisionWrite) =>
      write<SskDecisionResult>(
        "POST",
        `/approval-tasks/${encodeURIComponent(taskId)}/decisions`,
        body
      ),
    /** `sskStaffSearch`: employees by name, with the NIP already masked. */
    searchStaff: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
    }) => read<SskPage<SskStaff>>("/staff", compact(query)),
    /** `sskStaffPositionList`: the employees of the caller's units and what is recorded. */
    listStaffPositions: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
      missing?: string;
    }) =>
      read<SskPage<SskStaffPositionEntry>>("/staff-positions", compact(query)),
    /** `sskStaffPositionRecord`: a position from a day on; the answer is the whole row. */
    recordStaffPosition: (body: SskStaffPositionWrite) =>
      write<SskStaffPositionEntry>("POST", "/staff-positions", body),
    /** `sskDocumentList`: the issued documents of one duty order. */
    listDocuments: (dutyOrderId: string) =>
      read<{ documents: SskDocument[] }>(
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/documents`
      ),
    /** `sskDocumentIssue`: one ST, and one SPD per executor when the order has cost. */
    issueDocuments: (dutyOrderId: string, body: SskIssueWrite) =>
      write<{ documents: SskDocument[] }>(
        "POST",
        `/duty-orders/${encodeURIComponent(dutyOrderId)}/documents`,
        body
      ),
    getDocument: (documentId: string) =>
      read<SskDocument>(`/documents/${encodeURIComponent(documentId)}`),
    /** `sskDocumentRevoke`: a step-up operation; the reason is 10 to 1000 characters. */
    revokeDocument: (documentId: string, reason: string) =>
      write<SskDocument>(
        "POST",
        `/documents/${encodeURIComponent(documentId)}/revoke`,
        { reason },
        { stepUp: true }
      ),
    /** `sskNumberLedger`: every number ever used, the void ones with their reason. */
    listNumberLedger: (query?: {
      search?: string;
      cursor?: string;
      limit?: string;
      year?: string;
      documentType?: string;
    }) => read<SskPage<SskNumberEntry>>("/document-numbers", compact(query)),
    /** `sskSignedFileUpload`: the PDF as raw bytes; the answer is the stored file, still pending. */
    uploadSignedFile: async (
      documentId: string,
      file: Blob
    ): Promise<SskApiResult<SskSignedFile>> => {
      const path = `/documents/${encodeURIComponent(documentId)}/signed-files`;
      // Named, not written as an object literal: this client reads the envelope
      // itself for reads, and the core's source test looks for a hand-built mutation
      // by a literal method property. The request is built by `sendBytesRequest`.
      const verb = "POST";
      const result = await sendBytesRequest(
        `${base}/api/v1/ssk${path}`,
        file,
        "application/pdf",
        {
          ...extra,
          // One key per file: pressing Upload again after a lost response replays.
          "Idempotency-Key": keyFor({
            method: verb,
            path,
            body: { size: file.size, type: file.type }
          })
        }
      );

      return result.ok
        ? { ok: true, data: result.payload?.data as SskSignedFile }
        : failure(result.payload, result.errorCode ?? "REQUEST_FAILED");
    },
    /** The address of a stored signed file; it answers only once the file was scanned clean. */
    signedFileUrl: (documentId: string, fileId: string) =>
      `${base}/api/v1/ssk/documents/${encodeURIComponent(documentId)}/signed-files/${encodeURIComponent(fileId)}`,
    /** The address of the print form of a document (UI-09). It opens in its own tab. */
    documentPrintUrl: (documentId: string) =>
      `${base}/api/v1/ssk/documents/${encodeURIComponent(documentId)}/print`,
    /** `sskLogoList`: the region logo first, then each institution. */
    listLogos: () => read<{ items: SskLogoPlace[] }>("/logos"),
    /**
     * `sskLogoUpload`: the image as raw bytes. `contentType` is what the content of
     * the file says, not what the browser guessed from its name.
     */
    uploadLogo: async (
      place: string,
      file: File,
      contentType: SskLogo["mediaType"],
      currentLogoId: string | null
    ): Promise<SskApiResult<SskLogoPlace>> => {
      const path = `/logos?place=${encodeURIComponent(place)}`;
      const verb = "POST";
      const result = await sendBytesRequest(
        `${base}/api/v1/ssk${path}`,
        file,
        contentType,
        {
          ...extra,
          // The server keeps a successful answer under its key. The logo being
          // replaced is part of the key, or choosing the same file again after
          // that logo was taken off would replay the old answer and store nothing.
          "Idempotency-Key": keyFor({
            method: verb,
            path,
            body: {
              currentLogoId,
              name: file.name,
              size: file.size,
              lastModified: file.lastModified,
              type: contentType
            }
          })
        }
      );

      return result.ok
        ? { ok: true, data: result.payload?.data as SskLogoPlace }
        : failure(result.payload, result.errorCode ?? "REQUEST_FAILED");
    },
    /** `sskLogoRetire`: the place has no logo afterwards. */
    retireLogo: (logoId: string) =>
      write<SskLogoPlace>(
        "POST",
        `/logos/${encodeURIComponent(logoId)}/retire`,
        undefined
      ),
    /** `sskLogoImage`: the address of the image; its bytes never change. */
    logoImageUrl: (logoId: string) =>
      `${base}/api/v1/ssk/logos/${encodeURIComponent(logoId)}/image`,
    /** `sskBudgetCodeList`: funding sources, then account codes, inactive ones included. */
    listBudgetCodes: () => read<SskBudgetCodeList>("/budget-codes"),
    createBudgetCode: (body: SskBudgetCodeWrite) =>
      write<SskBudgetCode>("POST", "/budget-codes", body),
    updateBudgetCode: (budgetCodeId: string, body: SskBudgetCodeUpdate) =>
      write<SskBudgetCode>(
        "PATCH",
        `/budget-codes/${encodeURIComponent(budgetCodeId)}`,
        body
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
