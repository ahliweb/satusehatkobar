/**
 * What is taken as a logo of the letterhead (issue #251, REQ-080, THR-011; operation
 * `sskLogoUpload` of the contract). Pure: bytes in, a verdict out.
 *
 *   TST-080-4  the type is read from the content, so an SVG named logo.png is refused.
 *   TST-080-5  a picture above 1 MiB or with a side above 4000 pixels is refused.
 *
 * The limits and the sentences are the contract's, so this file reads them from there
 * instead of repeating them.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

import { jpegHeader, pngImage } from "./support/ssk-logo-image";
import {
  LOGO_LIMIT_BYTES,
  LOGO_MESSAGES,
  readLogo,
  readLogoPlace
} from "../src/modules/ssk/domain/logo-validation";
import { MASTER_DATA_MESSAGES } from "../src/modules/ssk/domain/master-data-validation";

type Refusal = {
  value: {
    error: { message: string; details?: { fields: { message: string }[] } };
  };
};

const upload = (
  YAML.parse(
    readFileSync(
      path.resolve(import.meta.dir, "../../../docs/ssk/kontrak/openapi.yaml"),
      "utf8"
    )
  ) as {
    paths: Record<
      string,
      {
        post: {
          responses: Record<
            string,
            {
              content: {
                "application/json": { examples: Record<string, Refusal> };
              };
            }
          >;
        };
      }
    >;
  }
).paths["/api/v1/ssk/logos"]!.post;
const refusal = (status: string, code: string) =>
  upload.responses[status]!.content["application/json"].examples[code]!.value
    .error;

const invalid = (message: string) => ({
  outcome: "invalid" as const,
  message
});

describe("the picture of a logo (REQ-080)", () => {
  test("TST-080-4: a PNG and a JPEG are taken, with the size their header states", () => {
    for (const [content, mediaType, width, height] of [
      [pngImage(60, 72), "image/png", 60, 72],
      [jpegHeader(320, 200), "image/jpeg", 320, 200]
    ] as const) {
      expect(readLogo(content)).toEqual({
        outcome: "ok",
        image: { mediaType, width, height, content }
      });
    }
  });

  test("TST-080-4: anything else is refused by its content, whatever it is called", () => {
    const text = (value: string) => new TextEncoder().encode(value);

    for (const content of [
      text('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      text("RIFF\0\0\0\0WEBPVP8 "),
      text("GIF89a"),
      text("%PDF-1.7")
    ]) {
      expect(readLogo(content)).toEqual({ outcome: "unsupported" });
    }

    expect<string>(LOGO_MESSAGES.type).toBe(
      refusal("415", "UNSUPPORTED_FILE").message
    );
  });

  test("TST-080-5: 4000 pixels a side are taken and 4001 are not, in both directions", () => {
    for (const picture of [jpegHeader(4000, 4000), jpegHeader(1, 1)]) {
      expect(readLogo(picture).outcome).toBe("ok");
    }

    for (const picture of [
      jpegHeader(4001, 10),
      jpegHeader(10, 4001),
      pngImage(4001, 1)
    ]) {
      expect(readLogo(picture)).toEqual(invalid(LOGO_MESSAGES.side));
    }

    expect<string>(LOGO_MESSAGES.side).toBe(
      refusal("400", "VALIDATION_ERROR").details!.fields[0]!.message
    );
  });

  test("TST-080-5: the limit is 1 MiB, in the words of the contract", () => {
    expect(LOGO_LIMIT_BYTES).toBe(1_048_576);
    expect<string>(LOGO_MESSAGES.size).toBe(
      refusal("413", "PAYLOAD_TOO_LARGE").message
    );
  });

  test("an empty file and a picture without a readable size are refused", () => {
    expect(readLogo(new Uint8Array(0))).toEqual(invalid(LOGO_MESSAGES.missing));

    for (const content of [
      pngImage(60, 72).slice(0, 12),
      jpegHeader(320, 200).slice(0, 8),
      jpegHeader(0, 200),
      jpegHeader(320, 0)
    ]) {
      expect(readLogo(content)).toEqual(invalid(LOGO_MESSAGES.unreadable));
    }
  });
});

describe("the place of a logo", () => {
  test("`region` is the regional logo and an identifier is the logo of that institution", () => {
    const unitId = "00000000-0000-4000-8000-000000000102";

    expect(readLogoPlace("region")).toEqual({
      valid: true,
      value: { unitId: null }
    });
    expect(readLogoPlace(unitId)).toEqual({ valid: true, value: { unitId } });
  });

  test("anything else is refused, and a missing place says that it is needed", () => {
    for (const [place, message] of [
      [null, MASTER_DATA_MESSAGES.required],
      ["", MASTER_DATA_MESSAGES.required],
      ["Region", LOGO_MESSAGES.place],
      ["102", LOGO_MESSAGES.place]
    ] as const) {
      expect(readLogoPlace(place)).toEqual({
        valid: false,
        errors: [{ field: "place", message }]
      });
    }
  });
});
