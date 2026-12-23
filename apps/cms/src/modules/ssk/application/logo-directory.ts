/**
 * The logos of the letterhead (REQ-080, ADR-SSK-0017): which place has which logo,
 * putting one there, taking it off, its picture, and the logos of a letter (ALG-009
 * item 13): those in force when it is issued, and their pictures when it is printed.
 *
 * A place is the region (`unitId` is null; printed on the letters of every institution)
 * or an institution other than the dinas (printed on its own letters). A logo is never
 * changed or deleted: a letter that was issued names it by id and fingerprint, so
 * replacing it ends the former one and adds another.
 *
 * The administrator of the dinas writes the regional logo, and the administrator of an
 * institution its own: checked here first, so that the caller gets the contract's
 * answer, and again by the policies of `sql/9033`.
 */
import type { LogoPictures } from "../domain/document-print";
import type { SnapshotLogo } from "../domain/letter-forms";
import type { LogoImage, LogoMediaType } from "../domain/logo-validation";
import { scopeHoldsDinas, type SskActorContext } from "./ssk-actor-context";
import { isoInstant, lockVersionGroup } from "./version-support";

export type LogoView = {
  id: string;
  mediaType: LogoMediaType;
  width: number;
  height: number;
  byteSize: number;
  uploadedAt: string;
};

type LogoUnit = {
  id: string;
  name: string;
  orgLevel: string;
  letterCode: string;
};

export type LogoPlace = { unit: LogoUnit | null; logo: LogoView | null };

type LogoRow = {
  id: string;
  media_type: LogoMediaType;
  width_px: number;
  height_px: number;
  byte_size: number;
  created_at: Date;
};

type UnitRow = {
  unit_id: string;
  unit_name: string;
  org_level: string;
  letter_code: string;
};

function toLogo(row: LogoRow): LogoView {
  return {
    id: row.id,
    mediaType: row.media_type,
    width: row.width_px,
    height: row.height_px,
    byteSize: row.byte_size,
    uploadedAt: isoInstant(row.created_at)!
  };
}

function toUnit(row: UnitRow): LogoUnit {
  return {
    id: row.unit_id,
    name: row.unit_name,
    orgLevel: row.org_level,
    letterCode: row.letter_code
  };
}

function logoColumns(tx: Bun.SQL) {
  return tx`l.id, l.media_type, l.width_px, l.height_px,
            octet_length(l.content) AS byte_size, l.created_at`;
}

function unitColumns(tx: Bun.SQL) {
  return tx`u.id AS unit_id, o.office_name AS unit_name, u.org_level, u.letter_code`;
}

function unitFrom(tx: Bun.SQL) {
  return tx`
    awcms_ssk_units u
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
  `;
}

/** An institution other than the dinas: the only kind of unit with a logo of its own. */
function ownLogoUnit(tx: Bun.SQL) {
  return tx`(u.office_id = u.institution_office_id AND u.org_level <> 'dinas')`;
}

/**
 * The region first, then the active institutions in the scope of the caller, by name.
 * A place without a logo is listed too.
 */
export async function listLogoPlaces(
  tx: Bun.SQL,
  ctx: SskActorContext
): Promise<LogoPlace[]> {
  const units = (await tx`
    SELECT ${unitColumns(tx)}
    FROM ${unitFrom(tx)}
    WHERE u.tenant_id = ${ctx.tenantId}
      AND u.status = 'active'
      AND ${ownLogoUnit(tx)}
      AND (${ctx.settings.scopeAll}::boolean
           OR u.id = ANY (${ctx.visibility.unitIds as string[]}::uuid[]))
    ORDER BY lower(o.office_name) COLLATE "C", u.id
  `) as UnitRow[];
  const logos = (await tx`
    SELECT ${logoColumns(tx)}, l.unit_id
    FROM awcms_ssk_logos l
    WHERE l.tenant_id = ${ctx.tenantId} AND l.retired_at IS NULL
  `) as (LogoRow & { unit_id: string | null })[];
  const logoOf = (unitId: string | null) => {
    const row = logos.find((logo) => logo.unit_id === unitId);

    return row ? toLogo(row) : null;
  };

  return [
    { unit: null, logo: logoOf(null) },
    ...units.map((row) => ({ unit: toUnit(row), logo: logoOf(row.unit_id) }))
  ];
}

/** May the present request change the logo of this place? */
export async function mayManageLogo(
  tx: Bun.SQL,
  ctx: SskActorContext,
  unitId: string | null
): Promise<boolean> {
  return unitId === null
    ? scopeHoldsDinas(tx)
    : ctx.visibility.unitIds.includes(unitId);
}

export type UploadLogoOutcome =
  | { outcome: "ok"; place: LogoPlace }
  | { outcome: "scope_denied" }
  | { outcome: "not_found" }
  | { outcome: "not_an_institution" }
  | { outcome: "unit_inactive" };

/** Puts the picture on the letterhead at once; the logo it replaces is kept for the letters that carry it. */
export async function uploadLogo(
  tx: Bun.SQL,
  ctx: SskActorContext,
  unitId: string | null,
  image: LogoImage
): Promise<UploadLogoOutcome> {
  if (!(await mayManageLogo(tx, ctx, unitId))) {
    return { outcome: unitId === null ? "scope_denied" : "not_found" };
  }

  let unit: LogoUnit | null = null;

  if (unitId !== null) {
    const [row] = (await tx`
      SELECT ${unitColumns(tx)}, u.status, ${ownLogoUnit(tx)} AS has_own_logo
      FROM ${unitFrom(tx)}
      WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${unitId}::uuid
    `) as (UnitRow & { status: string; has_own_logo: boolean })[];

    if (!row!.has_own_logo) {
      return { outcome: "not_an_institution" };
    }

    if (row!.status !== "active") {
      return { outcome: "unit_inactive" };
    }

    unit = toUnit(row!);
  }

  // Two uploads for one place follow each other; the last one stays in force.
  await lockVersionGroup(tx, "logo", ctx.tenantId, unitId ?? "region");
  await tx`
    UPDATE awcms_ssk_logos
    SET retired_at = now(), retired_by = ${ctx.actorId}::uuid
    WHERE tenant_id = ${ctx.tenantId} AND retired_at IS NULL
      AND unit_id IS NOT DISTINCT FROM ${unitId}::uuid
  `;

  const [logo] = (await tx`
    INSERT INTO awcms_ssk_logos AS l
      (tenant_id, unit_id, media_type, width_px, height_px, content, created_by)
    VALUES (${ctx.tenantId}, ${unitId}::uuid, ${image.mediaType}, ${image.width},
            ${image.height}, ${image.content}, ${ctx.actorId}::uuid)
    RETURNING ${logoColumns(tx)}
  `) as LogoRow[];

  return { outcome: "ok", place: { unit, logo: toLogo(logo!) } };
}

export type RetireLogoOutcome =
  | { outcome: "ok"; place: LogoPlace }
  | { outcome: "not_found" }
  | { outcome: "not_in_force" };

/** Takes a logo off the letterhead. Letters that were issued keep it. */
export async function retireLogo(
  tx: Bun.SQL,
  ctx: SskActorContext,
  logoId: string
): Promise<RetireLogoOutcome> {
  const [logo] = (await tx`
    SELECT unit_id FROM awcms_ssk_logos
    WHERE tenant_id = ${ctx.tenantId} AND id = ${logoId}::uuid
  `) as { unit_id: string | null }[];

  if (!logo || !(await mayManageLogo(tx, ctx, logo.unit_id))) {
    return { outcome: "not_found" };
  }

  const ended = (await tx`
    UPDATE awcms_ssk_logos
    SET retired_at = now(), retired_by = ${ctx.actorId}::uuid
    WHERE tenant_id = ${ctx.tenantId} AND id = ${logoId}::uuid AND retired_at IS NULL
    RETURNING id
  `) as unknown[];

  if (ended.length === 0) {
    return { outcome: "not_in_force" };
  }

  const [unit] = (await tx`
    SELECT ${unitColumns(tx)}
    FROM ${unitFrom(tx)}
    WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${logo.unit_id}::uuid
  `) as UnitRow[];

  return {
    outcome: "ok",
    place: { unit: unit ? toUnit(unit) : null, logo: null }
  };
}

/**
 * The logos that a letter of this institution carries when it is issued now: that of the
 * region, and its own. `unitId` is null for an institution that is no SSK unit.
 */
export async function readLetterheadLogos(
  tx: Bun.SQL,
  tenantId: string,
  institution: { unitId: string | null; name: string }
): Promise<SnapshotLogo[]> {
  const rows = (await tx`
    SELECT id, unit_id, content_sha256
    FROM awcms_ssk_logos
    WHERE tenant_id = ${tenantId} AND retired_at IS NULL
      AND (unit_id IS NULL OR unit_id = ${institution.unitId}::uuid)
    ORDER BY unit_id NULLS FIRST
  `) as { id: string; unit_id: string | null; content_sha256: string }[];

  return rows.map((row) => ({
    side: row.unit_id === null ? "left" : "right",
    id: row.id,
    sha256: row.content_sha256,
    alt: row.unit_id === null ? "Logo daerah" : `Logo ${institution.name}`
  }));
}

/**
 * The pictures of the logos that a letter names, in force or not. A picture with another
 * fingerprint than the letter names is not the logo it was issued with, so it is left out.
 */
export async function readLogoPictures(
  tx: Bun.SQL,
  tenantId: string,
  named: readonly Pick<SnapshotLogo, "id" | "sha256">[]
): Promise<LogoPictures> {
  if (named.length === 0) {
    return new Map();
  }

  const rows = (await tx`
    SELECT l.id, l.media_type, l.content
    FROM awcms_ssk_logos l
    JOIN unnest(${named.map((logo) => logo.id)}::uuid[],
                ${named.map((logo) => logo.sha256)}::text[]) AS n (id, sha256)
      ON n.id = l.id AND n.sha256 = l.content_sha256
    WHERE l.tenant_id = ${tenantId}
  `) as { id: string; media_type: LogoMediaType; content: Uint8Array }[];

  return new Map(
    rows.map((row) => [
      row.id,
      { mediaType: row.media_type, content: row.content }
    ])
  );
}

/** The file as it was uploaded, also of a logo that is no longer in force. */
export async function readLogoImage(
  tx: Bun.SQL,
  ctx: SskActorContext,
  logoId: string
): Promise<{ mediaType: LogoMediaType; content: Uint8Array } | null> {
  const [row] = (await tx`
    SELECT media_type, content FROM awcms_ssk_logos
    WHERE tenant_id = ${ctx.tenantId} AND id = ${logoId}::uuid
  `) as { media_type: LogoMediaType; content: Uint8Array }[];

  return row ? { mediaType: row.media_type, content: row.content } : null;
}
