/**
 * Issuing and revoking documents (issue S1/19; contract operations `sskDocumentIssue`
 * and `sskDocumentRevoke`; REQ-023 to REQ-026, REQ-028, REQ-049, REQ-050; ALG-002,
 * ALG-004, ALG-009).
 *
 * Issuing is ONE transaction (ALG-004): the order is locked and checked, the
 * templates in force and the signer of the travel orders are found (every refusal
 * that does not need a number comes before the first number is taken), then for the
 * ST and for each executor of an order with a cost: take the next number of the
 * series, freeze the snapshot and its fingerprint, write the document. Last the order
 * moves to `issued`. A failure anywhere rolls the counter back with the rest, so no
 * number is lost, and the database refuses any other way to take or skip one
 * (`sql/9021`).
 *
 * The content is built from the round that was approved (its frozen snapshot and its
 * employee-number part), never from the live order, so a letter shows what was
 * reviewed; only the signer, the letterhead and the template are read today.
 *
 * Revoking is ONE transaction too: the document (and, for an ST, its travel orders
 * and the duty order) is revoked, each number turns void with the same reason, and
 * nothing is deleted. The database requires the revoker to hold the final office of
 * the order's flow today.
 */
import {
  contentSha256,
  type CanonicalValue
} from "../domain/duty-order-snapshot";
import {
  DEFAULT_NUMBER_PATTERNS,
  MAX_INITIALS,
  buildDocumentSnapshot,
  formatDocumentNumber,
  type SnapshotDestinationFacts,
  type SnapshotFacts,
  type SnapshotMemberFacts,
  type TemplateBlockFacts
} from "../domain/document-issue";
import {
  DEFAULT_TRAVEL_ORDER_ISSUER,
  type SnapshotLogo
} from "../domain/letter-forms";
import { roleLabel } from "../domain/ssk-labels";
import {
  wibCalendarDay,
  type SskDocumentType
} from "../domain/version-validation";
import { getDocumentView, type DocumentView } from "./document-directory";
import { readLetterheadLogos } from "./logo-directory";
import { scopePredicate } from "./duty-order-directory";
import { readRoundSteps } from "./duty-order-approval";
import { resolveEffectiveTemplate } from "./document-template-directory";
import {
  EMPLOYED_TODAY,
  NEWER_EMPLOYMENT_FIRST,
  TERM_TODAY
} from "./employment-today";
import type { SskActorContext } from "./ssk-actor-context";
import { POSITION_IN_FORCE } from "./staff-position-rule";

// --- what the database refuses ----------------------------------------------------------

export type IssuanceDbFailure =
  | { kind: "SELF_DECISION" }
  | { kind: "NOT_APPROVED" }
  | { kind: "TEMPLATE_NOT_PUBLISHED" }
  | { kind: "NO_SPD_ISSUER" }
  | { kind: "NOT_OFFICE_HOLDER" }
  | { kind: "REASON_REQUIRED" }
  | { kind: "STATE_CONFLICT" }
  | { kind: "SCOPE_DENIED" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  constraint?: string;
};

/**
 * Reads a PostgreSQL error raised by the issuance guards (`sql/9021`). `null` for any
 * other error, which the caller rethrows. Call it on an error caught around a
 * SAVEPOINT, so the transaction is still usable.
 */
export function classifyIssuanceError(
  error: unknown
): IssuanceDbFailure | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const errno = String(pg.errno ?? "");
  const tag = /\[([A-Z_]+)\]/.exec(pg.message ?? "")?.[1] ?? null;

  switch (tag) {
    case "SELF_DECISION":
      return { kind: "SELF_DECISION" };
    case "ORDER_NOT_APPROVED":
    case "ROUND_MISMATCH":
    case "INVALID_TRANSITION":
    case "ROW_VERSION":
      return { kind: "NOT_APPROVED" };
    case "TEMPLATE_NOT_PUBLISHED":
      return { kind: "TEMPLATE_NOT_PUBLISHED" };
    case "NO_SPD_ISSUER":
      return { kind: "NO_SPD_ISSUER" };
    case "NOT_OFFICE_HOLDER":
      return { kind: "NOT_OFFICE_HOLDER" };
    case "REASON_REQUIRED":
      return { kind: "REASON_REQUIRED" };
    case "STATE_CONFLICT":
    case "DOCUMENT_MISSING":
    case "NUMBER_MISMATCH":
      return { kind: "STATE_CONFLICT" };
    default:
      break;
  }

  // One live ST and one live travel order per executor: the order was issued already.
  if (errno === "23505" && pg.constraint === "awcms_ssk_documents_live_key") {
    return { kind: "STATE_CONFLICT" };
  }

  if (errno === "42501") {
    return { kind: "SCOPE_DENIED" };
  }

  return null;
}

// --- reading what a letter says ---------------------------------------------------------------

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;

  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Json)
    : {};
}

function asList(value: unknown): unknown[] {
  const parsed = typeof value === "string" ? JSON.parse(value) : value;

  return Array.isArray(parsed) ? parsed : [];
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** The year of a number series: this year in Asia/Jakarta, by the clock of the database. */
async function yearInJakarta(tx: Bun.SQL): Promise<number> {
  const rows = (await tx`
    SELECT extract(year FROM (now() AT TIME ZONE 'Asia/Jakarta'))::int AS year
  `) as { year: number }[];

  return rows[0]!.year;
}

type OrderRow = {
  id: string;
  unit_id: string;
  status: string;
  row_version: number;
  has_cost: boolean;
  current_round: number;
  unit_name: string;
  letter_code: string;
  org_level: string;
  institution_office_id: string;
};

async function lockOrder(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<OrderRow | null> {
  const rows = (await tx`
    SELECT d.id, d.unit_id, d.status, d.row_version, d.has_cost,
           d.current_round::int AS current_round, o.office_name AS unit_name,
           u.letter_code, u.org_level, u.institution_office_id
    FROM awcms_ssk_duty_orders d
    JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND ${scopePredicate(tx, ctx)}
    FOR UPDATE OF d
  `) as OrderRow[];

  return rows[0] ?? null;
}

type TemplateInForce = {
  id: string;
  version: number;
  signerTitle: string | null;
  blocks: TemplateBlockFacts[];
};

async function readTemplateInForce(
  tx: Bun.SQL,
  tenantId: string,
  documentType: SskDocumentType,
  datedOn: string
): Promise<TemplateInForce | null> {
  const inForce = await resolveEffectiveTemplate(
    tx,
    tenantId,
    documentType,
    datedOn
  );

  if (!inForce) {
    return null;
  }

  const rows = (await tx`
    SELECT t.id, t.version::int AS version, t.signer_title, t.body
    FROM awcms_ssk_document_templates t
    WHERE t.tenant_id = ${tenantId} AND t.id = ${inForce.id}::uuid
  `) as {
    id: string;
    version: number;
    signer_title: string | null;
    body: unknown;
  }[];
  const row = rows[0];

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    version: row.version,
    signerTitle: row.signer_title,
    blocks: asList(row.body).map((entry) => {
      const block = asRecord(entry);

      return {
        kind: text(block.kind) ?? "",
        text: text(block.text) ?? undefined,
        placeholder: text(block.placeholder) ?? undefined
      };
    })
  };
}

type HolderFacts = {
  holderId: string;
  capacity: string;
  name: string;
  employeeNumber: string | null;
  rankGrade: string | null;
  positionRecorded: boolean;
};

/**
 * The person who holds an office term: the name from the profile, the number from the
 * employment, the rank from the position in force where the person works, which can be
 * another institution (an acting head, TST-078-7). Of two employments it reads the one
 * that decides the access of the account (`ssk-actor-context.ts`).
 */
async function readHolderFacts(
  tx: Bun.SQL,
  tenantId: string,
  holderId: string
): Promise<HolderFacts | null> {
  const rows = (await tx`
    SELECT h.id, h.capacity, p.display_name AS name, e.employee_no,
           sp.rank_grade, sp.id IS NOT NULL AS position_recorded
    FROM awcms_ssk_office_holders h
    JOIN awcms_tenant_users tu
      ON tu.tenant_id = h.tenant_id AND tu.id = h.tenant_user_id
    JOIN awcms_identities i
      ON i.tenant_id = tu.tenant_id AND i.id = tu.identity_id
    JOIN awcms_profiles p
      ON p.tenant_id = i.tenant_id AND p.id = i.profile_id
    LEFT JOIN awcms_hr_employments e
      ON e.tenant_id = h.tenant_id AND e.tenant_user_id = h.tenant_user_id
     AND ${tx.unsafe(EMPLOYED_TODAY)}
    LEFT JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND ${tx.unsafe(TERM_TODAY)}
    LEFT JOIN awcms_ssk_units pu
      ON pu.tenant_id = t.tenant_id AND pu.office_id = t.office_id
    LEFT JOIN awcms_ssk_staff_positions sp
      ON sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
     AND ${tx.unsafe(POSITION_IN_FORCE)}
    WHERE h.tenant_id = ${tenantId} AND h.id = ${holderId}::uuid
    ORDER BY pu.id IS NULL, ${tx.unsafe(NEWER_EMPLOYMENT_FIRST)}
    LIMIT 1
  `) as {
    id: string;
    capacity: string;
    name: string;
    employee_no: string | null;
    rank_grade: string | null;
    position_recorded: boolean;
  }[];
  const row = rows[0];

  return row
    ? {
        holderId: row.id,
        capacity: row.capacity,
        name: row.name,
        employeeNumber: row.employee_no,
        rankGrade: row.rank_grade,
        positionRecorded: row.position_recorded
      }
    : null;
}

/** `Plt.` and `Plh.` go in front of the office they stand in for (ALG-009 item 2). */
function actingPrefix(capacity: string): string {
  if (capacity === "acting_vacant") {
    return "Plt. ";
  }

  return capacity === "acting_absent" ? "Plh. " : "";
}

/** The registered signer of the travel orders of an institution, now: the acting one before the definitive. */
async function findSpdSigner(
  tx: Bun.SQL,
  tenantId: string,
  institutionOfficeId: string
): Promise<string | null> {
  const rows = (await tx`
    SELECT h.id
    FROM awcms_ssk_office_holders h
    JOIN awcms_ssk_units iu ON iu.tenant_id = h.tenant_id AND iu.id = h.unit_id
    WHERE h.tenant_id = ${tenantId} AND iu.office_id = ${institutionOfficeId}::uuid
      AND h.role_key = 'commitment_officer'
      AND h.revoked_at IS NULL AND h.effective_from <= now()
      AND (h.effective_to IS NULL OR h.effective_to > now())
    ORDER BY (h.capacity = 'definitive') ASC, h.effective_from DESC
    LIMIT 1
  `) as { id: string }[];

  return rows[0]?.id ?? null;
}

/** The holder who approved the final step of the round: the signer of the ST. */
async function findStSigner(
  tx: Bun.SQL,
  tenantId: string,
  roundId: string
): Promise<string | null> {
  const rows = (await tx`
    SELECT dd.office_holder_id AS id
    FROM awcms_ssk_approval_decisions dd
    JOIN awcms_ssk_approval_steps s
      ON s.tenant_id = dd.tenant_id AND s.id = dd.step_id
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
     AND ps.step_no = s.step_no
    WHERE dd.tenant_id = ${tenantId} AND s.round_id = ${roundId}::uuid
      AND ps.is_final AND dd.decision = 'approve'
    LIMIT 1
  `) as { id: string }[];

  return rows[0]?.id ?? null;
}

/**
 * The letterhead of the institution: the offices above it and itself, the last three
 * (the government, the department, the institution), then its address and contact, and
 * the logos in force.
 */
async function readLetterhead(
  tx: Bun.SQL,
  tenantId: string,
  institutionOfficeId: string
): Promise<{
  names: string[];
  institutionName: string;
  address: string | null;
  contact: string | null;
  logos: SnapshotLogo[];
}> {
  const chain = (await tx`
    WITH RECURSIVE chain AS (
      SELECT o.id, o.office_name, o.parent_office_id, 1 AS depth
      FROM awcms_offices o
      WHERE o.tenant_id = ${tenantId} AND o.id = ${institutionOfficeId}::uuid
      UNION ALL
      SELECT p.id, p.office_name, p.parent_office_id, c.depth + 1
      FROM awcms_offices p
      JOIN chain c ON p.id = c.parent_office_id
      WHERE p.tenant_id = ${tenantId} AND c.depth < 3
    )
    SELECT office_name FROM chain ORDER BY depth DESC
  `) as { office_name: string }[];
  const unit = (await tx`
    SELECT u.id, u.letterhead_address, u.letterhead_contact
    FROM awcms_ssk_units u
    WHERE u.tenant_id = ${tenantId} AND u.office_id = ${institutionOfficeId}::uuid
  `) as {
    id: string;
    letterhead_address: string | null;
    letterhead_contact: string | null;
  }[];
  const names = chain.map((row) => row.office_name);
  const institutionName = names[names.length - 1] ?? "";

  return {
    names,
    institutionName,
    address: unit[0]?.letterhead_address ?? null,
    contact: unit[0]?.letterhead_contact ?? null,
    logos: await readLetterheadLogos(tx, tenantId, {
      unitId: unit[0]?.id ?? null,
      name: institutionName
    })
  };
}

// --- numbering ----------------------------------------------------------------------------------

type TakenNumber = { id: string; formatted: string };

/**
 * Takes the next number of the series `(unit, type, year)`: ONE statement raises the
 * counter (creating the series at one when it is new) and holds its row until the end
 * of the transaction, so two letter offices issuing together are serialised and never
 * read the same value; the number is then written to the book. The guards of
 * `sql/9021` refuse a number that is not the counter or not the next in order.
 */
async function takeNumber(
  tx: Bun.SQL,
  ctx: SskActorContext,
  order: OrderRow,
  documentType: SskDocumentType,
  year: number
): Promise<TakenNumber> {
  const sequence = (await tx`
    INSERT INTO awcms_ssk_number_sequences
      (tenant_id, unit_id, document_type, year, last_value, pattern, created_by)
    VALUES (${ctx.tenantId}, ${order.unit_id}::uuid, ${documentType}, ${year}, 1,
            ${DEFAULT_NUMBER_PATTERNS[documentType]}, ${ctx.actorId}::uuid)
    ON CONFLICT (tenant_id, unit_id, document_type, year)
    DO UPDATE SET last_value = awcms_ssk_number_sequences.last_value + 1
    RETURNING id, last_value, pattern
  `) as { id: string; last_value: number; pattern: string }[];
  const row = sequence[0]!;
  const formatted = formatDocumentNumber(row.pattern, {
    seq: row.last_value,
    unit: order.letter_code,
    year
  });
  const written = (await tx`
    INSERT INTO awcms_ssk_document_numbers
      (tenant_id, sequence_id, unit_id, value, formatted, created_by)
    VALUES (${ctx.tenantId}, ${row.id}::uuid, ${order.unit_id}::uuid,
            ${row.last_value}, ${formatted}, ${ctx.actorId}::uuid)
    RETURNING id
  `) as { id: string }[];

  return { id: written[0]!.id, formatted };
}

// --- issue ------------------------------------------------------------------------------------------

export type IssueOutcome =
  | { outcome: "ok"; documents: DocumentView[] }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "not_approved" }
  | { outcome: "self_decision" }
  | { outcome: "template_not_published"; documentType: SskDocumentType }
  | { outcome: "no_spd_issuer" }
  | { outcome: "scope_denied" };

type RoundMember = SnapshotMemberFacts & { employmentId: string };

/** The agenda an order was made from, as the round keeps it (REQ-005). */
function readAgenda(value: unknown): SnapshotFacts["agenda"] {
  const agenda = asRecord(value);
  const title = text(agenda.title);
  const startsAt = text(agenda.startsAt);
  const endsAt = text(agenda.endsAt);

  return title && startsAt && endsAt
    ? {
        title,
        startsOn: wibCalendarDay(new Date(startsAt)),
        endsOn: wibCalendarDay(new Date(endsAt))
      }
    : null;
}

export async function issueDocuments(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  input: { datedOn: string; rowVersion: number }
): Promise<IssueOutcome> {
  const order = await lockOrder(tx, ctx, dutyOrderId);

  if (!order) {
    return { outcome: "not_found" };
  }

  if (order.row_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  if (order.status !== "approved") {
    return { outcome: "not_approved" };
  }

  // SOD-04, first copy: whoever decided on this order does not issue its documents.
  const decided = (await tx`
    SELECT 1
    FROM awcms_ssk_approval_decisions d
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = d.tenant_id AND r.id = d.round_id
    WHERE d.tenant_id = ${ctx.tenantId} AND r.duty_order_id = ${dutyOrderId}::uuid
      AND d.decided_by = ${ctx.actorId}::uuid
    LIMIT 1
  `) as unknown[];

  if (decided.length > 0) {
    return { outcome: "self_decision" };
  }

  const year = await yearInJakarta(tx);

  // The checks that need no number come first (ALG-004 step 1).
  const stTemplate = await readTemplateInForce(
    tx,
    ctx.tenantId,
    "st",
    input.datedOn
  );

  if (!stTemplate) {
    return { outcome: "template_not_published", documentType: "st" };
  }

  let spdTemplate: TemplateInForce | null = null;
  let spdSignerId: string | null = null;

  if (order.has_cost) {
    spdTemplate = await readTemplateInForce(
      tx,
      ctx.tenantId,
      "spd",
      input.datedOn
    );

    if (!spdTemplate) {
      return { outcome: "template_not_published", documentType: "spd" };
    }

    spdSignerId = await findSpdSigner(
      tx,
      ctx.tenantId,
      order.institution_office_id
    );

    if (!spdSignerId) {
      return { outcome: "no_spd_issuer" };
    }
  }

  // The round that was approved: its frozen snapshot and the full employee numbers.
  const rounds = (await tx`
    SELECT r.id, r.snapshot
    FROM awcms_ssk_duty_order_rounds r
    WHERE r.tenant_id = ${ctx.tenantId} AND r.duty_order_id = ${dutyOrderId}::uuid
      AND r.round_no = ${order.current_round}
  `) as { id: string; snapshot: unknown }[];
  const round = rounds[0];

  if (!round) {
    return { outcome: "not_approved" };
  }

  const identityRows = (await tx`
    SELECT p.content
    FROM awcms_ssk_duty_order_round_parts p
    WHERE p.tenant_id = ${ctx.tenantId} AND p.round_id = ${round.id}::uuid
      AND p.part_kind = 'identities'
  `) as { content: unknown }[];
  const identityOf = new Map(
    asList(identityRows[0]?.content).map((entry) => {
      const row = asRecord(entry);

      return [Number(row.sortNo), row] as const;
    })
  );
  const snapshot = asRecord(round.snapshot);
  const orderPart = asRecord(snapshot.order);
  const members: RoundMember[] = asList(snapshot.members).map((entry) => {
    const member = asRecord(entry);
    const sortNo = Number(member.sortNo);
    const identity = asRecord(identityOf.get(sortNo));

    return {
      sortNo,
      employmentId: text(member.employmentId) ?? "",
      name: text(member.name) ?? "",
      rankGrade: text(member.rankGrade),
      employeeNumber: text(identity.employeeNumber),
      positionTitle: text(member.positionTitle) ?? "",
      travelClass: text(member.travelClass),
      unitName: text(member.unitName) ?? "",
      institutionName: text(member.institutionName),
      budgetCodes: asList(identity.budgetCodes).filter(
        (code): code is string => typeof code === "string"
      )
    };
  });
  const destinations: SnapshotDestinationFacts[] = asList(
    snapshot.destinations
  ).map((entry) => {
    const destination = asRecord(entry);

    return {
      placeText: text(destination.placeText) ?? "",
      arriveOn: text(destination.arriveOn) ?? "",
      leaveOn: text(destination.leaveOn) ?? ""
    };
  });

  const letterhead = await readLetterhead(
    tx,
    ctx.tenantId,
    order.institution_office_id
  );
  const stSignerId = await findStSigner(tx, ctx.tenantId, round.id);
  const stSigner = stSignerId
    ? await readHolderFacts(tx, ctx.tenantId, stSignerId)
    : null;

  if (!stSigner) {
    return { outcome: "not_approved" };
  }

  const steps = await readRoundSteps(tx, ctx, dutyOrderId, order.current_round);
  const initials = steps
    .filter((step) => step.state === "approved" && !step.isFinal)
    .sort((a, b) => b.stepNo - a.stepNo)
    .slice(0, MAX_INITIALS)
    .map((step) => `${roleLabel(step.roleKey)} ${step.unitName}`);
  const leadTitle = order.org_level === "rumah_sakit" ? "Direktur" : "Kepala";
  const stSignerOffice = `${leadTitle} ${letterhead.institutionName}`;

  const baseFacts = {
    letterheadLines: letterhead.names,
    place: null,
    unitName: order.unit_name,
    unitAddress: letterhead.address,
    unitContact: letterhead.contact,
    logos: letterhead.logos,
    institutionName: letterhead.institutionName,
    title: text(orderPart.title) ?? "",
    taskText: text(orderPart.taskText) ?? "",
    basisText: text(orderPart.basisText),
    agenda: readAgenda(orderPart.agendaSnapshot),
    startsOn: text(orderPart.startsOn) ?? "",
    endsOn: text(orderPart.endsOn) ?? "",
    seat: text(orderPart.departFrom) ?? letterhead.institutionName,
    transportMode: text(orderPart.transportMode),
    destinations,
    initials,
    datedOn: input.datedOn
  };

  let failure: IssuanceDbFailure | null = null;
  const documentIds: string[] = [];

  try {
    await tx.savepoint(async (sp) => {
      const write = async (
        documentType: SskDocumentType,
        template: TemplateInForce,
        memberId: string | null,
        facts: Omit<SnapshotFacts, "documentType" | "number">
      ): Promise<string> => {
        const number = await takeNumber(sp, ctx, order, documentType, year);
        const content = buildDocumentSnapshot(template.blocks, {
          ...facts,
          documentType,
          number: number.formatted
        }) as CanonicalValue;
        const inserted = (await sp`
          INSERT INTO awcms_ssk_documents
            (tenant_id, duty_order_id, round_id, document_type, member_id,
             number_id, template_id, content_snapshot, content_sha256, dated_on,
             issuance_mode, status, created_by)
          VALUES (${ctx.tenantId}, ${dutyOrderId}::uuid, ${round.id}::uuid,
                  ${documentType}, ${memberId}::uuid, ${number.id}::uuid,
                  ${template.id}::uuid, ${content}::jsonb, ${contentSha256(content)},
                  ${input.datedOn}::date, 'paper', 'issued', ${ctx.actorId}::uuid)
          RETURNING id
        `) as { id: string }[];

        documentIds.push(inserted[0]!.id);

        return number.formatted;
      };

      const dutyLetterNumber = await write("st", stTemplate, null, {
        ...baseFacts,
        dutyLetterNumber: null,
        members,
        signer: {
          name: stSigner.name,
          title: `${actingPrefix(stSigner.capacity)}${stSignerOffice}`,
          office: stSignerOffice,
          rank: stSigner.rankGrade,
          positionRecorded: stSigner.positionRecorded,
          employeeNumber: stSigner.employeeNumber
        }
      });

      if (spdTemplate && spdSignerId) {
        const spdSigner = await readHolderFacts(sp, ctx.tenantId, spdSignerId);

        if (!spdSigner) {
          throw new Error(
            "ssk: the registered travel order signer cannot be read"
          );
        }

        const stored = (await sp`
          SELECT m.id, m.employment_id
          FROM awcms_ssk_duty_order_members m
          WHERE m.tenant_id = ${ctx.tenantId} AND m.duty_order_id = ${dutyOrderId}::uuid
          ORDER BY m.sort_no, m.id
        `) as { id: string; employment_id: string }[];
        const spdOffice =
          spdTemplate.signerTitle ?? DEFAULT_TRAVEL_ORDER_ISSUER;

        for (const row of stored) {
          const member = members.find(
            (candidate) => candidate.employmentId === row.employment_id
          );

          if (!member) {
            throw new Error(
              "ssk: an executor of the order is missing from the approved round"
            );
          }

          await write("spd", spdTemplate, row.id, {
            ...baseFacts,
            dutyLetterNumber,
            members: [member],
            signer: {
              name: spdSigner.name,
              title: `${actingPrefix(spdSigner.capacity)}${spdOffice}`,
              office: spdOffice,
              rank: null,
              positionRecorded: spdSigner.positionRecorded,
              employeeNumber: spdSigner.employeeNumber
            }
          });
        }
      }

      await sp`
        UPDATE awcms_ssk_duty_orders
        SET status = 'issued', row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${dutyOrderId}::uuid
      `;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back, the counter with it, and the transaction is
    // still usable.
    failure = classifyIssuanceError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "SELF_DECISION":
        return { outcome: "self_decision" };
      case "TEMPLATE_NOT_PUBLISHED":
        return { outcome: "template_not_published", documentType: "st" };
      case "NO_SPD_ISSUER":
        return { outcome: "no_spd_issuer" };
      case "SCOPE_DENIED":
        return { outcome: "scope_denied" };
      case "NOT_APPROVED":
      case "STATE_CONFLICT":
        return { outcome: "not_approved" };
      default:
        throw new Error(`Unexpected refusal of an issuance: ${failure.kind}`);
    }
  }

  const documents: DocumentView[] = [];

  for (const id of documentIds) {
    const view = await getDocumentView(tx, ctx, id);

    if (!view) {
      throw new Error("ssk: a document just written cannot be read");
    }

    documents.push(view);
  }

  return { outcome: "ok", documents };
}

// --- revoke ---------------------------------------------------------------------------------------------

export type RevokeOutcome =
  | { outcome: "ok"; document: DocumentView }
  | { outcome: "not_found" }
  | { outcome: "state_conflict" }
  | { outcome: "not_office_holder" }
  | { outcome: "reason_required" }
  | { outcome: "scope_denied" };

type LockedDocument = {
  id: string;
  duty_order_id: string;
  document_type: SskDocumentType;
  status: string;
  round_id: string;
  number_id: string;
};

export async function revokeDocument(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  documentId: string,
  reason: string
): Promise<RevokeOutcome> {
  const owner = (await tx`
    SELECT doc.duty_order_id
    FROM awcms_ssk_documents doc
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = doc.tenant_id AND d.id = doc.duty_order_id
    WHERE doc.tenant_id = ${ctx.tenantId} AND doc.id = ${documentId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as { duty_order_id: string }[];

  if (!owner[0]) {
    return { outcome: "not_found" };
  }

  // The order first, then its documents: the same order of locks as the issue.
  await tx`
    SELECT d.id FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${owner[0].duty_order_id}::uuid
    FOR UPDATE
  `;

  const docs = (await tx`
    SELECT doc.id, doc.duty_order_id, doc.document_type, doc.status,
           doc.round_id, doc.number_id
    FROM awcms_ssk_documents doc
    WHERE doc.tenant_id = ${ctx.tenantId}
      AND doc.duty_order_id = ${owner[0].duty_order_id}::uuid
    ORDER BY doc.created_at, doc.id
    FOR UPDATE
  `) as LockedDocument[];
  const target = docs.find((doc) => doc.id === documentId);

  if (!target) {
    return { outcome: "not_found" };
  }

  if (target.status === "revoked") {
    return { outcome: "state_conflict" };
  }

  // The authority, read now: the final office of this order's flow, held today by the
  // actor (the database asks the same question again).
  const final = (await tx`
    SELECT s.unit_id
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
     AND ps.step_no = s.step_no
    WHERE s.tenant_id = ${ctx.tenantId} AND s.round_id = ${target.round_id}::uuid
      AND ps.is_final
    LIMIT 1
  `) as { unit_id: string }[];
  const holds = final[0]
    ? ((await tx`
        SELECT 1 FROM awcms_ssk_office_holders h
        WHERE h.tenant_id = ${ctx.tenantId} AND h.unit_id = ${final[0].unit_id}::uuid
          AND h.role_key = 'final_approver'
          AND h.tenant_user_id = ${ctx.actorId}::uuid
          AND h.revoked_at IS NULL AND h.effective_from <= now()
          AND (h.effective_to IS NULL OR h.effective_to > now())
        LIMIT 1
      `) as unknown[])
    : [];

  if (holds.length === 0) {
    return { outcome: "not_office_holder" };
  }

  // Revoking an ST revokes its live travel orders and the duty order (ALG-002).
  const toRevoke =
    target.document_type === "st"
      ? docs.filter((doc) => doc.status !== "revoked")
      : [target];
  let failure: IssuanceDbFailure | null = null;

  try {
    await tx.savepoint(async (sp) => {
      for (const doc of [...toRevoke].sort((a, b) =>
        a.document_type === b.document_type
          ? 0
          : a.document_type === "spd"
            ? -1
            : 1
      )) {
        await sp`
          UPDATE awcms_ssk_documents
          SET status = 'revoked', revoke_reason = ${reason},
              revoked_by = ${ctx.actorId}::uuid, revoked_at = now()
          WHERE tenant_id = ${ctx.tenantId} AND id = ${doc.id}::uuid
        `;
        await sp`
          UPDATE awcms_ssk_document_numbers
          SET status = 'void', void_reason = ${reason}, voided_at = now()
          WHERE tenant_id = ${ctx.tenantId} AND id = ${doc.number_id}::uuid
        `;
      }

      if (target.document_type === "st") {
        await sp`
          UPDATE awcms_ssk_duty_orders
          SET status = 'revoked', row_version = row_version + 1
          WHERE tenant_id = ${ctx.tenantId}
            AND id = ${target.duty_order_id}::uuid
        `;
      }
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyIssuanceError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "NOT_OFFICE_HOLDER":
        return { outcome: "not_office_holder" };
      case "REASON_REQUIRED":
        return { outcome: "reason_required" };
      case "SCOPE_DENIED":
        return { outcome: "scope_denied" };
      case "STATE_CONFLICT":
      case "NOT_APPROVED":
        return { outcome: "state_conflict" };
      default:
        throw new Error(`Unexpected refusal of a revocation: ${failure.kind}`);
    }
  }

  const view = await getDocumentView(tx, ctx, documentId);

  if (!view) {
    throw new Error("ssk: a document just revoked cannot be read");
  }

  return { outcome: "ok", document: view };
}
