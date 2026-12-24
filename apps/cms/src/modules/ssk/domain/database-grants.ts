/**
 * Which columns of this module two database roles hold, and nothing else (ADR-SSK-0016,
 * `sql/9027`, `sql/9032` for the shared budget codes, `sql/9033` for the logos, and
 * `sql/9034` for the scan that signs a duty order):
 *
 *   - `awcms_ssk_export`, the role of `bun run ssk:export` only. It reads everything the
 *     exit export carries, costs and full employee numbers included, for one tenant at a
 *     time, and writes nothing but its own audit rows.
 *   - `awcms_worker`, the shared role of the other background jobs. It reads what the
 *     scanner (`ssk:files:scan`) and the metrics (`ssk:metrics:check`) read, and never a
 *     cost, an employee number or the content of a letter.
 *
 * The two lists are apart on purpose: when the export read as `awcms_worker`, a column
 * added to the export was a column added to every job. `tests/ssk-exit-export.test.ts`
 * holds them equal to the text of the migrations, and `scripts/security-readiness.ts` to a
 * database: the migrated one in `tests/integration/ssk-export-role.integration.test.ts`,
 * the deployed one before a release.
 *
 * Pure data: no database, no clock.
 */
import { EXIT_TABLES, exitReadableColumns } from "./exit-tables";

export type ColumnGrants = Readonly<Record<string, readonly string[]>>;

export const SSK_EXPORT_ROLE_NAME = "awcms_ssk_export";

/** `SELECT` columns of the export role: the exported tables, and what it needs to check its two arguments. */
export const SSK_EXPORT_ROLE_READ_COLUMNS: ColumnGrants = {
  ...Object.fromEntries(
    EXIT_TABLES.map((entry) => [entry.table, exitReadableColumns(entry)])
  ),
  // Is the tenant active? (`fetchActiveTenants`)
  awcms_tenants: ["id", "status"],
  // Is the operator an active user of that tenant, not a delegated one? (REQ-036)
  awcms_tenant_users: ["id", "tenant_id", "status", "principal_kind"]
};

/** `INSERT` columns of the export role: what `recordAuditEvents` writes, on the audit trail only. */
export const SSK_EXPORT_ROLE_INSERT_COLUMNS: ColumnGrants = {
  awcms_audit_events: [
    "tenant_id",
    "actor_tenant_user_id",
    "actor_tenant_id",
    "delegated_grant_id",
    "module_key",
    "action",
    "resource_type",
    "resource_id",
    "severity",
    "message",
    "attributes",
    "correlation_id"
  ]
};

/** `SELECT` columns `awcms_worker` holds on the tables of this module. Its `UPDATE` columns are in `sql/9025` and `sql/9034`. */
export const SSK_WORKER_READ_COLUMNS: ColumnGrants = {
  // Metrics: the oldest open step and the waiting limit of its flow.
  awcms_ssk_duty_orders: ["id", "tenant_id", "status", "current_round"],
  awcms_ssk_duty_order_rounds: ["id", "tenant_id", "round_no", "policy_id"],
  awcms_ssk_approval_steps: [
    "tenant_id",
    "round_id",
    "duty_order_id",
    "step_no",
    "state",
    "opened_at"
  ],
  awcms_ssk_approval_policy_steps: [
    "tenant_id",
    "policy_id",
    "step_no",
    "max_wait_work_days"
  ],
  // Metrics: the number book against the documents.
  awcms_ssk_document_numbers: ["id", "tenant_id", "status"],
  // Scanner and metrics. The guard triggers of `sql/9025` and `sql/9034` run as the caller:
  // they read the files of a document, its fingerprint included, and the ST of an order.
  awcms_ssk_documents: [
    "id",
    "tenant_id",
    "number_id",
    "status",
    "duty_order_id",
    "document_type"
  ],
  awcms_ssk_document_files: [
    "id",
    "tenant_id",
    "document_id",
    "document_content_sha256",
    "storage_key",
    "file_sha256",
    "scan_status",
    "superseded_at",
    "created_at"
  ]
};
