/**
 * Request validation for the duty order draft operations (REQ-005 to REQ-010,
 * REQ-051; contract `docs/ssk/kontrak/openapi.yaml`, schemas `DutyOrderCreate`,
 * `DutyOrderUpdate`, `CostsWrite`, `ConflictCheck` and `VersionOnly`).
 *
 * Pure: no database, no clock. Every schema of the contract is
 * `additionalProperties: false`, so an unknown field is refused rather than
 * ignored. A field of a row of an array is named `destinations.1.leaveOn` or
 * `lines.0.quantity` (the row is counted from zero), which is what the screens read
 * to mark the row. Field messages are product text in Indonesian; `error.message`
 * of the response stays a short technical sentence in English.
 *
 * Money crosses the API as text: a volume `^\d{1,6}\.\d{2}$` and a price
 * `^\d{1,12}\.\d{2}$`. Nothing here ever turns them into a floating point number;
 * the amount of a line is computed with whole numbers in cents (ALG-006), and the
 * database computes it again as a generated column.
 *
 * The funding source and the account code of a line are checked here for their length
 * only. Whether they are on the shared list (REQ-079) needs the database, so
 * `application/budget-code-directory.ts` answers that. No rate is checked: the rate
 * table is not part of the first release (OD-05).
 */
import {
  MASTER_DATA_MESSAGES,
  isUuid,
  type FieldError,
  type Validated
} from "./master-data-validation";
import { checkText } from "./text-input";
import { isCalendarDay } from "./version-validation";

export const DUTY_TITLE_MIN = 3;
export const DUTY_TITLE_MAX = 200;
export const DUTY_TASK_MIN = 3;
export const DUTY_TASK_MAX = 4000;
export const DUTY_BASIS_MAX = 1000;
export const DUTY_DEPART_FROM_MAX = 160;
export const DUTY_TRANSPORT_MAX = 80;
export const DUTY_MEMBERS_MAX = 100;
export const DUTY_DESTINATIONS_MAX = 30;
export const DUTY_PLACE_MIN = 2;
export const DUTY_PLACE_MAX = 200;
export const DUTY_COST_LINES_MAX = 300;
export const DUTY_FUNDING_MAX = 80;
export const DUTY_ACCOUNT_MAX = 40;
export const DUTY_UNIT_LABEL_MAX = 40;
const DUTY_STAFF_SEARCH_MIN = 2;
const DUTY_STAFF_SEARCH_MAX = 100;

/** A body of 300 cost lines is larger than the 16 KB cap of the master data operations. */
export const DUTY_COSTS_BODY_LIMIT_BYTES = 128 * 1024;

export const COST_COMPONENTS = [
  "daily_allowance",
  "transport",
  "lodging",
  "representation",
  "other"
] as const;
export type CostComponent = (typeof COST_COMPONENTS)[number];

export const DUTY_MESSAGES = {
  title: "Judul harus 3 sampai 200 karakter.",
  task: "Uraian tugas harus 3 sampai 4000 karakter.",
  basis: "Dasar penugasan paling banyak 1000 karakter.",
  day: "Tanggal harus berformat TTTT-BB-HH.",
  periodOrder: "Tanggal akhir tidak boleh sebelum tanggal mulai.",
  nothingToChange: "Tidak ada isian yang diubah.",
  members: "Pelaksana harus 1 sampai 100 orang.",
  memberDuplicate: "Pegawai ini disebut dua kali.",
  memberNotFound: "Pegawai tidak ditemukan atau tidak dapat dipilih.",
  memberHasCost:
    "Pelaksana ini masih memiliki baris biaya. Hapus barisnya lebih dulu.",
  leadMany: "Hanya satu pelaksana yang menjadi ketua.",
  destinations: "Tujuan harus 1 sampai 30 baris.",
  place: "Tempat tujuan harus 2 sampai 200 karakter.",
  regionCode: "Kode wilayah hanya angka dan titik, paling banyak 20 karakter.",
  leaveBeforeArrive: "Tanggal pergi tidak boleh sebelum tanggal tiba.",
  outsideRange: "Tanggal berada di luar rentang tanggal ST.",
  agendaNotFound: "Agenda tidak ditemukan.",
  agendaNotConfirmed:
    "Hanya agenda yang sudah dikonfirmasi yang dapat dijadikan ST.",
  titleRequired: "Judul wajib diisi bila ST dibuat tanpa agenda.",
  lines: "Rincian biaya paling banyak 300 baris.",
  component: "Komponen biaya tidak dikenal.",
  funding: "Sumber dana harus 1 sampai 80 karakter.",
  account: "Kode rekening paling banyak 40 karakter.",
  fundingNotListed:
    "Sumber dana ini tidak ada di daftar atau sudah dinonaktifkan. Pilih dari daftar.",
  accountNotListed:
    "Kode rekening ini tidak ada di daftar atau sudah dinonaktifkan. Pilih dari daftar.",
  quantity: "Volume harus berupa angka positif dengan dua desimal.",
  unitLabel: "Satuan harus 1 sampai 40 karakter.",
  unitPrice: "Harga satuan harus berupa angka dengan dua desimal.",
  amountTooLarge: "Jumlah baris terlalu besar.",
  totalTooLarge: "Total biaya terlalu besar.",
  lineMember: "Pelaksana pada baris ini bukan pelaksana ST.",
  departFrom: "Tempat berangkat wajib diisi untuk ST berbiaya.",
  transportMode: "Alat angkut wajib diisi untuk ST berbiaya.",
  departFromLength: "Tempat berangkat paling banyak 160 karakter.",
  transportLength: "Alat angkut paling banyak 80 karakter.",
  hasCost: "Isian ini wajib untuk ST berbiaya.",
  employments: "Pilih 1 sampai 100 pegawai.",
  search: "Ketik minimal 2 huruf untuk mencari.",
  searchTooLong: "Kata kunci terlalu panjang."
} as const;

const REGION_CODE_PATTERN = /^[0-9.]{2,20}$/;
const QUANTITY_PATTERN = /^\d{1,6}\.\d{2}$/;
const PRICE_PATTERN = /^\d{1,12}\.\d{2}$/;

/** The largest amount of one line or one total: 12 digits and two decimals, in cents. */
export const MAX_AMOUNT_CENTS = 99_999_999_999_999n;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownFields(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  prefix = ""
): FieldError[] {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => ({
      field: `${prefix}${key}`,
      message: MASTER_DATA_MESSAGES.unknownField
    }));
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

function rowVersionOf(
  raw: Record<string, unknown>,
  errors: FieldError[]
): number {
  const value = raw.rowVersion;

  if (value === undefined) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.required
    });

    return 0;
  }

  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.rowVersion
    });

    return 0;
  }

  return value;
}

// --- money -----------------------------------------------------------------------------

/** `"1234.50"` as whole cents. The text must already match a money pattern. */
export function centsOf(text: string): bigint {
  const [whole, fraction] = text.split(".") as [string, string];

  return BigInt(whole) * 100n + BigInt(fraction);
}

/** Whole cents as `"1234.50"`. */
export function moneyText(cents: bigint): string {
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, "0");

  return `${whole}.${fraction}`;
}

/**
 * ALG-006: `round(volume x unit price, 2)`. The volume and the price are in cents,
 * so their product is in ten-thousandths; adding half a cent and dividing by one
 * hundred rounds half up, which is what PostgreSQL's `round(numeric, 2)` does for
 * a positive number.
 */
export function lineAmountCents(quantity: string, unitPrice: string): bigint {
  return (centsOf(quantity) * centsOf(unitPrice) + 50n) / 100n;
}

// --- create ----------------------------------------------------------------------------

export type DutyOrderCreateInput = {
  unitId: string;
  agendaId: string | null;
  title: string | null;
};

export function validateDutyOrderCreate(
  raw: unknown
): Validated<DutyOrderCreateInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["unitId", "agendaId", "title"]);

  if (!isUuid(raw.unitId)) {
    errors.push({
      field: "unitId",
      message:
        raw.unitId === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.uuid
    });
  }

  let agendaId: string | null = null;

  if (raw.agendaId !== undefined && raw.agendaId !== null) {
    if (isUuid(raw.agendaId)) {
      agendaId = raw.agendaId;
    } else {
      errors.push({ field: "agendaId", message: MASTER_DATA_MESSAGES.uuid });
    }
  }

  let title: string | null = null;

  if (raw.title !== undefined && raw.title !== null) {
    const text = typeof raw.title === "string" ? raw.title.trim() : null;

    if (
      text === null ||
      text.length < DUTY_TITLE_MIN ||
      text.length > DUTY_TITLE_MAX
    ) {
      errors.push({ field: "title", message: DUTY_MESSAGES.title });
    } else {
      title = text;
    }
  }

  if (errors.length === 0 && agendaId === null && title === null) {
    errors.push({ field: "title", message: DUTY_MESSAGES.titleRequired });
  }

  return finish(errors, {
    unitId: raw.unitId as string,
    agendaId,
    title
  });
}

// --- update ----------------------------------------------------------------------------

export type MemberInput = { employmentId: string; isLead: boolean };

export type DestinationInput = {
  placeText: string;
  regionCode: string | null;
  arriveOn: string;
  leaveOn: string;
};

export type DutyOrderUpdateInput = {
  rowVersion: number;
  title?: string;
  taskText?: string;
  basisText?: string | null;
  startsOn?: string;
  endsOn?: string;
  members?: MemberInput[];
  destinations?: DestinationInput[];
};

const UPDATE_FIELDS = [
  "rowVersion",
  "title",
  "taskText",
  "basisText",
  "startsOn",
  "endsOn",
  "members",
  "destinations"
] as const;

function parseMembers(value: unknown, errors: FieldError[]): MemberInput[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > DUTY_MEMBERS_MAX
  ) {
    errors.push({ field: "members", message: DUTY_MESSAGES.members });

    return [];
  }

  const members: MemberInput[] = [];
  const seen = new Set<string>();
  let leads = 0;

  value.forEach((entry, index) => {
    const prefix = `members.${index}.`;

    if (!isRecord(entry)) {
      errors.push({
        field: `members.${index}`,
        message: MASTER_DATA_MESSAGES.bodyObject
      });

      return;
    }

    errors.push(...unknownFields(entry, ["employmentId", "isLead"], prefix));

    const employmentId = isUuid(entry.employmentId)
      ? entry.employmentId.toLowerCase()
      : null;

    if (!employmentId) {
      errors.push({
        field: `${prefix}employmentId`,
        message:
          entry.employmentId === undefined
            ? MASTER_DATA_MESSAGES.required
            : MASTER_DATA_MESSAGES.uuid
      });
    } else if (seen.has(employmentId)) {
      errors.push({
        field: `${prefix}employmentId`,
        message: DUTY_MESSAGES.memberDuplicate
      });
    } else {
      seen.add(employmentId);
    }

    if (typeof entry.isLead !== "boolean") {
      errors.push({
        field: `${prefix}isLead`,
        message:
          entry.isLead === undefined
            ? MASTER_DATA_MESSAGES.required
            : MASTER_DATA_MESSAGES.status
      });
    } else if (entry.isLead) {
      leads += 1;

      if (leads > 1) {
        errors.push({
          field: `${prefix}isLead`,
          message: DUTY_MESSAGES.leadMany
        });
      }
    }

    if (employmentId && typeof entry.isLead === "boolean") {
      members.push({ employmentId, isLead: entry.isLead });
    }
  });

  return members;
}

function parseDestinations(
  value: unknown,
  errors: FieldError[]
): DestinationInput[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > DUTY_DESTINATIONS_MAX
  ) {
    errors.push({ field: "destinations", message: DUTY_MESSAGES.destinations });

    return [];
  }

  const destinations: DestinationInput[] = [];

  value.forEach((entry, index) => {
    const prefix = `destinations.${index}.`;

    if (!isRecord(entry)) {
      errors.push({
        field: `destinations.${index}`,
        message: MASTER_DATA_MESSAGES.bodyObject
      });

      return;
    }

    errors.push(
      ...unknownFields(
        entry,
        ["placeText", "regionCode", "arriveOn", "leaveOn"],
        prefix
      )
    );

    const place =
      typeof entry.placeText === "string" ? entry.placeText.trim() : null;
    let ok = true;

    if (
      place === null ||
      place.length < DUTY_PLACE_MIN ||
      place.length > DUTY_PLACE_MAX
    ) {
      errors.push({
        field: `${prefix}placeText`,
        message:
          entry.placeText === undefined
            ? MASTER_DATA_MESSAGES.required
            : DUTY_MESSAGES.place
      });
      ok = false;
    }

    let regionCode: string | null = null;

    if (entry.regionCode !== undefined && entry.regionCode !== null) {
      if (
        typeof entry.regionCode === "string" &&
        REGION_CODE_PATTERN.test(entry.regionCode)
      ) {
        regionCode = entry.regionCode;
      } else {
        errors.push({
          field: `${prefix}regionCode`,
          message: DUTY_MESSAGES.regionCode
        });
        ok = false;
      }
    }

    for (const key of ["arriveOn", "leaveOn"] as const) {
      if (!isCalendarDay(entry[key])) {
        errors.push({
          field: `${prefix}${key}`,
          message:
            entry[key] === undefined
              ? MASTER_DATA_MESSAGES.required
              : DUTY_MESSAGES.day
        });
        ok = false;
      }
    }

    if (
      isCalendarDay(entry.arriveOn) &&
      isCalendarDay(entry.leaveOn) &&
      entry.leaveOn < entry.arriveOn
    ) {
      errors.push({
        field: `${prefix}leaveOn`,
        message: DUTY_MESSAGES.leaveBeforeArrive
      });
      ok = false;
    }

    if (ok) {
      destinations.push({
        placeText: place as string,
        regionCode,
        arriveOn: entry.arriveOn as string,
        leaveOn: entry.leaveOn as string
      });
    }
  });

  return destinations;
}

export function validateDutyOrderUpdate(
  raw: unknown
): Validated<DutyOrderUpdateInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, UPDATE_FIELDS);
  const value: DutyOrderUpdateInput = { rowVersion: rowVersionOf(raw, errors) };

  if (raw.title !== undefined) {
    const text = typeof raw.title === "string" ? raw.title.trim() : null;

    if (
      text === null ||
      text.length < DUTY_TITLE_MIN ||
      text.length > DUTY_TITLE_MAX
    ) {
      errors.push({ field: "title", message: DUTY_MESSAGES.title });
    } else {
      value.title = text;
    }
  }

  if (raw.taskText !== undefined) {
    const text = typeof raw.taskText === "string" ? raw.taskText.trim() : null;

    if (
      text === null ||
      text.length < DUTY_TASK_MIN ||
      text.length > DUTY_TASK_MAX
    ) {
      errors.push({ field: "taskText", message: DUTY_MESSAGES.task });
    } else {
      value.taskText = text;
    }
  }

  if (raw.basisText !== undefined) {
    if (raw.basisText === null) {
      value.basisText = null;
    } else if (
      typeof raw.basisText === "string" &&
      raw.basisText.trim().length <= DUTY_BASIS_MAX
    ) {
      // An empty basis is no basis: stored as null so the submission check reads it.
      value.basisText =
        raw.basisText.trim() === "" ? null : raw.basisText.trim();
    } else {
      errors.push({ field: "basisText", message: DUTY_MESSAGES.basis });
    }
  }

  for (const key of ["startsOn", "endsOn"] as const) {
    if (raw[key] !== undefined) {
      if (isCalendarDay(raw[key])) {
        value[key] = raw[key] as string;
      } else {
        errors.push({ field: key, message: DUTY_MESSAGES.day });
      }
    }
  }

  if (
    value.startsOn !== undefined &&
    value.endsOn !== undefined &&
    value.endsOn < value.startsOn
  ) {
    errors.push({ field: "endsOn", message: DUTY_MESSAGES.periodOrder });
  }

  if (raw.members !== undefined) {
    value.members = parseMembers(raw.members, errors);
  }

  if (raw.destinations !== undefined) {
    value.destinations = parseDestinations(raw.destinations, errors);
  }

  if (
    errors.length === 0 &&
    Object.keys(raw).every((key) => key === "rowVersion")
  ) {
    errors.push({ field: "body", message: DUTY_MESSAGES.nothingToChange });
  }

  return finish(errors, value);
}

/** Destinations whose days leave the range of the duty order, as field errors. */
export function destinationRangeErrors(
  destinations: readonly DestinationInput[],
  startsOn: string,
  endsOn: string
): FieldError[] {
  const errors: FieldError[] = [];

  destinations.forEach((destination, index) => {
    if (destination.arriveOn < startsOn || destination.arriveOn > endsOn) {
      errors.push({
        field: `destinations.${index}.arriveOn`,
        message: DUTY_MESSAGES.outsideRange
      });
    }

    if (destination.leaveOn < startsOn || destination.leaveOn > endsOn) {
      errors.push({
        field: `destinations.${index}.leaveOn`,
        message: DUTY_MESSAGES.outsideRange
      });
    }
  });

  return errors;
}

// --- costs -----------------------------------------------------------------------------

export type CostLineInput = {
  memberId: string | null;
  component: CostComponent;
  fundingSource: string;
  accountCode: string | null;
  quantity: string;
  unitLabel: string;
  unitPrice: string;
  /** Computed here with whole cents; the database computes it again. */
  amountCents: bigint;
};

export type CostsWriteInput = {
  rowVersion: number;
  lines: CostLineInput[];
  departFrom: string | null;
  transportMode: string | null;
  totalCents: bigint;
};

/**
 * `id` and `amount` of a line, and `total` of the body, are accepted and IGNORED: a
 * client that echoes a read back, or sends an amount of its own, gets the server's
 * figures (TST-009-2). Any other unknown field is refused.
 */
const LINE_FIELDS = [
  "id",
  "amount",
  "memberId",
  "component",
  "fundingSource",
  "accountCode",
  "quantity",
  "unitLabel",
  "unitPrice"
] as const;

export function validateCostsWrite(raw: unknown): Validated<CostsWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, [
    "total",
    "lines",
    "departFrom",
    "transportMode",
    "rowVersion"
  ]);
  const rowVersion = rowVersionOf(raw, errors);
  const lines: CostLineInput[] = [];
  let totalCents = 0n;

  if (!Array.isArray(raw.lines) || raw.lines.length > DUTY_COST_LINES_MAX) {
    errors.push({ field: "lines", message: DUTY_MESSAGES.lines });
  } else {
    raw.lines.forEach((entry, index) => {
      const prefix = `lines.${index}.`;

      if (!isRecord(entry)) {
        errors.push({
          field: `lines.${index}`,
          message: MASTER_DATA_MESSAGES.bodyObject
        });

        return;
      }

      errors.push(...unknownFields(entry, LINE_FIELDS, prefix));

      let ok = true;
      const fail = (key: string, message: string) => {
        errors.push({ field: `${prefix}${key}`, message });
        ok = false;
      };

      let memberId: string | null = null;

      if (entry.memberId !== undefined && entry.memberId !== null) {
        if (isUuid(entry.memberId)) {
          memberId = entry.memberId.toLowerCase();
        } else {
          fail("memberId", MASTER_DATA_MESSAGES.uuid);
        }
      }

      if (
        typeof entry.component !== "string" ||
        !(COST_COMPONENTS as readonly string[]).includes(entry.component)
      ) {
        fail("component", DUTY_MESSAGES.component);
      }

      const funding =
        typeof entry.fundingSource === "string"
          ? entry.fundingSource.trim()
          : "";

      if (funding.length < 1 || funding.length > DUTY_FUNDING_MAX) {
        fail("fundingSource", DUTY_MESSAGES.funding);
      }

      let accountCode: string | null = null;

      if (entry.accountCode !== undefined && entry.accountCode !== null) {
        const text =
          typeof entry.accountCode === "string"
            ? entry.accountCode.trim()
            : null;

        if (text === null || text.length > DUTY_ACCOUNT_MAX) {
          fail("accountCode", DUTY_MESSAGES.account);
        } else {
          accountCode = text === "" ? null : text;
        }
      }

      const quantity = entry.quantity;

      if (
        typeof quantity !== "string" ||
        !QUANTITY_PATTERN.test(quantity) ||
        centsOf(quantity) === 0n
      ) {
        fail("quantity", DUTY_MESSAGES.quantity);
      }

      const unitLabel =
        typeof entry.unitLabel === "string" ? entry.unitLabel.trim() : "";

      if (unitLabel.length < 1 || unitLabel.length > DUTY_UNIT_LABEL_MAX) {
        fail("unitLabel", DUTY_MESSAGES.unitLabel);
      }

      const unitPrice = entry.unitPrice;

      if (typeof unitPrice !== "string" || !PRICE_PATTERN.test(unitPrice)) {
        fail("unitPrice", DUTY_MESSAGES.unitPrice);
      }

      if (!ok) {
        return;
      }

      const amountCents = lineAmountCents(
        quantity as string,
        unitPrice as string
      );

      if (amountCents > MAX_AMOUNT_CENTS) {
        fail("unitPrice", DUTY_MESSAGES.amountTooLarge);

        return;
      }

      totalCents += amountCents;
      lines.push({
        memberId,
        component: entry.component as CostComponent,
        fundingSource: funding,
        accountCode,
        quantity: quantity as string,
        unitLabel,
        unitPrice: unitPrice as string,
        amountCents
      });
    });
  }

  if (totalCents > MAX_AMOUNT_CENTS) {
    errors.push({ field: "lines", message: DUTY_MESSAGES.totalTooLarge });
  }

  let departFrom: string | null = null;
  let transportMode: string | null = null;

  for (const [key, max, tooLong] of [
    ["departFrom", DUTY_DEPART_FROM_MAX, DUTY_MESSAGES.departFromLength],
    ["transportMode", DUTY_TRANSPORT_MAX, DUTY_MESSAGES.transportLength]
  ] as const) {
    const given = raw[key];

    if (given === undefined || given === null) {
      continue;
    }

    const text = typeof given === "string" ? given.trim() : null;

    if (text === null || text.length > max) {
      errors.push({ field: key, message: tooLong });
    } else if (key === "departFrom") {
      departFrom = text === "" ? null : text;
    } else {
      transportMode = text === "" ? null : text;
    }
  }

  // REQ-051: lines are a cost, and a cost needs the two SPD fields.
  if (lines.length > 0) {
    if (departFrom === null && !errors.some((e) => e.field === "departFrom")) {
      errors.push({ field: "departFrom", message: DUTY_MESSAGES.departFrom });
    }

    if (
      transportMode === null &&
      !errors.some((e) => e.field === "transportMode")
    ) {
      errors.push({
        field: "transportMode",
        message: DUTY_MESSAGES.transportMode
      });
    }
  }

  return finish(errors, {
    rowVersion,
    lines,
    departFrom,
    transportMode,
    totalCents
  });
}

// --- conflict check and submission -----------------------------------------------------

export type ConflictCheckInput = {
  employmentIds: string[];
  startsOn: string;
  endsOn: string;
  hasCost: boolean;
  ignoreDutyOrderId: string | null;
};

export function validateConflictCheck(
  raw: unknown
): Validated<ConflictCheckInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, [
    "employmentIds",
    "startsOn",
    "endsOn",
    "hasCost",
    "ignoreDutyOrderId"
  ]);
  const employmentIds: string[] = [];

  if (
    !Array.isArray(raw.employmentIds) ||
    raw.employmentIds.length < 1 ||
    raw.employmentIds.length > DUTY_MEMBERS_MAX
  ) {
    errors.push({ field: "employmentIds", message: DUTY_MESSAGES.employments });
  } else {
    raw.employmentIds.forEach((id, index) => {
      if (isUuid(id)) {
        if (!employmentIds.includes(id.toLowerCase())) {
          employmentIds.push(id.toLowerCase());
        }
      } else {
        errors.push({
          field: `employmentIds.${index}`,
          message: MASTER_DATA_MESSAGES.uuid
        });
      }
    });
  }

  for (const key of ["startsOn", "endsOn"] as const) {
    if (!isCalendarDay(raw[key])) {
      errors.push({
        field: key,
        message:
          raw[key] === undefined
            ? MASTER_DATA_MESSAGES.required
            : DUTY_MESSAGES.day
      });
    }
  }

  if (
    isCalendarDay(raw.startsOn) &&
    isCalendarDay(raw.endsOn) &&
    raw.endsOn < raw.startsOn
  ) {
    errors.push({ field: "endsOn", message: DUTY_MESSAGES.periodOrder });
  }

  if (typeof raw.hasCost !== "boolean") {
    errors.push({
      field: "hasCost",
      message:
        raw.hasCost === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.status
    });
  }

  let ignoreDutyOrderId: string | null = null;

  if (raw.ignoreDutyOrderId !== undefined && raw.ignoreDutyOrderId !== null) {
    if (isUuid(raw.ignoreDutyOrderId)) {
      ignoreDutyOrderId = raw.ignoreDutyOrderId.toLowerCase();
    } else {
      errors.push({
        field: "ignoreDutyOrderId",
        message: MASTER_DATA_MESSAGES.uuid
      });
    }
  }

  return finish(errors, {
    employmentIds,
    startsOn: raw.startsOn as string,
    endsOn: raw.endsOn as string,
    hasCost: raw.hasCost as boolean,
    ignoreDutyOrderId
  });
}

export type SubmitInput = { rowVersion: number };

export function validateSubmit(raw: unknown): Validated<SubmitInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["rowVersion"]);

  return finish(errors, { rowVersion: rowVersionOf(raw, errors) });
}

// --- what a submission still lacks -----------------------------------------------------

export type SubmissionSubject = {
  agendaId: string | null;
  title: string;
  taskText: string;
  basisText: string | null;
  members: number;
  destinations: number;
  hasCost: boolean;
  departFrom: string | null;
  transportMode: string | null;
};

/**
 * The fields a submission is refused for (REQ-006, REQ-051): the answer of
 * `400 VALIDATION_ERROR` names each one, and the screen marks the matching field.
 */
export function submissionGaps(subject: SubmissionSubject): FieldError[] {
  const gaps: FieldError[] = [];

  if (subject.title.trim().length < DUTY_TITLE_MIN) {
    gaps.push({ field: "title", message: DUTY_MESSAGES.title });
  }

  if (subject.taskText.trim().length < DUTY_TASK_MIN) {
    gaps.push({ field: "taskText", message: DUTY_MESSAGES.task });
  }

  if (subject.agendaId === null && (subject.basisText ?? "").trim() === "") {
    gaps.push({ field: "basisText", message: MASTER_DATA_MESSAGES.required });
  }

  if (subject.members < 1) {
    gaps.push({ field: "members", message: DUTY_MESSAGES.members });
  }

  if (subject.destinations < 1) {
    gaps.push({ field: "destinations", message: DUTY_MESSAGES.destinations });
  }

  if (subject.hasCost) {
    if ((subject.departFrom ?? "").trim() === "") {
      gaps.push({ field: "departFrom", message: DUTY_MESSAGES.departFrom });
    }

    if ((subject.transportMode ?? "").trim() === "") {
      gaps.push({
        field: "transportMode",
        message: DUTY_MESSAGES.transportMode
      });
    }
  }

  return gaps;
}

// --- staff search ----------------------------------------------------------------------

/** `search`, `cursor` and `limit` of `sskStaffSearch`. The cursor is opaque and decoded by the directory. */
export type StaffQuery = {
  search: string | null;
  cursor: string | null;
  limit: number;
};

/** The words of a search for employees, `null` for none, with what is wrong with them. */
export function readStaffSearch(params: URLSearchParams): {
  search: string | null;
  errors: FieldError[];
} {
  const { text, errors } = checkText("search", params.get("search") ?? "");
  const search = text.trim() || null;

  if (search && errors.length === 0) {
    if (search.length > DUTY_STAFF_SEARCH_MAX) {
      errors.push({ field: "search", message: DUTY_MESSAGES.searchTooLong });
    } else if (search.length < DUTY_STAFF_SEARCH_MIN) {
      errors.push({ field: "search", message: DUTY_MESSAGES.search });
    }
  }

  return { search, errors };
}

export function validateStaffQuery(url: URL): Validated<StaffQuery> {
  const { search, errors } = readStaffSearch(url.searchParams);
  let limit = 25;
  const limitText = url.searchParams.get("limit");

  if (limitText) {
    const parsed = Number(limitText);

    if (![10, 25, 50].includes(parsed)) {
      errors.push({
        field: "limit",
        message: "Baris per halaman harus 10, 25, atau 50."
      });
    } else {
      limit = parsed;
    }
  }

  const cursor = url.searchParams.get("cursor");

  if (cursor !== null && cursor.length > 400) {
    errors.push({ field: "cursor", message: "Kursor tidak sah." });
  }

  return finish(errors, {
    search,
    cursor: cursor && cursor !== "" ? cursor : null,
    limit
  });
}
