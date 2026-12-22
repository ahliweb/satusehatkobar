/**
 * The request rules of the versioned records of Satu Sehat Kobar (approval flows
 * and letter templates, S1/06): the closed lists equal the contract's enums, every
 * schema refuses an unknown field, and each rule names the field it broke. The
 * database holds the same rules a second time; `tests/integration/
 * ssk-approval-template-*.integration.test.ts` proves both layers.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";
import { YAML } from "bun";

import {
  SSK_DOCUMENT_TYPES,
  SSK_POLICY_CONDITIONS,
  SSK_POLICY_MAX_STEPS,
  SSK_POLICY_UNIT_SOURCES,
  SSK_TEMPLATE_BLOCK_KINDS,
  SSK_TEMPLATE_PLACEHOLDERS,
  TEMPLATE_MAX_BLOCKS,
  VERSION_MESSAGES,
  isCalendarDay,
  validatePolicyWrite,
  validatePublish,
  validateTemplateWrite,
  wibCalendarDay
} from "../src/modules/ssk/domain/version-validation";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");
const contract = YAML.parse(
  readFileSync(path.join(REPO_ROOT, "docs/ssk/kontrak/openapi.yaml"), "utf8")
) as {
  components: {
    schemas: Record<
      string,
      {
        enum?: string[];
        maxItems?: number;
        properties?: Record<
          string,
          { enum?: string[]; maxItems?: number; items?: { $ref?: string } }
        >;
      }
    >;
  };
};
const schemas = contract.components.schemas;

const STEP = {
  stepNo: 1,
  roleKey: "final_approver",
  unitSource: "institution",
  condition: "always",
  isFinal: true,
  maxWaitWorkDays: null
};

function fieldsOf(result: { valid: boolean; errors?: { field: string }[] }) {
  return result.valid ? [] : (result.errors ?? []).map((error) => error.field);
}

describe("the closed lists are the contract's enums", () => {
  test("flow step values", () => {
    const step = schemas.PolicyStep!.properties!;

    expect([...SSK_POLICY_UNIT_SOURCES] as string[]).toEqual(
      step.unitSource!.enum as string[]
    );
    expect([...SSK_POLICY_CONDITIONS] as string[]).toEqual(
      step.condition!.enum as string[]
    );
    expect(SSK_POLICY_MAX_STEPS).toBe(
      schemas.PolicyWrite!.properties!.steps!.maxItems as number
    );
  });

  test("template values", () => {
    const block = schemas.TemplateBlock!.properties!;

    expect([...SSK_TEMPLATE_BLOCK_KINDS] as string[]).toEqual(
      block.kind!.enum as string[]
    );
    expect([...SSK_TEMPLATE_PLACEHOLDERS] as string[]).toEqual(
      block.placeholder!.enum as string[]
    );
    expect([...SSK_DOCUMENT_TYPES] as string[]).toEqual(
      schemas.DocumentType!.enum as string[]
    );
    expect(TEMPLATE_MAX_BLOCKS).toBe(
      schemas.TemplateWrite!.properties!.blocks!.maxItems as number
    );
  });
});

describe("flows", () => {
  test("the smallest lawful flow is one final step that is always taken", () => {
    expect(
      validatePolicyWrite({ orgLevel: "dinas", steps: [STEP] }).valid
    ).toBe(true);
  });

  test("each refusal names its field", () => {
    expect(fieldsOf(validatePolicyWrite(null))).toEqual(["body"]);
    expect(fieldsOf(validatePolicyWrite({ steps: [STEP] }))).toEqual([
      "orgLevel"
    ]);
    expect(fieldsOf(validatePolicyWrite({ orgLevel: "dinas" }))).toEqual([
      "steps"
    ]);
    expect(
      fieldsOf(validatePolicyWrite({ orgLevel: "dinas", steps: [STEP], x: 1 }))
    ).toEqual(["x"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, stepNo: 2 }]
        })
      )
    ).toContain("steps.0.stepNo");
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, roleKey: "commitment_officer" }]
        })
      )
    ).toEqual(["steps.0.roleKey"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, condition: "has_cost" }]
        })
      )
    ).toEqual(["steps.0.isFinal"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, maxWaitWorkDays: 0 }]
        })
      )
    ).toEqual(["steps.0.maxWaitWorkDays"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, maxWaitWorkDays: 1.5 }]
        })
      )
    ).toEqual(["steps.0.maxWaitWorkDays"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, extra: 1 }]
        })
      )
    ).toEqual(["steps.0.extra"]);
    expect(
      fieldsOf(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: Array.from({ length: 11 }, () => STEP)
        })
      )
    ).toEqual(["steps"]);
  });

  test("a waiting limit stays data: null and any whole number of days are both accepted", () => {
    for (const wait of [null, 1, 2, 30]) {
      expect(
        validatePolicyWrite({
          orgLevel: "dinas",
          steps: [{ ...STEP, maxWaitWorkDays: wait }]
        }).valid
      ).toBe(true);
    }
  });
});

describe("templates", () => {
  const base = {
    documentType: "st",
    legalBasis: "Dasar Hukum Contoh",
    blocks: [{ kind: "letterhead" }]
  };

  test("a lawful template, with text and fields", () => {
    const result = validateTemplateWrite({
      ...base,
      blocks: [
        { kind: "letterhead" },
        { kind: "heading", text: " Surat Tugas " },
        { kind: "field", placeholder: "unit.name" }
      ]
    });

    expect(result.valid).toBe(true);

    if (result.valid) {
      // Text is trimmed; a block carries only what its kind holds.
      expect(result.value.blocks[1]).toEqual({
        kind: "heading",
        text: "Surat Tugas"
      });
      expect(result.value.signerTitle).toBeNull();
    }
  });

  test("THR-013: markup and values outside the closed list are refused on their block", () => {
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: [{ kind: "text", text: "<b>x</b>" }]
        })
      )
    ).toEqual(["blocks.0.text"]);
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: [{ kind: "text", text: "a>b" }]
        })
      )
    ).toEqual(["blocks.0.text"]);
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: [{ kind: "field", placeholder: "x.y" }]
        })
      )
    ).toEqual(["blocks.0.placeholder"]);
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: [{ kind: "field", placeholder: "unit.name", text: "x" }]
        })
      )
    ).toEqual(["blocks.0.text"]);
    expect(
      fieldsOf(validateTemplateWrite({ ...base, blocks: [{ kind: "x" }] }))
    ).toEqual(["blocks.0.kind"]);
  });

  test("REQ-049: a form belongs to one letter; on the other it is refused at its kind", () => {
    const result = (documentType: string, kind: string) =>
      validateTemplateWrite({
        ...base,
        documentType,
        blocks: [{ kind: "letterhead" }, { kind }]
      });

    expect(result("st", "duty_form").valid).toBe(true);
    expect(result("spd", "travel_form").valid).toBe(true);

    for (const [documentType, kind] of [
      ["st", "travel_form"],
      ["spd", "duty_form"]
    ] as const) {
      const refused = result(documentType, kind);

      expect(refused.valid ? [] : refused.errors).toEqual([
        {
          field: "blocks.1.kind",
          message: VERSION_MESSAGES.blockOtherLetter
        }
      ]);
    }

    // An unknown letter is one problem, not two.
    expect(fieldsOf(result("sk", "duty_form"))).toEqual(["documentType"]);
    // Like every fixed section, a form holds nothing.
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: [{ kind: "duty_form", text: "x", placeholder: "unit.name" }]
        })
      ).sort()
    ).toEqual(["blocks.0.placeholder", "blocks.0.text"]);
  });

  test("the signer title belongs to a travel order only", () => {
    expect(
      fieldsOf(
        validateTemplateWrite({ ...base, signerTitle: "Sebutan Contoh" })
      )
    ).toEqual(["signerTitle"]);
    expect(
      validateTemplateWrite({
        ...base,
        documentType: "spd",
        signerTitle: "Sebutan Contoh"
      }).valid
    ).toBe(true);
    expect(validateTemplateWrite({ ...base, signerTitle: null }).valid).toBe(
      true
    );
  });

  test("bounds", () => {
    expect(
      fieldsOf(validateTemplateWrite({ ...base, legalBasis: "ab" }))
    ).toEqual(["legalBasis"]);
    expect(fieldsOf(validateTemplateWrite({ ...base, blocks: [] }))).toEqual([
      "blocks"
    ]);
    expect(
      fieldsOf(
        validateTemplateWrite({
          ...base,
          blocks: Array.from({ length: TEMPLATE_MAX_BLOCKS + 1 }, () => ({
            kind: "letterhead"
          }))
        })
      )
    ).toEqual(["blocks"]);
    expect(
      fieldsOf(validateTemplateWrite({ ...base, documentType: "sk" }))
    ).toEqual(["documentType"]);
    expect(fieldsOf(validateTemplateWrite({ ...base, extra: 1 }))).toEqual([
      "extra"
    ]);
  });
});

describe("publishing", () => {
  test("a real calendar day only", () => {
    expect(validatePublish({ effectiveFrom: "2027-02-28" }).valid).toBe(true);
    expect(isCalendarDay("2028-02-29")).toBe(true);
    expect(isCalendarDay("2027-02-29")).toBe(false);
    expect(isCalendarDay("2027-13-01")).toBe(false);
    expect(isCalendarDay("2027-1-1")).toBe(false);
    expect(isCalendarDay(20270101)).toBe(false);
    expect(fieldsOf(validatePublish({}))).toEqual(["effectiveFrom"]);
    expect(fieldsOf(validatePublish({ effectiveFrom: "2027-02-30" }))).toEqual([
      "effectiveFrom"
    ]);
    expect(fieldsOf(validatePublish({ effectiveFrom: FAR, extra: 1 }))).toEqual(
      ["extra"]
    );
  });

  test("today is read in WIB, which is seven hours ahead of UTC", () => {
    expect(wibCalendarDay(new Date("2027-01-14T16:59:59Z"))).toBe("2027-01-14");
    expect(wibCalendarDay(new Date("2027-01-14T17:00:00Z"))).toBe("2027-01-15");
  });
});

const FAR = "2099-01-01";
