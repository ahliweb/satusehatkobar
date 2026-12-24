/**
 * The history of `bun run ssk:load --history <n>` (issue #307, NFR-01): finished duty
 * orders of the past year, so the reads meet the volume of a database in use.
 * `docs/ssk/system-design.md` section 6 counts 4,000 orders a year.
 *
 * Each one is a copy of an order that the run wrote and issued through the API, with the
 * rounds, steps, decisions, letters and numbers that hang on it. A copy gets one of the
 * employees as its writer, four executors, a signed scan, costs for every second one and
 * an agenda for three of five. The triggers and foreign keys rest while the rows are
 * written, because the guards of the write path judge live work; every CHECK, UNIQUE and
 * EXCLUDE constraint still holds.
 */

export type HistoryShare = {
  unitId: string;
  copies: number;
  /** The accounts that wrote the copies, in turn. */
  writers: readonly string[];
};

type CopiedTable = {
  table: string;
  /** How a row `x` belongs to the order `h.source_id`. */
  belongs: string;
  /** The ids that change with the copy: the row's own and those of other copied rows. */
  ids: readonly string[];
  /** What else differs in the copy, as arguments of `jsonb_build_object`. */
  differs?: string;
};

const COPIED: readonly CopiedTable[] = [
  {
    table: "awcms_ssk_duty_orders",
    belongs: "x.id = h.source_id",
    ids: ["id"],
    differs: `
      'tracking_code', x.tracking_code || '-' || h.copy, 'title', x.title || ' salinan ' || h.copy,
      'starts_on', h.day, 'ends_on', h.day + 1, 'status', 'signed', 'has_cost', h.has_cost,
      'agenda_id', h.agenda_id, 'agenda_snapshot', CASE WHEN h.agenda_id IS NOT NULL THEN
        jsonb_build_object('title', 'Kegiatan Contoh', 'startsAt', h.day::timestamptz,
                           'endsAt', h.day::timestamptz + interval '8 hours') END,
      'created_by', h.writer`
  },
  {
    table: "awcms_ssk_duty_order_destinations",
    belongs: "x.duty_order_id = h.source_id",
    ids: ["id", "duty_order_id"],
    differs: "'arrive_on', h.day, 'leave_on', h.day + 1"
  },
  {
    table: "awcms_ssk_duty_order_rounds",
    belongs: "x.duty_order_id = h.source_id",
    ids: ["id", "duty_order_id"]
  },
  {
    table: "awcms_ssk_duty_order_round_parts",
    belongs: "x.duty_order_id = h.source_id",
    ids: ["id", "duty_order_id", "round_id"]
  },
  {
    table: "awcms_ssk_approval_steps",
    belongs: "x.duty_order_id = h.source_id",
    ids: ["id", "duty_order_id", "round_id"],
    differs: "'opened_at', x.opened_at - h.age"
  },
  {
    table: "awcms_ssk_approval_decisions",
    belongs: `x.round_id IN (
      SELECT r.id FROM awcms_ssk_duty_order_rounds r WHERE r.duty_order_id = h.source_id)`,
    ids: ["id", "round_id", "step_id"]
  },
  {
    table: "awcms_ssk_document_numbers",
    belongs: `x.id IN (
      SELECT d.number_id FROM awcms_ssk_documents d WHERE d.duty_order_id = h.source_id)`,
    ids: ["id"],
    // Above every number that the API gave out: an institution writes at most 500 orders.
    differs: `
      'value', 1000 + h.copy,
      'formatted', 'CONTOH/' || (1000 + h.copy) || '/' || left(h.unit_id::text, 8)`
  },
  {
    table: "awcms_ssk_documents",
    belongs: "x.duty_order_id = h.source_id",
    ids: ["id", "duty_order_id", "round_id", "number_id"],
    differs: "'status', 'signed', 'dated_on', h.day"
  }
];

const WRITTEN = [
  "awcms_ssk_agendas",
  "awcms_ssk_agenda_events",
  "awcms_ssk_duty_order_members",
  "awcms_ssk_duty_order_cost_lines",
  "awcms_ssk_document_files"
];

/** Writes the copies and has PostgreSQL look at the tables that grew, as autovacuum would. */
export async function growHistory(
  sql: Bun.SQL,
  shares: readonly HistoryShare[]
): Promise<void> {
  const writers = shares.flatMap((share) =>
    share.writers.map((id) => ({ unitId: share.unitId, id }))
  );

  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = replica`;
    // The same id for the same row and copy, wherever it is named.
    await tx`
      CREATE OR REPLACE FUNCTION pg_temp.copy_id(id uuid, copy int) RETURNS uuid
      LANGUAGE sql IMMUTABLE RETURN md5(id::text || ':' || copy)::uuid
    `;
    await tx`
      CREATE TEMP TABLE history ON COMMIT DROP AS
      WITH share AS (
        SELECT * FROM unnest(
          ${shares.map((share) => share.unitId)}::uuid[],
          ${shares.map((share) => share.copies)}::int[]
        ) AS s (unit_id, copies)
      ), source AS (
        SELECT d.id, d.tenant_id, d.unit_id, d.created_at,
               row_number() OVER (PARTITION BY d.unit_id ORDER BY d.created_at) - 1 AS nth,
               count(*) OVER (PARTITION BY d.unit_id) AS total
        FROM awcms_ssk_duty_orders d
        JOIN share s ON s.unit_id = d.unit_id
        WHERE d.status = 'issued'
      ), writer AS (
        SELECT w.unit_id, w.id,
               row_number() OVER (PARTITION BY w.unit_id ORDER BY w.id) - 1 AS nth,
               count(*) OVER (PARTITION BY w.unit_id) AS total
        FROM unnest(
          ${writers.map((writer) => writer.unitId)}::uuid[],
          ${writers.map((writer) => writer.id)}::uuid[]
        ) AS w (unit_id, id)
      )
      SELECT d.id AS source_id, d.tenant_id, d.unit_id, n AS copy, w.id AS writer,
             pg_temp.copy_id(d.id, n) AS id,
             CASE WHEN n % 5 < 3 THEN pg_temp.copy_id(d.id, -1 - n) END AS agenda_id,
             n % 2 = 0 AS has_cost,
             current_date - n * 7919 % 365 AS day,
             d.created_at - (now() - make_interval(days => n * 7919 % 365 + 7, secs => n)) AS age
      FROM share s
      CROSS JOIN LATERAL generate_series(0, s.copies - 1) AS n
      JOIN source d ON d.unit_id = s.unit_id AND d.nth = n % d.total
      JOIN writer w ON w.unit_id = s.unit_id AND w.nth = n % w.total
    `;
    await tx`ANALYZE history`;

    for (const { table, belongs, ids, differs } of COPIED) {
      const changed = [
        ...ids.map((id) => `'${id}', pg_temp.copy_id(x.${id}, h.copy)`),
        "'created_at', x.created_at - h.age",
        ...(differs ? [differs] : [])
      ].join(", ");

      await tx.unsafe(`
        INSERT INTO ${table}
        SELECT c.*
        FROM history h
        JOIN ${table} x ON ${belongs}
        CROSS JOIN LATERAL jsonb_populate_record(x, jsonb_build_object(${changed})) AS c
      `);
    }

    await tx`
      INSERT INTO awcms_ssk_agendas
        (id, tenant_id, unit_id, title, starts_at, ends_at, location_text, status, row_version,
         created_at, created_by)
      SELECT agenda_id, tenant_id, unit_id, 'Kegiatan Contoh salinan ' || copy, day,
             day::timestamptz + interval '8 hours', 'Aula Contoh', 'confirmed', 3,
             day::timestamptz - interval '9 days', writer
      FROM history WHERE agenda_id IS NOT NULL
    `;
    await tx`
      INSERT INTO awcms_ssk_agenda_events
        (tenant_id, agenda_id, from_status, to_status, created_at, created_by)
      SELECT h.tenant_id, h.agenda_id, e.before, e.after,
             h.day::timestamptz - interval '9 days' + make_interval(hours => e.n), h.writer
      FROM history h
      CROSS JOIN (VALUES (0, NULL, 'draft'), (1, 'draft', 'proposed'), (2, 'proposed', 'confirmed'))
        AS e (n, before, after)
      WHERE h.agenda_id IS NOT NULL
    `;
    await tx`
      WITH staff AS (
        SELECT u.id AS unit_id, t.employment_id,
               row_number() OVER (PARTITION BY u.id ORDER BY t.employment_id) - 1 AS nth,
               count(*) OVER (PARTITION BY u.id) AS total
        FROM awcms_ssk_units u
        JOIN awcms_hr_employment_terms t
          ON t.tenant_id = u.tenant_id AND t.office_id = u.office_id
      )
      INSERT INTO awcms_ssk_duty_order_members
        (id, tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_at, created_by)
      SELECT pg_temp.copy_id(h.id, m), h.tenant_id, h.id, s.employment_id, m = 1, m,
             now(), h.writer
      FROM history h
      CROSS JOIN generate_series(1, 4) AS m
      JOIN staff s ON s.unit_id = h.unit_id AND s.nth = (h.copy + m) % s.total
    `;
    // Two lines for each of the four.
    await tx`
      INSERT INTO awcms_ssk_duty_order_cost_lines
        (tenant_id, duty_order_id, line_no, member_id, component, funding_source, account_code,
         quantity, unit_label, unit_price, created_by)
      SELECT h.tenant_id, h.id, line, pg_temp.copy_id(h.id, (line + 1) / 2),
             CASE WHEN line % 2 = 1 THEN 'daily_allowance' ELSE 'transport' END,
             'Sumber Contoh', '5.1.02.04.01.0003', 2, 'hari', 150000, h.writer
      FROM history h
      CROSS JOIN generate_series(1, 8) AS line
      WHERE h.has_cost
    `;
    await tx`
      INSERT INTO awcms_ssk_document_files
        (tenant_id, document_id, document_content_sha256, storage_key, file_sha256, byte_size,
         scan_status, created_at, created_by, scanned_at)
      SELECT d.tenant_id, d.id, d.content_sha256, 'ssk/contoh/' || d.id,
             encode(sha256(convert_to(d.id::text, 'UTF8')), 'hex'), 480000,
             'clean', d.created_at, d.created_by, d.created_at
      FROM history h JOIN awcms_ssk_documents d ON d.duty_order_id = h.id
    `;
    await tx`
      UPDATE awcms_ssk_number_sequences q SET last_value = n.highest
      FROM (
        SELECT sequence_id, max(value) AS highest FROM awcms_ssk_document_numbers GROUP BY 1
      ) n
      WHERE n.sequence_id = q.id AND n.highest > q.last_value
    `;

    const [row] = (await tx`SELECT count(*)::int AS n FROM history`) as {
      n: number;
    }[];
    const wanted = shares.reduce((sum, share) => sum + share.copies, 0);

    if (row!.n !== wanted) {
      throw new Error(
        `history: ${row!.n} of ${wanted} copies could be made; every institution needs an issued order to copy (--orders-per-lab of at least 6).`
      );
    }
  });

  await sql.unsafe(
    `ANALYZE ${[...COPIED.map((part) => part.table), ...WRITTEN].join(", ")}`
  );
}
