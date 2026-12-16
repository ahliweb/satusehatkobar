/** qr.js — a scannable QR code for the prototype. Prototype code; see rules.js. */
import qrcode from "qrcode-generator";

const QUIET_ZONE = 4;

/** Encode `text` as a QR matrix: error correction M, automatic version, byte mode. Rows of booleans, true = dark. */
export function qrMatrix(text) {
  const code = qrcode(0, "M");
  code.addData(String(text), "Byte");
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => code.isDark(row, col)),
  );
}

const escapeAttribute = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

/** Render a matrix as an SVG string: black on white, a 4-module quiet zone, crisp edges. */
export function qrSvg(matrix, label) {
  const size = matrix.length,
    full = size + QUIET_ZONE * 2;
  let path = "";
  matrix.forEach((cells, row) => {
    for (let col = 0; col < size; col++) {
      if (!cells[col]) continue;
      let end = col;
      while (end + 1 < size && cells[end + 1]) end++;
      const run = end - col + 1;
      path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h${run}v1h-${run}z`;
      col = end;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" role="img" aria-label="${escapeAttribute(label)}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
