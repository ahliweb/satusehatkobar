/**
 * Request validation for the shared list of funding sources and account codes
 * (REQ-079; contract `docs/ssk/kontrak/openapi.yaml`, operations `sskBudgetCodeCreate`
 * and `sskBudgetCodeUpdate`), and the check of a cost line against that list.
 *
 * Pure: no database, no clock. Both bodies are `additionalProperties: false`, so an
 * unknown field is refused rather than ignored. Field messages are product text in
 * Indonesian (the screen shows them as they are).
 *
 * The kind and the code of an entry never change: a cost line and a letter carry a copy
 * of the code. They are therefore no fields of a change.
 */
import { DUTY_MESSAGES } from "./duty-order-validation";
import {
  MASTER_DATA_MESSAGES,
  type FieldError,
  type Validated
} from "./master-data-validation";

export const BUDGET_CODE_KINDS = ["funding_source", "account_code"] as const;
export type BudgetCodeKind = (typeof BUDGET_CODE_KINDS)[number];

/** As long as the text of a cost line that carries the code. */
export const BUDGET_CODE_MAX_LENGTH: Record<BudgetCodeKind, number> = {
  funding_source: 80,
  account_code: 40
};
export const BUDGET_CODE_NAME_MAX = 160;
/** The list is sent whole, so its size is bounded. A technical limit, not a policy. */
export const BUDGET_CODES_PER_KIND_MAX = 500;

export const BUDGET_CODE_MESSAGES = {
  kind: "Pilih jenisnya: sumber dana atau kode rekening.",
  code: "Isi kodenya, paling panjang 80 karakter untuk sumber dana dan 40 untuk kode rekening.",
  name: "Isi keterangannya, paling panjang 160 karakter."
} as const;

export type BudgetCodeWriteInput = {
  kind: BudgetCodeKind;
  code: string;
  name: string;
};

export type BudgetCodeUpdateInput = {
  name: string;
  status: "active" | "inactive";
  rowVersion: number;
};

function finish<T>(errors: FieldError[], value: T): Validated<T> {
  return errors.length > 0 ? { valid: false, errors } : { valid: true, value };
}

/** The body and the fields the schema does not list, or `null` for a body that is no object. */
function openBody(
  raw: unknown,
  allowed: readonly string[]
): { body: Record<string, unknown>; errors: FieldError[] } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }

  return {
    body: raw as Record<string, unknown>,
    errors: Object.keys(raw)
      .filter((key) => !allowed.includes(key))
      .map((key) => ({
        field: key,
        message: MASTER_DATA_MESSAGES.unknownField
      }))
  };
}

const NOT_AN_OBJECT: Validated<never> = {
  valid: false,
  errors: [{ field: "body", message: MASTER_DATA_MESSAGES.bodyObject }]
};

/** The trimmed text, or `null` when it is no text, blank or too long. */
function textOf(value: unknown, max: number): string | null {
  const text = typeof value === "string" ? value.trim() : "";

  return text.length < 1 || text.length > max ? null : text;
}

export function validateBudgetCodeWrite(
  raw: unknown
): Validated<BudgetCodeWriteInput> {
  const opened = openBody(raw, ["kind", "code", "name"]);

  if (!opened) {
    return NOT_AN_OBJECT;
  }

  const { body, errors } = opened;
  const kind = BUDGET_CODE_KINDS.find((known) => known === body.kind);
  // With an unknown kind the longer limit applies: the kind is what is reported then.
  const code = textOf(
    body.code,
    BUDGET_CODE_MAX_LENGTH[kind ?? "funding_source"]
  );
  const name = textOf(body.name, BUDGET_CODE_NAME_MAX);

  if (!kind) {
    errors.push({ field: "kind", message: BUDGET_CODE_MESSAGES.kind });
  }

  if (code === null) {
    errors.push({ field: "code", message: BUDGET_CODE_MESSAGES.code });
  }

  if (name === null) {
    errors.push({ field: "name", message: BUDGET_CODE_MESSAGES.name });
  }

  return finish(errors, { kind: kind!, code: code!, name: name! });
}

export function validateBudgetCodeUpdate(
  raw: unknown
): Validated<BudgetCodeUpdateInput> {
  const opened = openBody(raw, ["name", "status", "rowVersion"]);

  if (!opened) {
    return NOT_AN_OBJECT;
  }

  const { body, errors } = opened;
  const name = textOf(body.name, BUDGET_CODE_NAME_MAX);
  const { status, rowVersion } = body;

  if (name === null) {
    errors.push({ field: "name", message: BUDGET_CODE_MESSAGES.name });
  }

  if (status !== "active" && status !== "inactive") {
    errors.push({ field: "status", message: MASTER_DATA_MESSAGES.status });
  }

  if (!Number.isInteger(rowVersion) || (rowVersion as number) < 1) {
    errors.push({
      field: "rowVersion",
      message:
        rowVersion === undefined
          ? MASTER_DATA_MESSAGES.required
          : MASTER_DATA_MESSAGES.rowVersion
    });
  }

  return finish(errors, {
    name: name!,
    status: status as BudgetCodeUpdateInput["status"],
    rowVersion: rowVersion as number
  });
}

/**
 * The cost lines that name a code outside `listed` (the active entries of the shared
 * list), one error per field in the order of the lines. The code is compared as it is
 * written: the letter prints the text of the line, so another letter case is another code.
 */
export function unlistedBudgetCodes(
  lines: readonly { fundingSource: string; accountCode: string | null }[],
  listed: readonly { kind: BudgetCodeKind; code: string }[]
): FieldError[] {
  const isListed = (kind: BudgetCodeKind, code: string) =>
    listed.some((entry) => entry.kind === kind && entry.code === code);

  return lines.flatMap((line, index) => {
    const errors: FieldError[] = [];

    if (!isListed("funding_source", line.fundingSource)) {
      errors.push({
        field: `lines.${index}.fundingSource`,
        message: DUTY_MESSAGES.fundingNotListed
      });
    }

    if (
      line.accountCode !== null &&
      !isListed("account_code", line.accountCode)
    ) {
      errors.push({
        field: `lines.${index}.accountCode`,
        message: DUTY_MESSAGES.accountNotListed
      });
    }

    return errors;
  });
}
