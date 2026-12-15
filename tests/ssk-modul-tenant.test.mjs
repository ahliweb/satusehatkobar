/**
 * Guards `docs/ssk/modul-tenant.md` against the module registry of `apps/cms`
 * (issue #151). The document is Indonesian; this test only reads its module
 * keys, its classes, and the ordered disable list.
 *
 * Three drifts it catches:
 *   1. a module is added to or removed from the registry and the table is not updated;
 *   2. the disable list names a module that is not classed `nonaktif`, or omits one that is;
 *   3. the disable order is invalid: a module is disabled while another module that
 *      depends on it is still enabled (the platform answers 409 for that), or a module
 *      that stays enabled depends on one that is disabled.
 *
 * It does not start the application and changes nothing under `apps/cms`.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { listModules } from "../apps/cms/src/modules/index";

const DOC = readFileSync(resolve("docs/ssk/modul-tenant.md"), "utf8");
const CLASSES = ["dipakai", "dependensi", "usulan dipertahankan", "nonaktif"];

function readTable() {
  const rows = new Map();
  for (const line of DOC.split("\n")) {
    const m = line.match(/^\| `([a-z_]+)` \| ([a-z ]+) \| /);
    if (m && CLASSES.includes(m[2].trim())) {
      expect(rows.has(m[1])).toBe(false);
      rows.set(m[1], m[2].trim());
    }
  }
  return rows;
}

function readDisableOrder() {
  const m = DOC.match(/^MODUL_NONAKTIF="([^"]+)"$/m);
  expect(m).not.toBeNull();
  return m[1].trim().split(/\s+/);
}

describe("docs/ssk/modul-tenant.md", () => {
  const table = readTable();
  const order = readDisableOrder();
  const modules = listModules();
  const byKey = new Map(modules.map((d) => [d.key, d]));

  test("classifies exactly the registered modules, once each", () => {
    expect([...table.keys()].sort()).toEqual(modules.map((d) => d.key).sort());
  });

  test("the disable list is exactly the modules classed nonaktif, without duplicates", () => {
    const expected = [...table].filter(([, c]) => c === "nonaktif").map(([k]) => k);
    expect(new Set(order).size).toBe(order.length);
    expect([...order].sort()).toEqual(expected.sort());
  });

  test("never disables a core module", () => {
    for (const key of order) expect(byKey.get(key)?.isCore ?? false).toBe(false);
  });

  test("no module that stays enabled depends on a disabled one", () => {
    const disabled = new Set(order);
    for (const d of modules) {
      if (disabled.has(d.key)) continue;
      for (const dep of d.dependencies) expect(disabled.has(dep)).toBe(false);
    }
  });

  test("every dependent is disabled before the module it depends on", () => {
    const position = new Map(order.map((k, i) => [k, i]));
    for (const key of order) {
      for (const dep of byKey.get(key).dependencies) {
        if (position.has(dep)) expect(position.get(key)).toBeLessThan(position.get(dep));
      }
    }
  });

  test("the usage classes keep the modules SSK needs enabled", () => {
    for (const key of ["identity_access", "tenant_admin", "hr_workforce", "domain_event_runtime", "logging", "module_management", "profile_identity"]) {
      expect(table.get(key)).not.toBe("nonaktif");
    }
  });

  test("the proposed public-site order is also valid against the dependencies", () => {
    const m = DOC.match(/untuk `(visitor_analytics[^`]+)` dalam urutan itu/);
    expect(m).not.toBeNull();
    const list = m[1].split(/\s+/);
    const position = new Map(list.map((k, i) => [k, i]));
    const disabled = new Set([...order, ...list]);
    for (const k of list) expect(table.get(k)).toBe("usulan dipertahankan");
    for (const d of modules) {
      if (disabled.has(d.key)) {
        for (const dep of d.dependencies) {
          if (position.has(dep) && position.has(d.key)) expect(position.get(d.key)).toBeLessThan(position.get(dep));
        }
      } else {
        for (const dep of d.dependencies) expect(disabled.has(dep)).toBe(false);
      }
    }
  });
});
