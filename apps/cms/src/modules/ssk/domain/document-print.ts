/**
 * The print form of an issued document (REQ-026, REQ-035, REQ-049; contract
 * operation `sskDocumentPrint`), drawn from the document's own frozen snapshot and
 * from nothing else: whatever the position of a person is today, the page shows what
 * was reviewed and signed.
 *
 * The snapshot a document stores is a list of already resolved blocks (the issuing
 * slice fills the placeholders of the template before it writes the row):
 *
 *   { "v": 1, "title": "...", "number": "...", "blocks": [
 *       { "kind": "letterhead" | "heading" | "text" | "signature" | "initials",
 *         "text": "...", "lines": ["...", ...] },
 *       { "kind": "members" | "destinations" | "itinerary",
 *         "rows": [["cell", ...], ...] } ] }
 *
 * The first slice that issues documents may refine the shape; a block this function
 * does not know, or one that is malformed, is skipped rather than guessed at, and a
 * snapshot that is not an object of this shape prints the title alone.
 *
 * Every text is escaped, the page carries no script and no external resource, and
 * the full employee number appears only because the snapshot holds it (REQ-035: a
 * print is the one place that shows it, and each opening is audited).
 *
 * Pure: no database, no clock.
 */
type Block = {
  kind: string;
  text?: string;
  lines?: string[];
  rows?: string[][];
};

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : undefined;
}

function rowList(value: unknown): string[][] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const rows = value.map((row) => stringList(row));

  return rows.every((row): row is string[] => row !== undefined)
    ? (rows as string[][])
    : undefined;
}

function readBlocks(value: unknown): Block[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const blocks: Block[] = [];

  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.kind !== "string") {
      continue;
    }

    blocks.push({
      kind: entry.kind,
      text: textOf(entry.text),
      lines: stringList(entry.lines),
      rows: rowList(entry.rows)
    });
  }

  return blocks;
}

function paragraphs(block: Block): string {
  const lines = block.lines ?? (block.text !== undefined ? [block.text] : []);

  return lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
}

function renderBlock(block: Block): string {
  switch (block.kind) {
    case "letterhead":
      return `<header class="letterhead">${paragraphs(block)}</header>`;
    case "heading":
      return `<h1>${escapeHtml(block.text ?? (block.lines ?? []).join(" "))}</h1>`;
    case "text":
      return `<section>${paragraphs(block)}</section>`;
    case "signature":
      return `<section class="signature">${paragraphs(block)}</section>`;
    case "initials":
      return `<section class="initials">${paragraphs(block)}</section>`;
    case "members":
    case "destinations":
    case "itinerary": {
      const rows = block.rows ?? [];

      return `<table><tbody>${rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`
        )
        .join("")}</tbody></table>`;
    }
    default:
      return "";
  }
}

const STYLE =
  "body{font:12pt/1.4 'Times New Roman',serif;margin:2cm;color:#000}" +
  "h1{font-size:14pt;text-align:center;text-decoration:underline;margin:1em 0}" +
  ".letterhead{text-align:center;font-weight:bold;border-bottom:2px solid #000;margin-bottom:1em}" +
  "p{margin:.25em 0}table{border-collapse:collapse;width:100%;margin:.5em 0}" +
  "td{border:1px solid #000;padding:.2em .4em;vertical-align:top}" +
  ".signature{margin-top:2em;margin-left:55%}.initials{font-size:10pt}";

/** The whole HTML page of a document snapshot. */
export function renderDocumentHtml(snapshot: unknown): string {
  const record = isRecord(snapshot) ? snapshot : {};
  const title = textOf(record.title) ?? "Dokumen";
  const number = textOf(record.number);
  const body = readBlocks(record.blocks).map(renderBlock).join("");

  return (
    '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
    `<title>${escapeHtml(number ? `${title} ${number}` : title)}</title>` +
    `<style>${STYLE}</style></head><body>${body}</body></html>`
  );
}
