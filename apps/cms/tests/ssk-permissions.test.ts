/**
 * The three copies of the SSK permission catalog must agree
 * (issue S1/01, docs/ssk/access-control.md):
 *
 *   1. `docs/ssk/spec/access.yaml`          - the single source (Indonesian product text),
 *   2. `sql/9000_awcms_ssk_permissions.sql` - what a database is seeded with,
 *   3. `src/modules/ssk/domain/ssk-permissions.ts` and the module descriptor -
 *      what the code and the platform registry know.
 *
 * Pure: reads files, touches no database.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "bun:test";
import { YAML } from "bun";

import { listModules } from "../src/modules";
import {
  collectMfaRequiredPermissionKeys,
  mfaRequiredPermissionKeys
} from "../src/modules/identity-access/domain/mfa-required-permissions";
import { holdsSecondFactorPermission } from "../src/modules/ssk/application/second-factor-status";
import {
  SSK_ENFORCED_PERMISSION_KEYS,
  SSK_MFA_ENROLMENT_PERMISSION_KEYS,
  SSK_PERMISSIONS,
  SSK_ROLE_IDS
} from "../src/modules/ssk/domain/ssk-permissions";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");
const ACCESS_YAML = path.join(REPO_ROOT, "docs/ssk/spec/access.yaml");
/** Every migration that seeds `ssk` permissions: `9000_...permissions.sql`, `9003_...permissions.sql`, and any later one. */
const SEED_SQL_FILES = readdirSync(path.resolve(import.meta.dir, "..", "sql"))
  .filter((name) => /^90\d\d_awcms_ssk_.*permissions\.sql$/.test(name))
  .sort()
  .map((name) => path.resolve(import.meta.dir, "..", "sql", name));

type YamlPermission = {
  key: string;
  purpose: string;
  grants: Record<string, string>;
  mfa_enrolment?: boolean;
};
type Spec = {
  roles: { id: string }[];
  scopes: { id: string }[];
  permissions: YamlPermission[];
};

const spec = YAML.parse(readFileSync(ACCESS_YAML, "utf8")) as Spec;

/** `('ssk','a','b','description')` rows of the seed; descriptions may hold doubled quotes. */
function seededRows(): { key: string; description: string }[] {
  const sql = SEED_SQL_FILES.map((file) => readFileSync(file, "utf8")).join(
    "\n"
  );
  const rows: { key: string; description: string }[] = [];
  const pattern =
    /\(\s*'ssk'\s*,\s*'([a-z_]+)'\s*,\s*'([a-z_]+)'\s*,\s*'((?:[^']|'')*)'\s*\)/g;

  for (const match of sql.matchAll(pattern)) {
    rows.push({
      key: `ssk.${match[1]}.${match[2]}`,
      description: match[3]!.replaceAll("''", "'")
    });
  }

  return rows;
}

describe("the SSK permission catalog has one source", () => {
  test("access.yaml is read, and not vacuously", () => {
    expect(spec.permissions.length).toBe(64);
    expect(spec.roles.length).toBeGreaterThan(5);
  });

  test("the seed migration holds exactly the enforced keys, each with its purpose text", () => {
    const seeded = seededRows();

    // Only what a guard enforces is seeded (see the header of the migration);
    // each later slice seeds the keys of the operations it builds.
    expect(seeded.map((row) => row.key).sort()).toEqual(
      [...SSK_ENFORCED_PERMISSION_KEYS].sort()
    );
    expect(seeded.length).toBeGreaterThan(0);
    expect(new Set(seeded.map((row) => row.key)).size).toBe(seeded.length);

    for (const row of seeded) {
      const permission = spec.permissions.find(
        (entry) => entry.key === row.key
      );

      expect(permission).toBeDefined();
      expect(row.description).toBe(permission!.purpose);
    }
  });

  test("the code constant equals access.yaml: keys, purposes and role grants", () => {
    expect(SSK_PERMISSIONS.map((permission) => permission.key)).toEqual(
      spec.permissions.map((permission) => permission.key)
    );

    for (const permission of spec.permissions) {
      const copy = SSK_PERMISSIONS.find(
        (entry) => entry.key === permission.key
      )!;

      expect(copy.purpose).toBe(permission.purpose);
      expect(copy.grants).toEqual(permission.grants);
    }

    expect([...SSK_ROLE_IDS] as string[]).toEqual(
      spec.roles.map((role) => role.id)
    );
  });

  test("every grant names a known role and a known scope", () => {
    const roles = new Set(spec.roles.map((role) => role.id));
    const scopes = new Set(spec.scopes.map((scope) => scope.id));

    for (const permission of SSK_PERMISSIONS) {
      for (const [role, scope] of Object.entries(permission.grants)) {
        expect(roles.has(role)).toBe(true);
        expect(scopes.has(scope as string)).toBe(true);
      }
    }
  });

  test("heading a unit opens its agendas to an official, and nothing else to anybody (OD-31)", () => {
    expect(
      SSK_PERMISSIONS.flatMap(({ key, grants }) =>
        Object.entries(grants)
          .filter(([, scope]) => scope === "unit_and_headed")
          .map(([role]) => `${role} ${key}`)
      )
    ).toEqual([
      "pejabat ssk.agendas.read",
      "pejabat ssk.agendas.approve",
      "pejabat ssk.agendas.cancel"
    ]);
  });

  test("a key is ssk.<activity>.<action> and matches its parts", () => {
    for (const permission of SSK_PERMISSIONS) {
      expect(permission.key).toBe(
        `ssk.${permission.activityCode}.${permission.action}`
      );
    }
  });

  test("the module descriptor declares exactly the enforced permissions, all in access.yaml", () => {
    const module = listModules().find((entry) => entry.key === "ssk");

    expect(module).toBeDefined();

    const declared = (module!.permissions ?? [])
      .map(
        (permission) => `ssk.${permission.activityCode}.${permission.action}`
      )
      .sort();

    expect(declared).toEqual([...SSK_ENFORCED_PERMISSION_KEYS].sort());

    for (const permission of module!.permissions ?? []) {
      const key = `ssk.${permission.activityCode}.${permission.action}`;

      const purpose = spec.permissions.find(
        (entry) => entry.key === key
      )?.purpose;

      expect(purpose).toBeDefined();
      expect(permission.description).toBe(purpose as string);
    }
    expect(declared.length).toBeGreaterThan(0);

    const known = new Set(spec.permissions.map((permission) => permission.key));

    for (const key of declared) {
      expect(known.has(key)).toBe(true);
    }
  });

  test("a second factor is needed exactly where access.yaml says so (OD-11, REQ-077)", () => {
    const flagged = spec.permissions
      .filter((permission) => permission.mfa_enrolment === true)
      .map((permission) => permission.key)
      .sort();

    expect(flagged.length).toBeGreaterThan(0);

    // The code copy of the catalog, and the set the screens read.
    expect(
      SSK_PERMISSIONS.filter(
        (permission) => permission.requiresMfaEnrolment === true
      )
        .map((permission) => permission.key)
        .sort()
    ).toEqual(flagged);
    expect([...SSK_MFA_ENROLMENT_PERMISSION_KEYS].sort()).toEqual(flagged);

    // The module descriptor: what the platform chokepoint enforces. Only the
    // permissions a guard uses today are declared, so the flag follows them.
    const enforced = new Set(SSK_ENFORCED_PERMISSION_KEYS);
    const module = listModules().find((entry) => entry.key === "ssk")!;
    const declared = (module.permissions ?? [])
      .filter((permission) => permission.requiresMfaEnrolment === true)
      .map(
        (permission) => `ssk.${permission.activityCode}.${permission.action}`
      )
      .sort();

    expect(declared).toEqual(flagged.filter((key) => enforced.has(key)));
    expect(declared.length).toBeGreaterThan(0);

    // The registry the chokepoint reads holds those keys and no other SSK key.
    for (const registry of [
      collectMfaRequiredPermissionKeys(listModules()),
      mfaRequiredPermissionKeys()
    ]) {
      expect(
        [...registry].filter((key) => key.startsWith("ssk.")).sort()
      ).toEqual(declared);
    }
  });

  test("no key of another role needs a second factor", () => {
    // OD-11 makes the factor mandatory for two roles and, by the owner's choice,
    // not for the operator. A flagged key in any other role's hands would refuse
    // that role, so none of their keys may carry the flag.
    const otherRoles = [
      "pegawai",
      "keuangan",
      "operator_surat",
      "auditor",
      "petugas_tamu",
      "tamu",
      "mitra"
    ];

    for (const permission of SSK_PERMISSIONS) {
      if (permission.requiresMfaEnrolment !== true) continue;

      for (const role of otherRoles) {
        expect(permission.grants).not.toHaveProperty(role);
      }
    }

    const keysOf = (role: string) =>
      new Set(
        SSK_PERMISSIONS.filter((permission) => role in permission.grants).map(
          (permission) => permission.key
        )
      );

    for (const role of otherRoles) {
      expect(holdsSecondFactorPermission(keysOf(role))).toBe(false);
    }
    expect(holdsSecondFactorPermission(keysOf("pejabat"))).toBe(true);
    expect(holdsSecondFactorPermission(keysOf("admin_lembaga"))).toBe(true);
    expect(holdsSecondFactorPermission(new Set())).toBe(false);
  });

  test("a screen asks about its own controls: only a flagged key the roles grant counts", () => {
    const keysOf = (role: string) =>
      new Set(
        SSK_PERMISSIONS.filter((permission) => role in permission.grants).map(
          (permission) => permission.key
        )
      );
    const official = keysOf("pejabat");
    const administrator = keysOf("admin_lembaga");

    // The approval queue is the official's, the unit tree the administrator's.
    expect(
      holdsSecondFactorPermission(official, ["ssk.duty_decisions.approve"])
    ).toBe(true);
    expect(holdsSecondFactorPermission(official, ["ssk.units.manage"])).toBe(
      false
    );
    expect(
      holdsSecondFactorPermission(administrator, ["ssk.units.manage"])
    ).toBe(true);
    expect(
      holdsSecondFactorPermission(administrator, ["ssk.duty_decisions.approve"])
    ).toBe(false);

    // A key without the flag never counts, even when the role holds it.
    expect(official.has("ssk.agendas.cancel")).toBe(true);
    expect(holdsSecondFactorPermission(official, ["ssk.agendas.cancel"])).toBe(
      false
    );
    expect(holdsSecondFactorPermission(official, [])).toBe(false);
  });

  test("the seed creates no role and no assignment", () => {
    const sql = SEED_SQL_FILES.map((file) => readFileSync(file, "utf8"))
      .join("\n")
      .toLowerCase();

    expect(sql).not.toContain("awcms_roles");
    expect(sql).not.toContain("awcms_access_policies");
    expect(sql).not.toContain("awcms_access_assignments");
  });
});
