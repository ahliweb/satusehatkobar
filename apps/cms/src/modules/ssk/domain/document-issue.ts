/**
 * What issuing a document needs that has no database in it (REQ-023, REQ-025,
 * REQ-026, REQ-049, REQ-050; ALG-004, ALG-009; contract `IssueWrite`):
 *
 *   - the request body, validated;
 *   - the number pattern and how a number is written from it;
 *   - the snapshot a document freezes, built from the blocks of the template in force
 *     and the facts the application read: every placeholder is replaced by its value
 *     and every fixed form is written out (`letter-forms.ts`), so the print form
 *     (`document-print.ts`) draws a document from the row alone.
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
  backSheetBlocks,
  closingLines,
  dutyFormBlocks,
  formatLongDate,
  itineraryTable,
  placesOf,
  travelFormBlocks,
  type SnapshotBlock,
  type SnapshotLogo
} from "./letter-forms";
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
  /** Required on a recorded position, so `null` means that none is recorded. */
  travelClass: string | null;
  unitName: string;
  /** `null` on a round submitted before the institution was kept with the executor. */
  institutionName: string | null;
  /** What the journey is charged to, without an amount (ALG-009 item 10). */
  budgetCodes: readonly string[];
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
  /** The logos in force when the letter is issued; none until one is uploaded. */
  logos: readonly SnapshotLogo[];
  /** The institution of the order: the letterhead's, and the one that pays. */
  institutionName: string;
  title: string;
  taskText: string;
  basisText: string | null;
  /** The agenda the order was made from, as it was then. */
  agenda: { title: string; startsOn: string; endsOn: string } | null;
  startsOn: string;
  endsOn: string;
  /** The seat of the executors: where a journey starts and ends. */
  seat: string | null;
  transportMode: string | null;
  /** The number of the ST a travel order belongs to. */
  dutyLetterNumber: string | null;
  /** The executors the letter names: all of them for an ST, one for an SPD. */
  members: readonly SnapshotMemberFacts[];
  destinations: readonly SnapshotDestinationFacts[];
  signer: {
    name: string;
    /** The title under the letter, with `Plt.` or `Plh.` when it applies. */
    title: string;
    /** The title without the acting prefix: row 1 of a travel order. */
    office: string;
    rank: string | null;
    /** Whether a position is recorded: without one the rank is unknown, not absent. */
    positionRecorded: boolean;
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
      return placesOf(facts);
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

          if (facts.logos.length > 0) {
            head.logos = [...facts.logos];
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
      case "duty_form":
        blocks.push(...dutyFormBlocks(facts));
        break;
      case "travel_form":
        blocks.push(...travelFormBlocks(facts));
        break;
      case "itinerary":
        // The back of a travel order. On a duty letter it is the stops alone.
        blocks.push(
          ...(facts.documentType === "spd"
            ? backSheetBlocks(facts)
            : [itineraryTable(facts)])
        );
        break;
      case "initials":
        if (facts.initials.length > 0) {
          blocks.push({
            kind: "initials",
            lines: ["Paraf hierarki", ...facts.initials.slice(0, MAX_INITIALS)]
          });
        }

        break;
      case "signature":
        blocks.push({ kind: "signature", lines: closingLines(facts) });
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
