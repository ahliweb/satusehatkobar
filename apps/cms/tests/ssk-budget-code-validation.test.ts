/**
 * Request validation for the shared list of funding sources and account codes
 * (REQ-079; schemas `BudgetCodeWrite` and `BudgetCodeUpdate` of the contract).
 *
 * The limits and the sentences are the contract's, so this file reads them from there
 * instead of repeating them.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

import {
  BUDGET_CODE_KINDS,
  BUDGET_CODE_MAX_LENGTH,
  BUDGET_CODE_MESSAGES,
  BUDGET_CODE_NAME_MAX,
  BUDGET_CODES_PER_KIND_MAX,
  unlistedBudgetCodes,
  validateBudgetCodeUpdate,
  validateBudgetCodeWrite
} from "../src/modules/ssk/domain/budget-code-validation";
import { DUTY_MESSAGES } from "../src/modules/ssk/domain/duty-order-validation";
import { MASTER_DATA_MESSAGES } from "../src/modules/ssk/domain/master-data-validation";

const CONTRACT_TEXT = readFileSync(
  path.resolve(import.meta.dir, "../../../docs/ssk/kontrak/openapi.yaml"),
  "utf8"
);

type Schema = {
  enum?: string[];
  maxLength?: number;
  properties?: Record<string, Schema>;
  then?: Schema;
};
const schemas = (
  YAML.parse(CONTRACT_TEXT) as {
    components: { schemas: Record<string, Schema> };
  }
).components.schemas;

const write = (over: Record<string, unknown> = {}) => ({
  kind: "funding_source",
  code: "CONTOH-A",
  name: "Sumber dana contoh A",
  ...over
});
const update = (over: Record<string, unknown> = {}) => ({
  name: "Sumber dana contoh A",
  status: "inactive",
  rowVersion: 1,
  ...over
});

/** The fields a refused body is refused for, with their sentences. */
function errorsOf(
  result:
    | ReturnType<typeof validateBudgetCodeWrite>
    | ReturnType<typeof validateBudgetCodeUpdate>
) {
  return result.valid ? [] : result.errors;
}

describe("the limits are the contract's (REQ-079)", () => {
  test("kinds, lengths and the sentences the screen shows", () => {
    expect([...BUDGET_CODE_KINDS] as string[]).toEqual(
      schemas.BudgetCodeKind!.enum!
    );
    expect(BUDGET_CODE_MAX_LENGTH.funding_source).toBe(
      schemas.BudgetCodeWrite!.properties!.code!.maxLength!
    );
    expect(BUDGET_CODE_MAX_LENGTH.account_code).toBe(
      schemas.BudgetCodeWrite!.then!.properties!.code!.maxLength!
    );

    for (const schema of [
      schemas.BudgetCodeWrite!,
      schemas.BudgetCodeUpdate!
    ]) {
      expect(BUDGET_CODE_NAME_MAX).toBe(schema.properties!.name!.maxLength!);
    }

    // The contract states these sentences in its examples.
    for (const sentence of [
      BUDGET_CODE_MESSAGES.code,
      BUDGET_CODE_MESSAGES.name,
      DUTY_MESSAGES.fundingNotListed
    ]) {
      expect(CONTRACT_TEXT).toContain(sentence);
    }

    expect(CONTRACT_TEXT).toContain(
      `paling banyak ${BUDGET_CODES_PER_KIND_MAX} butir`
    );
  });
});

describe("a new entry", () => {
  test("is accepted with its text trimmed, for both kinds", () => {
    expect(
      validateBudgetCodeWrite(
        write({ code: "  CONTOH-A ", name: " Sumber dana contoh A  " })
      )
    ).toEqual({
      valid: true,
      value: {
        kind: "funding_source",
        code: "CONTOH-A",
        name: "Sumber dana contoh A"
      }
    });
    expect(
      validateBudgetCodeWrite(
        write({ kind: "account_code", code: "9.9.99.01" })
      ).valid
    ).toBe(true);
  });

  test("keeps the letter case the administrator typed", () => {
    const result = validateBudgetCodeWrite(write({ code: "Contoh-a" }));

    expect(result.valid && result.value.code).toBe("Contoh-a");
  });

  test("the longest code depends on the kind", () => {
    const at = (kind: string, length: number) =>
      errorsOf(
        validateBudgetCodeWrite(write({ kind, code: "9".repeat(length) }))
      );

    expect(at("funding_source", 80)).toEqual([]);
    expect(at("funding_source", 81)).toEqual([
      { field: "code", message: BUDGET_CODE_MESSAGES.code }
    ]);
    expect(at("account_code", 40)).toEqual([]);
    expect(at("account_code", 41)).toEqual([
      { field: "code", message: BUDGET_CODE_MESSAGES.code }
    ]);
  });

  test("names every field it is refused for", () => {
    expect(errorsOf(validateBudgetCodeWrite({}))).toEqual([
      { field: "kind", message: BUDGET_CODE_MESSAGES.kind },
      { field: "code", message: BUDGET_CODE_MESSAGES.code },
      { field: "name", message: BUDGET_CODE_MESSAGES.name }
    ]);

    for (const blank of ["", "   ", null, 7, ["CONTOH"]]) {
      expect(errorsOf(validateBudgetCodeWrite(write({ code: blank })))).toEqual(
        [{ field: "code", message: BUDGET_CODE_MESSAGES.code }]
      );
      expect(errorsOf(validateBudgetCodeWrite(write({ name: blank })))).toEqual(
        [{ field: "name", message: BUDGET_CODE_MESSAGES.name }]
      );
    }

    expect(
      errorsOf(
        validateBudgetCodeWrite(write({ name: "n".repeat(161), kind: "other" }))
      ).map((error) => error.field)
    ).toEqual(["kind", "name"]);
  });

  test("refuses a field the contract does not name", () => {
    expect(
      errorsOf(validateBudgetCodeWrite(write({ status: "inactive" })))
    ).toEqual([
      { field: "status", message: MASTER_DATA_MESSAGES.unknownField }
    ]);

    for (const body of [null, "CONTOH", 7, [write()]]) {
      expect(errorsOf(validateBudgetCodeWrite(body))).toEqual([
        { field: "body", message: MASTER_DATA_MESSAGES.bodyObject }
      ]);
    }
  });
});

describe("a change of an entry", () => {
  test("takes the name, the status and the version, and nothing else", () => {
    expect(
      validateBudgetCodeUpdate(update({ name: "  Sumber dana contoh B " }))
    ).toEqual({
      valid: true,
      value: {
        name: "Sumber dana contoh B",
        status: "inactive",
        rowVersion: 1
      }
    });

    // The kind and the code are the identity of an entry (they are copied into cost
    // lines and letters), so a body that names one is refused, not ignored.
    for (const field of ["kind", "code"]) {
      expect(
        errorsOf(validateBudgetCodeUpdate(update({ [field]: "CONTOH" })))
      ).toEqual([{ field, message: MASTER_DATA_MESSAGES.unknownField }]);
    }
  });

  test("names every field it is refused for", () => {
    expect(errorsOf(validateBudgetCodeUpdate({}))).toEqual([
      { field: "name", message: BUDGET_CODE_MESSAGES.name },
      { field: "status", message: MASTER_DATA_MESSAGES.status },
      { field: "rowVersion", message: MASTER_DATA_MESSAGES.required }
    ]);

    for (const rowVersion of [0, -1, 1.5, "1", null]) {
      expect(
        errorsOf(validateBudgetCodeUpdate(update({ rowVersion })))
      ).toEqual([
        { field: "rowVersion", message: MASTER_DATA_MESSAGES.rowVersion }
      ]);
    }

    expect(
      errorsOf(validateBudgetCodeUpdate(update({ status: "deleted" })))
    ).toEqual([{ field: "status", message: MASTER_DATA_MESSAGES.status }]);
  });
});

describe("the codes of the cost lines (TST-079-3, TST-079-5)", () => {
  const listed = [
    { kind: "funding_source" as const, code: "CONTOH-A" },
    { kind: "account_code" as const, code: "9.9.99.01" }
  ];
  const line = (fundingSource: string, accountCode: string | null = null) => ({
    fundingSource,
    accountCode
  });

  test("a line is accepted when every code it names is listed under its kind", () => {
    expect(unlistedBudgetCodes([], listed)).toEqual([]);
    expect(
      unlistedBudgetCodes(
        [line("CONTOH-A"), line("CONTOH-A", "9.9.99.01")],
        listed
      )
    ).toEqual([]);
  });

  test("the refusal names the line and the field", () => {
    expect(
      unlistedBudgetCodes(
        [
          line("CONTOH-A"),
          line("CONTOH-B", "9.9.99.01"),
          line("CONTOH-A", "9.9.99.02"),
          line("CONTOH-B", "9.9.99.02")
        ],
        listed
      )
    ).toEqual([
      {
        field: "lines.1.fundingSource",
        message: DUTY_MESSAGES.fundingNotListed
      },
      { field: "lines.2.accountCode", message: DUTY_MESSAGES.accountNotListed },
      {
        field: "lines.3.fundingSource",
        message: DUTY_MESSAGES.fundingNotListed
      },
      { field: "lines.3.accountCode", message: DUTY_MESSAGES.accountNotListed }
    ]);
  });

  test("a code is compared as it is written, and never across the kinds", () => {
    // The code is printed on the travel order, so another letter case is another text.
    expect(unlistedBudgetCodes([line("contoh-a")], listed)).toEqual([
      {
        field: "lines.0.fundingSource",
        message: DUTY_MESSAGES.fundingNotListed
      }
    ]);
    expect(
      unlistedBudgetCodes([line("9.9.99.01", "CONTOH-A")], listed).map(
        (error) => error.field
      )
    ).toEqual(["lines.0.fundingSource", "lines.0.accountCode"]);
  });
});
