/**
 * The rule for every text that Satu Sehat Kobar takes in (REQ-081, ALG-013, THR-029):
 * which characters are refused and where, what pasted text becomes, and that no path
 * goes around it. The browser half is in `ssk-mock/ssk-paste.e2e.ts`, the database
 * half in `integration/ssk-text-input.integration.test.ts`.
 *
 *   TST-081-1   a character that turns the writing around is refused with the field, the
 *               code and the place, and without the text.
 *   TST-081-3   line breaks and tabs stay in a text of several lines.
 *   TST-081-4   a text of one line takes no line break.
 *   TST-081-5   a composed emoji is taken.
 *   TST-081-6   a letter written as two characters becomes the one character.
 *   TST-081-8   a search is held to the same rule.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

import {
  parseListParams,
  prepareWrite,
  readSearch
} from "../src/modules/ssk/application/master-data-support";
import { parseBootstrapPlan } from "../src/modules/ssk/domain/bootstrap-plan";
import { validateStaffQuery } from "../src/modules/ssk/domain/duty-order-validation";
import {
  validateReasonRequired,
  type FieldError
} from "../src/modules/ssk/domain/master-data-validation";
import { validateStaffPositionQuery } from "../src/modules/ssk/domain/staff-position-validation";
import {
  checkBodyTexts,
  cleanPastedText,
  HIDDEN_CHARACTER,
  hiddenCharacterAt,
  TEXTS_OF_SEVERAL_LINES
} from "../src/modules/ssk/domain/text-input";
import { HOSTILE_TEXTS, type Verdict } from "./support/ssk-hostile-texts";

const verdict = (at: number): Verdict => (at < 0 ? "taken" : at);

describe("which characters are refused, and where (ALG-013 point 2)", () => {
  for (const { name, text, line, lines } of HOSTILE_TEXTS) {
    test(name, () => {
      expect(verdict(hiddenCharacterAt(text, false))).toBe(line);
      expect(verdict(hiddenCharacterAt(text, true))).toBe(lines);
    });
  }

  test("every character of Unicode on its own gets the answer of the table", () => {
    // The table of ALG-013, written out; `text-input.ts` holds it as a pattern.
    const refused: [number, number][] = [
      [0x0000, 0x0008],
      [0x000b, 0x001f],
      [0x007f, 0x009f],
      [0x200b, 0x200d],
      [0x2028, 0x202e],
      [0x2066, 0x2069],
      [0xd800, 0xdfff],
      [0xfeff, 0xfeff]
    ];
    const listed = (code: number) =>
      refused.some(([from, to]) => code >= from && code <= to);
    const wrong: string[] = [];

    for (let code = 0; code <= 0x10ffff; code += 1) {
      const text = String.fromCodePoint(code);
      const inLines = hiddenCharacterAt(text, true) === 0;
      const inLine = hiddenCharacterAt(text, false) === 0;

      if (
        inLines !== listed(code) ||
        inLine !== (listed(code) || code === 0x09 || code === 0x0a)
      ) {
        wrong.push(code.toString(16));
      }
    }

    expect(wrong).toEqual([]);
  });
});

describe("pasted text (ALG-013 point 5, screen rule 17)", () => {
  for (const { name, text, line, lines } of HOSTILE_TEXTS) {
    test(`${name}: nothing refused is left, and only then something is counted`, () => {
      for (const [several, answer] of [
        [false, line],
        [true, lines]
      ] as const) {
        const clean = cleanPastedText(text, several);

        expect(hiddenCharacterAt(clean.text, several)).toBe(-1);
        expect(cleanPastedText(clean.text, several)).toEqual({
          text: clean.text,
          changed: 0
        });

        if (answer === "taken") {
          expect(clean).toEqual({ text, changed: 0 });
        }
      }
    });
  }

  test("words stay apart: a break becomes a space in one line and a line break in several", () => {
    const pasted = "Dinas Contoh\u000bBidang Contoh\u2028Seksi\u0085Tim";

    expect(cleanPastedText(pasted, false)).toEqual({
      text: "Dinas Contoh Bidang Contoh Seksi Tim",
      changed: 3
    });
    expect(cleanPastedText(pasted, true)).toEqual({
      text: "Dinas Contoh\nBidang Contoh\nSeksi\nTim",
      changed: 3
    });
  });

  test("a tab between two cells becomes a space in one line and stays in several", () => {
    expect(cleanPastedText("Kode\tNama", false)).toEqual({
      text: "Kode Nama",
      changed: 1
    });
    expect(cleanPastedText("Kode\tNama", true)).toEqual({
      text: "Kode\tNama",
      changed: 0
    });
  });

  test("ordinary line breaks are the browser's own business and are not counted", () => {
    // One cell of a spreadsheet ends with a line break; so does a line of a document.
    expect(cleanPastedText("Contoh\r\n", false)).toEqual({
      text: "Contoh",
      changed: 0
    });
    expect(cleanPastedText("Satu\r\nDua\rTiga\n", false)).toEqual({
      text: "Satu Dua Tiga",
      changed: 0
    });
    expect(cleanPastedText("Satu\r\nDua\rTiga\n", true)).toEqual({
      text: "Satu\nDua\nTiga\n",
      changed: 0
    });
  });

  test("what has no width goes, and a composed emoji stays", () => {
    expect(
      cleanPastedText(
        "\ufeffRa\u200bpat \u202e\u{1f469}\u200d\u{1f467}\u200d",
        false
      )
    ).toEqual({ text: "Rapat \u{1f469}\u200d\u{1f467}", changed: 4 });
  });
});

describe("the texts of a body (ALG-013 points 1, 3, 4 and 6)", () => {
  test("every text at every depth is checked, and named by its path", () => {
    const { errors } = checkBodyTexts({
      title: "Rapat\u200b",
      destinations: [
        { placeText: "Desa Contoh" },
        { placeText: "Desa\u0000 Contoh 02", arriveOn: "2027-01-04" }
      ],
      villageCodes: ["99.01.01.2001", "99.01\u200d.01.2002"],
      taskText: "Satu\n\tDua",
      rowVersion: 3,
      isLead: true,
      basisText: null
    });

    expect(
      errors.map(({ field, code, position }) => ({ field, code, position }))
    ).toEqual([
      { field: "title", code: HIDDEN_CHARACTER, position: 5 },
      { field: "destinations.1.placeText", code: HIDDEN_CHARACTER, position: 4 },
      { field: "villageCodes.1", code: HIDDEN_CHARACTER, position: 5 }
    ]);
  });

  test("the sentence counts from 1 and repeats nothing of the text", () => {
    const { errors } = checkBodyTexts({ title: "Rahasia\u202e contoh" });

    expect(errors[0]!.message).toBe(
      "Ada karakter yang tidak terlihat pada posisi ke-8. Ketik ulang bagian itu."
    );
    expect(JSON.stringify(errors)).not.toContain("Rahasia");
  });

  test("a letter written as two characters becomes the one character", () => {
    const { value, errors } = checkBodyTexts({
      name: "Cafe\u0301",
      lines: [{ unitLabel: "o\u0308" }],
      // Compatibility forms carry meaning, so they stay (NFC, not NFKC).
      note: "10 m\u00b2"
    });

    expect(errors).toEqual([]);
    expect(value).toEqual({
      name: "Caf\u00e9",
      lines: [{ unitLabel: "\u00f6" }],
      note: "10 m\u00b2"
    });
  });

  test("whatever is not a text passes through unchanged", () => {
    for (const raw of [null, 12, true, [], {}, [null, 1, false]]) {
      expect(checkBodyTexts(raw)).toEqual({ value: raw, errors: [] });
    }

    const hostile = JSON.parse('{"__proto__":{"admin":true},"a":1}');
    const { value } = checkBodyTexts(hostile);

    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect((value as Record<string, unknown>).admin).toBeUndefined();
    // Kept as a key of its own, so the schema still refuses it as unknown.
    expect(Object.keys(value as object)).toEqual(["__proto__", "a"]);
  });

  test("a body nested deeper than any schema is refused, not walked", () => {
    const deep = (levels: number) =>
      JSON.parse(`${"[".repeat(levels)}"a"${"]".repeat(levels)}`) as unknown;

    expect(checkBodyTexts(deep(8)).errors).toEqual([]);

    for (const levels of [9, 60_000]) {
      const { errors } = checkBodyTexts(deep(levels));

      expect(errors).toHaveLength(1);
      expect(errors[0]!.message).toBe("Isian ini terlalu dalam susunannya.");
    }
  });
});

type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  items?: Schema;
  "x-multiline"?: true;
};
type Operation = {
  operationId: string;
  requestBody?: { content: Record<string, { schema: Schema }> };
};

const REPO_ROOT = path.resolve(import.meta.dir, "../../..");
const contract = YAML.parse(
  readFileSync(path.join(REPO_ROOT, "docs/ssk/kontrak/openapi.yaml"), "utf8")
) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};
const ROUTES = path.resolve(import.meta.dir, "../src/pages/api/v1/ssk");
const routeFiles = readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .sort();

/** Operation path of the contract to the route file that answers it, if it is built. */
function routeFileOf(url: string): string | undefined {
  const file = url
    .replace("/api/v1/ssk/", "")
    .replace(/\{([A-Za-z]+)\}/g, "[$1]");

  return routeFiles.find(
    (candidate) => candidate === `${file}.ts` || candidate === `${file}/index.ts`
  );
}

/** Every text of a schema by name, with whether the contract lets it hold several lines. */
function textsOf(schema: Schema, name = ""): { name: string; lines: boolean }[] {
  if (schema.$ref) {
    return textsOf(
      contract.components.schemas[schema.$ref.split("/").at(-1)!]!,
      name
    );
  }

  return [
    ...([schema.type].flat().includes("string")
      ? [{ name, lines: schema["x-multiline"] === true }]
      : []),
    ...Object.entries(schema.properties ?? {}).flatMap(([key, entry]) =>
      textsOf(entry, key)
    ),
    ...(schema.items ? textsOf(schema.items, name) : [])
  ];
}

describe("no path goes around the rule", () => {
  test("the texts of several lines are the ones that the contract marks", () => {
    const texts = Object.entries(contract.paths)
      .filter(([url]) => routeFileOf(url))
      .flatMap(([, operations]) => Object.values(operations))
      .flatMap((operation) => {
        const body = operation.requestBody?.content["application/json"];

        return body ? textsOf(body.schema) : [];
      });

    expect(texts.length).toBeGreaterThan(30);
    expect(
      [
        ...new Set(texts.filter((text) => text.lines).map((text) => text.name))
      ].sort()
    ).toEqual([...TEXTS_OF_SEVERAL_LINES].sort());
    // A name means one thing in the whole API: never several lines here and one there.
    expect(
      texts.filter(
        (text) => !text.lines && TEXTS_OF_SEVERAL_LINES.has(text.name)
      )
    ).toEqual([]);
  });

  test("every route that writes reads its body through prepareWrite", () => {
    // These three take a file, or nothing at all.
    const withoutJson = [
      "documents/[documentId]/signed-files.ts",
      "logos/[logoId]/retire.ts",
      "logos/index.ts"
    ];
    const writing = routeFiles.filter((file) =>
      /export const (POST|PUT|PATCH|DELETE)\b/.test(
        readFileSync(path.join(ROUTES, file), "utf8")
      )
    );

    expect(writing.length).toBeGreaterThan(25);
    expect(
      writing.filter(
        (file) =>
          !readFileSync(path.join(ROUTES, file), "utf8").includes(
            "prepareWrite("
          )
      )
    ).toEqual(withoutJson);
  });

  test("every route that searches reads the words through the same rule", () => {
    const own = routeFiles.filter((file) =>
      /searchParams\s*\.get\(\s*"search"\s*\)/.test(
        readFileSync(path.join(ROUTES, file), "utf8")
      )
    );

    expect(own).toEqual([]);
  });
});

const jsonRequest = (body: BodyInit) =>
  new Request("https://contoh.test/api/v1/ssk/contoh", {
    method: "POST",
    headers: { "Idempotency-Key": "contoh-1" },
    body
  });

async function refusalOf(response: unknown): Promise<{
  status: number;
  code: string;
  fields: FieldError[];
  text: string;
}> {
  if (!(response instanceof Response)) throw new Error("expected a refusal");

  const text = await response.text();
  const { error } = JSON.parse(text) as {
    error: { code: string; details?: { fields?: FieldError[] } };
  };

  return {
    status: response.status,
    code: error.code,
    fields: error.details?.fields ?? [],
    text
  };
}

describe("prepareWrite", () => {
  test("a refused text answers 400 with the field, the code and the place (TST-081-1)", async () => {
    const refusal = await refusalOf(
      await prepareWrite(
        jsonRequest(
          JSON.stringify({ reason: "Perlu dirapikan \u202edulu", rowVersion: 1 })
        ),
        validateReasonRequired
      )
    );

    expect(refusal.status).toBe(400);
    expect(refusal.code).toBe("VALIDATION_ERROR");
    expect(refusal.fields).toEqual([
      {
        field: "reason",
        code: HIDDEN_CHARACTER,
        position: 16,
        message:
          "Ada karakter yang tidak terlihat pada posisi ke-17. Ketik ulang bagian itu."
      }
    ]);
    expect(refusal.text).not.toContain("dirapikan");
  });

  test("what else is wrong with the body comes in the same answer", async () => {
    const { fields } = await refusalOf(
      await prepareWrite(
        jsonRequest(JSON.stringify({ reason: "Perlu\u0000 dirapikan" })),
        validateReasonRequired
      )
    );

    expect(fields.map((entry) => entry.field)).toEqual(["reason", "rowVersion"]);
  });

  test("the validated input holds the one form of each letter", async () => {
    const written = await prepareWrite(
      jsonRequest(
        JSON.stringify({ reason: "Menunggu Cafe\u0301 Contoh", rowVersion: 1 })
      ),
      validateReasonRequired
    );

    expect(written).toEqual({
      idempotencyKey: "contoh-1",
      input: { reason: "Menunggu Caf\u00e9 Contoh", rowVersion: 1 }
    });
  });

  test("a body that is not whole UTF-8 is refused like broken JSON", async () => {
    const head = new TextEncoder().encode('{"rowVersion":1,"reason":"Perlu ');
    const tail = new TextEncoder().encode(' dirapikan dulu"}');
    const refusal = await refusalOf(
      await prepareWrite(
        jsonRequest(new Uint8Array([...head, 0xc3, 0x28, ...tail])),
        validateReasonRequired
      )
    );

    expect(refusal.status).toBe(400);
    expect(refusal.code).toBe("VALIDATION_ERROR");
    expect(refusal.fields).toEqual([]);
  });
});

describe("a search (TST-081-8)", () => {
  const listUrl = (search: string) =>
    new URL(
      `https://contoh.test/api/v1/ssk/contoh?search=${encodeURIComponent(search)}`
    );
  const hidden = {
    field: "search",
    code: HIDDEN_CHARACTER,
    position: 5,
    message:
      "Ada karakter yang tidak terlihat pada posisi ke-6. Ketik ulang bagian itu."
  };

  test("the lists refuse it on the field `search`", async () => {
    for (const answer of [
      readSearch(listUrl("Rapat\u0000")),
      parseListParams(listUrl("Rapat\u200b"))
    ]) {
      const refusal = await refusalOf(answer);

      expect(refusal.status).toBe(400);
      expect(refusal.fields).toEqual([hidden]);
    }
  });

  test("so do the two searches for employees", () => {
    for (const validate of [validateStaffQuery, validateStaffPositionQuery]) {
      expect(validate(listUrl("Conto\u202eh"))).toEqual({
        valid: false,
        errors: [hidden]
      });
    }
  });

  test("the words are compared in the form they are stored in", () => {
    const url = listUrl("  Cafe\u0301 ");

    expect(readSearch(url)).toBe("Caf\u00e9");
    expect(parseListParams(url)).toMatchObject({ search: "Caf\u00e9" });

    for (const validate of [validateStaffQuery, validateStaffPositionQuery]) {
      expect(validate(url)).toMatchObject({
        valid: true,
        value: { search: "Caf\u00e9" }
      });
    }
  });

  test("no search, or an empty one, stays no search", () => {
    expect(readSearch(new URL("https://contoh.test/"))).toBeNull();
    expect(readSearch(listUrl("   "))).toBeNull();
  });
});

describe("the bootstrap plan", () => {
  const plan = (name: string) => ({
    tenantCode: "contoh",
    recordedBy: "00000000-0000-4000-8000-000000000001",
    units: [
      {
        key: "dinas",
        kind: "dinas",
        officeCode: "CONTOH-DINAS",
        name,
        letterCode: "CONTOH",
        parent: null
      }
    ]
  });

  test("a name with a character nobody can see is refused by its place", () => {
    const result = parseBootstrapPlan(plan("Dinas\u200b Contoh"));

    expect(result).toEqual({
      ok: false,
      errors: ["units.0.name: a character nobody can see at position 6"]
    });
  });

  test("a name is stored in the one form of each letter", () => {
    const result = parseBootstrapPlan(plan("Dinas Cafe\u0301"));

    expect(result.ok && result.plan.units[0]!.name).toBe("Dinas Caf\u00e9");
  });
});
