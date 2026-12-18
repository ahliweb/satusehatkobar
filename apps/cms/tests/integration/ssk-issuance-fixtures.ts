/**
 * Fixtures of the number book of Satu Sehat Kobar (`sql/9020`, issue S1/19). A
 * document names its number by foreign key, so a test that inserts a document
 * directly needs a real number: this takes the next one of the series of the
 * order's unit, the way the application does, and returns its id.
 *
 * Works on the superuser connection and inside a transaction alike. Synthetic data
 * only: the written number starts with `CONTOH/`.
 */

/**
 * The counter and its number are written in one transaction: the series closes at
 * commit (`awcms_ssk_number_sequences_closed_check`), so a counter without its number
 * is refused. A caller already inside a transaction (it has `savepoint`) joins it.
 */
export async function seedDocumentNumber(
  sql: Bun.SQL,
  input: SeedNumberInput
): Promise<string> {
  if (typeof (sql as { savepoint?: unknown }).savepoint === "function") {
    return writeNumber(sql, input);
  }

  return sql.begin((tx) => writeNumber(tx, input));
}

type SeedNumberInput = {
  tenantId: string;
  unitId: string;
  createdBy: string;
  documentType?: "st" | "spd";
  year?: number;
};

async function writeNumber(
  sql: Bun.SQL,
  input: SeedNumberInput
): Promise<string> {
  const documentType = input.documentType ?? "st";
  const year = input.year ?? 2027;
  const pattern = "CONTOH/{seq}/{year}";
  const sequence = (await sql`
    INSERT INTO awcms_ssk_number_sequences
      (tenant_id, unit_id, document_type, year, last_value, pattern, created_by)
    VALUES (${input.tenantId}, ${input.unitId}::uuid, ${documentType}, ${year}, 1,
            ${pattern}, ${input.createdBy}::uuid)
    ON CONFLICT (tenant_id, unit_id, document_type, year)
    DO UPDATE SET last_value = awcms_ssk_number_sequences.last_value + 1
    RETURNING id, last_value
  `) as { id: string; last_value: number }[];
  const row = sequence[0]!;
  const formatted = `CONTOH/${documentType}/${input.unitId.slice(0, 8)}/${row.last_value}/${year}`;
  const number = (await sql`
    INSERT INTO awcms_ssk_document_numbers
      (tenant_id, sequence_id, unit_id, value, formatted, created_by)
    VALUES (${input.tenantId}, ${row.id}::uuid, ${input.unitId}::uuid,
            ${row.last_value}, ${formatted}, ${input.createdBy}::uuid)
    RETURNING id
  `) as { id: string }[];

  return number[0]!.id;
}
