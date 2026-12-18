/**
 * What issuing a document needs that has no database in it (REQ-023, REQ-025,
 * REQ-026, REQ-049, REQ-050; ALG-004, ALG-009; contract `IssueWrite`):
 *
 *   - the request body, validated;
 *   - the number pattern and how a number is written from it;
 *   - the snapshot a document freezes, built from the blocks of the template in force
 *     and the facts the application read: every placeholder is replaced by its value,
 *     so the print form (`document-print.ts`) draws a document from the row alone.
 *
 * The official number pattern and the classification code wait for OD-03
 * (`(ditetapkan pemilik; belum ditetapkan)`): the default patterns below are SAMPLES
 * that start with `CONTOH/`, so a number made before the decision cannot be mistaken
 * for an official one. A tenant's pattern is data on its number series, never code.
 *
 * Pure: no database, no clock.
 */
import type { CanonicalValue } from "./duty-order-snapshot";
import {
  MASTER_DATA_MESSAGES,
  type FieldError,
  type Validated
} from "./master-data-validation";
import { isCalendarDay, type SskDocumentType } from "./version-validation";

// --- the request -----------------------------------------------------------------------

export type IssueWriteInput = { datedOn: string; rowVersion: number };

export const ISSUE_MESSAGES = {
  datedOn: "Tanggal naskah harus berformat TTTT-BB-HH dan tanggal yang ada."
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `datedOn` and `rowVersion` of `sskDocumentIssue`; nothing else is accepted. */
export function validateIssueWrite(raw: unknown): Validated<IssueWriteInput> {
  if (!isRecord(raw)) {
    return {
      valid: false,
      errors: [{ field: "body", message: MASTER_DATA_MESSAGES.bodyObject }]
    };
  }

  const errors: FieldError[] = Object.keys(raw)
    .filter((key) => key !== "datedOn" && key !== "rowVersion")
    .map((key) => ({ field: key, message: MASTER_DATA_MESSAGES.unknownField }));

  if (raw.datedOn === undefined) {
    errors.push({ field: "datedOn", message: MASTER_DATA_MESSAGES.required });
  } else if (!isCalendarDay(raw.datedOn)) {
    errors.push({ field: "datedOn", message: ISSUE_MESSAGES.datedOn });
  }

  if (raw.rowVersion === undefined) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.required
    });
  } else if (
    typeof raw.rowVersion !== "number" ||
    !Number.isInteger(raw.rowVersion) ||
    raw.rowVersion < 1
  ) {
    errors.push({
      field: "rowVersion",
      message: MASTER_DATA_MESSAGES.rowVersion
    });
  }

  return errors.length > 0
    ? { valid: false, errors }
    : {
        valid: true,
        value: {
          datedOn: raw.datedOn as string,
          rowVersion: raw.rowVersion as number
        }
      };
}

// --- the number --------------------------------------------------------------------------

/**
 * The sample patterns of a new number series (OD-03 has not fixed the official one).
 * The travel order carries its kind so that an ST and an SPD of the same unit and year
 * never write the same text (the number book is unique on the written number).
 */
export const DEFAULT_NUMBER_PATTERNS: Readonly<
  Record<SskDocumentType, string>
> = {
  st: "CONTOH/{seq}/{unit}/{year}",
  spd: "CONTOH/SPD/{seq}/{unit}/{year}"
};

/** The counter is written with at least this many digits. */
export const NUMBER_SEQUENCE_WIDTH = 3;

export function formatDocumentNumber(
  pattern: string,
  parts: { seq: number; unit: string; year: number }
): string {
  return pattern
    .replaceAll("{seq}", String(parts.seq).padStart(NUMBER_SEQUENCE_WIDTH, "0"))
    .replaceAll("{unit}", parts.unit)
    .replaceAll("{year}", String(parts.year));
}

// --- dates, written the way a letter writes them ---------------------------------------------

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember"
] as const;

/** `2027-02-03` as `3 Februari 2027`; anything that is not a day is returned as it is. */
export function formatLongDate(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  if (!match) {
    return day;
  }

  return `${Number(match[3])} ${MONTHS_ID[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

// --- the snapshot --------------------------------------------------------------------------

export type TemplateBlockFacts = {
  kind: string;
  text?: string;
  placeholder?: string;
};

export type SnapshotMemberFacts = {
  sortNo: number;
  name: string;
  rankGrade: string | null;
  employeeNumber: string | null;
  positionTitle: string;
  travelClass: string | null;
};

export type SnapshotDestinationFacts = {
  placeText: string;
  arriveOn: string;
  leaveOn: string;
};

export type SnapshotFacts = {
  documentType: SskDocumentType;
  number: string;
  datedOn: string;
  /** The lines of the letterhead: the government, the office, the unit, bold last. */
  letterheadLines: readonly string[];
  /** Where a letter is written. No source holds it yet, so it is usually empty. */
  place: string | null;
  unitName: string;
  unitAddress: string | null;
  /** The contact line of the letterhead (telephone, e-mail), under the address. */
  unitContact: string | null;
  taskText: string;
  basisText: string | null;
  startsOn: string;
  endsOn: string;
  /** The seat of the executors: where a journey starts and ends. */
  seat: string | null;
  /** The executors the letter names: all of them for an ST, one for an SPD. */
  members: readonly SnapshotMemberFacts[];
  destinations: readonly SnapshotDestinationFacts[];
  signer: {
    name: string;
    title: string;
    rank: string | null;
    employeeNumber: string | null;
  };
  /** The offices that approved below the signer, highest first, at most three (ALG-009). */
  initials: readonly string[];
};

export const DOCUMENT_TITLES: Readonly<Record<SskDocumentType, string>> = {
  st: "SURAT TUGAS",
  spd: "SURAT PERJALANAN DINAS"
};

/** The most initials a letter carries (Perbup 7/2025 Pasal 35 and 36). */
export const MAX_INITIALS = 3;

function placeholderValue(placeholder: string, facts: SnapshotFacts): string {
  switch (placeholder) {
    case "document.number":
      return facts.number;
    case "document.date":
      return formatLongDate(facts.datedOn);
    case "document.place":
      return facts.place ?? "";
    case "unit.name":
      return facts.unitName;
    case "unit.address":
      return facts.unitAddress ?? "";
    case "duty_order.basis":
      return facts.basisText ?? "";
    case "duty_order.purpose":
      return facts.taskText;
    case "duty_order.location":
      return [...new Set(facts.destinations.map((d) => d.placeText))].join(
        "; "
      );
    case "duty_order.starts_on":
      return formatLongDate(facts.startsOn);
    case "duty_order.ends_on":
      return formatLongDate(facts.endsOn);
    case "signer.name":
      return facts.signer.name;
    case "signer.title":
      return facts.signer.title;
    case "signer.rank":
      // The travel order form does not print the rank (ALG-009 item 4).
      return facts.documentType === "spd" ? "" : (facts.signer.rank ?? "");
    case "signer.employee_number":
      return facts.signer.employeeNumber ?? "";
    default:
      return "";
  }
}

function memberRows(facts: SnapshotFacts): string[][] {
  return facts.members.map((member, index) =>
    facts.documentType === "spd"
      ? [
          member.name,
          member.rankGrade ?? "",
          member.employeeNumber ?? "",
          member.positionTitle,
          member.travelClass ?? ""
        ]
      : [
          String(index + 1),
          member.name,
          member.rankGrade ?? "",
          member.employeeNumber ?? "",
          member.positionTitle
        ]
  );
}

const MEMBER_HEAD: Readonly<Record<SskDocumentType, readonly string[]>> = {
  st: ["No", "Nama", "Pangkat/Golongan", "NIP", "Jabatan"],
  spd: ["Nama", "Pangkat/Golongan", "NIP", "Jabatan", "Tingkat biaya"]
};

function signatureLines(facts: SnapshotFacts): string[] {
  const dateLine = facts.place
    ? `${facts.place}, ${formatLongDate(facts.datedOn)}`
    : formatLongDate(facts.datedOn);
  const lines = [dateLine, facts.signer.title, "", "", facts.signer.name];
  const rank = facts.documentType === "spd" ? null : facts.signer.rank;

  if (rank) {
    lines.push(rank);
  }

  if (facts.signer.employeeNumber) {
    lines.push(`NIP ${facts.signer.employeeNumber}`);
  }

  return lines;
}

type SnapshotBlock = {
  kind: string;
  text?: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
  strong?: number;
};

/**
 * The frozen content of a letter (REQ-025): the blocks of the template in force, each
 * with its placeholders replaced by the facts. A block whose value is empty is left
 * out rather than printed as an empty line. The result is plain data, so its
 * fingerprint is the fingerprint of what was reviewed.
 */
export function buildDocumentSnapshot(
  templateBlocks: readonly TemplateBlockFacts[],
  facts: SnapshotFacts
): CanonicalValue {
  const blocks: SnapshotBlock[] = [];

  for (const block of templateBlocks) {
    switch (block.kind) {
      case "letterhead": {
        const lines = [
          ...facts.letterheadLines,
          ...(facts.unitAddress ? [facts.unitAddress] : []),
          ...(facts.unitContact ? [facts.unitContact] : [])
        ];

        if (lines.length > 0) {
          // The name of the institution is the last of the offices: bold.
          const head: SnapshotBlock = { kind: "letterhead", lines };

          if (facts.letterheadLines.length > 0) {
            head.strong = facts.letterheadLines.length - 1;
          }

          blocks.push(head);
        }

        break;
      }
      case "heading":
        blocks.push({
          kind: "heading",
          text: block.text ?? DOCUMENT_TITLES[facts.documentType]
        });
        break;
      case "text":
        if (block.text) {
          blocks.push({ kind: "text", text: block.text });
        }

        break;
      case "field": {
        const value = placeholderValue(block.placeholder ?? "", facts);

        if (value !== "") {
          blocks.push({ kind: "text", text: value });
        }

        break;
      }
      case "members":
        blocks.push({
          kind: "members",
          head: [...MEMBER_HEAD[facts.documentType]],
          rows: memberRows(facts)
        });
        break;
      case "destinations":
        blocks.push({
          kind: "destinations",
          head: ["No", "Tujuan", "Tiba", "Selesai"],
          rows: facts.destinations.map((destination, index) => [
            String(index + 1),
            destination.placeText,
            formatLongDate(destination.arriveOn),
            formatLongDate(destination.leaveOn)
          ])
        });
        break;
      case "itinerary": {
        // The back of the travel order: the seat, every destination in turn, then
        // the seat again. The arrival and departure cells stay empty: the officials
        // at each place write the date, name and employee number themselves.
        const seat = facts.seat ?? facts.unitName;
        const stops = [
          seat,
          ...facts.destinations.map((destination) => destination.placeText),
          seat
        ];

        blocks.push({
          kind: "itinerary",
          head: [
            "No",
            "Tempat",
            "Tiba (tanggal, nama, NIP)",
            "Berangkat (tanggal, nama, NIP)"
          ],
          rows: stops.map((stop, index) => [String(index + 1), stop, "", ""])
        });
        break;
      }
      case "initials":
        if (facts.initials.length > 0) {
          blocks.push({
            kind: "initials",
            lines: ["Paraf:", ...facts.initials.slice(0, MAX_INITIALS)]
          });
        }

        break;
      case "signature":
        blocks.push({ kind: "signature", lines: signatureLines(facts) });
        break;
      default:
        break;
    }
  }

  return {
    v: 1,
    documentType: facts.documentType,
    title: DOCUMENT_TITLES[facts.documentType],
    number: facts.number,
    blocks: blocks as unknown as CanonicalValue
  };
}
