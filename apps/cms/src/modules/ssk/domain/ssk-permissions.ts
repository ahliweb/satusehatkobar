/**
 * Permission catalog and role grants of the `ssk` module.
 *
 * Mirrors `docs/ssk/spec/access.yaml` (the single source: permissions, roles and
 * the widest scope each role may reach) and `sql/9000_awcms_ssk_permissions.sql`.
 * `apps/cms/tests/ssk-permissions.test.ts` fails when any of the three drifts, so
 * edit the spec first, then this file and the migration (never the other way).
 *
 * Product roles are NOT tenant roles by themselves. A tenant administrator
 * creates a tenant role whose `role_code` is `ssk_<role id>` (for example
 * `ssk_pegawai`), grants it the permission keys it needs, and assigns it to
 * users; the scope resolver (`scope.ts`) reads those role codes to decide how far
 * a permission reaches. Two layers, two questions: the platform answers "may this
 * user do this at all" from the permission, SSK answers "on which rows".
 *
 * The guards are written as LITERAL objects because
 * `access:permissions:enforcement:check` recognises a guard only by seeing
 * `moduleKey`, `activityCode` and `action` together as string literals.
 */
export const SSK_MODULE_KEY = "ssk";

/** The prefix of a tenant `role_code` that carries an SSK product role. */
export const SSK_ROLE_CODE_PREFIX = "ssk_";

export type SskRoleId =
  | "pegawai"
  | "pejabat"
  | "keuangan"
  | "operator_surat"
  | "admin_lembaga"
  | "auditor"
  | "petugas_tamu"
  | "tamu"
  | "mitra";

export type SskScopeId =
  | "milik"
  | "unit"
  | "unit_and_headed"
  | "langkah"
  | "lembaga"
  | "semua"
  | "dituju"
  | "titik"
  | "wilayah";

export type SskPermission = {
  key: string;
  activityCode: string;
  action: string;
  /** The spec's `purpose`, verbatim (Indonesian product text, also the seeded description). */
  purpose: string;
  /** The widest scope each role may reach with this permission. A role not listed is refused. */
  grants: Readonly<Partial<Record<SskRoleId, SskScopeId>>>;
  /**
   * The spec's `mfa_enrolment` (OD-11): only an account with an enrolled second factor
   * may use the permission. Set on the permissions that only `pejabat` or
   * `admin_lembaga` hold, so the roles OD-11 does not cover (the operator by the
   * owner's choice, the employee and the others) are never refused by it. The
   * platform enforces it at the chokepoint from the same flag in the module
   * descriptor (`requiresMfaEnrolment`).
   */
  requiresMfaEnrolment?: true;
};

export const SSK_PERMISSIONS: readonly SskPermission[] = [
  {
    key: "ssk.agendas.read",
    activityCode: "agendas",
    action: "read",
    purpose: "Membaca agenda",
    grants: {
      pegawai: "unit",
      pejabat: "unit_and_headed",
      keuangan: "unit",
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.agendas.create",
    activityCode: "agendas",
    action: "create",
    purpose: "Membuat agenda",
    grants: { pegawai: "unit" }
  },
  {
    key: "ssk.agendas.update",
    activityCode: "agendas",
    action: "update",
    purpose: "Mengubah draf agenda",
    grants: { pegawai: "milik" }
  },
  {
    key: "ssk.agendas.approve",
    activityCode: "agendas",
    action: "approve",
    purpose: "Mengonfirmasi atau mengembalikan agenda",
    grants: { pejabat: "unit_and_headed" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.agendas.cancel",
    activityCode: "agendas",
    action: "cancel",
    purpose: "Membatalkan agenda",
    grants: { pegawai: "milik", pejabat: "unit_and_headed" }
  },
  {
    key: "ssk.duty_orders.read",
    activityCode: "duty_orders",
    action: "read",
    purpose: "Membaca ST dan garis waktunya",
    grants: {
      pegawai: "milik",
      pejabat: "langkah",
      keuangan: "lembaga",
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.duty_orders.create",
    activityCode: "duty_orders",
    action: "create",
    purpose: "Membuat draf ST",
    grants: { pegawai: "unit" }
  },
  {
    key: "ssk.duty_orders.update",
    activityCode: "duty_orders",
    action: "update",
    purpose: "Mengubah draf ST",
    grants: { pegawai: "milik" }
  },
  {
    key: "ssk.duty_orders.cancel",
    activityCode: "duty_orders",
    action: "cancel",
    purpose: "Membatalkan ST yang belum terbit",
    grants: { pegawai: "milik" }
  },
  {
    key: "ssk.duty_costs.read",
    activityCode: "duty_costs",
    action: "read",
    purpose: "Membaca rincian biaya",
    grants: {
      pegawai: "milik",
      pejabat: "langkah",
      keuangan: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.duty_costs.update",
    activityCode: "duty_costs",
    action: "update",
    purpose: "Mengubah rincian biaya pada draf",
    grants: { pegawai: "milik" }
  },
  {
    key: "ssk.duty_submissions.create",
    activityCode: "duty_submissions",
    action: "create",
    purpose: "Mengajukan dan mengajukan ulang ST",
    grants: { pegawai: "milik" }
  },
  {
    key: "ssk.duty_decisions.approve",
    activityCode: "duty_decisions",
    action: "approve",
    purpose: "Menyetujui atau mengembalikan",
    grants: { pejabat: "langkah" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.duty_decisions.reject",
    activityCode: "duty_decisions",
    action: "reject",
    purpose: "Menolak ST",
    grants: { pejabat: "langkah" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.documents.read",
    activityCode: "documents",
    action: "read",
    purpose: "Membaca, mencetak, dan mengunduh dokumen",
    grants: {
      pegawai: "milik",
      pejabat: "langkah",
      operator_surat: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.documents.publish",
    activityCode: "documents",
    action: "publish",
    purpose: "Menerbitkan dokumen dan memakai nomor",
    grants: { operator_surat: "lembaga" }
  },
  {
    key: "ssk.documents.update",
    activityCode: "documents",
    action: "update",
    purpose: "Mengunggah pindaian bertanda tangan",
    grants: { operator_surat: "lembaga" }
  },
  {
    key: "ssk.documents.revoke",
    activityCode: "documents",
    action: "revoke",
    purpose: "Mencabut dokumen terbit",
    grants: { pejabat: "langkah" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.units.read",
    activityCode: "units",
    action: "read",
    purpose: "Membaca unit dan mencari pegawai",
    grants: {
      pegawai: "lembaga",
      pejabat: "lembaga",
      keuangan: "lembaga",
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.units.manage",
    activityCode: "units",
    action: "manage",
    purpose: "Mengelola unit dan jabatan pegawai",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.office_holders.read",
    activityCode: "office_holders",
    action: "read",
    purpose: "Membaca register pejabat",
    grants: {
      pejabat: "lembaga",
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.office_holders.assign",
    activityCode: "office_holders",
    action: "assign",
    purpose: "Menetapkan pejabat",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.office_holders.revoke",
    activityCode: "office_holders",
    action: "revoke",
    purpose: "Mengakhiri masa jabatan",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.approval_policies.read",
    activityCode: "approval_policies",
    action: "read",
    purpose: "Membaca alur persetujuan",
    grants: {
      pegawai: "lembaga",
      pejabat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.approval_policies.configure",
    activityCode: "approval_policies",
    action: "configure",
    purpose: "Menyusun draf alur",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.approval_policies.publish",
    activityCode: "approval_policies",
    action: "publish",
    purpose: "Menerbitkan versi alur",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.document_templates.read",
    activityCode: "document_templates",
    action: "read",
    purpose: "Membaca templat naskah",
    grants: {
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.document_templates.configure",
    activityCode: "document_templates",
    action: "configure",
    purpose: "Menyusun draf templat",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.document_templates.publish",
    activityCode: "document_templates",
    action: "publish",
    purpose: "Menerbitkan versi templat",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.budget_codes.read",
    activityCode: "budget_codes",
    action: "read",
    purpose: "Membaca daftar bersama sumber dana dan kode rekening",
    grants: {
      pegawai: "lembaga",
      pejabat: "lembaga",
      keuangan: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.budget_codes.manage",
    activityCode: "budget_codes",
    action: "manage",
    purpose:
      "Mengisi daftar sumber dana dan kode rekening (hanya lembaga dinas)",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.agenda_shares.read",
    activityCode: "agenda_shares",
    action: "read",
    purpose: "Melihat pembagian dan penerimaannya",
    grants: {
      pegawai: "unit",
      pejabat: "unit",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.agenda_shares.publish",
    activityCode: "agenda_shares",
    action: "publish",
    purpose: "Membagikan ringkasan agenda ke wilayah",
    grants: { pejabat: "unit" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.agenda_shares.revoke",
    activityCode: "agenda_shares",
    action: "revoke",
    purpose: "Menarik ringkasan yang dibagikan",
    grants: { pejabat: "unit" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.neighborhoods.read",
    activityCode: "neighborhoods",
    action: "read",
    purpose: "Membaca daftar RW dan RT",
    grants: {
      pegawai: "lembaga",
      pejabat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.neighborhoods.manage",
    activityCode: "neighborhoods",
    action: "manage",
    purpose: "Mengelola daftar RW dan RT",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.stakeholders.read",
    activityCode: "stakeholders",
    action: "read",
    purpose: "Membaca daftar akun mitra",
    grants: { admin_lembaga: "lembaga", auditor: "semua" }
  },
  {
    key: "ssk.stakeholders.assign",
    activityCode: "stakeholders",
    action: "assign",
    purpose: "Memberi akses mitra",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.stakeholders.revoke",
    activityCode: "stakeholders",
    action: "revoke",
    purpose: "Mengakhiri akses mitra",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.regional_schedules.read",
    activityCode: "regional_schedules",
    action: "read",
    purpose: "Membaca jadwal yang dibagikan",
    grants: { mitra: "wilayah" }
  },
  {
    key: "ssk.regional_summaries.read",
    activityCode: "regional_summaries",
    action: "read",
    purpose: "Membaca rekap kegiatan",
    grants: { mitra: "wilayah" }
  },
  {
    key: "ssk.share_acknowledgements.create",
    activityCode: "share_acknowledgements",
    action: "create",
    purpose: "Menandai jadwal sudah diterima",
    grants: { mitra: "wilayah" }
  },
  {
    key: "ssk.signatures.read",
    activityCode: "signatures",
    action: "read",
    purpose: "Melihat berkas dan keadaan tanda tangan elektronik",
    grants: {
      pegawai: "milik",
      pejabat: "langkah",
      operator_surat: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.signatures.create",
    activityCode: "signatures",
    action: "create",
    purpose: "Menandatangani secara elektronik",
    grants: { pejabat: "langkah" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.archive_registrations.read",
    activityCode: "archive_registrations",
    action: "read",
    purpose: "Melihat antrean arsip SRIKANDI",
    grants: {
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.archive_registrations.create",
    activityCode: "archive_registrations",
    action: "create",
    purpose: "Mengirim ulang ke SRIKANDI",
    grants: { operator_surat: "lembaga" }
  },
  {
    key: "ssk.archive_registrations.update",
    activityCode: "archive_registrations",
    action: "update",
    purpose: "Mencatat nomor dan registrasi SRIKANDI",
    grants: { operator_surat: "lembaga" }
  },
  {
    key: "ssk.issuance_modes.read",
    activityCode: "issuance_modes",
    action: "read",
    purpose: "Membaca jalur naskah lembaga",
    grants: {
      pejabat: "lembaga",
      operator_surat: "lembaga",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.issuance_modes.configure",
    activityCode: "issuance_modes",
    action: "configure",
    purpose: "Menyusun draf jalur naskah",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.issuance_modes.publish",
    activityCode: "issuance_modes",
    action: "publish",
    purpose: "Memberlakukan jalur naskah",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.guestbook_points.read",
    activityCode: "guestbook_points",
    action: "read",
    purpose: "Membaca titik buku tamu dan kode QR-nya",
    grants: {
      pejabat: "unit",
      petugas_tamu: "unit",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.guestbook_points.configure",
    activityCode: "guestbook_points",
    action: "configure",
    purpose: "Menambah titik, mengatur QR dan kata sandi, mengganti QR",
    grants: { admin_lembaga: "lembaga" },
    requiresMfaEnrolment: true
  },
  {
    key: "ssk.guest_visits.read",
    activityCode: "guest_visits",
    action: "read",
    purpose: "Membaca kunjungan tamu dengan nomor HP disamarkan",
    grants: {
      pegawai: "dituju",
      pejabat: "unit",
      petugas_tamu: "unit",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.guest_visits.create",
    activityCode: "guest_visits",
    action: "create",
    purpose: "Mencatat kedatangan tamu",
    grants: { petugas_tamu: "unit" }
  },
  {
    key: "ssk.guest_visits.update",
    activityCode: "guest_visits",
    action: "update",
    purpose: "Mencatat waktu pulang dan mengoreksi isian",
    grants: { petugas_tamu: "unit" }
  },
  {
    key: "ssk.guest_visits.cancel",
    activityCode: "guest_visits",
    action: "cancel",
    purpose: "Membatalkan isian yang salah atau palsu",
    grants: { petugas_tamu: "unit" }
  },
  {
    key: "ssk.guest_contacts.read",
    activityCode: "guest_contacts",
    action: "read",
    purpose: "Melihat nomor HP utuh dan tanda tangan tamu",
    grants: { petugas_tamu: "unit", auditor: "semua" }
  },
  {
    key: "ssk.guest_photos.read",
    activityCode: "guest_photos",
    action: "read",
    purpose:
      "Melihat foto tamu satu kunjungan; setiap pembukaan dicatat di jejak audit",
    grants: { petugas_tamu: "unit", pegawai: "dituju", auditor: "semua" }
  },
  {
    key: "ssk.guest_reports.read",
    activityCode: "guest_reports",
    action: "read",
    purpose: "Membaca rekap kunjungan tanpa data pribadi",
    grants: {
      pejabat: "unit",
      petugas_tamu: "unit",
      admin_lembaga: "lembaga",
      auditor: "semua"
    }
  },
  {
    key: "ssk.guest_reports.export",
    activityCode: "guest_reports",
    action: "export",
    purpose: "Mencetak dan mengunduh buku tamu",
    grants: { petugas_tamu: "unit", admin_lembaga: "lembaga" }
  },
  {
    key: "ssk.guest_forms.read",
    activityCode: "guest_forms",
    action: "read",
    purpose: "Membuka formulir tamu dari kode QR",
    grants: { tamu: "titik" }
  },
  {
    key: "ssk.guest_sessions.create",
    activityCode: "guest_sessions",
    action: "create",
    purpose: "Membuka sesi tamu, dengan kata sandi titik bila aktif",
    grants: { tamu: "titik" }
  },
  {
    key: "ssk.guest_self_visits.create",
    activityCode: "guest_self_visits",
    action: "create",
    purpose: "Mengisi buku tamu sendiri",
    grants: { tamu: "titik" }
  },
  {
    key: "ssk.guest_self_visits.update",
    activityCode: "guest_self_visits",
    action: "update",
    purpose: "Menandai diri sendiri pulang",
    grants: { tamu: "titik" }
  }
] as const;

export const SSK_ROLE_IDS: readonly SskRoleId[] = [
  "pegawai",
  "pejabat",
  "keuangan",
  "operator_surat",
  "admin_lembaga",
  "auditor",
  "petugas_tamu",
  "tamu",
  "mitra"
] as const;

/**
 * The permissions that an operation of this slice enforces. The module
 * descriptor declares exactly these: `access:permissions:enforcement:check` refuses
 * a declared permission that nothing enforces, so a later slice adds its keys here
 * in the same change that adds its guard and its seed migration (`sql/9000` seeds
 * exactly this set; the permission catalogue parity test refuses any other).
 */
/**
 * The permissions whose request may read and write the cost lines of a duty order
 * (`ssk.cost_access` in `application/ssk-actor-context.ts`, the second condition of
 * the cost line policy of `sql/9013`). The two cost permissions, and the one that
 * submits an order, since a submission freezes the cost lines into the round.
 */
export const SSK_COST_ACCESS_PERMISSIONS: readonly string[] = [
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.duty_submissions.create"
];

/**
 * The permissions whose request may read the `identities` part of a round, the
 * full employee numbers (`ssk.document_access`, `sql/9016`). Only the print form
 * needs them (REQ-035); a reviewer, a finance officer and the letter office's list
 * see the masked number.
 */
export const SSK_DOCUMENT_ACCESS_PERMISSIONS: readonly string[] = [
  "ssk.documents.read",
  // Issuing freezes the full employee numbers into the letter (S1/19).
  "ssk.documents.publish"
];

/**
 * The keys only an account with an enrolled second factor may use (OD-11), from the
 * catalog above. Screens use it to tell a refusal that enrolling would lift from one
 * that it would not.
 */
export const SSK_MFA_ENROLMENT_PERMISSION_KEYS: ReadonlySet<string> = new Set(
  SSK_PERMISSIONS.filter(
    (permission) => permission.requiresMfaEnrolment === true
  ).map((permission) => permission.key)
);

export const SSK_ENFORCED_PERMISSION_KEYS: readonly string[] = [
  "ssk.duty_orders.read",
  "ssk.units.read",
  "ssk.units.manage",
  "ssk.office_holders.read",
  "ssk.office_holders.assign",
  "ssk.office_holders.revoke",
  "ssk.approval_policies.read",
  "ssk.approval_policies.configure",
  "ssk.approval_policies.publish",
  "ssk.document_templates.read",
  "ssk.document_templates.configure",
  "ssk.document_templates.publish",
  "ssk.budget_codes.read",
  "ssk.budget_codes.manage",
  "ssk.agendas.read",
  "ssk.agendas.create",
  "ssk.agendas.update",
  "ssk.agendas.approve",
  "ssk.agendas.cancel",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.duty_submissions.create",
  "ssk.duty_orders.cancel",
  "ssk.duty_decisions.approve",
  "ssk.duty_decisions.reject",
  "ssk.documents.read",
  "ssk.documents.publish",
  "ssk.documents.update",
  "ssk.documents.revoke"
];

/** Guards of the operations built so far; literal objects, see the header. */
export const SSK_GUARDS = {
  agendas: {
    read: {
      moduleKey: "ssk",
      activityCode: "agendas",
      action: "read" as const
    },
    create: {
      moduleKey: "ssk",
      activityCode: "agendas",
      action: "create" as const
    },
    update: {
      moduleKey: "ssk",
      activityCode: "agendas",
      action: "update" as const
    },
    approve: {
      moduleKey: "ssk",
      activityCode: "agendas",
      action: "approve" as const
    },
    cancel: {
      moduleKey: "ssk",
      activityCode: "agendas",
      action: "cancel" as const
    }
  },
  dutyOrders: {
    read: {
      moduleKey: "ssk",
      activityCode: "duty_orders",
      action: "read" as const
    },
    create: {
      moduleKey: "ssk",
      activityCode: "duty_orders",
      action: "create" as const
    },
    update: {
      moduleKey: "ssk",
      activityCode: "duty_orders",
      action: "update" as const
    },
    cancel: {
      moduleKey: "ssk",
      activityCode: "duty_orders",
      action: "cancel" as const
    }
  },
  dutyCosts: {
    read: {
      moduleKey: "ssk",
      activityCode: "duty_costs",
      action: "read" as const
    },
    update: {
      moduleKey: "ssk",
      activityCode: "duty_costs",
      action: "update" as const
    }
  },
  dutyDecisions: {
    approve: {
      moduleKey: "ssk",
      activityCode: "duty_decisions",
      action: "approve" as const
    },
    reject: {
      moduleKey: "ssk",
      activityCode: "duty_decisions",
      action: "reject" as const
    }
  },
  dutySubmissions: {
    create: {
      moduleKey: "ssk",
      activityCode: "duty_submissions",
      action: "create" as const
    }
  },
  documents: {
    read: {
      moduleKey: "ssk",
      activityCode: "documents",
      action: "read" as const
    },
    publish: {
      moduleKey: "ssk",
      activityCode: "documents",
      action: "publish" as const
    },
    update: {
      moduleKey: "ssk",
      activityCode: "documents",
      action: "update" as const
    },
    revoke: {
      moduleKey: "ssk",
      activityCode: "documents",
      action: "revoke" as const
    }
  },
  units: {
    read: {
      moduleKey: "ssk",
      activityCode: "units",
      action: "read" as const
    },
    manage: {
      moduleKey: "ssk",
      activityCode: "units",
      action: "manage" as const
    }
  },
  officeHolders: {
    read: {
      moduleKey: "ssk",
      activityCode: "office_holders",
      action: "read" as const
    },
    assign: {
      moduleKey: "ssk",
      activityCode: "office_holders",
      action: "assign" as const
    },
    revoke: {
      moduleKey: "ssk",
      activityCode: "office_holders",
      action: "revoke" as const
    }
  },
  approvalPolicies: {
    read: {
      moduleKey: "ssk",
      activityCode: "approval_policies",
      action: "read" as const
    },
    configure: {
      moduleKey: "ssk",
      activityCode: "approval_policies",
      action: "configure" as const
    },
    publish: {
      moduleKey: "ssk",
      activityCode: "approval_policies",
      action: "publish" as const
    }
  },
  documentTemplates: {
    read: {
      moduleKey: "ssk",
      activityCode: "document_templates",
      action: "read" as const
    },
    configure: {
      moduleKey: "ssk",
      activityCode: "document_templates",
      action: "configure" as const
    },
    publish: {
      moduleKey: "ssk",
      activityCode: "document_templates",
      action: "publish" as const
    }
  },
  budgetCodes: {
    read: {
      moduleKey: "ssk",
      activityCode: "budget_codes",
      action: "read" as const
    },
    manage: {
      moduleKey: "ssk",
      activityCode: "budget_codes",
      action: "manage" as const
    }
  }
};
