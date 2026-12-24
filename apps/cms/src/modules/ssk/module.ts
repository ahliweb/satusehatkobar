/**
 * `ssk` - Satu Sehat Kobar, the district health office's activity planning and
 * duty letter application (ADR-SSK-0002, issue S1/01).
 *
 * ## What this slice is
 *
 * The foundation only: ten `awcms_ssk_*` tables under FORCE row level security
 * (`sql/9001`, `sql/9002`) plus the work area table (`sql/9004`), the `ssk.*`
 * permissions of `docs/ssk/spec/access.yaml` that a guard enforces so far
 * (seeded by `sql/9000` and `sql/9003`), the actor context that makes the
 * database refuse reads outside the actor's scope, three read operations on
 * duty orders (`sskDutyOrderList`, `sskDutyOrderGet`, `sskDutyOrderTimeline`) and
 * the master data server of S1/03: units, office holders (appointment and
 * revocation behind a step-up) and unit work areas, and the versioned records of
 * S1/06: approval flows and letter templates (draft, publish by a second
 * administrator behind a step-up, never edited afterwards; `sql/9006` to
 * `sql/9008`).
 * Five admin screens exist that are joined to a server: units and office holders (`/admin/ssk-units`, built in
 * S1/02 against the contract mock and joined to the server in S1/04), and the
 * approval flow and letter templates (`/admin/ssk-approval-policies` and
 * `/admin/ssk-document-templates`, built in S1/05 against the mock; S1/07 joined
 * them to the server of S1/06), and the agenda list and calendar
 * (`/admin/ssk-agendas`, UI-02) and one agenda (`/admin/ssk-agendas/[id]`, UI-03), built in S1/08 against the contract mock and
 * joined to the agenda server in S1/10. The agenda server
 * (S1/09, `sql/9009` and `sql/9010`) holds the eight agenda operations and the
 * ALG-001 state machine, enforced by the API and again by database triggers, with
 * one append-only history row written by the database for every change of status.
 * The duty order draft screens (the list `/admin/ssk-duty-orders`, UI-04, and the wizard
 * and detail `/admin/ssk-duty-orders/[id]`, UI-05 and UI-06, whose segment `new`
 * starts a draft) were built in S1/11 against the contract mock. The duty order draft
 * server (S1/12, `sql/9011` to `sql/9013`) holds eight operations (create and change a
 * draft with its executors, destinations and cost plan, read and replace the costs,
 * submit, the executor conflict check, the staff search and the print form), and
 * S1/13 joined the screens to it. The module stays `experimental` (the feature flag is
 * off, ADR-0021 criterion 1). Approval of duty orders, numbering
 * and the other operations are later slices (docs/ssk/rencana-implementasi).
 *
 * ## Dependencies
 *
 * `tenant_admin` (offices and tenants), `profile_identity` and `hr_workforce`
 * (an executor is an employment reference, never a copy of a name or an employee
 * number). Audit rows go through `logging`.
 *
 * See `README.md` for the two-layer authorization design.
 */
import {
  defineModule,
  type SubjectDataDescriptor
} from "../_shared/module-contract";
import { SSK_MODULE_KEY } from "./domain/ssk-permissions";

function stampOnly(input: {
  key: string;
  tableName: string;
  rationale: string;
}): SubjectDataDescriptor {
  return {
    key: `ssk.${input.key}`,
    tableName: input.tableName,
    ownerModuleKey: SSK_MODULE_KEY,
    subjectColumns: [{ column: "created_by", references: "tenant_user" }],
    exportable: false,
    erasure: "severed_with_subject_row",
    rationale: input.rationale
  };
}

function versionedRecord(input: {
  key: string;
  tableName: string;
  rationale: string;
}): SubjectDataDescriptor {
  return {
    key: `ssk.${input.key}`,
    tableName: input.tableName,
    ownerModuleKey: SSK_MODULE_KEY,
    subjectColumns: [
      { column: "created_by", references: "tenant_user" },
      { column: "published_by", references: "tenant_user" }
    ],
    exportable: false,
    erasure: "severed_with_subject_row",
    rationale: input.rationale
  };
}

export const sskModule = defineModule({
  key: SSK_MODULE_KEY,
  name: "Satu Sehat Kobar",
  version: "0.1.0",
  status: "experimental",
  description:
    "Activity planning and approved duty letters for a district health office (ADR-SSK-0002): agendas, duty orders with their executors, destinations and costs, approval steps that the database forms and guards, issued letters with their numbers, signed scans, and an exit export. Twenty-three awcms_ssk_* tables under FORCE row level security refuse a read or a write outside the actor's scope, and a connection with no actor context reads and writes nothing. The row of an executor is an employment reference; names and employee numbers are copied only into the frozen rounds and letters, and audit rows carry identifiers only.",
  dependencies: [
    "tenant_admin",
    "profile_identity",
    "identity_access",
    "hr_workforce"
  ],
  type: "domain",
  api: {
    openApiPath: "openapi/modules/ssk.openapi.yaml",
    basePath: "/api/v1/ssk"
  },
  // The units and office holders screen (`/admin/ssk-units`) is visible to
  // whoever holds `ssk.units.read`; which controls it shows follows the other
  // `ssk.*` keys it asks for itself, and the API enforces every key again.
  navigation: [
    // The home screen (UI-01, S1/14) lists what waits for the reader, today the
    // approval steps that are theirs to decide. It is visible to whoever holds
    // `ssk.duty_orders.read`; the panel it shows follows `ssk.duty_decisions.approve`.
    {
      labelKey: "admin.layout.nav_ssk_home",
      path: "/admin/ssk-home",
      order: 5,
      requiredPermission: "ssk.duty_orders.read"
    },
    // The agenda screens (S1/08, joined to the server in S1/10) are visible to whoever
    // holds `ssk.agendas.read`; which controls they show follows `create`,
    // `update`, `approve` and `cancel`, and the API enforces every key again.
    {
      labelKey: "admin.layout.nav_ssk_agendas",
      path: "/admin/ssk-agendas",
      order: 10,
      requiredPermission: "ssk.agendas.read"
    },
    // The duty order screens (S1/11, joined to the server of S1/12 in S1/13) are
    // visible to whoever holds `ssk.duty_orders.read`; which controls they show
    // follows `ssk.duty_orders.create` and `update`, the two cost keys and
    // `ssk.duty_submissions.create`, and the API enforces every key again.
    {
      labelKey: "admin.layout.nav_ssk_duty_orders",
      path: "/admin/ssk-duty-orders",
      order: 15,
      requiredPermission: "ssk.duty_orders.read"
    },
    // The approvals screen (UI-07, S1/14, joined to the server in S1/17) shows the
    // queue and the review of one step to whoever holds
    // `ssk.duty_decisions.approve`; the reject control follows `.reject`, and the
    // API enforces every key again.
    {
      labelKey: "admin.layout.nav_ssk_approvals",
      path: "/admin/ssk-approvals",
      order: 17,
      requiredPermission: "ssk.duty_decisions.approve"
    },
    {
      labelKey: "admin.layout.nav_ssk_units",
      path: "/admin/ssk-units",
      order: 20,
      requiredPermission: "ssk.units.read"
    },
    // The shared list of funding sources and account codes (UI-25, issue #260). Whoever
    // holds `ssk.budget_codes.read` reads it; its controls also need
    // `ssk.budget_codes.manage` from the dinas, which the API answers and enforces.
    {
      labelKey: "admin.layout.nav_ssk_budget_codes",
      path: "/admin/ssk-budget-codes",
      order: 25,
      requiredPermission: "ssk.budget_codes.read"
    },
    // The approval flow and letter template screens (S1/05, joined to the server in
    // S1/07) are visible to whoever holds their own `read` key; which controls they
    // show follows `configure` and `publish`, and the API enforces every key again.
    {
      labelKey: "admin.layout.nav_ssk_approval_policies",
      path: "/admin/ssk-approval-policies",
      order: 30,
      requiredPermission: "ssk.approval_policies.read"
    },
    {
      labelKey: "admin.layout.nav_ssk_document_templates",
      path: "/admin/ssk-document-templates",
      order: 40,
      requiredPermission: "ssk.document_templates.read"
    },
    // The document screens (UI-08 and UI-09, S1/18, built against the mock): the
    // duty orders waiting for their letters, the number book, the letters of one
    // order and the print preview. Visible to whoever holds `ssk.documents.read`;
    // which controls they show follows `publish`, `update` and `revoke` once S1/19
    // and S1/20 seed them, and the API enforces every key again.
    {
      labelKey: "admin.layout.nav_ssk_documents",
      path: "/admin/ssk-documents",
      order: 50,
      requiredPermission: "ssk.documents.read"
    }
  ],
  // Only what a guard enforces today (see `SSK_ENFORCED_PERMISSION_KEYS`, kept
  // equal by tests/ssk-permissions.test.ts); sql/9000 and sql/9003 seed the same
  // set. Written as literals so the sensitive-read gate can read them.
  // `requiresMfaEnrolment` is the spec's `mfa_enrolment` (OD-11): the chokepoint
  // refuses an account without an enrolled second factor on these, and on no
  // permission an operator or an employee holds.
  permissions: [
    {
      activityCode: "duty_orders",
      action: "read",
      description: "Membaca ST dan garis waktunya"
    },
    {
      activityCode: "units",
      action: "read",
      description: "Membaca unit dan mencari pegawai"
    },
    {
      activityCode: "units",
      action: "manage",
      requiresMfaEnrolment: true,
      description: "Mengelola unit dan jabatan pegawai"
    },
    {
      activityCode: "office_holders",
      action: "read",
      description: "Membaca register pejabat"
    },
    {
      activityCode: "office_holders",
      action: "assign",
      requiresMfaEnrolment: true,
      description: "Menetapkan pejabat"
    },
    {
      activityCode: "office_holders",
      action: "revoke",
      requiresMfaEnrolment: true,
      description: "Mengakhiri masa jabatan"
    },
    {
      activityCode: "approval_policies",
      action: "read",
      description: "Membaca alur persetujuan"
    },
    {
      activityCode: "approval_policies",
      action: "configure",
      requiresMfaEnrolment: true,
      description: "Menyusun draf alur"
    },
    {
      activityCode: "approval_policies",
      action: "publish",
      requiresMfaEnrolment: true,
      description: "Menerbitkan versi alur"
    },
    {
      activityCode: "document_templates",
      action: "read",
      description: "Membaca templat naskah"
    },
    {
      activityCode: "document_templates",
      action: "configure",
      requiresMfaEnrolment: true,
      description: "Menyusun draf templat"
    },
    {
      activityCode: "document_templates",
      action: "publish",
      requiresMfaEnrolment: true,
      description: "Menerbitkan versi templat"
    },
    {
      activityCode: "budget_codes",
      action: "read",
      description: "Membaca daftar bersama sumber dana dan kode rekening"
    },
    {
      activityCode: "budget_codes",
      action: "manage",
      requiresMfaEnrolment: true,
      description:
        "Mengisi daftar sumber dana dan kode rekening (hanya lembaga dinas)"
    },
    {
      activityCode: "agendas",
      action: "read",
      description: "Membaca agenda"
    },
    {
      activityCode: "agendas",
      action: "create",
      description: "Membuat agenda"
    },
    {
      activityCode: "agendas",
      action: "update",
      description: "Mengubah draf agenda"
    },
    {
      activityCode: "agendas",
      action: "approve",
      requiresMfaEnrolment: true,
      description: "Mengonfirmasi atau mengembalikan agenda"
    },
    {
      activityCode: "agendas",
      action: "cancel",
      description: "Membatalkan agenda"
    },
    {
      activityCode: "duty_orders",
      action: "create",
      description: "Membuat draf ST"
    },
    {
      activityCode: "duty_orders",
      action: "update",
      description: "Mengubah draf ST"
    },
    {
      activityCode: "duty_orders",
      action: "cancel",
      description: "Membatalkan ST yang belum terbit"
    },
    {
      activityCode: "duty_costs",
      action: "read",
      description: "Membaca rincian biaya"
    },
    {
      activityCode: "duty_costs",
      action: "update",
      description: "Mengubah rincian biaya pada draf"
    },
    {
      activityCode: "duty_submissions",
      action: "create",
      description: "Mengajukan dan mengajukan ulang ST"
    },
    {
      activityCode: "duty_decisions",
      action: "approve",
      requiresMfaEnrolment: true,
      description: "Menyetujui atau mengembalikan"
    },
    {
      activityCode: "duty_decisions",
      action: "reject",
      requiresMfaEnrolment: true,
      description: "Menolak ST"
    },
    {
      activityCode: "documents",
      action: "read",
      description: "Membaca, mencetak, dan mengunduh dokumen"
    },
    {
      activityCode: "documents",
      action: "publish",
      description: "Menerbitkan dokumen dan memakai nomor"
    },
    {
      activityCode: "documents",
      action: "update",
      description: "Mengunggah pindaian bertanda tangan"
    },
    {
      activityCode: "documents",
      action: "revoke",
      requiresMfaEnrolment: true,
      description: "Mencabut dokumen terbit"
    }
  ],
  // Retention: the sixteen tables answer in `BOUNDED_BY_DESIGN`
  // (scripts/data-lifecycle-table-coverage-check.ts), because nothing may purge
  // them until the owner decides the retention schedule (OD-09). The staff
  // positions table is answered by the subject data entry below and holds a
  // reference list the administrator edits at the database level for now.
  // The scan of uploaded signed scans (S1/21). Manual until the owner chooses a scanner
  // product (OD-26): with no scanner configured the job only rejects files that fail the
  // structural pre-check and reports the rest as held, so a timer would do nothing
  // useful. When a product is chosen, the schedule is a one-line change here.
  jobs: [
    {
      command: "bun run ssk:export",
      schedule: {
        mode: "manual",
        because:
          "The exit export (EXIT-001, issue S1/24) is run by an operator, for one tenant, into a new folder that is then handed over or tested; it is never periodic, and a timer would pile up confidential copies of the whole tenant."
      },
      purpose:
        "Write the exit export of one tenant (`--tenant-id`, `--operator-id`, `--out`): a CSV per table, a JSON file per frozen snapshot, the clean signed originals byte for byte, a manifest and a `SHA256SUMS` list, into a folder that must not exist. Carries the costs and the full employee numbers (ADR-SSK-0016); the staff positions are not readable by its role and stay out. Refuses an operator id that is not an active user of the tenant. Reads in one repeatable-read, read-only transaction; verifies the folder before it gets its final name; audits its start and its end with the operator's id.",
      recommendedSchedule:
        "manually by an operator: before Gate 15 as the EXIT-001 test, then on the owner's schedule for an off-host copy",
      environmentNotes:
        "Runs as its own role `awcms_ssk_export` (`sql/9027`: column-level SELECT on the exported tables, insert of its own audit rows), connected through SSK_EXPORT_DATABASE_URL with no fallback, and refuses to start next to a shared login. The role ships NOLOGIN: the operator gives it a login for one run and takes it back right after, and never writes that connection string into the env file the other services read. Reads the signed originals from the private store of the application (SSK_FILE_STORE_*), with a pair of keys that only reads when that store is a bucket. Writes under `--out` only; the folder is confidential as a whole and belongs on an encrypted volume. Runs from the `awcms-jobs` image; the `runtime` image does not carry `scripts/`.",
      safeInOfflineLan: true
    },
    {
      command: "bun run ssk:files:scan",
      schedule: {
        mode: "manual",
        because:
          "No scanner is installed yet (ADR-SSK-0008: a ClamAV daemon on our own server, a step of the owner). Without one the job can only reject files that fail the structural pre-check and report the others as held in quarantine, so a timer would repeat that for nothing. The owner schedules it, every few minutes, once the daemon runs."
      },
      purpose:
        "Examine every pending signed scan of every active tenant: read the bytes from the private store, check the fingerprint and the type from content, refuse scripts, launch actions, embedded files and encryption, then ask the scanner. A clean file supersedes the older live files of its document and moves the document from `issued` to `signed` in the same transaction, and with an ST its duty order; a bad or changed file is `rejected`; a file that is not in the store, or that the scanner cannot judge, stays `pending`, never served. Fails closed: with no private store configured the run fails and touches nothing; with no scanner, or one that is down or whose signatures are too old, no file turns clean and the run is `partial`. Idempotent: a file already judged is absent from the next scan.",
      recommendedSchedule:
        "manually by an operator until the scanner is installed (ADR-SSK-0008); then every 1-5 minutes via cron/systemd timer",
      environmentNotes:
        "Runs as `awcms_worker` (column grants in `sql/9025`, `sql/9027` and `sql/9034`: SELECT on what the scan reads of the files, documents and duty orders, UPDATE on four result columns of a file and on the status of a document and of a duty order). Reads the private store the application writes to (SSK_FILE_STORE_*): a bucket, with a pair of keys that only reads, or a directory on a shared volume. The scanner is a ClamAV daemon named by SSK_CLAMD_HOST, with SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS as the age limit of its signatures; it is called outside any database transaction, and `ops/ssk/clamav.override.yaml` runs it next to the jobs. Runs from the `awcms-jobs` image; the `runtime` image does not carry `scripts/`.",
      safeInOfflineLan: true
    },
    {
      command: "bun run ssk:metrics:check",
      schedule: { mode: "cron", expression: "*/5 * * * *", backlog: "bounded" },
      purpose:
        "Read the S1 operating signals of every active tenant (an approval step open past its limit, a signed scan still pending, an old domain event delivery, refused reads in a burst, a number ledger that disagrees with the letters), judge them against the limits of the system design, log one warning per signal past its limit and end `partial` with a non-zero exit code. Read-only; the numbers become `job_run_item_count` gauges through the platform metrics port. Carries no name, employee number or user id. Idempotent and bounded: a handful of aggregate queries in one read-only snapshot.",
      recommendedSchedule:
        'Every 5 minutes via cron/systemd timer, with the exit code or the `job_run_total{status="partial"}` signal wired to an alert channel the operator chooses (none is configured by this repository).',
      environmentNotes:
        "Runs as `awcms_worker` on the column grants of `sql/9027` and the worker's existing privileges on the audit trail and the domain event deliveries. Sends no message. Runs from the `awcms-jobs` image; the `runtime` image does not carry `scripts/`.",
      safeInOfflineLan: true
    }
  ],
  subjectData: [
    stampOnly({
      key: "units",
      tableName: "awcms_ssk_units",
      rationale:
        "Organisational structure; the only link to a person is the created_by stamp, which anonymising the identity already severs."
    }),
    {
      key: "ssk.office_holders",
      tableName: "awcms_ssk_office_holders",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [
        { column: "tenant_user_id", references: "tenant_user" },
        { column: "created_by", references: "tenant_user" }
      ],
      exportable: true,
      erasure: "retain_under_obligation",
      rationale:
        "Records which login held which office, in which capacity, under which decree: the basis on which a duty letter was approved. It is kept as the administrative record of that authority; the retention period is the owner's decision (OD-09). The decree reference is an administrative identifier, not free text about a person."
    },
    stampOnly({
      key: "unit_service_areas",
      tableName: "awcms_ssk_unit_service_areas",
      rationale:
        "The villages a unit serves; the only link to a person is the created_by stamp, which anonymising the identity already severs."
    }),
    versionedRecord({
      key: "approval_policies",
      tableName: "awcms_ssk_approval_policies",
      rationale:
        "A version of the approval flow of an organisation level; the only links to a person are the drafter and the publisher stamps, which anonymising the identity already severs."
    }),
    versionedRecord({
      key: "document_templates",
      tableName: "awcms_ssk_document_templates",
      rationale:
        "A version of a letter template (structured blocks, never a name); the only links to a person are the drafter and the publisher stamps, which anonymising the identity already severs."
    }),
    stampOnly({
      key: "budget_codes",
      tableName: "awcms_ssk_budget_codes",
      rationale:
        "The funding sources and account codes every institution picks from; the only link to a person is the created_by stamp, which anonymising the identity already severs."
    }),
    {
      key: "ssk.logos",
      tableName: "awcms_ssk_logos",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [
        { column: "created_by", references: "tenant_user" },
        { column: "retired_by", references: "tenant_user" }
      ],
      exportable: false,
      erasure: "severed_with_subject_row",
      rationale:
        "The logos printed on the letterhead: pictures of offices, never of a person; the only links to a person are the stamps of who uploaded and who replaced one, which anonymising the identity already severs."
    },
    stampOnly({
      key: "agendas",
      tableName: "awcms_ssk_agendas",
      rationale:
        "Planned activities; the only link to a person is the created_by stamp."
    }),
    stampOnly({
      key: "agenda_events",
      tableName: "awcms_ssk_agenda_events",
      rationale:
        "Append-only status history of an agenda; the only link to a person is the created_by stamp."
    }),
    stampOnly({
      key: "duty_orders",
      tableName: "awcms_ssk_duty_orders",
      rationale:
        "The duty order itself holds task text and dates; executors are in duty_order_members. The only link to a person is the created_by stamp."
    }),
    {
      key: "ssk.duty_order_members",
      tableName: "awcms_ssk_duty_order_members",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [],
      subjectVia: {
        column: "employment_id",
        parentKey: "hr_workforce.employments",
        parentColumns: ["profile_id"]
      },
      exportable: true,
      erasure: "retain_under_obligation",
      rationale:
        "Who was assigned to a duty order. The row reaches the person through the employment (never a copy of a name), so the employee's own assignments are part of their export and another person's are not. Retained as the administrative record of an issued duty letter; erasure does not follow the join, and the anonymised profile makes the record resolve to nobody."
    },
    stampOnly({
      key: "duty_order_destinations",
      tableName: "awcms_ssk_duty_order_destinations",
      rationale:
        "The places of a duty order and the days spent there; a place is an organisation or a village, never a person. The only link to a person is the created_by stamp."
    }),
    stampOnly({
      key: "duty_order_cost_lines",
      tableName: "awcms_ssk_duty_order_cost_lines",
      rationale:
        "The cost lines of a duty order (volume, unit price and the computed amount). A line may name an executor by a member id of the same order, which reaches the person only through the employment (never a copy of a name); the stamp is the only direct link to a person. Readable only with a cost permission."
    }),
    {
      key: "ssk.staff_positions",
      tableName: "awcms_ssk_staff_positions",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [],
      subjectVia: {
        column: "employment_id",
        parentKey: "hr_workforce.employments",
        parentColumns: ["profile_id"]
      },
      exportable: true,
      erasure: "retain_under_obligation",
      rationale:
        "The rank, position and travel class an employee held over a period, kept so a letter can show them as of its date. The row reaches the person through the employment, so the employee's own history is part of their export. The `created_by` and `voided_by` stamps name the administrator who recorded or withdrew an entry and are not followed: they would put other people's history in that administrator's export. Retained as the administrative record behind issued duty letters; the retention period is the owner's decision (OD-09)."
    },
    stampOnly({
      key: "duty_order_rounds",
      tableName: "awcms_ssk_duty_order_rounds",
      rationale:
        "Append-only record of a submission (content hash and policy); the only link to a person is the created_by stamp."
    }),
    {
      key: "ssk.duty_order_round_parts",
      tableName: "awcms_ssk_duty_order_round_parts",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [{ column: "created_by", references: "tenant_user" }],
      exportable: false,
      erasure: "retain_under_obligation",
      rationale:
        "What a round keeps apart from its masked snapshot: the full employee numbers of the executors and the cost lines, each read only with its own permission (REQ-034, REQ-035). It is the frozen content the round's hash covers, so it is evidence and retained with the round; it is not part of a portability export because it is administrative content of a letter, not the person's own data. The link to a person is the created_by stamp (the submitter). The retention period is the owner's decision (OD-09)."
    },
    stampOnly({
      key: "approval_steps",
      tableName: "awcms_ssk_approval_steps",
      rationale:
        "Approval steps name an office role and a unit, not a person; the only link to a person is the created_by stamp."
    }),
    {
      key: "ssk.approval_decisions",
      tableName: "awcms_ssk_approval_decisions",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [
        { column: "decided_by", references: "tenant_user" },
        { column: "created_by", references: "tenant_user" }
      ],
      exportable: true,
      erasure: "retain_under_obligation",
      rationale:
        "Who decided what, in which office, on which content hash: the evidence that a duty letter was approved. Append-only by privilege and trigger and kept with the letter; the retention period is the owner's decision (OD-09). The free-text reason is the decider's own words about a duty order and is exported with the row."
    },
    {
      key: "ssk.documents",
      tableName: "awcms_ssk_documents",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [
        { column: "created_by", references: "tenant_user" },
        { column: "revoked_by", references: "tenant_user" }
      ],
      exportable: false,
      erasure: "retain_under_obligation",
      rationale:
        "Issued letters are administrative records; the content snapshot may name the executors and is a signed or numbered document, so it is retained and not part of a portability export. The links to a person are the created_by stamp (the issuer) and the revoked_by stamp (the final approver who revoked it). The retention period is the owner's decision (OD-09)."
    },
    stampOnly({
      key: "number_sequences",
      tableName: "awcms_ssk_number_sequences",
      rationale:
        "A counter per unit, document type and year; the only link to a person is the created_by stamp. It is retained, never purged: its last value is what keeps the numbers gap-free."
    }),
    {
      key: "ssk.document_numbers",
      tableName: "awcms_ssk_document_numbers",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [{ column: "created_by", references: "tenant_user" }],
      exportable: false,
      erasure: "retain_under_obligation",
      rationale:
        "The number book: every number ever used, void ones with the reason a document was revoked. A number is never reused or deleted (REQ-024), so the row is retained under the numbering obligation and is not part of a portability export. The link to a person is the created_by stamp (the issuer). The retention period is the owner's decision (OD-09)."
    },
    {
      key: "ssk.document_files",
      tableName: "awcms_ssk_document_files",
      ownerModuleKey: SSK_MODULE_KEY,
      subjectColumns: [{ column: "created_by", references: "tenant_user" }],
      exportable: false,
      erasure: "retain_under_obligation",
      rationale:
        "Metadata of the scan of a signed document: the SHA-256, the size, the scan result and a random key to a private object. The object holds names, employee numbers and signatures, so it is retained with the document it proves and is not part of a portability export; the metadata names nobody but the uploader (the created_by stamp). The retention period is the owner's decision (OD-09)."
    }
  ]
});
