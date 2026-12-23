/**
 * Generated pictures for the tests of the letterhead logos (issue #251). No logo of any
 * office is stored in this repository, not even as an example.
 */
import { deflateSync } from "node:zlib";

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);

  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);

  return out;
}

/** A PNG of one colour that every reader can draw. Another colour is another file. */
export function pngImage(
  width: number,
  height: number,
  [red, green, blue]: readonly [number, number, number] = [20, 90, 160]
): Uint8Array<ArrayBuffer> {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // Eight bits per channel, red, green and blue, no interlacing.
  header.set([8, 2, 0, 0, 0], 8);

  const row = Buffer.alloc(1 + width * 3);

  for (let x = 0; x < width; x += 1) {
    row.set([red, green, blue], 1 + x * 3);
  }

  const pixels = Buffer.concat(Array.from({ length: height }, () => row));

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      // `zlib` writes the wrapper a PNG needs; `Bun.deflateSync` writes none.
      chunk("IDAT", deflateSync(pixels)),
      chunk("IEND", Buffer.alloc(0))
    ])
  );
}

/** A JPEG as far as a header reader goes: the start marker and a frame of the given size. */
export function jpegHeader(
  width: number,
  height: number
): Uint8Array<ArrayBuffer> {
  const bytes = Buffer.alloc(32);

  // Start of image, then a baseline frame of 17 bytes: precision, height, width.
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08], 0);
  bytes.writeUInt16BE(height, 7);
  bytes.writeUInt16BE(width, 9);

  return new Uint8Array(bytes);
}
