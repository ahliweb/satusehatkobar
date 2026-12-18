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
 * A table block may carry `head`, the titles of its columns. The block `itinerary`
 * is the back of a travel order and starts a new sheet (ALG-009: two A4 sheets).
 *
 * Every text is escaped, the page carries no script, and its one resource is the
 * same-origin style sheet below: the page policy of the platform is `style-src
 * 'self'`, which an inline `<style>` would break (finding of S1/18). A revoked
 * document prints with the word DICABUT across it (TST-028-1); the revocation is
 * read from the document's own row, never from the snapshot, which does not change.
 * The full employee number appears only because the snapshot holds it (REQ-035: a
 * print is the one place that shows it, and each opening is audited).
 *
 * Pure: no database, no clock.
 */
type Block = {
  kind: string;
  text?: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
  /** The index of the line printed in bold: the name of the institution on a letterhead. */
  strong?: number;
};

/** The style sheet of the print form, served by the application itself. */
export const PRINT_STYLESHEET_PATH = "/css/ssk-print.css";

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
      head: stringList(entry.head),
      rows: rowList(entry.rows),
      strong:
        typeof entry.strong === "number" && Number.isInteger(entry.strong)
          ? entry.strong
          : undefined
    });
  }

  return blocks;
}

function paragraphs(block: Block): string {
  const lines = block.lines ?? (block.text !== undefined ? [block.text] : []);

  return lines
    .map((line, index) =>
      index === block.strong
        ? `<p><strong>${escapeHtml(line)}</strong></p>`
        : `<p>${escapeHtml(line)}</p>`
    )
    .join("");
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
      const head = block.head
        ? `<thead><tr>${block.head.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead>`
        : "";
      const sheet = block.kind === "itinerary" ? ' class="back-sheet"' : "";

      return `<table${sheet}>${head}<tbody>${rows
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

/** The whole HTML page of a document snapshot. */
export function renderDocumentHtml(
  snapshot: unknown,
  options: { revoked?: boolean } = {}
): string {
  const record = isRecord(snapshot) ? snapshot : {};
  const title = textOf(record.title) ?? "Dokumen";
  const number = textOf(record.number);
  const body = readBlocks(record.blocks).map(renderBlock).join("");
  const mark = options.revoked
    ? '<div class="revoked-mark" role="note">DICABUT</div>'
    : "";

  return (
    '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
    `<title>${escapeHtml(number ? `${title} ${number}` : title)}</title>` +
    `<link rel="stylesheet" href="${PRINT_STYLESHEET_PATH}"></head>` +
    `<body${options.revoked ? ' class="revoked"' : ""}>${mark}${body}</body></html>`
  );
}
