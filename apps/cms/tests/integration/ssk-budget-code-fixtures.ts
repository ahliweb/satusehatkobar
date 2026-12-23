/**
 * Puts codes on the shared list of funding sources and account codes (REQ-079), so that
 * a test can write a cost line: the database takes a line only with codes of the list.
 *
 * Works on the superuser connection and inside a transaction alike. Synthetic data only.
 */
export async function seedBudgetCodes(
  sql: Bun.SQL,
  input: {
    tenantId: string;
    createdBy: string;
    fundingSources?: readonly string[];
    accountCodes?: readonly string[];
  }
): Promise<void> {
  const entries = [
    ...(input.fundingSources ?? []).map((code) => ["funding_source", code]),
    ...(input.accountCodes ?? []).map((code) => ["account_code", code])
  ];

  for (const [kind, code] of entries) {
    await sql`
      INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
      VALUES (${input.tenantId}, ${kind!}, ${code!}, ${`Keterangan ${code}`},
              ${input.createdBy}::uuid)
    `;
  }
}
