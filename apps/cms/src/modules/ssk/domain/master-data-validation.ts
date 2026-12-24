/**
 * Request validation for the master data operations: units, office holders and
 * service areas (contract `docs/ssk/kontrak/openapi.yaml`, schemas `UnitWrite`,
 * `OfficeHolderWrite`, `Reason`, `ServiceAreasWrite`).
 *
 * Pure: no database, no clock. Every schema of the contract is
 * `additionalProperties: false`, so an unknown field is refused rather than
 * ignored. Field messages are product text in Indonesian (the screen shows them
 * as they are, like the contract's examples); `error.message` of the response
 * stays a short technical sentence in English.
 *
 * Values that wait for the owner are not decided here: the letter code pattern
 * and the decree length are the contract's, the retention of the register is not
 * touched (OD-09), and the hierarchy details are data (`organization.ts`).
 */
import {
  SSK_CAPACITIES,
  SSK_ORG_LEVELS,
  SSK_HOLDER_ROLE_KEYS,
  capacityNeedsEnd,
  unitKindRule,
  type SskCapacity,
  type SskOrgLevel,
  type SskRoleKey,
  type SskUnitKindId
} from "./organization";

export type FieldError = {
  field: string;
  message: string;
  /** What is wrong, for a reader that is a program; only where `position` says where. */
  code?: string;
  /** The place in the text, in code points from 0; a line break counts as one. */
  position?: number;
};

export type Validated<T> =
  { valid: true; value: T } | { valid: false; errors: FieldError[] };

export const MASTER_DATA_MESSAGES = {
  bodyObject: "Isi permintaan harus berupa objek.",
  unknownField: "Isian ini tidak dikenal.",
  required: "Isian ini wajib diisi.",
  uuid: "Isian ini harus berupa pengenal yang sah.",
  officeNotFound: "Kantor tidak ditemukan.",
  unitNotFound: "Unit tidak ditemukan.",
  unitInactive: "Unit tidak aktif.",
  userNotFound: "Akun tidak ditemukan atau tidak aktif.",
  searchTooShort: "Ketik minimal 2 huruf untuk mencari.",
  unitKind: "Jenis unit tidak dikenal.",
  orgLevel: "Tingkat organisasi tidak dikenal.",
  orgLevelMismatch: "Tingkat organisasi tidak sesuai dengan jenis unit.",
  letterCode: "Kode surat hanya huruf besar, angka, dan tanda hubung.",
  textTooLong: "Isian ini terlalu panjang.",
  status: "Status harus aktif atau tidak aktif.",
  mayCreate: "Isi agenda atau duty_order.",
  rowVersion: "Nomor versi tidak sah.",
  roleKey: "Jabatan tidak dikenal.",
  capacity: "Kapasitas harus definitif, Plt, atau Plh.",
  decreeRef: "Nomor keputusan harus 3 sampai 120 karakter.",
  dateTime: "Tanggal dan jam harus berformat ISO 8601 dengan zona waktu.",
  actingNeedsEnd: "Plt dan Plh wajib memiliki tanggal akhir.",
  endBeforeStart: "Tanggal akhir harus sesudah tanggal mulai.",
  reason: "Alasan wajib diisi, paling sedikit 10 karakter.",
  villageCode: "Kode desa tidak dikenal.",
  villageDuplicate: "Kode desa ini disebut dua kali.",
  villagesTooMany: "Paling banyak 100 desa.",
  noServiceArea: "Jenis unit ini tidak memiliki wilayah kerja.",
  officeImmutable:
    "Kantor unit tidak dapat diubah. Nonaktifkan unit ini lalu daftarkan unit baru.",
  kindImmutable:
    "Jenis dan tingkat unit tidak dapat diubah. Nonaktifkan unit ini lalu daftarkan unit baru."
} as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LETTER_CODE_PATTERN = /^[A-Z0-9-]{2,20}$/;
/** An RFC 3339 date-time with an explicit offset; a bare local time is refused. */
const DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
/** The contract's village code pattern: province.regency.district.village. */
export const VILLAGE_CODE_PATTERN = /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/;

export const MAX_SERVICE_AREA_VILLAGES = 100;
export const LETTERHEAD_MAX_LENGTH = 240;
export const DECREE_MIN_LENGTH = 3;
export const DECREE_MAX_LENGTH = 120;
export const REASON_MIN_LENGTH = 10;
export const REASON_MAX_LENGTH = 1000;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The keys of `raw` that the schema does not list, as field errors. */
function unknownFields(
  raw: Record<string, unknown>,
  allowed: readonly string[]
): FieldError[] {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => ({ field: key, message: MASTER_DATA_MESSAGES.unknownField }));
}

/** Parses an ISO 8601 date-time with an offset; `null` when it is not one or not a real instant. */
export function parseInstant(value: unknown): Date | null {
  if (typeof value !== "string" || !DATE_TIME_PATTERN.test(value)) {
    return null;
  }

  const time = Date.parse(value);

  return Number.isNaN(time) ? null : new Date(time);
}

function finish<T>(errors: FieldError[], value: T): Validated<T> {
  return errors.length > 0 ? { valid: false, errors } : { valid: true, value };
}

function bodyNotObject(): Validated<never> {
  return {
    valid: false,
    errors: [{ field: "body", message: MASTER_DATA_MESSAGES.bodyObject }]
  };
}

// --- units ---------------------------------------------------------------------

/** What a form can offer a unit for (`mayCreate` of `sskUnitList`, ALG-007 step 8). */
export const UNIT_PURPOSES = ["agenda", "duty_order"] as const;
export type UnitPurpose = (typeof UNIT_PURPOSES)[number];

/** `mayCreate` of `sskUnitList`, or the field error to answer with. */
export function validateUnitListQuery(
  url: URL
): Validated<{ mayCreate: UnitPurpose | null }> {
  const mayCreate = url.searchParams.get("mayCreate");
  const errors: FieldError[] = [];

  if (mayCreate && !(UNIT_PURPOSES as readonly string[]).includes(mayCreate)) {
    errors.push({
      field: "mayCreate",
      message: MASTER_DATA_MESSAGES.mayCreate
    });
  }

  return finish(errors, {
    mayCreate: (mayCreate || null) as UnitPurpose | null
  });
}

export type UnitWriteInput = {
  officeId: string;
  unitKind: SskUnitKindId;
  orgLevel: SskOrgLevel;
  letterCode: string;
  /** `undefined`: not sent. `null`: cleared. */
  letterheadAddress?: string | null;
  letterheadContact?: string | null;
  status?: "active" | "inactive";
  rowVersion?: number;
};

const UNIT_WRITE_FIELDS = [
  "officeId",
  "unitKind",
  "orgLevel",
  "letterCode",
  "letterheadAddress",
  "letterheadContact",
  "status",
  "rowVersion"
] as const;

function optionalText(
  raw: Record<string, unknown>,
  field: "letterheadAddress" | "letterheadContact",
  errors: FieldError[]
): string | null | undefined {
  const value = raw[field];

  if (value === undefined || value === null) {
    return value;
  }

  if (typeof value !== "string" || value.length > LETTERHEAD_MAX_LENGTH) {
    errors.push({ field, message: MASTER_DATA_MESSAGES.textTooLong });

    return undefined;
  }

  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed;
}

/**
 * `sskUnitCreate` and `sskUnitUpdate` share the schema. An update must carry the
 * `rowVersion` it read; a create ignores it.
 */
export function validateUnitWrite(
  raw: unknown,
  mode: "create" | "update"
): Validated<UnitWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, UNIT_WRITE_FIELDS);

  if (!isUuid(raw.officeId)) {
    errors.push({
      field: "officeId",
      message:
        raw.officeId === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.uuid
    });
  }

  const kind = unitKindRule(
    typeof raw.unitKind === "string" ? raw.unitKind : ""
  );

  if (!kind) {
    errors.push({
      field: "unitKind",
      message:
        raw.unitKind === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.unitKind
    });
  }

  if (
    typeof raw.orgLevel !== "string" ||
    !(SSK_ORG_LEVELS as readonly string[]).includes(raw.orgLevel)
  ) {
    errors.push({
      field: "orgLevel",
      message:
        raw.orgLevel === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.orgLevel
    });
  } else if (kind && raw.orgLevel !== kind.orgLevel) {
    // ALG-007 step 2: the level is derived from the kind, not chosen.
    errors.push({
      field: "orgLevel",
      message: MASTER_DATA_MESSAGES.orgLevelMismatch
    });
  }

  if (
    typeof raw.letterCode !== "string" ||
    !LETTER_CODE_PATTERN.test(raw.letterCode)
  ) {
    errors.push({
      field: "letterCode",
      message:
        raw.letterCode === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.letterCode
    });
  }

  const letterheadAddress = optionalText(raw, "letterheadAddress", errors);
  const letterheadContact = optionalText(raw, "letterheadContact", errors);

  if (
    raw.status !== undefined &&
    raw.status !== "active" &&
    raw.status !== "inactive"
  ) {
    errors.push({ field: "status", message: MASTER_DATA_MESSAGES.status });
  }

  const rowVersionGiven = raw.rowVersion !== undefined;

  if (
    rowVersionGiven &&
    (typeof raw.rowVersion !== "number" ||
      !Number.isInteger(raw.rowVersion) ||
      raw.rowVersion < 1)
  ) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.rowVersion
    });
  } else if (mode === "update" && !rowVersionGiven) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.required
    });
  }

  return finish(errors, {
    officeId: raw.officeId as string,
    unitKind: raw.unitKind as SskUnitKindId,
    orgLevel: raw.orgLevel as SskOrgLevel,
    letterCode: raw.letterCode as string,
    letterheadAddress,
    letterheadContact,
    status: raw.status as "active" | "inactive" | undefined,
    rowVersion: raw.rowVersion as number | undefined
  });
}

// --- office holders --------------------------------------------------------------

export type OfficeHolderWriteInput = {
  unitId: string;
  roleKey: SskRoleKey;
  tenantUserId: string;
  capacity: SskCapacity;
  decreeRef: string;
  effectiveFrom: Date;
  effectiveTo: Date | null;
};

const HOLDER_WRITE_FIELDS = [
  "unitId",
  "roleKey",
  "tenantUserId",
  "capacity",
  "decreeRef",
  "effectiveFrom",
  "effectiveTo"
] as const;

export function validateOfficeHolderWrite(
  raw: unknown
): Validated<OfficeHolderWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, HOLDER_WRITE_FIELDS);

  for (const field of ["unitId", "tenantUserId"] as const) {
    if (!isUuid(raw[field])) {
      errors.push({
        field,
        message:
          raw[field] === undefined
            ? MASTER_DATA_MESSAGES.required
            : MASTER_DATA_MESSAGES.uuid
      });
    }
  }

  if (
    typeof raw.roleKey !== "string" ||
    !(SSK_HOLDER_ROLE_KEYS as readonly string[]).includes(raw.roleKey)
  ) {
    errors.push({
      field: "roleKey",
      message:
        raw.roleKey === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.roleKey
    });
  }

  const capacityOk =
    typeof raw.capacity === "string" &&
    (SSK_CAPACITIES as readonly string[]).includes(raw.capacity);

  if (!capacityOk) {
    errors.push({
      field: "capacity",
      message:
        raw.capacity === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.capacity
    });
  }

  if (typeof raw.decreeRef !== "string") {
    errors.push({
      field: "decreeRef",
      message:
        raw.decreeRef === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.decreeRef
    });
  } else {
    const length = raw.decreeRef.trim().length;

    if (length < DECREE_MIN_LENGTH || length > DECREE_MAX_LENGTH) {
      errors.push({
        field: "decreeRef",
        message: MASTER_DATA_MESSAGES.decreeRef
      });
    }
  }

  const effectiveFrom = parseInstant(raw.effectiveFrom);

  if (!effectiveFrom) {
    errors.push({
      field: "effectiveFrom",
      message:
        raw.effectiveFrom === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.dateTime
    });
  }

  let effectiveTo: Date | null = null;

  if (raw.effectiveTo !== undefined && raw.effectiveTo !== null) {
    effectiveTo = parseInstant(raw.effectiveTo);

    if (!effectiveTo) {
      errors.push({
        field: "effectiveTo",
        message: MASTER_DATA_MESSAGES.dateTime
      });
    }
  }

  if (capacityOk && capacityNeedsEnd(raw.capacity as SskCapacity)) {
    if (raw.effectiveTo === undefined || raw.effectiveTo === null) {
      errors.push({
        field: "effectiveTo",
        message: MASTER_DATA_MESSAGES.actingNeedsEnd
      });
    }
  }

  // `effectiveTo` is exclusive: it must be strictly after the start.
  if (effectiveFrom && effectiveTo && effectiveTo <= effectiveFrom) {
    errors.push({
      field: "effectiveTo",
      message: MASTER_DATA_MESSAGES.endBeforeStart
    });
  }

  return finish(errors, {
    unitId: raw.unitId as string,
    roleKey: raw.roleKey as SskRoleKey,
    tenantUserId: raw.tenantUserId as string,
    capacity: raw.capacity as SskCapacity,
    decreeRef: typeof raw.decreeRef === "string" ? raw.decreeRef.trim() : "",
    effectiveFrom: effectiveFrom ?? new Date(0),
    effectiveTo
  });
}

export function validateReason(raw: unknown): Validated<{ reason: string }> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["reason"]);
  const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";

  if (reason.length < REASON_MIN_LENGTH || reason.length > REASON_MAX_LENGTH) {
    errors.push({ field: "reason", message: MASTER_DATA_MESSAGES.reason });
  }

  return finish(errors, { reason });
}

// --- service areas ---------------------------------------------------------------

export type ServiceAreasWriteInput = {
  villageCodes: string[];
  rowVersion: number;
};

export function validateServiceAreasWrite(
  raw: unknown
): Validated<ServiceAreasWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["villageCodes", "rowVersion"]);
  const codes: string[] = [];

  if (!Array.isArray(raw.villageCodes)) {
    errors.push({
      field: "villageCodes",
      message:
        raw.villageCodes === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.villageCode
    });
  } else if (raw.villageCodes.length > MAX_SERVICE_AREA_VILLAGES) {
    errors.push({
      field: "villageCodes",
      message: MASTER_DATA_MESSAGES.villagesTooMany
    });
  } else {
    const seen = new Set<string>();

    raw.villageCodes.forEach((code: unknown, index: number) => {
      if (typeof code !== "string" || !VILLAGE_CODE_PATTERN.test(code)) {
        errors.push({
          field: `villageCodes.${index}`,
          message: MASTER_DATA_MESSAGES.villageCode
        });
      } else if (seen.has(code)) {
        errors.push({
          field: `villageCodes.${index}`,
          message: MASTER_DATA_MESSAGES.villageDuplicate
        });
      } else {
        seen.add(code);
        codes.push(code);
      }
    });
  }

  if (
    typeof raw.rowVersion !== "number" ||
    !Number.isInteger(raw.rowVersion) ||
    raw.rowVersion < 1
  ) {
    errors.push({
      field: "rowVersion",
      message:
        raw.rowVersion === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.rowVersion
    });
  }

  return finish(errors, {
    villageCodes: codes,
    rowVersion: raw.rowVersion as number
  });
}
