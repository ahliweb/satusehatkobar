/**
 * The work area of a unit (REQ-039, ALG-007 steps 4 and 5): the villages a
 * puskesmas, pustu or poskesdes serves.
 *
 * - One village belongs to one puskesmas (`AREA_TAKEN`; the partial unique index of
 *   `sql/9004` is the backstop).
 * - A pustu or poskesdes serves only villages of its parent puskesmas
 *   (`OUTSIDE_PARENT_AREA`; the insert trigger of `sql/9005` is the backstop).
 * - A puskesmas cannot drop a village that a unit below it still serves (the
 *   delete trigger; reported as `OUTSIDE_PARENT_AREA` with `reason: used_by_child`).
 *
 * The villages themselves come from the active region dataset (`idn_admin_regions`),
 * and each row keeps the dataset it was validated against, so a village keeps the
 * name it had when it was chosen.
 */
import type { ServiceAreasWriteInput } from "../domain/master-data-validation";
import { unitKindRule } from "../domain/organization";
import { villagesOutsideParent } from "../domain/unit-hierarchy";
import { classifyMasterDataError } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";

export type ServiceAreasView = {
  unitId: string;
  villages: { code: string; name: string }[];
  rowVersion: number;
};

type UnitProbe = {
  id: string;
  unit_kind: string;
  service_area_version: number;
};

type VillageRow = { code: string; name: string };

async function readVillages(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string
): Promise<{ code: string; name: string }[]> {
  const rows = (await tx`
    SELECT a.village_code AS code,
           coalesce(r.official_name, a.village_code) AS name
    FROM awcms_ssk_unit_service_areas a
    LEFT JOIN awcms_idn_admin_regions r
      ON r.dataset_id = a.region_dataset_id AND r.code = a.village_code
    WHERE a.tenant_id = ${tenantId} AND a.unit_id = ${unitId}::uuid
    ORDER BY a.village_code
  `) as VillageRow[];

  return rows.map((row) => ({ code: row.code, name: row.name }));
}

/** The work area of a unit in the actor's read scope; `null` (the caller answers 404) when it is not. */
export async function getServiceAreas(
  tx: Bun.SQL,
  ctx: SskActorContext,
  unitId: string
): Promise<ServiceAreasView | null> {
  const unit = (
    (await tx`
      SELECT u.id, u.unit_kind, u.service_area_version
      FROM awcms_ssk_units u
      WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${unitId}::uuid
        AND (${ctx.settings.scopeAll}::boolean
             OR u.id IN (
               SELECT unnest(string_to_array(nullif(${ctx.settings.scopeUnits}::text, ''), ',')::uuid[])
             ))
    `) as UnitProbe[]
  )[0];

  if (!unit) {
    return null;
  }

  return {
    unitId: unit.id,
    villages: await readVillages(tx, ctx.tenantId, unit.id),
    rowVersion: unit.service_area_version
  };
}

export type ReplaceOutcome =
  | { outcome: "ok"; areas: ServiceAreasView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "no_service_area" }
  | { outcome: "unknown_villages"; indexes: number[] }
  | { outcome: "area_taken"; villageCode: string; unitName: string }
  | { outcome: "outside_parent_area"; villageCode: string | null }
  | { outcome: "used_by_child"; villageCode: string | null }
  | { outcome: "scope_denied" };

/** The puskesmas that already serves any of `codes`, other than `unitId`. */
async function findTakenVillage(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string,
  codes: readonly string[]
): Promise<{ villageCode: string; unitName: string } | null> {
  if (codes.length === 0) {
    return null;
  }

  const rows = (await tx`
    SELECT a.village_code, o.office_name AS unit_name
    FROM awcms_ssk_unit_service_areas a
    JOIN awcms_ssk_units u ON u.tenant_id = a.tenant_id AND u.id = a.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    WHERE a.tenant_id = ${tenantId}
      AND a.unit_kind = 'puskesmas'
      AND a.unit_id <> ${unitId}::uuid
      AND a.village_code = ANY(${tx.array([...codes], "text")})
    ORDER BY a.village_code
    LIMIT 1
  `) as { village_code: string; unit_name: string }[];

  return rows[0]
    ? { villageCode: rows[0].village_code, unitName: rows[0].unit_name }
    : null;
}

/**
 * The villages of `codes` that exist in the active dataset, with the dataset id.
 * A deployment with no active dataset finds none, so every new village is refused
 * as unknown rather than stored unchecked.
 */
async function resolveActiveVillages(
  tx: Bun.SQL,
  codes: readonly string[]
): Promise<{ datasetId: string | null; known: Set<string> }> {
  const dataset = (await tx`
    SELECT id FROM awcms_idn_region_datasets WHERE status = 'active' LIMIT 1
  `) as { id: string }[];
  const datasetId = dataset[0]?.id ?? null;

  if (!datasetId || codes.length === 0) {
    return { datasetId, known: new Set() };
  }

  const rows = (await tx`
    SELECT r.code
    FROM awcms_idn_admin_regions r
    WHERE r.dataset_id = ${datasetId}::uuid
      AND r.region_type = 'village'
      AND r.code = ANY(${tx.array([...codes], "text")})
  `) as { code: string }[];

  return { datasetId, known: new Set(rows.map((row) => row.code)) };
}

/** The villages of the puskesmas above a pustu or poskesdes, from its office tree. */
async function parentVillageCodes(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string
): Promise<string[]> {
  const rows = (await tx`
    SELECT a.village_code
    FROM awcms_ssk_units cu
    JOIN awcms_offices co ON co.tenant_id = cu.tenant_id AND co.id = cu.office_id
    JOIN awcms_ssk_units pu
      ON pu.tenant_id = co.tenant_id AND pu.office_id = co.parent_office_id
         AND pu.unit_kind = 'puskesmas'
    JOIN awcms_ssk_unit_service_areas a
      ON a.tenant_id = pu.tenant_id AND a.unit_id = pu.id
    WHERE cu.tenant_id = ${tenantId} AND cu.id = ${unitId}::uuid
  `) as { village_code: string }[];

  return rows.map((row) => row.village_code);
}

export async function replaceServiceAreas(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  unitId: string,
  input: ServiceAreasWriteInput
): Promise<ReplaceOutcome> {
  const inScope =
    ctx.settings.scopeAll || ctx.visibility.unitIds.includes(unitId);

  if (!inScope) {
    return { outcome: "not_found" };
  }

  const unit = (
    (await tx`
      SELECT u.id, u.unit_kind, u.service_area_version
      FROM awcms_ssk_units u
      WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${unitId}::uuid
      FOR UPDATE
    `) as UnitProbe[]
  )[0];

  if (!unit) {
    return { outcome: "not_found" };
  }

  if (unitKindRule(unit.unit_kind)?.serviceArea !== "desa") {
    return { outcome: "no_service_area" };
  }

  if (unit.service_area_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  const current = (await readVillages(tx, ctx.tenantId, unitId)).map(
    (village) => village.code
  );
  const currentSet = new Set(current);
  const wanted = new Set(input.villageCodes);
  const added = input.villageCodes.filter((code) => !currentSet.has(code));
  const removed = current.filter((code) => !wanted.has(code));

  if (added.length === 0 && removed.length === 0) {
    return {
      outcome: "ok",
      areas: {
        unitId,
        villages: await readVillages(tx, ctx.tenantId, unitId),
        rowVersion: unit.service_area_version
      }
    };
  }

  const { datasetId, known } = await resolveActiveVillages(tx, added);
  const unknown = input.villageCodes
    .map((code, index) => ({ code, index }))
    .filter(({ code }) => added.includes(code) && !known.has(code))
    .map(({ index }) => index);

  if (unknown.length > 0 || (added.length > 0 && !datasetId)) {
    return { outcome: "unknown_villages", indexes: unknown };
  }

  if (unit.unit_kind === "puskesmas") {
    const taken = await findTakenVillage(tx, ctx.tenantId, unitId, added);

    if (taken) {
      return { outcome: "area_taken", ...taken };
    }
  } else {
    const outside = villagesOutsideParent(
      added,
      await parentVillageCodes(tx, ctx.tenantId, unitId)
    );

    if (outside.length > 0) {
      return {
        outcome: "outside_parent_area",
        villageCode: outside[0] ?? null
      };
    }
  }

  try {
    await tx.savepoint(async (sp) => {
      if (removed.length > 0) {
        await sp`
          DELETE FROM awcms_ssk_unit_service_areas
          WHERE tenant_id = ${ctx.tenantId} AND unit_id = ${unitId}::uuid
            AND village_code = ANY(${sp.array([...removed], "text")})
        `;
      }

      for (const code of added) {
        await sp`
          INSERT INTO awcms_ssk_unit_service_areas (
            tenant_id, unit_id, unit_kind, village_code, region_dataset_id, created_by
          )
          VALUES (
            ${ctx.tenantId}, ${unitId}::uuid, ${unit.unit_kind}, ${code},
            ${datasetId}::uuid, ${ctx.actorId}::uuid
          )
        `;
      }

      await sp`
        UPDATE awcms_ssk_units
        SET service_area_version = service_area_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${unitId}::uuid
      `;
    });
  } catch (error) {
    // tx-swallow-ok: the whole replace ran in one savepoint; a recognised refusal becomes the contract's answer.
    const failure = classifyMasterDataError(error);

    if (failure?.kind === "AREA_TAKEN") {
      const taken = await findTakenVillage(tx, ctx.tenantId, unitId, added);

      return taken
        ? { outcome: "area_taken", ...taken }
        : { outcome: "area_taken", villageCode: added[0] ?? "", unitName: "" };
    }

    if (failure?.kind === "OUTSIDE_PARENT_AREA") {
      return {
        outcome: "outside_parent_area",
        villageCode: failure.villageCode
      };
    }

    if (failure?.kind === "AREA_IN_USE_BY_CHILD") {
      return { outcome: "used_by_child", villageCode: failure.villageCode };
    }

    if (failure?.kind === "SCOPE_DENIED") {
      return { outcome: "scope_denied" };
    }

    throw error;
  }

  const refreshed = await getServiceAreasUnscoped(tx, ctx.tenantId, unitId);

  return refreshed
    ? { outcome: "ok", areas: refreshed }
    : { outcome: "not_found" };
}

async function getServiceAreasUnscoped(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string
): Promise<ServiceAreasView | null> {
  const unit = (
    (await tx`
      SELECT u.id, u.unit_kind, u.service_area_version
      FROM awcms_ssk_units u
      WHERE u.tenant_id = ${tenantId} AND u.id = ${unitId}::uuid
    `) as UnitProbe[]
  )[0];

  return unit
    ? {
        unitId: unit.id,
        villages: await readVillages(tx, tenantId, unitId),
        rowVersion: unit.service_area_version
      }
    : null;
}
