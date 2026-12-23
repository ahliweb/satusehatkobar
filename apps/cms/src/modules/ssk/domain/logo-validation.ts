/**
 * What is taken as a logo of the letterhead (REQ-080, THR-011; operation `sskLogoUpload`
 * of the contract, limits of ADR-SSK-0017).
 *
 * Pure: bytes in, a verdict out. The type is decided from the content, never from the
 * name or the header of the request: an SVG can carry a script, so a file that is called
 * `logo.png` and is not one is refused. The body is read under the byte limit by the
 * route. Messages are product text in Indonesian (the screen shows them as they are).
 */
import {
  readPixelDimensions,
  sniffImageType
} from "../../../lib/ui/media-image-header";
import {
  isUuid,
  MASTER_DATA_MESSAGES,
  type Validated
} from "./master-data-validation";

export const LOGO_LIMIT_BYTES = 1024 * 1024;
export const LOGO_MAX_SIDE_PX = 4000;

export const LOGO_MESSAGES = {
  missing: "Pilih berkas gambar.",
  size: "Gambar melebihi 1 MiB.",
  type: "Isi berkas bukan PNG atau JPEG.",
  side: "Sisi gambar paling panjang 4000 piksel.",
  unreadable: "Ukuran gambar tidak terbaca dari berkasnya.",
  place: "Tempat logo tidak dikenal.",
  noLogo: "Unit ini tidak punya logo sendiri pada kop surat."
} as const;

export type LogoMediaType = "image/png" | "image/jpeg";

export type LogoImage = {
  mediaType: LogoMediaType;
  width: number;
  height: number;
  content: Uint8Array;
};

export type LogoVerdict =
  | { outcome: "ok"; image: LogoImage }
  | { outcome: "unsupported" }
  | { outcome: "invalid"; message: string };

export function readLogo(content: Uint8Array): LogoVerdict {
  if (content.length === 0) {
    return { outcome: "invalid", message: LOGO_MESSAGES.missing };
  }

  const mediaType = sniffImageType(content);

  if (mediaType !== "image/png" && mediaType !== "image/jpeg") {
    return { outcome: "unsupported" };
  }

  const size = readPixelDimensions(content, mediaType);

  if (!size || size.width === 0 || size.height === 0) {
    return { outcome: "invalid", message: LOGO_MESSAGES.unreadable };
  }

  if (Math.max(size.width, size.height) > LOGO_MAX_SIDE_PX) {
    return { outcome: "invalid", message: LOGO_MESSAGES.side };
  }

  return { outcome: "ok", image: { mediaType, ...size, content } };
}

/** `place` of an upload: `region`, or the institution whose logo it is. */
export function readLogoPlace(
  place: string | null
): Validated<{ unitId: string | null }> {
  if (place === "region") {
    return { valid: true, value: { unitId: null } };
  }

  if (isUuid(place)) {
    return { valid: true, value: { unitId: place } };
  }

  return {
    valid: false,
    errors: [
      {
        field: "place",
        message: place ? LOGO_MESSAGES.place : MASTER_DATA_MESSAGES.required
      }
    ]
  };
}
