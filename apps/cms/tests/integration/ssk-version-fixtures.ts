/**
 * Fixtures of the versioned records of Satu Sehat Kobar (approval flows and letter
 * templates, `sql/9007`). A round names the flow version it was submitted under and
 * a document names the template version it was issued with, both by foreign key
 * since S1/06, so a test that inserts a round or a document needs a real version.
 *
 * Written with the superuser connection (no row level security), but the guard
 * triggers still fire, so the rows are lawful ones: a draft, then published by a
 * second person. Synthetic data only.
 */

type AdminSql = Bun.SQL;

/** One final approver step: the smallest flow the publication check accepts. */
const ONE_STEP_FLOW = [
  { stepNo: 1, roleKey: "final_approver", unitSource: "institution" }
] as const;

export async function seedPublishedPolicy(
  sql: AdminSql,
  input: {
    tenantId: string;
    drafter: string;
    publisher: string;
    orgLevel?: string;
    effectiveFrom?: string;
    /** The steps of the flow, in order; the last one must be the final one. Default: one final approver step. */
    steps?: readonly {
      roleKey: string;
      unitSource: string;
      condition: string;
    }[];
  }
): Promise<string> {
  const orgLevel = input.orgLevel ?? "dinas";
  const flow =
    input.steps ??
    ONE_STEP_FLOW.map((step) => ({
      roleKey: step.roleKey,
      unitSource: step.unitSource,
      condition: "always"
    }));
  const rows = (await sql`
    INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
    SELECT ${input.tenantId}, ${orgLevel}, coalesce(max(version), 0) + 1, ${input.drafter}::uuid
    FROM awcms_ssk_approval_policies
    WHERE tenant_id = ${input.tenantId} AND org_level = ${orgLevel}
    RETURNING id
  `) as { id: string }[];
  const id = rows[0]!.id;

  for (const [index, step] of flow.entries()) {
    await sql`
      INSERT INTO awcms_ssk_approval_policy_steps
        (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
      VALUES (${input.tenantId}, ${id}, ${index + 1}, ${step.roleKey}, ${step.unitSource},
              ${step.condition}, ${index === flow.length - 1})
    `;
  }

  await sql`
    UPDATE awcms_ssk_approval_policies
    SET status = 'published', effective_from = ${input.effectiveFrom ?? "2027-01-01"}::date,
        published_by = ${input.publisher}::uuid, published_at = now()
    WHERE tenant_id = ${input.tenantId} AND id = ${id}
  `;

  return id;
}

export async function seedPublishedTemplate(
  sql: AdminSql,
  input: {
    tenantId: string;
    drafter: string;
    publisher: string;
    documentType?: string;
    effectiveFrom?: string;
    /** The blocks of the template; default: a heading and the number. */
    blocks?: readonly Record<string, unknown>[];
    signerTitle?: string | null;
  }
): Promise<string> {
  const documentType = input.documentType ?? "st";
  const blocks = input.blocks ?? [
    { kind: "heading", text: "Surat Tugas" },
    { kind: "field", placeholder: "document.number" }
  ];
  const rows = (await sql`
    INSERT INTO awcms_ssk_document_templates
      (tenant_id, document_type, version, body, legal_basis, signer_title, created_by)
    SELECT ${input.tenantId}, ${documentType}, coalesce(max(version), 0) + 1,
           ${blocks}::jsonb, 'Dasar Hukum Contoh', ${input.signerTitle ?? null},
           ${input.drafter}::uuid
    FROM awcms_ssk_document_templates
    WHERE tenant_id = ${input.tenantId} AND document_type = ${documentType}
    RETURNING id
  `) as { id: string }[];
  const id = rows[0]!.id;

  await sql`
    UPDATE awcms_ssk_document_templates
    SET status = 'published', effective_from = ${input.effectiveFrom ?? "2027-01-01"}::date,
        published_by = ${input.publisher}::uuid, published_at = now()
    WHERE tenant_id = ${input.tenantId} AND id = ${id}
  `;

  return id;
}
