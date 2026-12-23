/**
 * What the exit export carries, table by table (EXIT-001, `docs/ssk/blueprint.md`
 * section 8; issue S1/24).
 *
 * This file is the single source of three things that must never drift apart:
 *
 *   1. the columns the export reads and writes (CSV, plus one JSON file per row for
 *      each `jsonb` column and one picture per row of the logos);
 *   2. the columns `sql/9027`, `sql/9032` and `sql/9033` grant to `awcms_ssk_export`, the
 *      database role the export runs as (ADR-SSK-0016; column-level `SELECT`, so a column
 *      added later is NOT readable until someone lists it here and in a migration);
 *   3. the tables that are NOT exported, each with its reason.
 *
 * `tests/ssk-exit-export.test.ts` and `tests/integration/ssk-export.integration.test.ts`
 * hold this list equal to the migrated database: every `awcms_ssk_*` table is either
 * here or in {@link EXIT_NOT_EXPORTED}, and every column of an exported table is listed.
 * What the background role `awcms_worker` reads is a different, shorter list
 * (`domain/database-grants.ts`).
 *
 * Pure data: no imports, no database, no clock.
 */

export type ExitJsonColumn = {
  column: string;
  /** The folder under `snapshots/` that holds one file per row, named by the row id. */
  directory:
    "documents" | "rounds" | "round-parts" | "duty-order-agendas" | "templates";
};

export type ExitPictureColumn = { column: string; directory: string };

export type ExitTable = {
  table: string;
  /** The columns written to the CSV, in order. Never a `jsonb` or `bytea` column. */
  columns: readonly string[];
  /** The `jsonb` columns, each written as one JSON file per row instead of a CSV cell. */
  json?: readonly ExitJsonColumn[];
  /**
   * The `bytea` column of a picture, written as one file per row instead of a CSV cell
   * (`picturePath` in `domain/exit-export.ts`). Its table records the `media_type` and
   * the `content_sha256` of the picture.
   */
  picture?: ExitPictureColumn;
  /** A total order, so two exports of an unchanged tenant are byte-identical. */
  orderBy: string;
};

const stamp = ["created_at", "created_by"] as const;

export const EXIT_TABLES: readonly ExitTable[] = [
  {
    table: "awcms_ssk_units",
    columns: [
      "id",
      "tenant_id",
      "office_id",
      "institution_office_id",
      "unit_kind",
      "org_level",
      "letter_code",
      "letterhead_address",
      "letterhead_contact",
      "logo_media_id",
      "status",
      ...stamp,
      "row_version",
      "service_area_version"
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_unit_service_areas",
    columns: [
      "id",
      "tenant_id",
      "unit_id",
      "unit_kind",
      "village_code",
      "region_dataset_id",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_office_holders",
    columns: [
      "id",
      "tenant_id",
      "unit_id",
      "role_key",
      "tenant_user_id",
      "capacity",
      "decree_ref",
      "effective_from",
      "effective_to",
      "revoked_at",
      "revoke_reason",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_budget_codes",
    columns: [
      "id",
      "tenant_id",
      "kind",
      "code",
      "name",
      "status",
      ...stamp,
      "row_version"
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_agendas",
    columns: [
      "id",
      "tenant_id",
      "unit_id",
      "title",
      "description",
      "starts_at",
      "ends_at",
      "location_text",
      "region_code",
      "region_dataset_id",
      "status",
      "row_version",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_agenda_events",
    columns: [
      "id",
      "tenant_id",
      "agenda_id",
      "from_status",
      "to_status",
      "reason",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_duty_orders",
    columns: [
      "id",
      "tenant_id",
      "tracking_code",
      "unit_id",
      "agenda_id",
      "title",
      "task_text",
      "basis_text",
      "starts_on",
      "ends_on",
      "depart_from",
      "transport_mode",
      "has_cost",
      "status",
      "current_round",
      "row_version",
      ...stamp,
      "cancel_reason",
      "cancelled_at",
      "cancelled_by"
    ],
    json: [{ column: "agenda_snapshot", directory: "duty-order-agendas" }],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_duty_order_members",
    columns: [
      "id",
      "tenant_id",
      "duty_order_id",
      "employment_id",
      "is_lead",
      "sort_no",
      ...stamp
    ],
    orderBy: "duty_order_id, sort_no, id"
  },
  {
    table: "awcms_ssk_duty_order_destinations",
    columns: [
      "id",
      "tenant_id",
      "duty_order_id",
      "sort_no",
      "place_text",
      "region_code",
      "arrive_on",
      "leave_on",
      ...stamp
    ],
    orderBy: "duty_order_id, sort_no, id"
  },
  {
    // REQ-034 and its written exception: the costs leave with the exit export only.
    table: "awcms_ssk_duty_order_cost_lines",
    columns: [
      "id",
      "tenant_id",
      "duty_order_id",
      "line_no",
      "member_id",
      "component",
      "funding_source",
      "account_code",
      "quantity",
      "unit_label",
      "unit_price",
      "amount",
      ...stamp
    ],
    orderBy: "duty_order_id, line_no, id"
  },
  {
    table: "awcms_ssk_approval_policies",
    columns: [
      "id",
      "tenant_id",
      "org_level",
      "version",
      "status",
      "effective_from",
      ...stamp,
      "published_by",
      "published_at"
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_approval_policy_steps",
    columns: [
      "id",
      "tenant_id",
      "policy_id",
      "step_no",
      "role_key",
      "unit_source",
      "condition",
      "is_final",
      "max_wait_work_days"
    ],
    orderBy: "policy_id, step_no, id"
  },
  {
    table: "awcms_ssk_duty_order_rounds",
    columns: [
      "id",
      "tenant_id",
      "duty_order_id",
      "round_no",
      "policy_id",
      "content_sha256",
      ...stamp,
      "changed_sections"
    ],
    json: [{ column: "snapshot", directory: "rounds" }],
    orderBy: "duty_order_id, round_no, id"
  },
  {
    // The costs and the full employee numbers of a round (REQ-034, REQ-035). With the
    // snapshot above they give back the content whose SHA-256 the round records.
    table: "awcms_ssk_duty_order_round_parts",
    columns: [
      "id",
      "tenant_id",
      "round_id",
      "duty_order_id",
      "part_kind",
      ...stamp
    ],
    json: [{ column: "content", directory: "round-parts" }],
    orderBy: "round_id, part_kind, id"
  },
  {
    table: "awcms_ssk_approval_steps",
    columns: [
      "id",
      "tenant_id",
      "round_id",
      "duty_order_id",
      "step_no",
      "role_key",
      "unit_id",
      "state",
      "skip_reason",
      "opened_at",
      ...stamp,
      "planned_holder_id"
    ],
    orderBy: "round_id, step_no, id"
  },
  {
    table: "awcms_ssk_approval_decisions",
    columns: [
      "id",
      "tenant_id",
      "round_id",
      "step_id",
      "decided_by",
      "office_holder_id",
      "decision",
      "reason",
      "content_sha256",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_document_templates",
    columns: [
      "id",
      "tenant_id",
      "document_type",
      "version",
      "status",
      "legal_basis",
      "signer_title",
      "effective_from",
      ...stamp,
      "published_by",
      "published_at"
    ],
    json: [{ column: "body", directory: "templates" }],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_number_sequences",
    columns: [
      "id",
      "tenant_id",
      "unit_id",
      "document_type",
      "year",
      "last_value",
      "pattern",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_document_numbers",
    columns: [
      "id",
      "tenant_id",
      "sequence_id",
      "unit_id",
      "value",
      "formatted",
      "status",
      "void_reason",
      "voided_at",
      ...stamp
    ],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_documents",
    columns: [
      "id",
      "tenant_id",
      "duty_order_id",
      "round_id",
      "document_type",
      "member_id",
      "number_id",
      "template_id",
      "content_sha256",
      "dated_on",
      "issuance_mode",
      "verification_code",
      "status",
      "revoke_reason",
      ...stamp,
      "revoked_by",
      "revoked_at"
    ],
    json: [{ column: "content_snapshot", directory: "documents" }],
    orderBy: "created_at, id"
  },
  {
    table: "awcms_ssk_document_files",
    columns: [
      "id",
      "tenant_id",
      "document_id",
      "document_content_sha256",
      "storage_key",
      "file_sha256",
      "byte_size",
      "file_kind",
      "scan_status",
      "superseded_at",
      ...stamp,
      "scanned_at",
      "scan_reason"
    ],
    orderBy: "created_at, id"
  },
  {
    // Ended logos too: a letter names the logos it was issued with (ADR-SSK-0017).
    table: "awcms_ssk_logos",
    columns: [
      "id",
      "tenant_id",
      "unit_id",
      "media_type",
      "width_px",
      "height_px",
      "content_sha256",
      ...stamp,
      "retired_at",
      "retired_by"
    ],
    picture: { column: "content", directory: "logos" },
    orderBy: "created_at, id"
  }
];

/**
 * The `awcms_ssk_*` tables the export does not read, each with the reason. The role
 * that runs the export holds no privilege on them (`sql/9027` grants nothing), and
 * `tests/integration/ssk-export-role.integration.test.ts` proves it.
 */
export const EXIT_NOT_EXPORTED: Readonly<Record<string, string>> = {
  awcms_ssk_staff_positions:
    "Personal reference data (rank, position and travel class per employment); the letters carry what they printed. Not in the EXIT-001 list of data to carry."
};

export const EXIT_TABLE_NAMES: readonly string[] = EXIT_TABLES.map(
  (entry) => entry.table
);

/** Every column the export may read from a table: those of the CSV, the JSON files and the pictures. */
export function exitReadableColumns(table: ExitTable): readonly string[] {
  return [
    ...table.columns,
    ...(table.json ?? []).map((json) => json.column),
    ...(table.picture ? [table.picture.column] : [])
  ];
}
