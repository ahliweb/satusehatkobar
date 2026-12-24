/**
 * lib.ts — pure logic for the Satu Sehat Kobar specification.
 *
 * Loads the four specification files and the two contracts, checks that they
 * agree with each other, and renders the generated catalog. Nothing here
 * reads `process.argv`, writes a file, or exits: `spec.ts` is the CLI.
 *
 * Gate 9 (Cross-Spec Review) asks whether the specifications are consistent
 * with one another. `checkSpec` answers that as a query over the files, so
 * the answer does not depend on someone reading eight documents.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Requirement = {
  id: string; cap: string; title: string; persona: string; moscow: string;
  statement: string; measure: string; scenarios: string[];
  ui: string[]; tbl: string[]; perm: string[]; api: string[]; thr: string[]; alg: string[];
};
type Named = { id: string; name: string };
export type Permission = { key: string; purpose: string; grants: Record<string, string>; step_up?: boolean; mfa_enrolment?: boolean };

/** OD-11: an account in one of these roles must hold an enrolled second factor. */
const SECOND_FACTOR_ROLES = new Set(["pejabat", "admin_lembaga"]);

/** True for a permission that no other role holds: only such a permission can demand the factor without refusing a role OD-11 does not cover. */
export const heldOnlyBySecondFactorRoles = (p: Permission): boolean => {
  const holders = Object.keys(p.grants);
  return holders.length > 0 && holders.every((role) => SECOND_FACTOR_ROLES.has(role));
};
export type Table = { name: string; purpose: string; class: string; retention: string; rules: string; columns: string[] };
export type Screen = Named & { template: string; menu: string; proto: string };
type Json = Record<string, any>;
export type Operation = { method: string; path: string; id: string; op: Json };

export type UnitKind = Named & { org_level: string; parents: string[]; is_institution: boolean; service_area: string; head: string; status: string; basis: string };
export type Organization = {
  org_levels: Named[];
  unit_kinds: UnitKind[];
  offices: { org_level: string; role_key: string; name: string }[];
  default_policies: { org_level: string; status: string; steps: { role_key: string; unit_source: string; condition: string }[] }[];
  signatories: { document: string; signer: string; role_key: string; applies: string; status: string; basis: string }[];
  stakeholder_levels: (Named & { depth: number; example: string; sees: string[]; acknowledge: boolean })[];
};

export type Spec = {
  organization: Organization;
  capabilities: (Named & { slice: string })[];
  requirements: Requirement[];
  personas: (Named & { goal: string })[];
  scopes: (Named & { rule: string })[];
  roles: (Named & { note: string })[];
  permissions: Permission[];
  separation: { id: string; a: string; b: string; rule: string }[];
  commonColumns: string[];
  retention: { id: string; text: string }[];
  tables: Table[];
  screens: Screen[];
  openapi: Json;
  asyncapi: Json;
  /** The part of BSrE's Esign Client Service that SSK calls. Another party owns it; ours is a copy to test against. */
  esign: Json;
  threatIds: string[];
  algorithmIds: string[];
};

export const DOCS = "docs/ssk";
export const CATALOG = `${DOCS}/katalog`;
const COLUMN_CLASSES = new Set(["S0", "S1", "S2", "S3"]);

const readYaml = (root: string, path: string): Json =>
  Bun.YAML.parse(readFileSync(join(root, path), "utf8")) as Json;

const headingIds = (root: string, path: string, prefix: string): string[] =>
  [...readFileSync(join(root, path), "utf8").matchAll(new RegExp(`^#{2,4} (${prefix}-\\d{3})\\b`, "gm"))].map((m) => m[1]!);

export function loadSpec(root: string): Spec {
  const req = readYaml(root, `${DOCS}/spec/requirements.yaml`);
  const access = readYaml(root, `${DOCS}/spec/access.yaml`);
  const data = readYaml(root, `${DOCS}/spec/data-model.yaml`);
  return {
    organization: readYaml(root, `${DOCS}/spec/organization.yaml`) as Organization,
    capabilities: req.capabilities, requirements: req.requirements, personas: req.personas,
    scopes: access.scopes, roles: access.roles, permissions: access.permissions, separation: access.separation,
    commonColumns: data.common_columns, retention: data.retention_rules, tables: data.tables, screens: data.screens,
    openapi: readYaml(root, `${DOCS}/kontrak/openapi.yaml`),
    asyncapi: readYaml(root, `${DOCS}/kontrak/asyncapi.yaml`),
    esign: readYaml(root, `${DOCS}/kontrak/bsre-esign.yaml`),
    threatIds: headingIds(root, `${DOCS}/threat-model.md`, "THR"),
    algorithmIds: headingIds(root, `${DOCS}/algoritma.md`, "ALG")
  };
}

export function operations(openapi: Json): Operation[] {
  return Object.entries(openapi.paths as Json).flatMap(([path, item]) =>
    Object.entries(item as Json).map(([method, op]) => ({ method, path, id: (op as Json).operationId, op: op as Json }))
  );
}

export function parseColumn(row: string) {
  const [name, type, required, dataClass, ...note] = row.split("|").map((cell) => cell.trim());
  return { name: name!, type: type!, required: required!, dataClass: dataClass!, note: note.join(" | ") };
}

const resolveRef = (doc: Json, ref: string): Json =>
  ref.replace("#/", "").split("/").reduce((node, key) => node?.[key], doc) as Json;

/** The JSON Schema subset this contract uses. An unknown keyword is reported, never ignored. */
const KNOWN_KEYWORDS = new Set(["$ref", "type", "enum", "const", "oneOf", "properties", "required", "additionalProperties", "items", "minItems", "maxItems", "minLength", "maxLength", "minimum", "pattern", "format", "description", "default", "if", "then", "contentMediaType", "x-multiline"]);
const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  "date-time": /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
};
const typeOf = (value: unknown) =>
  value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;

export function validate(doc: Json, schema: Json, value: any, at = "$"): string[] {
  if (schema.$ref) {
    const target = resolveRef(doc, schema.$ref);
    return target ? validate(doc, target, value, at) : [`${at}: unresolved ${schema.$ref}`];
  }
  const out: string[] = Object.keys(schema).filter((k) => !KNOWN_KEYWORDS.has(k)).map((k) => `${at}: unsupported keyword ${k}`);
  // The mark of ALG-013: this text may hold line breaks and tabs.
  if ("x-multiline" in schema && (schema["x-multiline"] !== true || ![schema.type].flat().includes("string"))) out.push(`${at}: x-multiline is true, and only on a text`);
  if (schema.oneOf) {
    const passing = (schema.oneOf as Json[]).filter((s) => validate(doc, s, value, at).length === 0).length;
    if (passing !== 1) out.push(`${at}: matches ${passing} of oneOf`);
  }
  if ("const" in schema && value !== schema.const) out.push(`${at}: expected ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: ${value} not in enum`);
  if (schema.type) {
    const types = [schema.type].flat() as string[];
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === "integer" && types.includes("number"))) return [...out, `${at}: ${actual} is not ${types.join("|")}`];
  }
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) out.push(`${at}: too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) out.push(`${at}: too long`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) out.push(`${at}: pattern mismatch`);
    if (schema.format && !FORMATS[schema.format]?.test(value)) out.push(`${at}: not a ${schema.format}`);
  }
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) out.push(`${at}: below minimum`);
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push(`${at}: too few items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) out.push(`${at}: too many items`);
    if (schema.items) value.forEach((item, i) => out.push(...validate(doc, schema.items, item, `${at}[${i}]`)));
  } else if (value && typeof value === "object") {
    for (const key of schema.required ?? []) if (!(key in value)) out.push(`${at}.${key}: missing`);
    for (const [key, item] of Object.entries(value)) {
      if (schema.properties?.[key]) out.push(...validate(doc, schema.properties[key], item, `${at}.${key}`));
      else if (schema.additionalProperties === false) out.push(`${at}.${key}: unexpected`);
    }
    if (schema.if && validate(doc, schema.if, value, at).length === 0) out.push(...validate(doc, schema.then, value, at));
  }
  return out;
}

/** Every request and response example matches its schema. */
function checkExamples(doc: Json, id: string, op: Json): string[] {
  const out: string[] = [];
  const body = op.requestBody?.content?.["application/json"];
  if (body) out.push(...validate(doc, body.schema, body.example).map((e) => `operation ${id} request ${e}`));
  for (const [status, response] of Object.entries(op.responses as Json)) {
    const media = (response as Json).content?.["application/json"];
    if (!media) continue;
    const examples = media.examples ? Object.values(media.examples as Json).map((e) => (e as Json).value) : [media.example];
    for (const example of examples) out.push(...validate(doc, media.schema, example).map((e) => `operation ${id} ${status} ${e}`));
  }
  return out;
}

/** The copy of BSrE's contract holds no national identity number and no secret that looks real. */
function checkEsign(esign: Json): string[] {
  const out = operations(esign).flatMap(({ id, op }) => checkExamples(esign, id, op));
  const text = JSON.stringify(esign);
  if (/\b\d{16}\b/.test(text) || /"nik"/.test(text)) out.push("esign contract: the signer is named by e-mail; no NIK may appear");
  return out;
}

/** terverifikasi: rule text read; diputuskan: owner decision recorded in keputusan-terbuka.md; usulan: awaiting a decision. */
const STATUSES = ["terverifikasi", "diputuskan", "usulan"];

/** The organisation and the levels of outside access, checked as one structure. */
function checkOrganization({ organization: org, permissions, openapi }: Spec): string[] {
  const out: string[] = [];
  const levels = new Set(org.org_levels.map((l) => l.id));
  const kinds = new Map(org.unit_kinds.map((k) => [k.id, k]));
  for (const k of org.unit_kinds) {
    if (!levels.has(k.org_level)) out.push(`unit kind ${k.id}: unknown level ${k.org_level}`);
    if (!STATUSES.includes(k.status) || !k.basis) out.push(`unit kind ${k.id}: names no basis or status`);
    for (const parent of k.parents) {
      const p = kinds.get(parent);
      if (!p) out.push(`unit kind ${k.id}: unknown parent ${parent}`);
      else if (!k.is_institution && p.org_level !== k.org_level) out.push(`unit kind ${k.id}: parent ${parent} is on another level`);
    }
    // Walk up: every kind must reach the one root without a cycle.
    for (let at: UnitKind | undefined = k, hops = 0; at; at = at.parents[0] ? kinds.get(at.parents[0]) : undefined)
      if (++hops > kinds.size) { out.push(`unit kind ${k.id}: parent cycle`); break; }
  }
  if (org.unit_kinds.filter((k) => k.parents.length === 0).length !== 1) out.push("organisation: needs exactly one root unit kind");
  for (const level of levels) {
    if (!org.unit_kinds.some((k) => k.org_level === level && k.is_institution)) out.push(`level ${level}: has no institution`);
    const policy = org.default_policies.filter((p) => p.org_level === level);
    if (policy.length !== 1) out.push(`level ${level}: needs exactly one default policy`);
    if (policy[0] && !STATUSES.includes(policy[0].status)) out.push(`level ${level}: default policy has no valid status`);
    const steps = policy[0]?.steps ?? [];
    const last = steps.at(-1);
    if (last?.role_key !== "final_approver" || last.condition !== "always") out.push(`level ${level}: the last step must be the unconditional final approver`);
    for (const step of steps)
      if (!org.offices.some((o) => o.org_level === level && o.role_key === step.role_key)) out.push(`level ${level}: office ${step.role_key} has no title`);
    const offices = steps.map((s) => s.role_key);
    if (new Set(offices).size !== offices.length) out.push(`level ${level}: one office decides twice`);
  }
  const contractKinds = JSON.stringify(openapi.components.schemas.UnitKind.enum);
  if (contractKinds !== JSON.stringify([...kinds.keys()])) out.push("contract: UnitKind differs from organization.yaml");
  const roles = new Set(openapi.components.schemas.RoleKey.enum);
  for (const row of org.signatories) if (!STATUSES.includes(row.status) || !row.basis) out.push(`signatory ${row.signer}: names no basis or status`);
  for (const row of org.signatories) if (row.role_key !== "-" && !roles.has(row.role_key)) out.push(`signatory ${row.signer}: unknown role ${row.role_key}`);
  for (const document of ["st", "spd"]) if (!org.signatories.some((row) => row.document === document && row.role_key !== "-")) out.push(`document ${document}: has no signatory`);
  if (JSON.stringify(openapi.components.schemas.StakeholderLevel.enum) !== JSON.stringify(org.stakeholder_levels.map((l) => l.id))) out.push("contract: StakeholderLevel differs from organization.yaml");
  org.stakeholder_levels.forEach((l, i) => { if (l.depth !== i) out.push(`stakeholder level ${l.id}: depth must be ${i}`); });

  // The outside role lives alone: no internal permission, and only /external routes.
  for (const p of permissions) if (p.grants.mitra && Object.keys(p.grants).length > 1) out.push(`permission ${p.key}: the mitra role shares it with an internal role`);
  const outside = new Set(permissions.filter((p) => p.grants.mitra).map((p) => p.key));
  for (const { id, path, op } of operations(openapi))
    if (path.startsWith("/api/v1/ssk/external/") !== outside.has(op["x-permission"])) out.push(`operation ${id}: outside permissions belong to /external routes and only there`);

  // The QR guest is not an account either: its permissions belong to that role alone, and only on /guest/ routes.
  for (const p of permissions) if (p.grants.tamu && Object.keys(p.grants).length > 1) out.push(`permission ${p.key}: the tamu role shares it with another role`);
  const guest = new Set(permissions.filter((p) => p.grants.tamu).map((p) => p.key));
  for (const { id, path, op } of operations(openapi))
    if (path.startsWith("/api/v1/ssk/guest/") !== guest.has(op["x-permission"])) out.push(`operation ${id}: guest permissions belong to /guest/ routes and only there`);
  return out;
}

const duplicates = (values: string[]) => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];

export function checkSpec(spec: Spec): string[] {
  const out: string[] = [];
  const ops = operations(spec.openapi);
  const opById = new Map(ops.map((o) => [o.id, o]));
  const known = {
    ui: new Set(spec.screens.map((s) => s.id)),
    tbl: new Set(spec.tables.map((t) => t.name)),
    perm: new Set(spec.permissions.map((p) => p.key)),
    api: new Set(opById.keys()),
    thr: new Set(spec.threatIds),
    alg: new Set(spec.algorithmIds)
  };
  const caps = new Set(spec.capabilities.map((c) => c.id));
  const personas = new Set(spec.personas.map((p) => p.id));
  const roles = new Set(spec.roles.map((r) => r.id));
  const scopes = new Set(spec.scopes.map((s) => s.id));
  const retention = new Set(spec.retention.map((r) => r.id));
  const reqIds = new Set(spec.requirements.map((r) => r.id));

  for (const [label, ids] of Object.entries({
    requirement: spec.requirements.map((r) => r.id), permission: spec.permissions.map((p) => p.key),
    table: spec.tables.map((t) => t.name), screen: spec.screens.map((s) => s.id), operation: ops.map((o) => o.id),
    threat: spec.threatIds, algorithm: spec.algorithmIds
  })) for (const id of duplicates(ids)) out.push(`${label} ${id} is declared twice`);

  const used = { ui: new Set<string>(), tbl: new Set<string>(), perm: new Set<string>(), api: new Set<string>(), thr: new Set<string>(), alg: new Set<string>() };
  for (const r of spec.requirements) {
    if (!caps.has(r.cap)) out.push(`${r.id}: unknown capability ${r.cap}`);
    if (!personas.has(r.persona)) out.push(`${r.id}: unknown persona ${r.persona}`);
    if (!/istem HARUS /.test(r.statement) || (r.statement.match(/HARUS/g) ?? []).length !== 1) out.push(`${r.id}: statement must hold exactly one "sistem HARUS"`);
    if (r.scenarios.length < 2) out.push(`${r.id}: needs a positive and a negative scenario`);
    for (const s of r.scenarios) if (!/^Given .+, When .+, Then .+\.$/.test(s)) out.push(`${r.id}: scenario is not Given/When/Then: ${s}`);
    for (const kind of ["ui", "tbl", "perm", "api"] as const) if (r[kind].length === 0) out.push(`${r.id}: has no ${kind}`);
    for (const kind of ["ui", "tbl", "perm", "api", "thr", "alg"] as const) for (const id of r[kind]) {
      used[kind].add(id);
      if (!known[kind].has(id)) out.push(`${r.id}: unknown ${kind} ${id}`);
    }
    for (const id of r.api) {
      const op = opById.get(id);
      if (op && !op.op["x-requirements"].includes(r.id)) out.push(`${r.id}: operation ${id} does not name it back`);
      if (op && !r.perm.includes(op.op["x-permission"])) out.push(`${r.id}: permission ${op.op["x-permission"]} of ${id} is missing from perm`);
    }
  }
  for (const kind of ["ui", "tbl", "perm", "api", "thr", "alg"] as const)
    for (const id of known[kind]) if (!used[kind].has(id)) out.push(`${kind} ${id} serves no requirement`);

  for (const p of spec.permissions) {
    if (!ops.some((o) => o.op["x-permission"] === p.key) && p.key !== "ssk.duty_decisions.reject") out.push(`permission ${p.key} guards no operation`);
    if (Object.keys(p.grants).length === 0) out.push(`permission ${p.key} is granted to no role`);
    if (Boolean(p.mfa_enrolment) !== heldOnlyBySecondFactorRoles(p)) out.push(`permission ${p.key}: mfa_enrolment belongs to the permissions that only pejabat or admin_lembaga hold, and to all of them (OD-11)`);
    for (const [role, scope] of Object.entries(p.grants)) {
      if (!roles.has(role)) out.push(`permission ${p.key}: unknown role ${role}`);
      if (!scopes.has(scope)) out.push(`permission ${p.key}: unknown scope ${scope}`);
      if (role === "auditor" && !p.key.endsWith(".read")) out.push(`permission ${p.key}: the auditor role must stay read-only`);
    }
  }
  for (const s of spec.separation) for (const key of [s.a, s.b]) if (!known.perm.has(key)) out.push(`${s.id}: unknown permission ${key}`);

  for (const t of spec.tables) {
    if (!/^awcms_ssk_[a-z_]+$/.test(t.name)) out.push(`table ${t.name}: wrong prefix`);
    if (!COLUMN_CLASSES.has(t.class)) out.push(`table ${t.name}: no data class`);
    if (!retention.has(t.retention)) out.push(`table ${t.name}: no retention rule`);
    const columns = t.columns.map(parseColumn);
    for (const c of columns) {
      if (!COLUMN_CLASSES.has(c.dataClass)) out.push(`${t.name}.${c.name}: no data class`);
      if (!["wajib", "opsional"].includes(c.required)) out.push(`${t.name}.${c.name}: required must be wajib or opsional`);
      if (c.dataClass > t.class) out.push(`${t.name}.${c.name}: class ${c.dataClass} exceeds the table class ${t.class}`);
    }
    if (t.class > "S1" && !columns.some((c) => c.dataClass === t.class)) out.push(`table ${t.name}: class ${t.class} has no column of that class`);
  }

  out.push(...checkOrganization(spec));

  for (const { id, method, path, op } of ops) {
    // The one public door: read-only, under /public/, and it names the permission that guards the same data inside.
    const isPublic = op["x-public"] === true;
    if (isPublic !== path.startsWith("/api/v1/ssk/public/") || (isPublic && method !== "get")) out.push(`operation ${id}: public operations are GET under /public/ and only there`);
    const perm = spec.permissions.find((p) => p.key === op["x-permission"]);
    if (!perm) out.push(`operation ${id}: unknown permission ${op["x-permission"]}`);
    else if (Boolean(perm.step_up) !== Boolean(op["x-step-up"])) out.push(`operation ${id}: step-up differs from permission ${perm.key}`);
    // The refusal of an account without a second factor is part of the contract: a screen is built against it.
    const declaresEnrolment = Boolean(op.responses?.["403"]?.content?.["application/json"]?.examples?.MFA_ENROLMENT_REQUIRED);
    if (perm && Boolean(perm.mfa_enrolment) !== declaresEnrolment) out.push(`operation ${id}: 403 MFA_ENROLMENT_REQUIRED is declared exactly when permission ${perm.key} needs an enrolled second factor`);
    for (const r of op["x-requirements"] ?? []) if (!reqIds.has(r)) out.push(`operation ${id}: unknown requirement ${r}`);
    const refs = (op.parameters as Json[]).map((p) => p.$ref ?? "");
    if ((method !== "get") !== refs.includes("#/components/parameters/IdempotencyKey")) out.push(`operation ${id}: Idempotency-Key must be on every write and only there`);
    out.push(...checkExamples(spec.openapi, id, op));
  }
  out.push(...checkEsign(spec.esign));

  for (const [name, channel] of Object.entries(spec.asyncapi.channels as Json)) {
    const c = channel as Json;
    if (!c["x-producer"]?.length) out.push(`event ${name}: names no producer`);
    for (const producer of c["x-producer"] ?? []) if (!known.api.has(producer)) out.push(`event ${name}: unknown producer ${producer}`);
    if (!c["x-consumer"]) out.push(`event ${name}: names no consumer`);
    for (const ref of Object.values(c.messages as Json)) {
      const message = resolveRef(spec.asyncapi, (ref as Json).$ref);
      if (!message || !resolveRef(spec.asyncapi, message.payload.$ref)) out.push(`event ${name}: payload does not resolve`);
      if (!message?.["x-schema-version"]) out.push(`event ${name}: has no schema version`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ catalog

const code = (value: string) => `\`${value}\``;
const list = (values: string[]) => (values.length ? values.join(", ") : "tidak ada");
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map((c) => c.replaceAll("|", "\\|")).join(" | ")} |`)].join("\n");
const page = (title: string, source: string, body: string[]) =>
  [`# ${title}`, `> Dihasilkan dari ${source} oleh \`bun run ssk:spec\`. Jangan disunting tangan.`, ...body].join("\n\n") + "\n";
const testId = (req: string, index: number) => `TST-${req.slice(4)}-${index + 1}`;

export function renderCatalog(spec: Spec): Record<string, string> {
  const ops = operations(spec.openapi);
  const pick = (key: keyof Requirement, id: string) => spec.requirements.filter((r) => (r[key] as string[]).includes(id)).map((r) => r.id);
  const requirements = page("Katalog kebutuhan", "`docs/ssk/spec/requirements.yaml`", [
    "## Persona",
    table(["ID", "Persona", "Tujuan"], spec.personas.map((p) => [p.id, p.name, p.goal])),
    ...spec.capabilities.filter((c) => spec.requirements.some((r) => r.cap === c.id)).flatMap((cap) => [
      `## ${cap.id} ${cap.name}`,
      `Slice ${cap.slice}.`,
      ...spec.requirements.filter((r) => r.cap === cap.id).flatMap((r) => [
        `### ${r.id} ${r.title}`,
        r.statement,
        `- **Persona:** ${r.persona}\n- **Prioritas:** ${r.moscow}\n- **Ukuran keberhasilan:** ${r.measure}`,
        r.scenarios.map((s, i) => `- **${testId(r.id, i)}:** ${s}`).join("\n")
      ])
    ])
  ]);
  const trace = page("Telusur kebutuhan", "seluruh `docs/ssk/spec/` dan `docs/ssk/kontrak/`", [
    "Satu baris per kebutuhan. Izin per operasi ada di [api.md](api.md).",
    table(["REQ", "Layar", "Ancaman", "Aturan", "Tes", "Operasi"], spec.requirements.map((r) => [r.id, list(r.ui), list(r.thr), list(r.alg), r.scenarios.map((_, i) => testId(r.id, i)).join(", "), r.api.map(code).join(", ")])),
    "## Layar ke kebutuhan",
    table(["Layar", "Nama", "Templat", "Menu", "Kebutuhan"], spec.screens.map((s) => [s.id, s.name, s.template, s.menu, list(pick("ui", s.id))]))
  ]);
  const data = page("Katalog model data", "`docs/ssk/spec/data-model.yaml`", [
    "Kelas: S0 publik, S1 internal, S2 pribadi, S3 pribadi spesifik. Tabel ini belum ada di database.",
    "## Kolom bersama setiap tabel",
    table(["Kolom", "Tipe", "Wajib", "Kelas", "Catatan"], spec.commonColumns.map(parseColumn).map((c) => [code(c.name), c.type, c.required, c.dataClass, c.note])),
    "## Aturan retensi",
    table(["ID", "Aturan"], spec.retention.map((r) => [r.id, r.text])),
    ...spec.tables.flatMap((t) => [
      `## ${t.name}`,
      t.purpose,
      `- **Kelas:** ${t.class}\n- **Retensi:** ${t.retention}\n- **Aturan:** ${t.rules}\n- **Kebutuhan:** ${list(pick("tbl", t.name))}`,
      table(["Kolom", "Tipe", "Wajib", "Kelas", "Catatan"], t.columns.map(parseColumn).map((c) => [code(c.name), c.type, c.required, c.dataClass, c.note]))
    ])
  ]);
  const access = page("Matriks akses", "`docs/ssk/spec/access.yaml`", [
    "## Cakupan",
    table(["Cakupan", "Di matriks", "Arti"], spec.scopes.map((s) => [s.name, code(s.id), s.rule])),
    "## Peran",
    table(["Peran", "Catatan"], spec.roles.map((r) => [r.name, r.note])),
    "## Izin per peran",
    "Sel berisi cakupan terluas. Tanda - berarti ditolak. Bintang berarti perlu verifikasi ulang (step-up). Tanda † berarti hanya dapat dipakai akun yang sudah mendaftarkan faktor kedua (OD-11).",
    table(["Izin", ...spec.roles.map((r) => r.name)], spec.permissions.map((p) => [code(p.key) + (p.step_up ? " *" : "") + (p.mfa_enrolment ? " †" : ""), ...spec.roles.map((r) => p.grants[r.id] ?? "-")])),
    "## Pemisahan tugas",
    table(["ID", "Aturan"], spec.separation.map((s) => [s.id, s.rule]))
  ]);
  const api = page("Katalog operasi API", "`docs/ssk/kontrak/openapi.yaml` dan `docs/ssk/kontrak/asyncapi.yaml`", [
    table(["Operasi", "Rute", "Izin", "Kebutuhan"], ops.map((o) => [code(o.id), `${o.method.toUpperCase()} ${o.path}`, o.op["x-public"] ? "publik" : code(o.op["x-permission"]), o.op["x-requirements"].join(", ")])),
    "## Peristiwa",
    table(["Peristiwa", "Produsen", "Konsumen"], Object.entries(spec.asyncapi.channels as Json).map(([name, c]) => [code(name), (c as Json)["x-producer"].map(code).join(", "), (c as Json)["x-consumer"]]))
  ]);
  const org = spec.organization;
  const kindName = (id: string) => org.unit_kinds.find((k) => k.id === id)!.name;
  const officeName = (level: string, role: string) => org.offices.find((o) => o.org_level === level && o.role_key === role)!.name;
  const conditions: Record<string, string> = { always: "", has_cost: " (bila berbiaya)", from_subunit: " (bila ST dari subunit)" };
  const organization = page("Struktur organisasi dan jenjang wilayah", "`docs/ssk/spec/organization.yaml`", [
    "## Jenis unit",
    "```mermaid\nflowchart TD\n" + org.unit_kinds.map((k) => `    ${k.id}["${k.name}<br/>${k.head}"]`).join("\n") + "\n" + org.unit_kinds.flatMap((k) => k.parents.map((p) => `    ${p} --> ${k.id}`)).join("\n") + "\n```",
    "Diagram menunjukkan jenis unit yang sah di bawah setiap induk; satu kabupaten memiliki banyak unit untuk jenis yang sama.",
    table(["Jenis", "Induk", "Pimpinan", "Wilayah kerja", "Dasar", "Status"], org.unit_kinds.map((k) => [k.name, k.parents.map(kindName).join(", ") || "-", k.head, k.service_area === "desa" ? "Desa atau kelurahan" : "-", k.basis, k.status])),
    "## Alur persetujuan",
    table(["Tingkat", "Langkah", "Status"], org.default_policies.map((p) => [org.org_levels.find((l) => l.id === p.org_level)!.name, p.steps.map((s, i) => `${i + 1}. ${officeName(p.org_level, s.role_key)}${conditions[s.condition]}`).join("<br>"), p.status])),
    "## Penanda tangan naskah",
    table(["Naskah", "Penanda tangan", "Berlaku untuk", "Dasar", "Status"], org.signatories.map((row) => [row.document.toUpperCase(), row.signer, row.applies, row.basis, row.status])),
    "## Jenjang pemangku kepentingan",
    table(["Jenjang", "Contoh", "Jadwal", "Rekap", "Tanda terima"], org.stakeholder_levels.map((l) => [l.name, l.example, l.sees.includes("schedule") ? "ya" : "-", l.sees.includes("summary") ? "ya" : "-", l.acknowledge ? "ya" : "-"]))
  ]);
  return { "organisasi.md": organization, "kebutuhan.md": requirements, "telusur.md": trace, "model-data.md": data, "akses.md": access, "api.md": api };
}

export const counts = (spec: Spec) => ({
  requirements: spec.requirements.length,
  scenarios: spec.requirements.reduce((n, r) => n + r.scenarios.length, 0),
  screens: spec.screens.length, tables: spec.tables.length, permissions: spec.permissions.length,
  operations: operations(spec.openapi).length, events: Object.keys(spec.asyncapi.channels).length,
  threats: spec.threatIds.length, algorithms: spec.algorithmIds.length
});
