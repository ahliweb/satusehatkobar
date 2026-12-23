/**
 * The print form of an issued document (REQ-026, REQ-035, REQ-049, REQ-080; contract
 * operation `sskDocumentPrint`), drawn from the document's own frozen snapshot and
 * from nothing else: whatever the position of a person is today, the page shows what
 * was reviewed and signed. The pictures of its logos are the one thing the snapshot only
 * names, by id and fingerprint; the caller brings them (`logosNamedBy`).
 *
 * The snapshot a document stores is a list of already resolved blocks (the issuing
 * service fills the placeholders and writes the fixed forms out before it stores the
 * row, `document-issue.ts` and `letter-forms.ts`):
 *
 *   { "v": 1, "title": "...", "number": "...", "blocks": [
 *       { "kind": "...", "text": "...", "lines": ["...", ...],
 *         "head": ["...", ...], "rows": [["cell", ...], ...] } ] }
 *
 *   letterhead                   the offices, address and contact, between the logos
 *                                (`"logos": [{ "side", "id", "sha256", "alt" }]`)
 *   heading, text, note, command, remarks               lines of text
 *   title                        the name of the letter, its number below
 *   clause, people               a label with one text, a numbered list, or persons
 *   members, destinations        a table with column titles
 *   codes, form                  the top right corner and the ten rows of an SPD
 *   legs or itinerary            the back of an SPD: boxes, or a table for a longer
 *                                journey; it starts a new sheet (ALG-009)
 *   initials, signature          side by side when they follow each other
 *
 * All words are in the block, the labels included: this function decides only where
 * they go. A block it does not know, or one that is malformed, is skipped rather than
 * guessed at, and a snapshot that is not an object of this shape prints the title
 * alone. Letters issued before the fixed forms existed hold the older blocks only and
 * print the same words as before.
 *
 * Every text is escaped, the page carries no script, and its one resource is the
 * same-origin style sheet below: the page policy of the platform is `style-src
 * 'self'`, which an inline `<style>` would break (finding of S1/18). The logos are
 * part of the page, so none is missing on paper because it had not arrived yet. A revoked
 * document prints with the word DICABUT across it (TST-028-1); the revocation is
 * read from the document's own row, never from the snapshot, which does not change.
 * The full employee number appears only because the snapshot holds it (REQ-035: a
 * print is the one place that shows it, and each opening is audited).
 *
 * Pure: no database, no clock.
 */
import type { SnapshotLogo } from "./letter-forms";
import type { LogoMediaType } from "./logo-validation";
import { isUuid } from "./master-data-validation";

type Block = {
  kind: string;
  text?: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
  /** The index of the line printed in bold: the name of the institution on a letterhead. */
  strong?: number;
  logos?: SnapshotLogo[];
};

/** The picture of a logo, as it was uploaded. */
export type LogoPicture = { mediaType: LogoMediaType; content: Uint8Array };

/** The pictures of the logos that a snapshot names, by the id of the logo. */
export type LogoPictures = ReadonlyMap<string, LogoPicture>;

/** The style sheet of the print form, served by the application itself. */
export const PRINT_STYLESHEET_PATH = "/css/ssk-print.css";

/** What the page may load: its style sheet, and the pictures it carries itself. */
export const PRINT_CONTENT_POLICY =
  "default-src 'none'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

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

function logoList(value: unknown): SnapshotLogo[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const { side, id, sha256, alt } = isRecord(entry) ? entry : {};

    return (side === "left" || side === "right") &&
      isUuid(id) &&
      typeof sha256 === "string" &&
      typeof alt === "string"
      ? [{ side, id, sha256, alt }]
      : [];
  });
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
          : undefined,
      logos: entry.kind === "letterhead" ? logoList(entry.logos) : undefined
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

/** Without its picture a logo is the text that names it. */
function logoImage(logo: SnapshotLogo, picture?: LogoPicture): string {
  const source = picture
    ? ` src="data:${picture.mediaType};base64,${Buffer.from(picture.content).toString("base64")}"`
    : "";

  return `<img class="${logo.side}" alt="${escapeHtml(logo.alt)}"${source}>`;
}

/**
 * The offices, the institution in bold, and below it the address and the contact. The
 * logo of the region stands at their left and that of the institution at their right.
 */
function letterhead(block: Block, pictures: LogoPictures): string {
  const lines = block.lines ?? [];
  const logos = block.logos ?? [];
  const names = block.strong === undefined ? lines.length : block.strong + 1;
  const contact = lines.slice(names);
  const content = `${paragraphs({ ...block, lines: lines.slice(0, names) })}${
    contact.length > 0
      ? `<div class="contact">${paragraphs({ kind: "text", lines: contact })}</div>`
      : ""
  }`;

  if (logos.length === 0) {
    return `<header class="letterhead">${content}</header>`;
  }

  const at = (side: SnapshotLogo["side"]) => {
    const logo = logos.find((entry) => entry.side === side);

    return logo ? logoImage(logo, pictures.get(logo.id)) : "";
  };

  return `<header class="letterhead logos">${at("left")}<div class="names">${content}</div>${at("right")}</header>`;
}

/** Label and value pairs; a pair without a value is not a pair. */
function pairs(cells: readonly string[]): string {
  let html = "";

  for (let index = 0; index + 1 < cells.length; index += 2) {
    html += `<div><dt>${escapeHtml(cells[index]!)}</dt><dd>${escapeHtml(cells[index + 1]!)}</dd></div>`;
  }

  return html;
}

/** A label at the left and its content at the right: `Dasar`, `Kepada`, `Untuk`. */
function clause(label: string | undefined, content: string): string {
  return `<section class="clause"><h2>${escapeHtml(label ?? "")}</h2>${content}</section>`;
}

/**
 * The numbered form of a travel order. A row with an empty number belongs to the item
 * above it, whose number cell spans them all. Only the label of a row is a header: the
 * titles beside `Pengikut` are plain cells, because a column header in the middle of a
 * table is read out with every row below it, the budget and the remarks included.
 */
function formTable(rows: readonly string[][]): string {
  const body = rows.map(([number = "", label = "", ...values], index) => {
    let span = 1;

    while (number !== "" && rows[index + span]?.[0] === "") {
      span += 1;
    }

    const first =
      number === ""
        ? ""
        : `<td class="no"${span > 1 ? ` rowspan="${span}"` : ""}>${escapeHtml(number)}</td>`;
    const wide = values.length === 1 ? ' colspan="2"' : "";
    const cells = values
      .map((value) => `<td${wide}>${escapeHtml(value)}</td>`)
      .join("");

    return `<tr${number === "" && values.length === 1 ? ' class="more"' : ""}>${first}<th scope="row">${escapeHtml(label)}</th>${cells}</tr>`;
  });

  return `<table class="form"><tbody>${body.join("")}</tbody></table>`;
}

/** The boxes of the back sheet: a number, pairs, and the room to sign. */
function legBoxes(block: Block): string {
  return (block.rows ?? [])
    .map(([number, ...cells]) =>
      number === undefined
        ? "<div></div>"
        : `<div>${number === "" ? "" : `<strong>${escapeHtml(number)}</strong>`}<dl>${pairs(cells)}</dl><div class="sign">${paragraphs({ kind: "text", lines: block.lines })}</div></div>`
    )
    .join("");
}

function renderBlock(block: Block, pictures: LogoPictures): string {
  switch (block.kind) {
    case "letterhead":
      return letterhead(block, pictures);
    case "title":
      return `<div class="title"><h1>${escapeHtml(block.text ?? "")}</h1>${paragraphs({ kind: "text", lines: block.lines })}</div>`;
    case "clause": {
      const lines = block.lines ?? [];

      return clause(
        block.text,
        lines.length > 1
          ? `<ol>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ol>`
          : paragraphs({ kind: "text", lines })
      );
    }
    case "command":
      return `<div class="command">${paragraphs(block)}</div>`;
    case "people":
      return clause(
        block.text,
        `<ol>${(block.rows ?? [])
          .map(
            (row) =>
              `<li><dl>${pairs(row.flatMap((cell, index) => [block.head?.[index] ?? "", cell]))}</dl></li>`
          )
          .join("")}</ol>`
      );
    case "codes":
      return `<dl class="codes">${(block.rows ?? []).map(pairs).join("")}</dl>`;
    case "form":
      return formTable(block.rows ?? []);
    case "note":
      return `<div class="note">${paragraphs(block)}</div>`;
    case "legs":
      return `<section class="legs">${legBoxes(block)}</section>`;
    case "remarks":
      return `<section class="remarks">${paragraphs(block)}</section>`;
    case "heading":
      return `<h1>${escapeHtml(block.text ?? (block.lines ?? []).join(" "))}</h1>`;
    case "text":
      return `<section>${paragraphs(block)}</section>`;
    case "signature":
      return `<section class="signature">${paragraphs(block)}</section>`;
    case "initials": {
      const [caption = "", ...offices] = block.lines ?? [];

      return `<table class="initials"><caption>${escapeHtml(caption)}</caption><tbody>${offices
        .map(
          (office) =>
            `<tr><th scope="row">${escapeHtml(office)}</th><td></td></tr>`
        )
        .join("")}</tbody></table>`;
    }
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

/** The blocks in their order; initials followed by a signature share one foot. */
function renderBlocks(
  blocks: readonly Block[],
  pictures: LogoPictures
): string {
  let html = "";

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const next = blocks[index + 1];

    if (block.kind === "initials" && next?.kind === "signature") {
      html += `<div class="foot">${renderBlock(block, pictures)}${renderBlock(next, pictures)}</div>`;
      index += 1;
    } else {
      html += renderBlock(block, pictures);
    }
  }

  return html;
}

/** The logos whose pictures the page of this snapshot needs. */
export function logosNamedBy(
  snapshot: unknown
): Pick<SnapshotLogo, "id" | "sha256">[] {
  return readBlocks(isRecord(snapshot) ? snapshot.blocks : undefined).flatMap(
    (block) => (block.logos ?? []).map(({ id, sha256 }) => ({ id, sha256 }))
  );
}

/** The whole HTML page of a document snapshot. */
export function renderDocumentHtml(
  snapshot: unknown,
  options: { revoked?: boolean; pictures?: LogoPictures } = {}
): string {
  const record = isRecord(snapshot) ? snapshot : {};
  const title = textOf(record.title) ?? "Dokumen";
  const number = textOf(record.number);
  const body = renderBlocks(
    readBlocks(record.blocks),
    options.pictures ?? new Map()
  );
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
