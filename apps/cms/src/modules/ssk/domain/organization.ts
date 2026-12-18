/**
 * The unit kinds of the district health office and the rules between them
 * (docs/ssk/spec/organization.yaml, ADR-SSK-0010 "organisation as checked data";
 * algorithm ALG-007).
 *
 * The spec file is the single source. This constant is the code's copy and
 * `sql/9005` carries the database's copy as the function
 * `awcms_ssk_unit_kind_rules()`; `tests/ssk-organization.test.ts` holds the spec,
 * this file and the contract enum equal, and the integration test holds the
 * database function equal to this file. A new kind needs a spec change, a new
 * migration that replaces the function, and a change here, in that order.
 *
 * Kinds whose spec status is still a proposal (instalasi_farmasi,
 * laboratorium_kesehatan, subbagian_tu_uptd; OD-02) are listed because the spec
 * lists them and the contract enum names them. Nothing here treats them as
 * decided: the spec file carries the status, and the owner's decision will change
 * data, not code.
 */
export type SskOrgLevel = "dinas" | "puskesmas" | "rumah_sakit" | "uptd";

export type SskUnitKindId =
  | "dinas"
  | "sekretariat"
  | "subbagian"
  | "bidang"
  | "puskesmas"
  | "tata_usaha_puskesmas"
  | "klaster"
  | "pustu"
  | "poskesdes"
  | "rumah_sakit"
  | "subbagian_tu_rs"
  | "seksi_rs"
  | "instalasi_farmasi"
  | "laboratorium_kesehatan"
  | "subbagian_tu_uptd";

export type SskUnitKindRule = {
  id: SskUnitKindId;
  orgLevel: SskOrgLevel;
  /** The kinds a unit of this kind may sit directly under. Empty: a top unit. */
  parents: readonly SskUnitKindId[];
  /** A top unit of its own institution (dinas, puskesmas, hospital, other UPTD). */
  isInstitution: boolean;
  /** `desa`: the unit serves villages; `none`: it has no work area. */
  serviceArea: "desa" | "none";
};

export const SSK_UNIT_KINDS: readonly SskUnitKindRule[] = [
  {
    id: "dinas",
    orgLevel: "dinas",
    parents: [],
    isInstitution: true,
    serviceArea: "none"
  },
  {
    id: "sekretariat",
    orgLevel: "dinas",
    parents: ["dinas"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "subbagian",
    orgLevel: "dinas",
    parents: ["sekretariat"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "bidang",
    orgLevel: "dinas",
    parents: ["dinas"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "puskesmas",
    orgLevel: "puskesmas",
    parents: ["dinas"],
    isInstitution: true,
    serviceArea: "desa"
  },
  {
    id: "tata_usaha_puskesmas",
    orgLevel: "puskesmas",
    parents: ["puskesmas"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "klaster",
    orgLevel: "puskesmas",
    parents: ["puskesmas"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "pustu",
    orgLevel: "puskesmas",
    parents: ["puskesmas"],
    isInstitution: false,
    serviceArea: "desa"
  },
  {
    id: "poskesdes",
    orgLevel: "puskesmas",
    parents: ["puskesmas"],
    isInstitution: false,
    serviceArea: "desa"
  },
  {
    id: "rumah_sakit",
    orgLevel: "rumah_sakit",
    parents: ["dinas"],
    isInstitution: true,
    serviceArea: "none"
  },
  {
    id: "subbagian_tu_rs",
    orgLevel: "rumah_sakit",
    parents: ["rumah_sakit"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "seksi_rs",
    orgLevel: "rumah_sakit",
    parents: ["rumah_sakit"],
    isInstitution: false,
    serviceArea: "none"
  },
  {
    id: "instalasi_farmasi",
    orgLevel: "uptd",
    parents: ["dinas"],
    isInstitution: true,
    serviceArea: "none"
  },
  {
    id: "laboratorium_kesehatan",
    orgLevel: "uptd",
    parents: ["dinas"],
    isInstitution: true,
    serviceArea: "none"
  },
  {
    id: "subbagian_tu_uptd",
    orgLevel: "uptd",
    parents: ["instalasi_farmasi", "laboratorium_kesehatan"],
    isInstitution: false,
    serviceArea: "none"
  }
] as const;

export const SSK_UNIT_KIND_IDS: readonly SskUnitKindId[] = SSK_UNIT_KINDS.map(
  (kind) => kind.id
);

export const SSK_ORG_LEVELS: readonly SskOrgLevel[] = [
  "dinas",
  "puskesmas",
  "rumah_sakit",
  "uptd"
];

const BY_ID: ReadonlyMap<string, SskUnitKindRule> = new Map(
  SSK_UNIT_KINDS.map((kind) => [kind.id, kind])
);

export function unitKindRule(kind: string): SskUnitKindRule | null {
  return BY_ID.get(kind) ?? null;
}

/** The office roles of the approval flow, in the order the spec lists them. */
export const SSK_ROLE_KEYS = [
  "unit_head",
  "secretary",
  "admin_head",
  "finance_verifier",
  "final_approver"
] as const;

export type SskRoleKey = (typeof SSK_ROLE_KEYS)[number];

/**
 * The roles the office holder register accepts: the five of the approval flow and the
 * commitment officer, who signs the travel orders (OD-04). The commitment officer is
 * never a step of an approval policy, so `SSK_ROLE_KEYS` stays the list of policy
 * steps (`sql/9020` widens only the register's CHECK).
 */
export const SSK_HOLDER_ROLE_KEYS = [
  ...SSK_ROLE_KEYS,
  "commitment_officer"
] as const;

export const SSK_CAPACITIES = [
  "definitive",
  "acting_vacant",
  "acting_absent"
] as const;

export type SskCapacity = (typeof SSK_CAPACITIES)[number];

/** Plt and Plh always end on a date. */
export function capacityNeedsEnd(capacity: SskCapacity): boolean {
  return capacity !== "definitive";
}
