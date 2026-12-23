/**
 * The parts of a duty order that live in their own tables: the executors (with the
 * person read from the workforce register), the ordered destinations and the cost
 * lines (REQ-005 to REQ-010, REQ-034, REQ-035).
 *
 * The person is never copied into an SSK table. A name, an employee number, a rank
 * and a position are READ here, through the employment, at the moment of the read,
 * and only a submission freezes them into the snapshot of a round (REQ-007). The
 * employee number leaves this module masked everywhere except in that snapshot and
 * in the print form (REQ-035).
 *
 * Cost lines are read only by a request that opened its context with a cost
 * permission; for any other the database returns no row (REQ-034).
 */
import { maskEmployeeNumber } from "../domain/duty-order-snapshot";
import { EMPLOYED_TODAY, TERM_TODAY } from "./employment-today";
import { POSITION_IN_FORCE } from "./staff-position-rule";

export type MemberView = {
  id: string;
  employmentId: string;
  name: string;
  nipMasked: string | null;
  rankGrade: string | null;
  positionTitle: string;
  unitName: string;
  isLead: boolean;
};

export type DestinationView = {
  placeText: string;
  regionCode: string | null;
  arriveOn: string;
  leaveOn: string;
};

export type CostLineView = {
  id: string;
  memberId: string | null;
  component: string;
  fundingSource: string;
  accountCode: string | null;
  quantity: string;
  unitLabel: string;
  unitPrice: string;
  amount: string;
};

/** A member with the full employee number: only for the snapshot of a round. */
export type MemberFacts = MemberView & {
  institutionName: string | null;
  employeeNumber: string | null;
  travelClass: string | null;
  sortNo: number;
  employedToday: boolean;
};

type MemberRow = {
  id: string;
  employment_id: string;
  is_lead: boolean;
  sort_no: number;
  name: string;
  employee_no: string | null;
  rank_grade: string | null;
  position_title: string | null;
  travel_class: string | null;
  unit_name: string | null;
  institution_name: string | null;
  employed_today: boolean;
};

/**
 * The executors of a duty order in the order they were entered, each in the unit they
 * work in today, with the rank and position in force (the recorded position, else the
 * job title of the employment term).
 */
export async function readMemberFacts(
  tx: Bun.SQL,
  tenantId: string,
  dutyOrderId: string
): Promise<MemberFacts[]> {
  const rows = (await tx`
    SELECT m.id, m.employment_id, m.is_lead, m.sort_no::int AS sort_no,
           p.display_name AS name, e.employee_no,
           sp.rank_grade, sp.travel_class,
           coalesce(sp.position_title, t.job_title) AS position_title,
           tuo.office_name AS unit_name,
           tui.office_name AS institution_name,
           ${tx.unsafe(EMPLOYED_TODAY)} AS employed_today
    FROM awcms_ssk_duty_order_members m
    JOIN awcms_hr_employments e
      ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
    JOIN awcms_profiles p
      ON p.tenant_id = e.tenant_id AND p.id = e.profile_id
    LEFT JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND ${tx.unsafe(TERM_TODAY)}
    LEFT JOIN awcms_offices tuo
      ON tuo.tenant_id = t.tenant_id AND tuo.id = t.office_id
    LEFT JOIN awcms_ssk_units pu
      ON pu.tenant_id = t.tenant_id AND pu.office_id = t.office_id
    LEFT JOIN awcms_offices tui
      ON tui.tenant_id = pu.tenant_id AND tui.id = pu.institution_office_id
    LEFT JOIN awcms_ssk_staff_positions sp
      ON sp.tenant_id = m.tenant_id AND sp.employment_id = m.employment_id
     AND ${tx.unsafe(POSITION_IN_FORCE)}
    WHERE m.tenant_id = ${tenantId} AND m.duty_order_id = ${dutyOrderId}::uuid
    ORDER BY m.sort_no, m.id
  `) as MemberRow[];

  return rows.map((row) => ({
    id: row.id,
    employmentId: row.employment_id,
    name: row.name,
    nipMasked: maskEmployeeNumber(row.employee_no),
    rankGrade: row.rank_grade,
    positionTitle: row.position_title ?? "-",
    unitName: row.unit_name ?? "-",
    isLead: row.is_lead,
    institutionName: row.institution_name,
    employeeNumber: row.employee_no,
    travelClass: row.travel_class,
    sortNo: row.sort_no,
    employedToday: row.employed_today
  }));
}

/** The executors as the contract's `Member`: the employee number masked. */
export async function readMembers(
  tx: Bun.SQL,
  tenantId: string,
  dutyOrderId: string
): Promise<MemberView[]> {
  const facts = await readMemberFacts(tx, tenantId, dutyOrderId);

  return facts.map(
    ({
      institutionName: _institution,
      employeeNumber: _number,
      travelClass: _class,
      sortNo: _sort,
      employedToday: _employed,
      ...view
    }) => view
  );
}

/**
 * The executors with no position in force today: submitted now, their letters print
 * dots for the rank and the travel class (REQ-078, OD-28). A position without a rank
 * is a recorded one, so it is not in this list. Nor is someone who has left: they get
 * no letter, because the submission refuses them (REQ-007).
 */
export async function readMembersWithoutPosition(
  tx: Bun.SQL,
  tenantId: string,
  dutyOrderId: string
): Promise<{ employmentId: string; name: string }[]> {
  const facts = await readMemberFacts(tx, tenantId, dutyOrderId);

  return facts
    .filter((member) => member.employedToday && member.travelClass === null)
    .map(({ employmentId, name }) => ({ employmentId, name }));
}

type DestinationRow = {
  place_text: string;
  region_code: string | null;
  arrive_on: string;
  leave_on: string;
};

export async function readDestinations(
  tx: Bun.SQL,
  tenantId: string,
  dutyOrderId: string
): Promise<DestinationView[]> {
  const rows = (await tx`
    SELECT x.place_text, x.region_code,
           to_char(x.arrive_on, 'YYYY-MM-DD') AS arrive_on,
           to_char(x.leave_on, 'YYYY-MM-DD') AS leave_on
    FROM awcms_ssk_duty_order_destinations x
    WHERE x.tenant_id = ${tenantId} AND x.duty_order_id = ${dutyOrderId}::uuid
    ORDER BY x.sort_no
  `) as DestinationRow[];

  return rows.map((row) => ({
    placeText: row.place_text,
    regionCode: row.region_code,
    arriveOn: row.arrive_on,
    leaveOn: row.leave_on
  }));
}

type CostLineRow = {
  id: string;
  member_id: string | null;
  component: string;
  funding_source: string;
  account_code: string | null;
  quantity: string;
  unit_label: string;
  unit_price: string;
  amount: string;
};

/** The cost lines in the order they were entered, with the amounts the database computed. */
export async function readCostLines(
  tx: Bun.SQL,
  tenantId: string,
  dutyOrderId: string
): Promise<{ lines: CostLineView[]; total: string }> {
  const rows = (await tx`
    SELECT c.id, c.member_id, c.component, c.funding_source, c.account_code,
           c.quantity::text AS quantity, c.unit_label,
           c.unit_price::text AS unit_price, c.amount::text AS amount
    FROM awcms_ssk_duty_order_cost_lines c
    WHERE c.tenant_id = ${tenantId} AND c.duty_order_id = ${dutyOrderId}::uuid
    ORDER BY c.line_no
  `) as CostLineRow[];
  const total = (await tx`
    SELECT coalesce(sum(c.amount), 0)::numeric(14, 2)::text AS total
    FROM awcms_ssk_duty_order_cost_lines c
    WHERE c.tenant_id = ${tenantId} AND c.duty_order_id = ${dutyOrderId}::uuid
  `) as { total: string }[];

  return {
    lines: rows.map((row) => ({
      id: row.id,
      memberId: row.member_id,
      component: row.component,
      fundingSource: row.funding_source,
      accountCode: row.account_code,
      quantity: row.quantity,
      unitLabel: row.unit_label,
      unitPrice: row.unit_price,
      amount: row.amount
    })),
    total: total[0]?.total ?? "0.00"
  };
}
