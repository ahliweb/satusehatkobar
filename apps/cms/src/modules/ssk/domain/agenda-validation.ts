/**
 * Request validation for the agenda operations (REQ-001 to REQ-004; contract
 * `docs/ssk/kontrak/openapi.yaml`, schemas `AgendaWrite`, `VersionOnly` and
 * `ReasonRequired`, and the query parameters of `sskAgendaList`).
 *
 * Pure: no database, no clock. Every schema of the contract is
 * `additionalProperties: false`, so an unknown field is refused rather than
 * ignored. Field messages are product text in Indonesian (the screen shows them as
 * they are); `error.message` of the response stays a short technical sentence in
 * English.
 *
 * Nothing here decides what waits for the owner. The region code is carried as
 * given (digits and dots, as the national region codes are written) and is not
 * matched against a region dataset: which dataset an agenda cites is an open item
 * of the region slice, so the column `region_dataset_id` stays empty.
 */
import {
  MASTER_DATA_MESSAGES,
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  isUuid,
  parseInstant,
  type FieldError,
  type Validated
} from "./master-data-validation";
import { isCalendarDay } from "./version-validation";

export const AGENDA_STATUSES = [
  "draft",
  "proposed",
  "confirmed",
  "cancelled",
  "completed"
] as const;
export type AgendaStatus = (typeof AGENDA_STATUSES)[number];

export const AGENDA_TITLE_MIN = 3;
export const AGENDA_TITLE_MAX = 200;
export const AGENDA_DESCRIPTION_MAX = 2000;
export const AGENDA_LOCATION_MIN = 2;
export const AGENDA_LOCATION_MAX = 200;
const REGION_CODE_PATTERN = /^[0-9.]{2,20}$/;

export const AGENDA_MESSAGES = {
  title: "Judul harus 3 sampai 200 karakter.",
  description: "Uraian paling banyak 2000 karakter.",
  location: "Tempat harus 2 sampai 200 karakter.",
  regionCode: "Kode wilayah hanya angka dan titik, paling banyak 20 karakter.",
  endBeforeStart: "Waktu selesai harus setelah waktu mulai.",
  status: "Status agenda tidak dikenal.",
  day: "Tanggal harus berformat TTTT-BB-HH.",
  periodOrder: "Tanggal akhir tidak boleh sebelum tanggal awal.",
  trueOrFalse: "Isian ini harus true atau false.",
  unitNotFound: MASTER_DATA_MESSAGES.unitNotFound,
  unitInactive: MASTER_DATA_MESSAGES.unitInactive
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownFields(
  raw: Record<string, unknown>,
  allowed: readonly string[]
): FieldError[] {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => ({ field: key, message: MASTER_DATA_MESSAGES.unknownField }));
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

function rowVersionError(
  raw: Record<string, unknown>,
  required: boolean,
  errors: FieldError[]
): void {
  const value = raw.rowVersion;

  if (value === undefined) {
    if (required) {
      errors.push({
        field: "rowVersion",
        message: MASTER_DATA_MESSAGES.required
      });
    }

    return;
  }

  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.rowVersion
    });
  }
}

// --- the agenda body ------------------------------------------------------------

export type AgendaWriteInput = {
  unitId: string;
  title: string;
  description: string | null;
  /** UTC instants, as `Date.toISOString()` writes them. */
  startsAt: string;
  endsAt: string;
  locationText: string;
  regionCode: string | null;
  /** Required on an update, ignored on a create. */
  rowVersion?: number;
};

const AGENDA_WRITE_FIELDS = [
  "unitId",
  "title",
  "description",
  "startsAt",
  "endsAt",
  "locationText",
  "regionCode",
  "rowVersion"
] as const;

function textOf(value: unknown): string | null {
  return typeof value === "string" ? value.trim() : null;
}

/** `sskAgendaCreate` and `sskAgendaUpdate` share the schema; an update must carry the `rowVersion` it read. */
export function validateAgendaWrite(
  raw: unknown,
  mode: "create" | "update"
): Validated<AgendaWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, AGENDA_WRITE_FIELDS);

  if (!isUuid(raw.unitId)) {
    errors.push({
      field: "unitId",
      message:
        raw.unitId === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.uuid
    });
  }

  const title = textOf(raw.title);

  if (
    title === null ||
    title.length < AGENDA_TITLE_MIN ||
    title.length > AGENDA_TITLE_MAX
  ) {
    errors.push({
      field: "title",
      message:
        raw.title === undefined
          ? MASTER_DATA_MESSAGES.required
          : AGENDA_MESSAGES.title
    });
  }

  let description: string | null = null;

  if (raw.description !== undefined && raw.description !== null) {
    const text = typeof raw.description === "string" ? raw.description : null;

    if (text === null || text.trim().length > AGENDA_DESCRIPTION_MAX) {
      errors.push({
        field: "description",
        message: AGENDA_MESSAGES.description
      });
    } else {
      description = text.trim() === "" ? null : text.trim();
    }
  }

  const locationText = textOf(raw.locationText);

  if (
    locationText === null ||
    locationText.length < AGENDA_LOCATION_MIN ||
    locationText.length > AGENDA_LOCATION_MAX
  ) {
    errors.push({
      field: "locationText",
      message:
        raw.locationText === undefined
          ? MASTER_DATA_MESSAGES.required
          : AGENDA_MESSAGES.location
    });
  }

  const startsAt = parseInstant(raw.startsAt);
  const endsAt = parseInstant(raw.endsAt);

  if (!startsAt) {
    errors.push({
      field: "startsAt",
      message:
        raw.startsAt === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.dateTime
    });
  }

  if (!endsAt) {
    errors.push({
      field: "endsAt",
      message:
        raw.endsAt === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.dateTime
    });
  } else if (startsAt && endsAt.getTime() <= startsAt.getTime()) {
    // TST-001-2: the end field is the one marked.
    errors.push({ field: "endsAt", message: AGENDA_MESSAGES.endBeforeStart });
  }

  let regionCode: string | null = null;

  if (raw.regionCode !== undefined && raw.regionCode !== null) {
    if (
      typeof raw.regionCode !== "string" ||
      !REGION_CODE_PATTERN.test(raw.regionCode.trim())
    ) {
      errors.push({ field: "regionCode", message: AGENDA_MESSAGES.regionCode });
    } else {
      regionCode = raw.regionCode.trim();
    }
  }

  rowVersionError(raw, mode === "update", errors);

  return finish(errors, {
    unitId: raw.unitId as string,
    title: title ?? "",
    description,
    startsAt: startsAt?.toISOString() ?? "",
    endsAt: endsAt?.toISOString() ?? "",
    locationText: locationText ?? "",
    regionCode,
    rowVersion: raw.rowVersion as number | undefined
  });
}

// --- the two small bodies ---------------------------------------------------------

export type VersionOnlyInput = { rowVersion: number };

export function validateVersionOnly(raw: unknown): Validated<VersionOnlyInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["rowVersion"]);

  rowVersionError(raw, true, errors);

  return finish(errors, { rowVersion: raw.rowVersion as number });
}

export type ReasonRequiredInput = { rowVersion: number; reason: string };

export function validateReasonRequired(
  raw: unknown
): Validated<ReasonRequiredInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["rowVersion", "reason"]);
  const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";

  rowVersionError(raw, true, errors);

  if (reason.length < REASON_MIN_LENGTH || reason.length > REASON_MAX_LENGTH) {
    errors.push({ field: "reason", message: MASTER_DATA_MESSAGES.reason });
  }

  return finish(errors, {
    rowVersion: raw.rowVersion as number,
    reason
  });
}

// --- the list query -----------------------------------------------------------------

export type AgendaListFilters = {
  status: AgendaStatus | null;
  /** WIB calendar days, both ends included. */
  from: string | null;
  to: string | null;
  /** Only the agendas that wait for the caller (REQ-082). */
  awaitingMe?: boolean;
};

/** `status`, `from`, `to` and `awaitingMe` of `sskAgendaList`, or the field errors to answer with. */
export function validateAgendaListQuery(
  url: URL
): Validated<AgendaListFilters> {
  const errors: FieldError[] = [];
  const status = url.searchParams.get("status");
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const awaitingMe = url.searchParams.get("awaitingMe");

  if (status && !(AGENDA_STATUSES as readonly string[]).includes(status)) {
    errors.push({ field: "status", message: AGENDA_MESSAGES.status });
  }

  if (from && !isCalendarDay(from)) {
    errors.push({ field: "from", message: AGENDA_MESSAGES.day });
  }

  if (to && !isCalendarDay(to)) {
    errors.push({ field: "to", message: AGENDA_MESSAGES.day });
  }

  if (from && to && isCalendarDay(from) && isCalendarDay(to) && to < from) {
    errors.push({ field: "to", message: AGENDA_MESSAGES.periodOrder });
  }

  if (awaitingMe && awaitingMe !== "true" && awaitingMe !== "false") {
    errors.push({ field: "awaitingMe", message: AGENDA_MESSAGES.trueOrFalse });
  }

  return finish(errors, {
    status: (status || null) as AgendaStatus | null,
    from: from || null,
    to: to || null,
    awaitingMe: awaitingMe === "true"
  });
}
