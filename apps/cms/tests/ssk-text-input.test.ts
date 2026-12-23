/**
 * The rule for every text that Satu Sehat Kobar takes in (REQ-081, ALG-013, THR-029):
 * which characters are refused and where, what pasted text becomes, and that no path
 * goes around it. The browser half is in `ssk-mock/ssk-paste.e2e.ts`. The database half
 * stands with the operations: `integration/ssk-{agenda,duty-order,master-data}-api`.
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

import {
  parseListParams,
  prepareWrite,
  readSearch
} from "../src/modules/ssk/application/master-data-support";
import { validateReasonRequired } from "../src/modules/ssk/domain/agenda-validation";
import { parseBootstrapPlan } from "../src/modules/ssk/domain/bootstrap-plan";
import { validateStaffQuery } from "../src/modules/ssk/domain/duty-order-validation";
import type { FieldError } from "../src/modules/ssk/domain/master-data-validation";
import { validateStaffPositionQuery } from "../src/modules/ssk/domain/staff-position-validation";
import {
  checkBodyTexts,
  checkText,
  cleanPastedText,
  HIDDEN_CHARACTER,
  hiddenCharacterAt,
  TEXTS_OF_SEVERAL_LINES
} from "../src/modules/ssk/domain/text-input";
import {
  contractRouteFiles,
  contractTexts,
  SSK_ROUTES,
  sskRouteFiles,
  textsOf
} from "./support/ssk-contract-texts";
import { HOSTILE_TEXTS, type Verdict } from "./support/ssk-hostile-texts";

/** The answer of a field: `title` has one line, `taskText` several. */
function answerOf(field: "title" | "taskText", text: string): Verdict {
  const [error] = checkText(field, text).errors;

  return error ? error.position! : "taken";
}

describe("which characters are refused, and where (ALG-013 point 2)", () => {
  for (const { name, text, line, lines } of HOSTILE_TEXTS) {
    test(name, () => {
      expect(answerOf("title", text)).toBe(line);
      expect(answerOf("taskText", text)).toBe(lines);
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
  for (const { name, text, left } of HOSTILE_TEXTS) {
    test(`${name}: what is left is what the field would take`, () => {
      for (const [several, expected] of [
        [true, left],
        [false, left.replace(/[\n\t]/g, " ")]
      ] as const) {
        expect(cleanPastedText(text, several).text).toBe(expected);
        expect(hiddenCharacterAt(expected, several)).toBe(-1);
        expect(cleanPastedText(expected, several)).toEqual({
          text: expected,
          changed: 0
        });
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
      {
        field: "destinations.1.placeText",
        code: HIDDEN_CHARACTER,
        position: 4
      },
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

  test("a line break of two characters becomes the one that is stored, and counts as one", () => {
    expect(checkText("taskText", "Satu\r\nDua")).toEqual({
      text: "Satu\nDua",
      errors: []
    });
    expect(checkText("taskText", "Satu\r\nDua\u200b").errors).toMatchObject([
      { position: 8 }
    ]);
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

describe("no path goes around the rule", () => {
  test("the contract knows every route, so every text is in the lists of these tests", () => {
    expect(sskRouteFiles.length).toBeGreaterThan(35);
    expect(
      sskRouteFiles.filter((file) => !contractRouteFiles.has(file))
    ).toEqual([]);
  });

  test("a part of the contract that these tests cannot read is not passed over", () => {
    const text = { type: "string" };

    for (const schema of [
      { oneOf: [text, { type: "null" }] },
      { anyOf: [text] },
      { allOf: [{ properties: { note: text } }] },
      { additionalProperties: text },
      { additionalProperties: true },
      { properties: { open: { patternProperties: { "^x": text } } } }
    ]) {
      expect(() => textsOf(schema, "body")).toThrow("body");
    }
  });

  test("the texts of several lines are the ones that the contract marks", () => {
    const marked = contractTexts.filter((text) => text.lines);

    expect(contractTexts.length).toBeGreaterThan(40);
    expect([...new Set(marked.map((text) => text.field))].sort()).toEqual(
      [...TEXTS_OF_SEVERAL_LINES].sort()
    );
    // A field means one thing in the whole API: never several lines here and one there.
    expect(
      contractTexts.filter(
        (text) => !text.lines && TEXTS_OF_SEVERAL_LINES.has(text.field)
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
    const writing = sskRouteFiles.filter((file) =>
      /export const (POST|PUT|PATCH|DELETE)\b/.test(
        readFileSync(path.join(SSK_ROUTES, file), "utf8")
      )
    );

    expect(writing.length).toBeGreaterThan(25);
    expect(
      writing.filter(
        (file) =>
          !readFileSync(path.join(SSK_ROUTES, file), "utf8").includes(
            "prepareWrite("
          )
      )
    ).toEqual(withoutJson);
  });

  test("every route that searches reads the words through the same rule", () => {
    const own = sskRouteFiles.filter((file) =>
      /searchParams\s*\.get\(\s*"search"\s*\)/.test(
        readFileSync(path.join(SSK_ROUTES, file), "utf8")
      )
    );

    expect(own).toEqual([]);
  });

  test("every screen with a text field has the words for a cleaned paste", async () => {
    // `field()` cleans a paste only where it can tell the writer (screen rule 17).
    const ui = path.resolve(import.meta.dir, "../src/lib/ui");
    const dictionaries = readdirSync(ui).filter((file) =>
      /^ssk-.+-text\.ts$/.test(file)
    );
    const silent: string[] = [];

    for (const file of dictionaries) {
      const [build] = Object.entries(
        (await import(path.join(ui, file))) as Record<string, unknown>
      )
        .filter(([name]) => name.startsWith("buildSsk"))
        .map(([, value]) => value);
      const words = (
        build as (t: (text: string) => string) => Record<string, string>
      )((text) => text);

      if (!words.pasteCleaned?.includes("{n}")) silent.push(file);
    }

    expect(dictionaries.length).toBeGreaterThan(7);
    // The logo dialog takes a file and no text.
    expect(silent).toEqual(["ssk-logo-text.ts"]);
    expect(
      readFileSync(path.join(ui, "ssk-logo-section.ts"), "utf8")
    ).not.toMatch(/type: "(text|search)"|"textarea"/);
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
          JSON.stringify({
            reason: "Perlu dirapikan \u202edulu",
            rowVersion: 1
          })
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

    expect(fields.map((entry) => entry.field)).toEqual([
      "reason",
      "rowVersion"
    ]);
  });

  test("a field is named once: its hidden character is why the rest of it is wrong too", async () => {
    const { fields } = await refusalOf(
      await prepareWrite(
        jsonRequest(JSON.stringify({ reason: "\u200b", rowVersion: 1 })),
        validateReasonRequired
      )
    );

    expect(fields.map((entry) => [entry.field, entry.code])).toEqual([
      ["reason", HIDDEN_CHARACTER]
    ]);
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

  test("its length is counted in that form, and a longer one is refused on the field too", async () => {
    expect(readSearch(listUrl("e\u0301".repeat(60)))).toBe("\u00e9".repeat(60));

    const { status, fields } = await refusalOf(
      readSearch(listUrl("e".repeat(101)))
    );

    expect(status).toBe(400);
    expect(fields).toEqual([
      { field: "search", message: "Isian ini terlalu panjang." }
    ]);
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
      errors: [
        'units[0]: "name" holds a character nobody can see at position 6'
      ]
    });
  });

  test("a name is stored in the one form of each letter", () => {
    const result = parseBootstrapPlan(plan("Dinas Cafe\u0301"));

    expect(result.ok && result.plan.units[0]!.name).toBe("Dinas Caf\u00e9");
  });
});
