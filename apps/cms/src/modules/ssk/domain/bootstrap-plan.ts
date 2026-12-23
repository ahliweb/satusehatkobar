/**
 * The bootstrap plan of Satu Sehat Kobar (issue S1/26): the first units of a tenant
 * and, optionally, the first institution administrator.
 *
 * No role holds the `semua` scope of `ssk.units.manage` (`docs/ssk/spec/access.yaml`),
 * so the first dinas, UPTD and puskesmas units cannot be created through the API: an
 * operator creates them once with `bun run ssk:bootstrap`, from a plan the operator
 * supplies. This file is the pure half: it parses and checks the plan, orders the units
 * parents first and names the permissions the first administrator role needs. It reads
 * no database and holds no real name; the plan file is the operator's own input and
 * never lives in the repository.
 */
import { checkParentKind } from "./unit-hierarchy";
import {
  SSK_ENFORCED_PERMISSION_KEYS,
  SSK_PERMISSIONS
} from "./ssk-permissions";
import { checkText } from "./text-input";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same pattern the units API applies to `letterCode`. */
const LETTER_CODE_PATTERN = /^[A-Z0-9-]{2,20}$/;
const OFFICE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
const TENANT_CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{1,62}$/;

export const BOOTSTRAP_NAME_MIN_LENGTH = 3;
export const BOOTSTRAP_NAME_MAX_LENGTH = 120;
/** A plan larger than this is a mistake, not a district. */
export const BOOTSTRAP_MAX_UNITS = 200;

/** The tenant role code of the institution administrator (`SSK_ROLE_CODE_PREFIX` + role id). */
export const INSTITUTION_ADMIN_ROLE_CODE = "ssk_admin_lembaga";
export const INSTITUTION_ADMIN_ROLE_NAME = "Admin Lembaga SSK";

export type BootstrapUnit = {
  key: string;
  kind: string;
  officeCode: string;
  name: string;
  letterCode: string;
  /** The `key` of the parent unit; `null` for a top unit (the dinas). */
  parent: string | null;
};

export type BootstrapPlan = {
  tenantCode: string;
  /** The tenant user the new units are recorded against (`created_by`); never a person's name. */
  recordedBy: string;
  /** Parents first. */
  units: readonly BootstrapUnit[];
  institutionAdmin: { tenantUserId: string } | null;
};

export type BootstrapPlanResult =
  { ok: true; plan: BootstrapPlan } | { ok: false; errors: readonly string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  where: string,
  errors: string[]
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      errors.push(`${where}: unknown field "${key}"`);
    }
  }
}

function text(
  record: Record<string, unknown>,
  field: string,
  where: string,
  pattern: RegExp | null,
  errors: string[]
): string {
  const value = record[field];

  if (typeof value !== "string" || value.length === 0) {
    errors.push(`${where}: "${field}" is required`);

    return "";
  }

  const { text: stored, errors: hidden } = checkText(field, value);

  if (hidden.length > 0) {
    errors.push(
      `${where}: "${field}" holds a character nobody can see at position ${hidden[0]!.position! + 1}`
    );
  } else if (pattern && !pattern.test(stored)) {
    errors.push(`${where}: "${field}" has the wrong shape`);
  }

  return stored;
}

/**
 * Parses and checks a plan. Every problem is listed (never the value that failed, only
 * where it is), so an operator fixes the file once. Nothing is written by a plan that
 * does not pass.
 */
export function parseBootstrapPlan(raw: unknown): BootstrapPlanResult {
  const errors: string[] = [];

  if (!isRecord(raw)) {
    return { ok: false, errors: ["the plan must be a JSON object"] };
  }

  unknownKeys(
    raw,
    ["tenantCode", "recordedBy", "units", "institutionAdmin"],
    "plan",
    errors
  );

  const tenantCode = text(
    raw,
    "tenantCode",
    "plan",
    TENANT_CODE_PATTERN,
    errors
  );
  const recordedBy = text(raw, "recordedBy", "plan", UUID_PATTERN, errors);

  const parsedUnits: BootstrapUnit[] = [];

  if (!Array.isArray(raw.units) || raw.units.length === 0) {
    errors.push('plan: "units" must be a non-empty list');
  } else if (raw.units.length > BOOTSTRAP_MAX_UNITS) {
    errors.push(`plan: "units" holds more than ${BOOTSTRAP_MAX_UNITS} entries`);
  } else {
    raw.units.forEach((entry: unknown, index: number) => {
      const where = `units[${index}]`;

      if (!isRecord(entry)) {
        errors.push(`${where}: must be an object`);

        return;
      }

      unknownKeys(
        entry,
        ["key", "kind", "officeCode", "name", "letterCode", "parent"],
        where,
        errors
      );

      const name = text(entry, "name", where, null, errors);

      if (
        name.length > 0 &&
        (name.trim().length < BOOTSTRAP_NAME_MIN_LENGTH ||
          name.length > BOOTSTRAP_NAME_MAX_LENGTH)
      ) {
        errors.push(`${where}: "name" has the wrong length`);
      }

      const parent = entry.parent;

      if (parent !== null && typeof parent !== "string") {
        errors.push(`${where}: "parent" must be a unit key or null`);
      }

      parsedUnits.push({
        key: text(entry, "key", where, KEY_PATTERN, errors),
        kind: text(entry, "kind", where, null, errors),
        officeCode: text(
          entry,
          "officeCode",
          where,
          OFFICE_CODE_PATTERN,
          errors
        ),
        name: name.trim(),
        letterCode: text(
          entry,
          "letterCode",
          where,
          LETTER_CODE_PATTERN,
          errors
        ),
        parent: typeof parent === "string" ? parent : null
      });
    });
  }

  const adminRaw = raw.institutionAdmin;
  let institutionAdmin: BootstrapPlan["institutionAdmin"] = null;

  if (adminRaw !== undefined && adminRaw !== null) {
    if (!isRecord(adminRaw)) {
      errors.push('plan: "institutionAdmin" must be an object');
    } else {
      unknownKeys(adminRaw, ["tenantUserId"], "institutionAdmin", errors);
      institutionAdmin = {
        tenantUserId: text(
          adminRaw,
          "tenantUserId",
          "institutionAdmin",
          UUID_PATTERN,
          errors
        )
      };
    }
  }

  // Cross-checks run only when the shape is sound, so one typo is not reported twice.
  if (errors.length === 0) {
    const byKey = new Map<string, BootstrapUnit>();

    for (const unit of parsedUnits) {
      if (byKey.has(unit.key)) {
        errors.push(`units: the key "${unit.key}" is used twice`);
      }

      byKey.set(unit.key, unit);
    }

    for (const [label, pick] of [
      ["officeCode", (u: BootstrapUnit) => u.officeCode],
      ["letterCode", (u: BootstrapUnit) => u.letterCode]
    ] as const) {
      const seen = new Set<string>();

      for (const unit of parsedUnits) {
        const value = pick(unit);

        if (seen.has(value)) {
          errors.push(`units: the ${label} "${value}" is used twice`);
        }

        seen.add(value);
      }
    }

    for (const unit of parsedUnits) {
      if (unit.parent !== null && !byKey.has(unit.parent)) {
        errors.push(
          `units: "${unit.key}" names a parent that is not in the plan`
        );
      }
    }

    if (errors.length === 0) {
      for (const unit of parsedUnits) {
        const check = checkParentKind(
          unit.kind,
          unit.parent === null ? null : (byKey.get(unit.parent)?.kind ?? null)
        );

        if (!check.ok) {
          errors.push(
            check.code === "UNKNOWN_KIND"
              ? `units: "${unit.key}" has an unknown kind`
              : `units: "${unit.key}" is not allowed under that parent (ALG-007)`
          );
        }
      }
    }

    if (errors.length === 0) {
      const ordered = orderParentsFirst(parsedUnits);

      if (!ordered) {
        errors.push("units: the parents form a cycle");
      } else {
        return {
          ok: true,
          plan: { tenantCode, recordedBy, units: ordered, institutionAdmin }
        };
      }
    }
  }

  return { ok: false, errors };
}

/** Parents before children, stable for units at one depth; `null` when the parents loop. */
export function orderParentsFirst(
  units: readonly BootstrapUnit[]
): BootstrapUnit[] | null {
  const placed = new Set<string>();
  const ordered: BootstrapUnit[] = [];
  let remaining = [...units];

  while (remaining.length > 0) {
    const next = remaining.filter(
      (unit) => unit.parent === null || placed.has(unit.parent)
    );

    if (next.length === 0) {
      return null;
    }

    for (const unit of next) {
      placed.add(unit.key);
      ordered.push(unit);
    }

    remaining = remaining.filter((unit) => !placed.has(unit.key));
  }

  return ordered;
}

/** The office type of the office a unit sits on: the top unit is the head office. */
export function officeTypeFor(unit: BootstrapUnit): "head_office" | "branch" {
  return unit.parent === null ? "head_office" : "branch";
}

/**
 * The permission keys the first institution administrator role holds: the ones the spec
 * grants to `admin_lembaga` (`docs/ssk/spec/access.yaml`) AND that the module enforces
 * today, which are the ones the database catalogue holds (`SSK_ENFORCED_PERMISSION_KEYS`;
 * a later slice adds its keys there and in its seed migration). Never more than the spec
 * grants. A release that adds a key is followed by a re-run of the same plan, which
 * grants the new key and changes nothing else.
 */
export function institutionAdminPermissionKeys(): string[] {
  return SSK_PERMISSIONS.filter(
    (permission) =>
      permission.grants.admin_lembaga !== undefined &&
      SSK_ENFORCED_PERMISSION_KEYS.includes(permission.key)
  ).map((permission) => permission.key);
}
