/**
 * ssk-prototype-qr.test.mjs — the guest book QR code of the prototype can be scanned.
 * The matrix is drawn into RGBA pixels and read back with jsQR; nothing here needs a browser.
 */

import { describe, expect, test } from "bun:test";
import jsQR from "jsqr";
import { qrMatrix, qrSvg } from "../design/prototype/src/qr.js";

const url = (token) => `https://ssk.contoh.test/tamu/${token}`;

/** Draw a matrix with a 4-module quiet zone, `scale` pixels per module, black on white. */
function toPixels(matrix, scale = 6, quiet = 4) {
  const side = (matrix.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  matrix.forEach((cells, row) =>
    cells.forEach((dark, col) => {
      if (!dark) return;
      for (let y = 0; y < scale; y++)
        for (let x = 0; x < scale; x++) {
          const at =
            (((row + quiet) * scale + y) * side + (col + quiet) * scale + x) *
            4;
          data[at] = data[at + 1] = data[at + 2] = 0;
        }
    }),
  );
  return { data, side };
}

describe("guest book QR code", () => {
  test("a scanner reads back exactly the guest address", () => {
    for (const token of ["k7m3q9", "b4x8t2", "n2p5w8"]) {
      const { data, side } = toPixels(qrMatrix(url(token)));
      const result = jsQR(data, side, side);
      expect(result?.data).toBe(url(token));
    }
  });

  test("two different tokens give two different matrices", () => {
    expect(qrMatrix(url("k7m3q9"))).not.toEqual(qrMatrix(url("b4x8t2")));
  });

  test("the SVG has a quiet zone, crisp edges and an accessible name", () => {
    const matrix = qrMatrix(url("k7m3q9"));
    const svg = qrSvg(matrix, 'Kode QR menuju buku tamu "Lobi"');
    const full = matrix.length + 8;
    expect(svg).toContain(`viewBox="0 0 ${full} ${full}"`);
    expect(svg).toContain('role="img"');
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain(
      'aria-label="Kode QR menuju buku tamu &quot;Lobi&quot;"',
    );
    expect(svg).toContain('fill="#fff"');
    expect(svg).toContain('fill="#000"');
    const moves = [...svg.matchAll(/M(\d+) (\d+)h/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    expect(moves.length).toBeGreaterThan(0);
    expect(Math.min(...moves.map(([x]) => x))).toBeGreaterThanOrEqual(4);
    expect(Math.min(...moves.map(([, y]) => y))).toBeGreaterThanOrEqual(4);
    expect(Math.max(...moves.map(([x]) => x))).toBeLessThan(full - 4);
    expect(Math.max(...moves.map(([, y]) => y))).toBeLessThan(full - 4);
  });
});
