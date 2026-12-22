/**
 * Request validation for the versioned records: approval flows and letter templates
 * (contract `docs/ssk/kontrak/openapi.yaml`, schemas `PolicyWrite`, `TemplateWrite`,
 * `PublishWrite`).
 *
 * Pure: no database, no clock. Every schema of the contract is
 * `additionalProperties: false`, so an unknown field is refused rather than
 * ignored. Field messages are product text in Indonesian (the screen shows them as
 * they are); `error.message` of the response stays a short technical sentence in
 * English.
 *
 * Values that wait for the owner are not decided here: the flow of each level
 * (OD-02) is data, the signer title of a travel order (OD-04) is data, and the
 * waiting time (OD-07) is data. What is fixed is the contract's shape: one to ten
 * steps, one to sixty blocks, and the closed lists below.
 */
import {
  SSK_ORG_LEVELS,
  SSK_ROLE_KEYS,
  type SskOrgLevel,
  type SskRoleKey
} from "./organization";
import type { FieldError, Validated } from "./master-data-validation";

export const SSK_POLICY_UNIT_SOURCES = [
  "own_unit",
  "parent_unit",
  "institution"
] as const;
export type SskPolicyUnitSource = (typeof SSK_POLICY_UNIT_SOURCES)[number];

export const SSK_POLICY_CONDITIONS = [
  "always",
  "has_cost",
  "from_subunit"
] as const;
export type SskPolicyCondition = (typeof SSK_POLICY_CONDITIONS)[number];

export const SSK_POLICY_MAX_STEPS = 10;
export const SSK_DOCUMENT_TYPES = ["st", "spd"] as const;
export type SskDocumentType = (typeof SSK_DOCUMENT_TYPES)[number];

export const SSK_TEMPLATE_BLOCK_KINDS = [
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
] as const;
export type SskTemplateBlockKind = (typeof SSK_TEMPLATE_BLOCK_KINDS)[number];

/** The letter a fixed form belongs to (ALG-009); every other block fits both. */
const FORM_OF: Partial<Record<SskTemplateBlockKind, SskDocumentType>> = {
  duty_form: "st",
  travel_form: "spd"
};

/**
 * The closed list of values a `field` block may name. A copy of the contract's
 * `TemplateBlock.placeholder` and of the SQL function
 * `awcms_ssk_template_placeholders()`; `tests/ssk-template-blocks.test.ts` holds the
 * three equal. The list is a proposal of the S1/05 slice, not an owner decision.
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

export const TEMPLATE_MAX_BLOCKS = 60;
export const TEMPLATE_TEXT_MAX_LENGTH = 2000;
export const LEGAL_BASIS_MIN_LENGTH = 3;
export const LEGAL_BASIS_MAX_LENGTH = 160;
export const SIGNER_TITLE_MAX_LENGTH = 80;

export const VERSION_MESSAGES = {
  bodyObject: "Isi permintaan harus berupa objek.",
  unknownField: "Isian ini tidak dikenal.",
  required: "Isian ini wajib diisi.",
  orgLevel: "Tingkat organisasi tidak dikenal.",
  steps: "Isi 1 sampai 10 langkah.",
  step: "Langkah tidak sah.",
  stepNo: "Nomor langkah harus berurutan mulai dari 1.",
  roleKey: "Jabatan tidak dikenal.",
  unitSource: "Sumber unit tidak dikenal.",
  condition: "Syarat tidak dikenal.",
  finalLast:
    "Langkah terakhir harus pejabat akhir dan selalu berlaku; hanya langkah itu yang akhir.",
  maxWait: "Isi bilangan hari bulat, 1 atau lebih.",
  documentType: "Jenis naskah harus ST atau SPD.",
  legalBasis: "Dasar hukum harus 3 sampai 160 karakter.",
  signerTitle: "Sebutan penanda tangan paling banyak 80 karakter.",
  signerSpdOnly: "Hanya SPD yang punya sebutan penanda tangan.",
  blocks: "Isi 1 sampai 60 blok.",
  block: "Blok tidak sah.",
  blockKind: "Jenis blok tidak dikenal.",
  blockOtherLetter: "Blok ini milik jenis naskah yang lain.",
  blockText:
    "Isi teks 1 sampai 2000 karakter, tanpa tanda kurung sudut: templat bukan HTML.",
  blockTextNotAllowed: "Jenis blok ini tidak memuat teks.",
  blockPlaceholder: "Pilih nilai dari daftar yang tersedia.",
  blockPlaceholderNotAllowed: "Jenis blok ini tidak memuat nilai.",
  date: "Tanggal harus berformat YYYY-MM-DD.",
  dateNotBeforeToday: "Pilih tanggal hari ini atau sesudahnya.",
  dateBeforePrevious:
    "Tanggal berlaku tidak boleh sebelum tanggal berlaku versi terbit sebelumnya."
} as const;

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
      message: VERSION_MESSAGES.unknownField
    }));
}

function bodyNotObject(): Validated<never> {
  return {
    valid: false,
    errors: [{ field: "body", message: VERSION_MESSAGES.bodyObject }]
  };
}

function finish<T>(errors: FieldError[], value: T): Validated<T> {
  return errors.length > 0 ? { valid: false, errors } : { valid: true, value };
}

function oneOf<T extends string>(
  list: readonly T[],
  value: unknown
): value is T {
  return (
    typeof value === "string" && (list as readonly string[]).includes(value)
  );
}

// --- approval flows ------------------------------------------------------------------

export type PolicyStepInput = {
  stepNo: number;
  roleKey: SskRoleKey;
  unitSource: SskPolicyUnitSource;
  condition: SskPolicyCondition;
  isFinal: boolean;
  maxWaitWorkDays: number | null;
};

export type PolicyWriteInput = {
  orgLevel: SskOrgLevel;
  steps: PolicyStepInput[];
};

const POLICY_FIELDS = ["orgLevel", "steps"] as const;
const STEP_FIELDS = [
  "stepNo",
  "roleKey",
  "unitSource",
  "condition",
  "isFinal",
  "maxWaitWorkDays"
] as const;

export function validatePolicyWrite(raw: unknown): Validated<PolicyWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, POLICY_FIELDS);

  if (!oneOf(SSK_ORG_LEVELS, raw.orgLevel)) {
    errors.push({
      field: "orgLevel",
      message:
        raw.orgLevel === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.orgLevel
    });
  }

  const steps: PolicyStepInput[] = [];

  if (
    !Array.isArray(raw.steps) ||
    raw.steps.length < 1 ||
    raw.steps.length > SSK_POLICY_MAX_STEPS
  ) {
    errors.push({
      field: "steps",
      message:
        raw.steps === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.steps
    });
  } else {
    raw.steps.forEach((entry: unknown, index: number) => {
      const at = `steps.${index}.`;

      if (!isRecord(entry)) {
        errors.push({
          field: `steps.${index}`,
          message: VERSION_MESSAGES.step
        });

        return;
      }

      errors.push(...unknownFields(entry, STEP_FIELDS, at));

      const stepNo = entry.stepNo;

      if (
        typeof stepNo !== "number" ||
        !Number.isInteger(stepNo) ||
        stepNo !== index + 1
      ) {
        errors.push({ field: `${at}stepNo`, message: VERSION_MESSAGES.stepNo });
      }

      if (!oneOf(SSK_ROLE_KEYS, entry.roleKey)) {
        errors.push({
          field: `${at}roleKey`,
          message:
            entry.roleKey === undefined
              ? VERSION_MESSAGES.required
              : VERSION_MESSAGES.roleKey
        });
      }

      if (!oneOf(SSK_POLICY_UNIT_SOURCES, entry.unitSource)) {
        errors.push({
          field: `${at}unitSource`,
          message:
            entry.unitSource === undefined
              ? VERSION_MESSAGES.required
              : VERSION_MESSAGES.unitSource
        });
      }

      if (!oneOf(SSK_POLICY_CONDITIONS, entry.condition)) {
        errors.push({
          field: `${at}condition`,
          message:
            entry.condition === undefined
              ? VERSION_MESSAGES.required
              : VERSION_MESSAGES.condition
        });
      }

      if (typeof entry.isFinal !== "boolean") {
        errors.push({
          field: `${at}isFinal`,
          message:
            entry.isFinal === undefined
              ? VERSION_MESSAGES.required
              : VERSION_MESSAGES.step
        });
      }

      const wait = entry.maxWaitWorkDays;

      if (
        wait !== undefined &&
        wait !== null &&
        (typeof wait !== "number" ||
          !Number.isInteger(wait) ||
          wait < 1 ||
          // The column is a smallint: the cap is the storage limit, not a policy.
          wait > 32767)
      ) {
        errors.push({
          field: `${at}maxWaitWorkDays`,
          message: VERSION_MESSAGES.maxWait
        });
      }

      steps.push({
        stepNo: index + 1,
        roleKey: entry.roleKey as SskRoleKey,
        unitSource: entry.unitSource as SskPolicyUnitSource,
        condition: entry.condition as SskPolicyCondition,
        isFinal: entry.isFinal === true,
        maxWaitWorkDays: typeof wait === "number" ? wait : null
      });
    });

    // Exactly one final step, it is the last, and it is always taken. Reported on
    // the step that breaks the rule so the screen can point at it.
    if (errors.length === 0 || steps.length === raw.steps.length) {
      const last = steps.length - 1;

      steps.forEach((step, index) => {
        const isLast = index === last;

        if (isLast && !(step.isFinal && step.condition === "always")) {
          errors.push({
            field: `steps.${index}.isFinal`,
            message: VERSION_MESSAGES.finalLast
          });
        } else if (!isLast && step.isFinal) {
          errors.push({
            field: `steps.${index}.isFinal`,
            message: VERSION_MESSAGES.finalLast
          });
        }
      });
    }
  }

  return finish(errors, {
    orgLevel: raw.orgLevel as SskOrgLevel,
    steps
  });
}

// --- letter templates ---------------------------------------------------------------------

export type TemplateBlockInput = {
  kind: SskTemplateBlockKind;
  text?: string;
  placeholder?: SskTemplatePlaceholder;
};

export type TemplateWriteInput = {
  documentType: SskDocumentType;
  legalBasis: string;
  signerTitle: string | null;
  blocks: TemplateBlockInput[];
};

const TEMPLATE_FIELDS = [
  "documentType",
  "legalBasis",
  "signerTitle",
  "blocks"
] as const;
const BLOCK_FIELDS = ["kind", "text", "placeholder"] as const;
const ANGLE_BRACKET = /[<>]/;

export function validateTemplateWrite(
  raw: unknown
): Validated<TemplateWriteInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, TEMPLATE_FIELDS);

  if (!oneOf(SSK_DOCUMENT_TYPES, raw.documentType)) {
    errors.push({
      field: "documentType",
      message:
        raw.documentType === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.documentType
    });
  }

  let legalBasis = "";

  if (typeof raw.legalBasis !== "string") {
    errors.push({
      field: "legalBasis",
      message:
        raw.legalBasis === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.legalBasis
    });
  } else {
    legalBasis = raw.legalBasis.trim();

    if (
      legalBasis.length < LEGAL_BASIS_MIN_LENGTH ||
      legalBasis.length > LEGAL_BASIS_MAX_LENGTH
    ) {
      errors.push({
        field: "legalBasis",
        message: VERSION_MESSAGES.legalBasis
      });
    }
  }

  let signerTitle: string | null = null;

  if (raw.signerTitle !== undefined && raw.signerTitle !== null) {
    if (
      typeof raw.signerTitle !== "string" ||
      raw.signerTitle.trim().length < 1 ||
      raw.signerTitle.trim().length > SIGNER_TITLE_MAX_LENGTH
    ) {
      errors.push({
        field: "signerTitle",
        message: VERSION_MESSAGES.signerTitle
      });
    } else if (raw.documentType !== "spd") {
      errors.push({
        field: "signerTitle",
        message: VERSION_MESSAGES.signerSpdOnly
      });
    } else {
      signerTitle = raw.signerTitle.trim();
    }
  }

  const blocks: TemplateBlockInput[] = [];

  if (
    !Array.isArray(raw.blocks) ||
    raw.blocks.length < 1 ||
    raw.blocks.length > TEMPLATE_MAX_BLOCKS
  ) {
    errors.push({
      field: "blocks",
      message:
        raw.blocks === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.blocks
    });
  } else {
    raw.blocks.forEach((entry: unknown, index: number) => {
      const at = `blocks.${index}.`;

      if (!isRecord(entry)) {
        errors.push({
          field: `blocks.${index}`,
          message: VERSION_MESSAGES.block
        });

        return;
      }

      errors.push(...unknownFields(entry, BLOCK_FIELDS, at));

      if (!oneOf(SSK_TEMPLATE_BLOCK_KINDS, entry.kind)) {
        errors.push({
          field: `${at}kind`,
          message:
            entry.kind === undefined
              ? VERSION_MESSAGES.required
              : VERSION_MESSAGES.blockKind
        });

        return;
      }

      const kind = entry.kind;
      const block: TemplateBlockInput = { kind };
      const letter = FORM_OF[kind];

      if (
        letter !== undefined &&
        oneOf(SSK_DOCUMENT_TYPES, raw.documentType) &&
        letter !== raw.documentType
      ) {
        errors.push({
          field: `${at}kind`,
          message: VERSION_MESSAGES.blockOtherLetter
        });
      }

      if (kind === "heading" || kind === "text") {
        const text = typeof entry.text === "string" ? entry.text.trim() : null;

        if (
          text === null ||
          text.length < 1 ||
          text.length > TEMPLATE_TEXT_MAX_LENGTH ||
          ANGLE_BRACKET.test(text)
        ) {
          errors.push({
            field: `${at}text`,
            message:
              entry.text === undefined
                ? VERSION_MESSAGES.required
                : VERSION_MESSAGES.blockText
          });
        } else {
          block.text = text;
        }

        if (entry.placeholder !== undefined) {
          errors.push({
            field: `${at}placeholder`,
            message: VERSION_MESSAGES.blockPlaceholderNotAllowed
          });
        }
      } else if (kind === "field") {
        if (!oneOf(SSK_TEMPLATE_PLACEHOLDERS, entry.placeholder)) {
          errors.push({
            field: `${at}placeholder`,
            message:
              entry.placeholder === undefined
                ? VERSION_MESSAGES.required
                : VERSION_MESSAGES.blockPlaceholder
          });
        } else {
          block.placeholder = entry.placeholder;
        }

        if (entry.text !== undefined) {
          errors.push({
            field: `${at}text`,
            message: VERSION_MESSAGES.blockTextNotAllowed
          });
        }
      } else {
        if (entry.text !== undefined) {
          errors.push({
            field: `${at}text`,
            message: VERSION_MESSAGES.blockTextNotAllowed
          });
        }

        if (entry.placeholder !== undefined) {
          errors.push({
            field: `${at}placeholder`,
            message: VERSION_MESSAGES.blockPlaceholderNotAllowed
          });
        }
      }

      blocks.push(block);
    });
  }

  return finish(errors, {
    documentType: raw.documentType as SskDocumentType,
    legalBasis,
    signerTitle,
    blocks
  });
}

// --- publishing --------------------------------------------------------------------------

export type PublishInput = { effectiveFrom: string };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written `YYYY-MM-DD`. */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }

  const match = DATE_PATTERN.exec(value);

  if (!match) {
    return false;
  }

  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}

export function validatePublish(raw: unknown): Validated<PublishInput> {
  if (!isRecord(raw)) {
    return bodyNotObject();
  }

  const errors = unknownFields(raw, ["effectiveFrom"]);

  if (!isCalendarDay(raw.effectiveFrom)) {
    errors.push({
      field: "effectiveFrom",
      message:
        raw.effectiveFrom === undefined
          ? VERSION_MESSAGES.required
          : VERSION_MESSAGES.date
    });
  }

  return finish(errors, { effectiveFrom: raw.effectiveFrom as string });
}

/**
 * The calendar day in WIB (UTC+7, the contract's zone for dates) of an instant.
 * Western Indonesia Time has no daylight saving, so a fixed offset is exact.
 */
export function wibCalendarDay(now: Date): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}
