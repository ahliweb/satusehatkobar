/**
 * The Satu Sehat Kobar specification (docs/ssk/spec, docs/ssk/kontrak) stays
 * consistent, its catalog is current, and the checker is not vacuous: every
 * rule below is proven by breaking the specification and expecting a finding.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CATALOG, checkSpec, loadSpec, operations, renderCatalog, validate } from "../tools/ssk/lib.ts";
import { createHandler } from "../tools/ssk/mock.ts";

const root = new URL("..", import.meta.url).pathname;
const spec = loadSpec(root);
const broken = (mutate) => {
  const copy = structuredClone(spec);
  mutate(copy);
  return checkSpec(copy).join("\n");
};

describe("specification", () => {
  test("has no finding", () => expect(checkSpec(spec)).toEqual([]));

  test("the generated catalog is current", () => {
    for (const [name, content] of Object.entries(renderCatalog(spec)))
      expect(readFileSync(`${root}${CATALOG}/${name}`, "utf8")).toBe(content);
  });

  test("a requirement without a screen, a table or an operation is a finding", () => {
    expect(broken((s) => (s.requirements[0].ui = []))).toContain("REQ-001: has no ui");
    expect(broken((s) => (s.requirements[0].tbl = []))).toContain("REQ-001: has no tbl");
    expect(broken((s) => (s.requirements[0].api = ["sskMissing"]))).toContain("unknown api sskMissing");
  });

  test("two requirements in one sentence and a loose scenario are findings", () => {
    expect(broken((s) => (s.requirements[0].statement += " Sistem HARUS lain."))).toContain("exactly one");
    expect(broken((s) => (s.requirements[0].scenarios[0] = "Berhasil."))).toContain("not Given/When/Then");
  });

  test("a table without a class or a retention rule is a finding", () => {
    expect(broken((s) => (s.tables[0].class = undefined))).toContain("no data class");
    expect(broken((s) => (s.tables[0].retention = "RET-NONE"))).toContain("no retention rule");
    expect(broken((s) => s.tables[0].columns.push("nip | text | wajib | S2 | x"))).toContain("exceeds the table class");
  });

  test("an operation without a known permission, or a write without a key, is a finding", () => {
    expect(broken((s) => (operations(s.openapi)[0].op["x-permission"] = "ssk.none.read"))).toContain("unknown permission");
    expect(broken((s) => (operations(s.openapi).find((o) => o.method === "post").op.parameters = []))).toContain("Idempotency-Key");
  });

  test("only a text can be marked as holding several lines", () => {
    const write = (s) => s.openapi.components.schemas.AgendaWrite.properties;
    expect(write(spec).description["x-multiline"]).toBe(true);
    expect(broken((s) => (write(s).startsAt["x-multiline"] = "yes"))).toContain("x-multiline is true, and only on a text");
    expect(broken((s) => (s.openapi.components.schemas.ReasonRequired.properties.rowVersion["x-multiline"] = true))).toContain("x-multiline is true, and only on a text");
  });

  test("an auditor never receives a write permission", () => {
    expect(broken((s) => (s.permissions.find((p) => p.key === "ssk.documents.revoke").grants.auditor = "semua"))).toContain("read-only");
  });

  test("a permission that only pejabat or admin_lembaga hold needs an enrolled second factor, and no other one does", () => {
    const flagged = spec.permissions.filter((p) => p.mfa_enrolment).map((p) => p.key);
    expect(flagged).toContain("ssk.duty_decisions.approve");
    expect(flagged).toContain("ssk.units.manage");
    // OD-11 covers these two roles only (the operator by the owner's choice), so nothing another role holds is flagged.
    for (const p of spec.permissions.filter((p) => p.mfa_enrolment))
      expect(Object.keys(p.grants).every((role) => role === "pejabat" || role === "admin_lembaga")).toBe(true);
    const permission = (s, key) => s.permissions.find((p) => p.key === key);
    expect(broken((s) => delete permission(s, "ssk.units.manage").mfa_enrolment)).toContain("permission ssk.units.manage: mfa_enrolment belongs");
    expect(broken((s) => (permission(s, "ssk.documents.publish").mfa_enrolment = true))).toContain("permission ssk.documents.publish: mfa_enrolment belongs");
    // Sharing a flagged permission with another role would refuse that role: the flag has to go first.
    expect(broken((s) => (permission(s, "ssk.agendas.approve").grants.pegawai = "milik"))).toContain("permission ssk.agendas.approve: mfa_enrolment belongs");
  });

  test("an operation behind such a permission declares the refusal, and no other operation does", () => {
    const refusal = (op) => op.responses["403"]?.content["application/json"].examples?.MFA_ENROLMENT_REQUIRED;
    const find = (s, id) => operations(s.openapi).find((o) => o.id === id).op;
    expect(refusal(find(spec, "sskApprovalDecide")).value.error.code).toBe("MFA_ENROLMENT_REQUIRED");
    expect(refusal(find(spec, "sskDocumentIssue"))).toBeUndefined();
    expect(broken((s) => delete find(s, "sskApprovalDecide").responses["403"].content["application/json"].examples.MFA_ENROLMENT_REQUIRED)).toContain("operation sskApprovalDecide: 403 MFA_ENROLMENT_REQUIRED is declared exactly when");
    expect(broken((s) => (find(s, "sskDocumentIssue").responses["403"].content["application/json"].examples.MFA_ENROLMENT_REQUIRED = refusal(find(spec, "sskApprovalDecide"))))).toContain("operation sskDocumentIssue: 403 MFA_ENROLMENT_REQUIRED is declared exactly when");
  });

  test("a broken organisation is a finding", () => {
    const org = (change) => broken((s) => change(s.organization));
    expect(org((o) => (o.unit_kinds.find((k) => k.id === "pustu").parents = ["nothing"]))).toContain("unknown parent nothing");
    expect(org((o) => (o.unit_kinds.find((k) => k.id === "pustu").parents = ["rumah_sakit"]))).toContain("on another level");
    expect(org((o) => (o.unit_kinds[0].parents = ["bidang"]))).toContain("exactly one root");
    expect(org((o) => (o.default_policies[1].steps.at(-1).condition = "has_cost"))).toContain("unconditional final approver");
    expect(org((o) => o.unit_kinds.pop())).toContain("UnitKind differs");
  });

  test("status accepts terverifikasi, diputuskan and usulan, and nothing else", () => {
    const org = (change) => broken((s) => change(s.organization));
    for (const status of ["terverifikasi", "diputuskan", "usulan"]) {
      expect(org((o) => (o.unit_kinds.find((k) => k.id === "pustu").status = status))).not.toContain("names no basis or status");
      expect(org((o) => (o.default_policies[0].status = status))).not.toContain("no valid status");
      expect(org((o) => (o.signatories[0].status = status))).not.toContain("names no basis or status");
    }
    expect(org((o) => (o.unit_kinds.find((k) => k.id === "pustu").status = "disetujui"))).toContain("unit kind pustu: names no basis or status");
    expect(org((o) => (o.default_policies[0].status = "disetujui"))).toContain("level dinas: default policy has no valid status");
    expect(org((o) => delete o.default_policies[0].status)).toContain("level dinas: default policy has no valid status");
    expect(org((o) => (o.signatories[0].status = "disetujui"))).toContain("names no basis or status");
  });

  test("an outside permission never reaches an internal route or an internal role, nor the reverse", () => {
    expect(broken((s) => (s.permissions.find((p) => p.key === "ssk.regional_schedules.read").grants.pegawai = "unit"))).toContain("shares it with an internal role");
    expect(broken((s) => (operations(s.openapi).find((o) => o.id === "sskDutyOrderList").op["x-permission"] = "ssk.regional_schedules.read"))).toContain("belong to /external routes");
    expect(broken((s) => (operations(s.openapi).find((o) => o.id === "sskExternalScheduleList").op["x-permission"] = "ssk.agendas.read"))).toContain("belong to /external routes");
  });

  test("a QR guest permission never reaches another role or a non-guest route, nor the reverse", () => {
    expect(broken((s) => (s.permissions.find((p) => p.key === "ssk.guest_self_visits.create").grants.petugas_tamu = "unit"))).toContain("the tamu role shares it");
    expect(broken((s) => (operations(s.openapi).find((o) => o.id === "sskGuestVisitList").op["x-permission"] = "ssk.guest_forms.read"))).toContain("belong to /guest/ routes");
    expect(broken((s) => (operations(s.openapi).find((o) => o.id === "sskGuestFormGet").op["x-permission"] = "ssk.guest_visits.read"))).toContain("belong to /guest/ routes");
  });

  test("the guest form opened by a QR code names no member of staff, field by field", () => {
    expect(Object.keys(spec.openapi.components.schemas.GuestForm.properties).sort()).toEqual(
      ["askGroupSize", "askIdentityType", "closedReason", "locationText", "open", "passwordRequired", "pointName", "privacyNotice", "signatureRequired", "unitName", "visitableUnits"]);
    expect(Object.keys(spec.openapi.components.schemas.GuestbookPoint.properties)).not.toContain("passwordHash");
  });

  test("a guest photo is required on both channels, opened by one operation for three roles, and appears in no list, report, export or event", () => {
    const schemas = spec.openapi.components.schemas;
    expect(spec.permissions.find((p) => p.key === "ssk.guest_photos.read").grants).toEqual({ petugas_tamu: "unit", pegawai: "dituju", auditor: "semua" });
    expect(operations(spec.openapi).filter((o) => o.op["x-permission"] === "ssk.guest_photos.read").map((o) => o.id)).toEqual(["sskGuestVisitPhotoGet"]);
    expect(schemas.GuestVisitWrite.required).toContain("photo");
    expect(schemas.GuestSelfVisitWrite.required).toContain("photo");
    // The visit shape says only whether a photo exists; no other read shape names a photo at all.
    expect(Object.keys(schemas.GuestVisit.properties).filter((n) => /photo/i.test(n))).toEqual(["hasPhoto"]);
    for (const name of ["GuestForm", "GuestContact", "GuestReceipt", "GuestReport", "GuestExportWrite"]) expect(JSON.stringify(schemas[name])).not.toMatch(/photo/i);
    expect(JSON.stringify(spec.asyncapi)).not.toMatch(/photo/i);
    // The table holds a storage key and a hash, never the image, and keeps its own retention rule.
    const table = spec.tables.find((t) => t.name === "awcms_ssk_guest_photos");
    expect(table.retention).toBe("RET-FOTO-TAMU");
    expect(table.columns.map((c) => c.split("|")[0].trim()).filter((n) => /blob|embedding|template|vector|image_data|base64/.test(n))).toEqual([]);
  });

  test("the shape that leaves for partners is reviewed, field by field", () => {
    expect(Object.keys(spec.openapi.components.schemas.ExternalSchedule.properties).sort()).toEqual(
      ["acknowledgedAt", "contactUnitName", "endsAt", "id", "note", "placeText", "startsAt", "status", "targets", "title", "withdrawReason"]);
  });

  test("one operation is public, and a second or a writing one is a finding", () => {
    expect(operations(spec.openapi).filter((o) => o.op["x-public"]).map((o) => o.id)).toEqual(["sskDocumentVerifyPublic"]);
    expect(broken((s) => (operations(s.openapi).find((o) => o.id === "sskDutyOrderGet").op["x-public"] = true))).toContain("public operations are GET under /public/");
    expect(Object.keys(spec.openapi.components.schemas.PublicVerification.properties)).toEqual(["documentType", "number", "datedOn", "signerTitle", "state"]);
  });

  test("no table and no event has a place for a code, a passphrase or a NIK", () => {
    // The one reviewed exception: a guest-book point keeps a hash of the shared password that guests type at the desk.
    const point = "awcms_ssk_guestbook_points";
    const names = spec.tables.filter((t) => t.name !== point).flatMap((t) => t.columns.map((c) => c.split("|")[0].trim()));
    expect(names.filter((n) => /otp|totp|passphrase|secret|password|^nik$|_nik/.test(n))).toEqual([]);
    const pointColumns = spec.tables.find((t) => t.name === point).columns.map((c) => c.split("|").map((x) => x.trim()));
    expect(pointColumns.filter(([n]) => /password|secret|otp/.test(n)).map(([n]) => n)).toEqual(["password_enabled", "password_hash", "password_set_at"]);
    expect(pointColumns.find(([n]) => n === "password_hash")[4]).toMatch(/argon2id; tidak pernah dikembalikan/);
    expect(JSON.stringify(spec.asyncapi)).not.toMatch(/passphrase|totp/i);
  });

  test("the copy of BSrE's contract names the signer by e-mail, and its examples hold", () => {
    expect(broken((s) => (s.esign.components.schemas.SignRequest.properties.nik = { type: "string" }))).toContain("no NIK may appear");
    expect(broken((s) => (s.esign.paths["/api/v2/user/check/status"].post.responses[200].content["application/json"].example.status = "AKTIF"))).toContain("not in enum");
    expect(spec.esign.components.schemas.UserStatus.properties.status.enum).toEqual(spec.openapi.components.schemas.CertificateState.enum);
  });

  test("an example that breaks its schema is a finding", () => {
    expect(broken((s) => delete s.openapi.paths["/api/v1/ssk/agendas"].post.requestBody.content["application/json"].example.title)).toContain("title: missing");
  });

  test("a reason is required to return or reject, and not to approve", () => {
    const schema = { $ref: "#/components/schemas/DecisionWrite" };
    const contentSha256 = "0".repeat(64);
    expect(validate(spec.openapi, schema, { decision: "approve", contentSha256 })).toEqual([]);
    expect(validate(spec.openapi, schema, { decision: "return", contentSha256 })).toEqual(["$.reason: missing"]);
  });

  test("no JSON example carries an unmasked employee number", () => {
    expect(JSON.stringify(spec.openapi)).not.toMatch(/\b\d{16,18}\b/);
  });

  test("event payloads carry identifiers and codes only", () => {
    const allowed = new Set(["agendaId", "unitId", "dutyOrderId", "documentId", "round", "stepNo", "roleKey", "documentType", "visitId", "pointId", "visitedUnitId"]);
    for (const schema of Object.values(spec.asyncapi.components.schemas))
      for (const name of Object.keys(schema.properties)) expect(allowed.has(name)).toBe(true);
  });
});

describe("mock server", () => {
  const handle = createHandler(spec.openapi);
  const id = "00000000-0000-4000-8000-000000000501";
  const call = (method, path, { headers = {}, body } = {}) =>
    handle(new Request(`http://mock.test/api/v1/ssk${path}`, { method, headers, body: body && JSON.stringify(body) }));

  test("answers every declared operation with its declared success status", async () => {
    for (const { method, path, op } of operations(spec.openapi)) {
      const body = op.requestBody?.content["application/json"]?.example;
      const response = await handle(new Request(`http://mock.test${path.replace(/\{\w+\}/g, id)}`, {
        method: method.toUpperCase(), headers: { "Idempotency-Key": "test-key-0001" }, body: body && JSON.stringify(body)
      }));
      expect(Object.keys(op.responses)).toContain(String(response.status));
      expect(response.status).toBeLessThan(300);
    }
  });

  test("refuses a write without a key, an invalid body, and an unknown path", async () => {
    expect((await call("POST", "/agendas", { body: {} })).status).toBe(400);
    expect((await call("POST", "/agendas", { headers: { "Idempotency-Key": "test-key-0001" }, body: { title: "x" } })).status).toBe(400);
    expect((await call("GET", "/nothing")).status).toBe(404);
    expect((await call("DELETE", "/agendas")).status).toBe(405);
  });

  test("serves a declared error on request, and refuses an undeclared one", async () => {
    const stale = await call("POST", `/approval-tasks/${id}/decisions`, { headers: { "X-Mock-Error": "STALE_ROUND" } });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe("STALE_ROUND");
    expect((await call("GET", "/agendas", { headers: { "X-Mock-Error": "STALE_ROUND" } })).status).toBe(501);
  });
});

test("the signing simulation answers every operation, refuses a malformed call, and serves declared errors", async () => {
  const handle = createHandler(spec.esign, { idempotency: false });
  const post = (path, body, headers = {}) => handle(new Request(`http://mock.test${path}`, { method: "POST", headers, body: JSON.stringify(body) }));
  for (const { path, op } of operations(spec.esign)) expect((await post(path, op.requestBody.content["application/json"].example)).status).toBe(200);
  expect((await post("/api/v2/sign/pdf", { email: "pejabat.contoh@example.com" })).status).toBe(400);
  expect((await post("/api/v2/sign/pdf", {}, { "X-Mock-Error": "UNAVAILABLE" })).status).toBe(503);
});
