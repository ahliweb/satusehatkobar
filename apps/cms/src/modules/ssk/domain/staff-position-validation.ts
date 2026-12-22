/**
 * Request validation for the staff positions (REQ-078; contract
 * `docs/ssk/kontrak/openapi.yaml`, operations `sskStaffPositionList` and
 * `sskStaffPositionRecord`, schema `StaffPositionWrite`).
 *
 * Pure: no database, no clock. The body is `additionalProperties: false`, so an
 * unknown field is refused rather than ignored. Field messages are product text in
 * Indonesian (the screen shows them as they are).
 *
 * The rank stays free text: nobody has decided a list of ranks, so no list is written
 * into the code. Neither is a limit on the start day, which is the day of a decree and
 * can lie years back. A day before a transfer or before a later position needs the
 * recorded data, so the directory refuses it, with the messages below.
 */
import {
  DUTY_MESSAGES,
  DUTY_STAFF_SEARCH_MAX,
  DUTY_STAFF_SEARCH_MIN
} from "./duty-order-validation";
import {
  MASTER_DATA_MESSAGES,
  isUuid,
  type FieldError,
  type Validated
} from "./master-data-validation";
import { formatLongDate } from "./letter-forms";
import { isCalendarDay } from "./version-validation";

/** The travel cost levels of Perbup 2/2024 article 7, as the travel order prints them. */
export const TRAVEL_CLASSES = ["A", "B", "C"] as const;
export type TravelClass = (typeof TRAVEL_CLASSES)[number];

export const RANK_GRADE_MAX = 80;
export const POSITION_TITLE_MAX = 160;

const PAGE_SIZES: readonly number[] = [10, 25, 50];
const DEFAULT_PAGE_SIZE = 25;
const CURSOR_MAX_LENGTH = 400;

export const STAFF_POSITION_MESSAGES = {
  employee: DUTY_MESSAGES.memberNotFound,
  rank: "Pangkat harus 1 sampai 80 karakter.",
  title: "Jabatan harus 1 sampai 160 karakter.",
  travelClass: "Pilih tingkat A, B, atau C.",
  day: DUTY_MESSAGES.day,
  laterPosition:
    "Sudah ada jabatan yang mulai berlaku sesudah tanggal ini. Isi tanggal mulai jabatan itu atau sesudahnya.",
  beforeTransfer: (since: string) =>
    `Pegawai ini bekerja di unitnya sekarang sejak ${formatLongDate(since)}. Isi tanggal itu atau sesudahnya.`,
  afterDeparture: (leaves: string) =>
    `Pegawai ini pindah atau berhenti pada ${formatLongDate(leaves)}. Isi tanggal sebelum itu. Bila ia pindah, jabatan di unit barunya dicatat mulai hari itu.`,
  missing: "Saringan harus true atau false.",
  limit: "Baris per halaman harus 10, 25, atau 50.",
  cursor: "Kursor tidak dikenali."
} as const;

export type StaffPositionQuery = {
  search: string | null;
  missing: boolean;
  /** Opaque; the directory decodes it. */
  cursor: string | null;
  limit: number;
};

export type StaffPositionWriteInput = {
  employmentId: string;
  /** `null`: the person is not a civil servant. */
  rankGrade: string | null;
  positionTitle: string;
  travelClass: TravelClass;
  /** A calendar day in Asia/Jakarta. */
  effectiveFrom: string;
};

function finish<T>(errors: FieldError[], value: T): Validated<T> {
  return errors.length > 0 ? { valid: false, errors } : { valid: true, value };
}

export function validateStaffPositionQuery(
  url: URL
): Validated<StaffPositionQuery> {
  const errors: FieldError[] = [];
  const params = url.searchParams;
  const search = (params.get("search") ?? "").trim();

  if (search.length > DUTY_STAFF_SEARCH_MAX) {
    errors.push({ field: "search", message: DUTY_MESSAGES.searchTooLong });
  } else if (search !== "" && search.length < DUTY_STAFF_SEARCH_MIN) {
    errors.push({ field: "search", message: DUTY_MESSAGES.search });
  }

  const missing = params.get("missing") ?? "false";

  if (missing !== "true" && missing !== "false") {
    errors.push({ field: "missing", message: STAFF_POSITION_MESSAGES.missing });
  }

  const limit = Number(params.get("limit") ?? DEFAULT_PAGE_SIZE);

  if (!PAGE_SIZES.includes(limit)) {
    errors.push({ field: "limit", message: STAFF_POSITION_MESSAGES.limit });
  }

  const cursor = params.get("cursor") ?? "";

  if (cursor.length > CURSOR_MAX_LENGTH) {
    errors.push({ field: "cursor", message: STAFF_POSITION_MESSAGES.cursor });
  }

  return finish(errors, {
    search: search === "" ? null : search,
    missing: missing === "true",
    cursor: cursor === "" ? null : cursor,
    limit
  });
}

const WRITE_FIELDS: readonly string[] = [
  "employmentId",
  "rankGrade",
  "positionTitle",
  "travelClass",
  "effectiveFrom"
];

/** The message for a field that is missing, or for one that is there and wrong. */
function problem(value: unknown, message: string): string {
  return value === undefined ? MASTER_DATA_MESSAGES.required : message;
}

export function validateStaffPositionWrite(
  raw: unknown
): Validated<StaffPositionWriteInput> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      valid: false,
      errors: [{ field: "body", message: MASTER_DATA_MESSAGES.bodyObject }]
    };
  }

  const body = raw as Record<string, unknown>;
  const errors: FieldError[] = Object.keys(body)
    .filter((key) => !WRITE_FIELDS.includes(key))
    .map((key) => ({ field: key, message: MASTER_DATA_MESSAGES.unknownField }));

  if (!isUuid(body.employmentId)) {
    errors.push({
      field: "employmentId",
      message: problem(body.employmentId, MASTER_DATA_MESSAGES.uuid)
    });
  }

  let rankGrade: string | null = null;

  if (body.rankGrade !== undefined && body.rankGrade !== null) {
    const text =
      typeof body.rankGrade === "string" ? body.rankGrade.trim() : "";

    if (text.length < 1 || text.length > RANK_GRADE_MAX) {
      errors.push({
        field: "rankGrade",
        message: STAFF_POSITION_MESSAGES.rank
      });
    } else {
      rankGrade = text;
    }
  }

  const positionTitle =
    typeof body.positionTitle === "string" ? body.positionTitle.trim() : "";

  if (positionTitle.length < 1 || positionTitle.length > POSITION_TITLE_MAX) {
    errors.push({
      field: "positionTitle",
      message: problem(body.positionTitle, STAFF_POSITION_MESSAGES.title)
    });
  }

  if (!(TRAVEL_CLASSES as readonly unknown[]).includes(body.travelClass)) {
    errors.push({
      field: "travelClass",
      message: problem(body.travelClass, STAFF_POSITION_MESSAGES.travelClass)
    });
  }

  if (!isCalendarDay(body.effectiveFrom)) {
    errors.push({
      field: "effectiveFrom",
      message: problem(body.effectiveFrom, STAFF_POSITION_MESSAGES.day)
    });
  }

  return finish(errors, {
    employmentId: String(body.employmentId).toLowerCase(),
    rankGrade,
    positionTitle,
    travelClass: body.travelClass as TravelClass,
    effectiveFrom: body.effectiveFrom as string
  });
}
