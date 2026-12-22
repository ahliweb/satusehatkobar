/**
 * The pure rules of the letter template screen (UI-12, issue S1/05): what a block
 * may hold (THR-013), how the blocks of a form become the blocks of a request,
 * which version is in force for a letter type, and that the screen's closed lists
 * are the contract's enums. The screen itself runs in a browser against the
 * contract mock: `tests/ssk-mock/ssk-approval-template.e2e.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";
import { YAML } from "bun";

import {
  SSK_DOCUMENT_TYPES,
  SSK_TEMPLATE_BLOCK_KINDS,
  SSK_TEMPLATE_PLACEHOLDERS,
  type SskTemplate
} from "../src/lib/ui/ssk-api-client";
import {
  STANDARD_BLOCKS,
  buildTemplateBlocks,
  checkBlocks,
  orderTemplates,
  templateVersionState,
  type DraftBlock
} from "../src/lib/ui/ssk-template-screen";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");
type Contract = {
  components: {
    schemas: Record<
      string,
      {
        enum?: string[];
        properties?: Record<string, { enum?: string[]; maxItems?: number }>;
      }
    >;
  };
};
const readSchemas = (file: string) =>
  (YAML.parse(readFileSync(path.join(REPO_ROOT, file), "utf8")) as Contract)
    .components.schemas;
const schemas = readSchemas("docs/ssk/kontrak/openapi.yaml");

const block = (over: Partial<DraftBlock>): DraftBlock => ({
  kind: "text",
  text: "Paragraf contoh.",
  placeholder: "",
  ...over
});

const template = (over: Partial<SskTemplate>): SskTemplate => ({
  id: "t",
  documentType: "st",
  version: 1,
  status: "published",
  legalBasis: "Perbup Contoh 1/2025",
  signerTitle: null,
  effectiveFrom: "2027-01-01",
  draftedByMe: false,
  blocks: [{ kind: "signature" }],
  ...over
});

describe("checkBlocks (THR-013)", () => {
  test("a heading or a paragraph needs plain text of 1 to 2000 characters", () => {
    expect(checkBlocks([block({ text: "  " })], "st")).toEqual([
      { index: 0, field: "text" }
    ]);
    expect(checkBlocks([block({ text: "x".repeat(2001) })], "st")).toEqual([
      { index: 0, field: "text" }
    ]);
    expect(checkBlocks([block({ text: "x".repeat(2000) })], "st")).toEqual([]);
  });

  test("angle brackets are refused: a template is not markup", () => {
    expect(
      checkBlocks(
        [
          block({ kind: "heading", text: "<script>alert(1)</script>" }),
          block({ text: "a > b" })
        ],
        "st"
      )
    ).toEqual([
      { index: 0, field: "text" },
      { index: 1, field: "text" }
    ]);
  });

  test("a value block needs a value from the closed list", () => {
    expect(checkBlocks([block({ kind: "field", text: "" })], "st")).toEqual([
      { index: 0, field: "placeholder" }
    ]);
    expect(
      checkBlocks(
        [block({ kind: "field", text: "", placeholder: "signer.name" })],
        "st"
      )
    ).toEqual([]);
  });

  test("a fixed section holds nothing, so it has nothing to check", () => {
    expect(
      checkBlocks([block({ kind: "signature", text: "<b>" })], "st")
    ).toEqual([]);
  });

  test("REQ-049: a form is refused on the other letter, at its kind", () => {
    const forms = [
      block({ kind: "duty_form", text: "" }),
      block({ kind: "travel_form", text: "" })
    ];

    expect(checkBlocks(forms, "st")).toEqual([{ index: 1, field: "kind" }]);
    expect(checkBlocks(forms, "spd")).toEqual([{ index: 0, field: "kind" }]);
  });
});

describe("the standard structure of Lampiran I (REQ-049)", () => {
  test("each letter gets its own form, the signature, and nothing that has to be typed", () => {
    expect(STANDARD_BLOCKS.st).toEqual([
      "letterhead",
      "duty_form",
      "initials",
      "signature"
    ]);
    expect(STANDARD_BLOCKS.spd).toEqual([
      "letterhead",
      "travel_form",
      "initials",
      "signature",
      "itinerary"
    ]);

    for (const type of SSK_DOCUMENT_TYPES) {
      const blocks = STANDARD_BLOCKS[type].map((kind) =>
        block({ kind, text: "" })
      );

      expect(checkBlocks(blocks, type)).toEqual([]);
      expect(buildTemplateBlocks(blocks)).toEqual(
        STANDARD_BLOCKS[type].map((kind) => ({ kind }))
      );
    }
  });
});

describe("buildTemplateBlocks sends only the values of each kind", () => {
  test("text for a heading and a paragraph, trimmed", () => {
    expect(
      buildTemplateBlocks([
        block({ kind: "heading", text: "  SURAT TUGAS  " }),
        block({ kind: "text", text: "Isi.", placeholder: "unit.name" })
      ])
    ).toEqual([
      { kind: "heading", text: "SURAT TUGAS" },
      { kind: "text", text: "Isi." }
    ]);
  });

  test("a placeholder for a value block, nothing else", () => {
    expect(
      buildTemplateBlocks([
        block({ kind: "field", text: "stale", placeholder: "document.date" })
      ])
    ).toEqual([{ kind: "field", placeholder: "document.date" }]);
  });

  test("a fixed section carries only its kind", () => {
    expect(
      buildTemplateBlocks([
        block({ kind: "members", text: "stale", placeholder: "unit.name" })
      ])
    ).toEqual([{ kind: "members" }]);
  });
});

describe("which version of a template is in force", () => {
  const stV1 = template({ id: "st1", version: 1 });
  const stV2 = template({
    id: "st2",
    version: 2,
    effectiveFrom: "2027-04-01"
  });
  const spd = template({ id: "spd1", documentType: "spd", version: 1 });
  const all = [stV1, stV2, spd];

  test("TST-029-1 a published version applies from its date; before that the old one stays", () => {
    expect(templateVersionState(stV1, all, "2027-02-01")).toBe("inForce");
    expect(templateVersionState(stV2, all, "2027-02-01")).toBe("scheduled");
    expect(templateVersionState(stV2, all, "2027-04-01")).toBe("inForce");
    expect(templateVersionState(stV1, all, "2027-04-01")).toBe("replaced");
  });

  test("the duty letter and the travel order are judged apart", () => {
    expect(templateVersionState(spd, all, "2027-04-01")).toBe("inForce");
  });

  test("a draft is a draft", () => {
    const draft = template({ id: "d", status: "draft", effectiveFrom: null });

    expect(templateVersionState(draft, [draft], "2027-04-01")).toBe("draft");
  });
});

describe("orderTemplates", () => {
  test("the duty letter first, then the travel order, the newest version first", () => {
    const ordered = orderTemplates([
      template({ id: "a", documentType: "spd", version: 1 }),
      template({ id: "b", documentType: "st", version: 1 }),
      template({ id: "c", documentType: "st", version: 2 })
    ]);

    expect(ordered.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});

describe("the screen's closed lists are the contract's enums", () => {
  test("the block kinds", () => {
    expect([...SSK_TEMPLATE_BLOCK_KINDS] as string[]).toEqual(
      schemas.TemplateBlock!.properties!.kind!.enum!
    );
  });

  test("the placeholders", () => {
    expect([...SSK_TEMPLATE_PLACEHOLDERS] as string[]).toEqual(
      schemas.TemplateBlock!.properties!.placeholder!.enum!
    );
  });

  test("the letter types", () => {
    expect([...SSK_DOCUMENT_TYPES] as string[]).toEqual(
      schemas.DocumentType!.enum!
    );
  });

  test("the module's own contract names the same kinds and placeholders", () => {
    const block = readSchemas("apps/cms/openapi/modules/ssk.openapi.yaml")
      .SskTemplateBlock!.properties!;
    expect([...SSK_TEMPLATE_BLOCK_KINDS] as string[]).toEqual(
      block.kind!.enum!
    );
    expect([...SSK_TEMPLATE_PLACEHOLDERS] as string[]).toEqual(
      block.placeholder!.enum!
    );
  });
});
