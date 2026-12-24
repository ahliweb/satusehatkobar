/**
 * The rule for every text that Satu Sehat Kobar takes in (REQ-081, ALG-013 and THR-029 of
 * `docs/ssk`): which characters nobody can see are refused, the one form in which a letter
 * is stored, and what a text that is pasted into a field becomes.
 *
 * The API, `bun run ssk:bootstrap` and the screens share this file, so a text that was
 * cleaned in front of the writer is a text the server takes. It runs in the browser too:
 * nothing in it may need the server.
 */
import type { FieldError } from "./master-data-validation";

/** The code of a refusal; `position` names the place of the first such character. */
export const HIDDEN_CHARACTER = "HIDDEN_CHARACTER";

/** The fields that hold several lines, as the contract marks them (`x-multiline`). */
export const TEXTS_OF_SEVERAL_LINES: ReadonlySet<string> = new Set([
  "basisText",
  "description",
  "reason",
  "taskText"
]);

/** No body of the contract nests this deep. */
const MAX_DEPTH = 8;

/**
 * First the joiner between two emoji, which makes one sign of them: it is captured, and it
 * stays. Then what is refused: control characters, line and paragraph separators, marks
 * that turn the direction of the writing around, characters without width, and half of a
 * surrogate pair. A line break and a tab are found as well; `isKept` lets them pass in a
 * text of several lines. Without a lookbehind, which older phones cannot read.
 */
const HIDDEN =
  /(\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?\u200D(?=\p{Extended_Pictographic}))|[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2028-\u202E\u2066-\u2069\uFEFF\p{Cs}]/gu;

/** The other ways to write a line break: word processors and web pages use them. */
const OTHER_BREAKS: ReadonlySet<string> = new Set([
  "\u000B",
  "\u000C",
  "\u0085",
  "\u2028",
  "\u2029"
]);

function isKept(
  found: string,
  joined: string | undefined,
  lines: boolean
): boolean {
  return joined !== undefined || (lines && (found === "\n" || found === "\t"));
}

/** Where the first refused character stands, in code points from 0, or -1 for none. */
export function hiddenCharacterAt(text: string, lines: boolean): number {
  for (const found of text.matchAll(HIDDEN)) {
    if (!isKept(found[0], found[1], lines)) {
      return [...text.slice(0, found.index)].length;
    }
  }

  return -1;
}

/**
 * What a pasted text becomes, and how many characters nobody can see were cleaned from it.
 * Ordinary line breaks are not counted: every browser settles them by itself, and in a
 * field of one line it drops the last ones and puts a space for the others, as here.
 */
export function cleanPastedText(
  pasted: string,
  lines: boolean
): { text: string; changed: number } {
  const rows = pasted.replace(/\r\n?/g, "\n").split("\n");

  if (!lines) {
    while (rows.length > 1 && rows[rows.length - 1] === "") rows.pop();
  }

  let changed = 0;
  const text = rows
    .join(lines ? "\n" : " ")
    .replace(HIDDEN, (found: string, joined: string | undefined) => {
      if (isKept(found, joined, lines)) return found;

      changed += 1;

      if (OTHER_BREAKS.has(found)) return lines ? "\n" : " ";

      return found === "\t" ? " " : "";
    });

  return { text, changed };
}

/** A text in the form it is stored in, or the reason why it is not taken. */
export function checkText(
  field: string,
  given: string
): { text: string; errors: FieldError[] } {
  // A form of HTML writes a line break as two characters; it is stored as one.
  const text = given.replace(/\r\n/g, "\n");
  const position = hiddenCharacterAt(text, TEXTS_OF_SEVERAL_LINES.has(field));

  return {
    text: text.normalize("NFC"),
    errors:
      position < 0
        ? []
        : [
            {
              field,
              code: HIDDEN_CHARACTER,
              position,
              message: `Ada karakter yang tidak terlihat pada posisi ke-${position + 1}. Ketik ulang bagian itu.`
            }
          ]
  };
}

/**
 * `checkText` for every text of a JSON body, named by its path (`destinations.1.placeText`).
 * What is not a text comes back as it was; the schema judges it afterwards.
 */
export function checkBodyTexts(raw: unknown): {
  value: unknown;
  errors: FieldError[];
} {
  const errors: FieldError[] = [];

  function walk(value: unknown, field: string, depth: number): unknown {
    if (typeof value === "string") {
      const checked = checkText(field || "body", value);

      errors.push(...checked.errors);

      return checked.text;
    }

    if (typeof value !== "object" || value === null) return value;

    if (depth === MAX_DEPTH) {
      errors.push({ field, message: "Isian ini terlalu dalam susunannya." });

      return null;
    }

    const entries = Object.entries(value).map(
      ([key, entry]) =>
        [key, walk(entry, field ? `${field}.${key}` : key, depth + 1)] as const
    );

    // `fromEntries` writes `__proto__` as a key of its own, so the schema refuses it.
    return Array.isArray(value)
      ? entries.map(([, entry]) => entry)
      : Object.fromEntries(entries);
  }

  return { value: walk(raw, "", 0), errors };
}
