/**
 * The SSK scope resolver: from the roles a user holds and where the user works to
 * "which rows may this request see" (docs/ssk/access-control.md sections 1 and 7).
 *
 * Pure: no database, no clock. The application layer reads the role codes, the
 * employment and the organisation tree, calls these functions, and writes the
 * result into the transaction (`ssk-actor-context.ts`); the row level security
 * policies of `sql/9002` read it back.
 *
 * ## Rules, in the words of the access catalog
 *
 * - `milik`: rows the user created, or executes ("milik" through membership is
 *   found by the probe read of the application layer).
 * - `unit`: the user's unit and its descendants, within the SAME institution.
 * - `unit_and_headed`: the same, and every unit the user heads today by the register
 *   of officials, wherever they work (OD-31). Only that unit: what is below it stays
 *   closed. It is for agendas only: the policies of the other tables read the same list
 *   of units, so a handler under it must not return their rows without a rule of its own.
 * - `lembaga`: every unit of the user's institution (a dinas, or one UPTD or
 *   puskesmas). Never another institution.
 * - `semua`: every unit of the tenant.
 * - `langkah`: duty orders whose approval step the user holds (or has decided).
 *   Found by the probe read as well; this module only records that it is allowed.
 *
 * Scopes that belong to guest and partner flows (`dituju`, `titik`, `wilayah`)
 * open nothing here: those flows have their own tables and their own context.
 *
 * Everything fails closed. A user with no role that grants the permission sees no
 * unit at all. A scope by the user's own unit opens none when that unit is unknown;
 * only the units the user heads are then left.
 */
import {
  SSK_PERMISSIONS,
  SSK_ROLE_CODE_PREFIX,
  SSK_ROLE_IDS,
  type SskRoleId,
  type SskScopeId
} from "./ssk-permissions";

/** One SSK unit joined to its office, as the resolver needs it. */
export type SskUnitNode = {
  /** `awcms_ssk_units.id` */
  id: string;
  /** `awcms_ssk_units.office_id` */
  officeId: string;
  /** `awcms_offices.parent_office_id` of that office. */
  parentOfficeId: string | null;
  /** `awcms_ssk_units.institution_office_id` */
  institutionOfficeId: string;
  /** The actor is its head today, definitive or acting, by the register of officials. */
  headed: boolean;
};

export type SskVisibility = {
  /** Every unit of the tenant. */
  all: boolean;
  /** Unit ids opened by the scopes that reach units, already expanded. */
  unitIds: readonly string[];
  /** Rows created by the actor. */
  own: boolean;
  /** Duty orders of a step the actor holds or decided (probe read still needed). */
  step: boolean;
};

export const NO_VISIBILITY: SskVisibility = {
  all: false,
  unitIds: [],
  own: false,
  step: false
};

const ROLE_ID_SET: ReadonlySet<string> = new Set(SSK_ROLE_IDS);

/** `ssk_pegawai` -> `pegawai`; anything else (another module's role, an unknown id) -> `null`. */
export function parseSskRoleCode(roleCode: string): SskRoleId | null {
  if (!roleCode.startsWith(SSK_ROLE_CODE_PREFIX)) {
    return null;
  }

  const id = roleCode.slice(SSK_ROLE_CODE_PREFIX.length);

  return ROLE_ID_SET.has(id) ? (id as SskRoleId) : null;
}

/** The SSK product roles among a user's tenant role codes, deduplicated. */
export function sskRolesFromRoleCodes(
  roleCodes: readonly string[]
): SskRoleId[] {
  const roles = new Set<SskRoleId>();

  for (const code of roleCodes) {
    const role = parseSskRoleCode(code);

    if (role) {
      roles.add(role);
    }
  }

  return [...roles];
}

/**
 * The scopes a permission reaches for these roles: one entry per held role that
 * the permission grants. An unknown permission key, or a role the permission does
 * not grant, contributes nothing (default deny).
 */
export function scopesForPermission(
  permissionKey: string,
  roles: readonly SskRoleId[]
): SskScopeId[] {
  const permission = SSK_PERMISSIONS.find(
    (entry) => entry.key === permissionKey
  );

  if (!permission) {
    return [];
  }

  const scopes = new Set<SskScopeId>();

  for (const role of roles) {
    const scope = permission.grants[role];

    if (scope) {
      scopes.add(scope);
    }
  }

  return [...scopes];
}

/**
 * Units of the actor's own unit and everything below it, inside the actor's
 * institution. The walk follows `parentOfficeId` and stops at a cycle, so a
 * corrupted tree cannot loop.
 */
export function unitAndDescendants(
  units: readonly SskUnitNode[],
  actorUnitId: string
): string[] {
  const root = units.find((unit) => unit.id === actorUnitId);

  if (!root) {
    return [];
  }

  const inInstitution = units.filter(
    (unit) => unit.institutionOfficeId === root.institutionOfficeId
  );
  const byParent = new Map<string, SskUnitNode[]>();

  for (const unit of inInstitution) {
    if (unit.parentOfficeId) {
      const siblings = byParent.get(unit.parentOfficeId) ?? [];
      siblings.push(unit);
      byParent.set(unit.parentOfficeId, siblings);
    }
  }

  const found = new Set<string>([root.id]);
  const seenOffices = new Set<string>([root.officeId]);
  const queue: SskUnitNode[] = [root];

  while (queue.length > 0) {
    const current = queue.shift()!;

    for (const child of byParent.get(current.officeId) ?? []) {
      if (!seenOffices.has(child.officeId)) {
        seenOffices.add(child.officeId);
        found.add(child.id);
        queue.push(child);
      }
    }
  }

  return [...found];
}

/** Every unit of the actor's institution. Empty when the actor's unit is unknown. */
export function institutionUnits(
  units: readonly SskUnitNode[],
  actorUnitId: string
): string[] {
  const root = units.find((unit) => unit.id === actorUnitId);

  if (!root) {
    return [];
  }

  return units
    .filter((unit) => unit.institutionOfficeId === root.institutionOfficeId)
    .map((unit) => unit.id);
}

/**
 * Turns the scopes a permission grants into what the policies need. The union of
 * several scopes is the widest reach of each part: roles add up, they never
 * subtract.
 *
 * `actorUnitId` is the SSK unit of the actor's current employment, or `null` when
 * the actor has none; then only the units they head, `semua`, `milik` and `langkah`
 * still open something.
 */
export function resolveVisibility(input: {
  scopes: readonly SskScopeId[];
  actorUnitId: string | null;
  units: readonly SskUnitNode[];
}): SskVisibility {
  const unitIds = new Set<string>();
  let all = false;
  let own = false;
  let step = false;

  for (const scope of input.scopes) {
    switch (scope) {
      case "semua":
        all = true;
        break;
      case "lembaga":
        if (input.actorUnitId) {
          for (const id of institutionUnits(input.units, input.actorUnitId)) {
            unitIds.add(id);
          }
        }
        break;
      case "unit_and_headed":
        for (const unit of input.units) {
          if (unit.headed) {
            unitIds.add(unit.id);
          }
        }
      // falls through
      case "unit":
        if (input.actorUnitId) {
          for (const id of unitAndDescendants(input.units, input.actorUnitId)) {
            unitIds.add(id);
          }
        }
        break;
      case "milik":
        own = true;
        break;
      case "langkah":
        step = true;
        break;
      default:
        // dituju, titik, wilayah: guest and partner flows, not unit data.
        break;
    }
  }

  return { all, unitIds: [...unitIds], own, step };
}

/**
 * The same decision as the duty order policy, for one row, computed in the API
 * layer. The database repeats it on every read; this copy is the first of the two
 * checks and is also what the list query's SQL mirrors. `memberOrStepIds` are the
 * ids found by the probe read.
 */
export function canReadDutyOrder(
  visibility: SskVisibility,
  actorId: string,
  row: { id: string; unitId: string; createdBy: string },
  memberOrStepIds: ReadonlySet<string>
): boolean {
  if (visibility.all) {
    return true;
  }

  if (visibility.unitIds.includes(row.unitId)) {
    return true;
  }

  if (visibility.own && row.createdBy === actorId) {
    return true;
  }

  return memberOrStepIds.has(row.id);
}
