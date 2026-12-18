/**
 * The structural pre-check of an uploaded PDF (S1/21; ADR-SSK-0008 option B, THR-011).
 *
 * A scanned, signed letter has no reason to carry a script, a launch action, an
 * embedded file, a rich media object or a form that submits somewhere, and an
 * encrypted file cannot be inspected at all. This check refuses such a file as
 * `rejected` without any product. It is pure: bytes in, a verdict out.
 *
 * What it is NOT. It does not recognize malware, and it cannot see into compressed
 * object streams (`/ObjStm`), where a modern writer may put any dictionary. It is a
 * cheap filter that removes the cheapest attacks; the product scanner behind
 * `SskFileScanner` (OD-26) is the real gate, and until one is configured no file turns
 * clean at all.
 *
 * Method. Stream bodies (`stream ... endstream`) are cut out first, because compressed
 * or image data contains every three-byte sequence somewhere and would raise false
 * alarms on a large scan. What is left, the dictionaries, is read as Latin-1 text, with
 * the `#xx` hex escapes of PDF names decoded so `/J#61vaScript` is read as
 * `/JavaScript`.
 */

export type PdfRefusal =
  | "script"
  | "launch_action"
  | "embedded_file"
  | "rich_media"
  | "form_submission"
  | "encrypted";

export type PdfInspection = { ok: true } | { ok: false; reason: PdfRefusal };

/** The names that refuse a file, in the order they are tried. */
const RULES: readonly { reason: PdfRefusal; pattern: RegExp }[] = [
  { reason: "encrypted", pattern: /\/Encrypt(?![A-Za-z0-9_])/ },
  { reason: "script", pattern: /\/(?:JavaScript|JS)(?![A-Za-z0-9_])/ },
  { reason: "launch_action", pattern: /\/Launch(?![A-Za-z0-9_])/ },
  { reason: "embedded_file", pattern: /\/EmbeddedFiles?(?![A-Za-z0-9_])/ },
  {
    reason: "rich_media",
    pattern: /\/(?:RichMedia|Movie|Sound|3D)(?![A-Za-z0-9_])/
  },
  {
    reason: "form_submission",
    pattern: /\/(?:SubmitForm|ImportData|GoToE)(?![A-Za-z0-9_])/
  }
];

/** The dictionaries of a PDF as text: stream bodies cut out, name escapes decoded. */
export function dictionariesOf(bytes: Uint8Array): string {
  const text = new TextDecoder("latin1").decode(bytes);
  const kept: string[] = [];
  const open = /stream\r?\n/g;
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = open.exec(text)) !== null) {
    // `endstream` also contains the word `stream`; only a keyword that begins an
    // object body starts a stream, and that is never preceded by `end`.
    if (
      match.index >= 3 &&
      text.slice(match.index - 3, match.index) === "end"
    ) {
      continue;
    }

    kept.push(text.slice(cursor, match.index));

    const close = text.indexOf("endstream", open.lastIndex);

    if (close === -1) {
      cursor = text.length;
      break;
    }

    cursor = close;
    open.lastIndex = close + "endstream".length;
  }

  kept.push(text.slice(cursor));

  return kept
    .join("\n")
    .replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
}

export function inspectPdf(bytes: Uint8Array): PdfInspection {
  const text = dictionariesOf(bytes);

  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      return { ok: false, reason: rule.reason };
    }
  }

  return { ok: true };
}
