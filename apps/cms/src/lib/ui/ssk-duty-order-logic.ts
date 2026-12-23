/**
 * Pure rules of the duty order draft screens (UI-05 wizard, UI-06 detail):
 * which controls a draft offers, the checks a step makes before it sends
 * anything, and how a decimal typed by a person becomes the string the contract
 * carries (REQ-005 to REQ-010, REQ-034, REQ-051; ALG-002, ALG-005, ALG-006).
 *
 * No DOM, no network, no clock. The server repeats every rule and the database
 * enforces the state machine, so nothing here is a safeguard: it saves a round
 * trip and says which field is wrong. In particular a client NEVER computes a
 * cost amount or a total: the server returns them (REQ-009, TST-009-2), and this
 * module only checks that what a person typed is a well-formed decimal.
 */
import type {
  SskBudgetCode,
  SskBudgetCodeKind,
  SskCostComponent,
  SskCostLineWrite,
  SskDestination,
  SskDutyOrder,
  SskDutyOrderStatus
} from "./ssk-api-client";

/** `2027-02-08`, a real calendar day. */
export function isDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) return false;
  const [, year, month, day] = match.map(Number) as number[];
  const date = new Date(Date.UTC(year!, month! - 1, day!));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day
  );
}

// ---- what a draft offers ---------------------------------------------------------

export type DutyOrderCapabilities = {
  create: boolean;
  /** Change the content of a draft (members, destinations, text). */
  update: boolean;
  /** Read the amounts (REQ-034): not every reader who sees the order. */
  costsRead: boolean;
  costsUpdate: boolean;
  submit: boolean;
  /** Cancel an order that is not issued yet, with a reason (`ssk.duty_orders.cancel`). */
  cancel: boolean;
};

/** Content changes only while the order is a draft or was returned (ALG-002). */
export function isEditable(status: SskDutyOrderStatus): boolean {
  return status === "draft" || status === "returned";
}

export type WizardStepId =
  "basics" | "members" | "destinations" | "costs" | "review";

export const WIZARD_STEPS: readonly WizardStepId[] = [
  "basics",
  "members",
  "destinations",
  "costs",
  "review"
];

// ---- step 1: basics --------------------------------------------------------------

export type BasicsValues = {
  title: string;
  taskText: string;
  basisText: string;
  startsOn: string;
  endsOn: string;
};

export type BasicsField = keyof BasicsValues;
export type BasicsError =
  | "required"
  | "titleLength"
  | "taskLength"
  | "basisLength"
  | "date"
  | "endBeforeStart";

export type BasicsBody = {
  title: string;
  taskText: string;
  basisText: string | null;
  startsOn: string;
  endsOn: string;
};

/** A save needs a title, a task and the period; the basis is checked at submission. */
export function checkBasics(
  values: BasicsValues
):
  | { ok: true; body: BasicsBody }
  | { ok: false; errors: Partial<Record<BasicsField, BasicsError>> } {
  const errors: Partial<Record<BasicsField, BasicsError>> = {};
  const title = values.title.trim();
  const task = values.taskText.trim();
  const basis = values.basisText.trim();

  if (title === "") errors.title = "required";
  else if (title.length < 3 || title.length > 200) errors.title = "titleLength";
  if (task === "") errors.taskText = "required";
  else if (task.length < 3 || task.length > 4000)
    errors.taskText = "taskLength";
  if (basis.length > 1000) errors.basisText = "basisLength";
  if (!isDay(values.startsOn)) errors.startsOn = "date";
  if (!isDay(values.endsOn)) errors.endsOn = "date";
  if (!errors.startsOn && !errors.endsOn && values.endsOn < values.startsOn) {
    errors.endsOn = "endBeforeStart";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    body: {
      title,
      taskText: task,
      basisText: basis === "" ? null : basis,
      startsOn: values.startsOn,
      endsOn: values.endsOn
    }
  };
}

// ---- step 3: destinations ----------------------------------------------------------

export type DestinationRow = {
  placeText: string;
  arriveOn: string;
  leaveOn: string;
};
export type DestinationError =
  "placeLength" | "date" | "leaveBeforeArrive" | "outsideRange";
/** Errors by row index, then by field. */
export type DestinationErrors = Record<
  number,
  Partial<Record<keyof DestinationRow, DestinationError>>
>;

/** TST-008-2: a destination outside the order's own range is marked, row by row. */
export function checkDestinations(
  rows: readonly DestinationRow[],
  range: { startsOn: string; endsOn: string }
):
  | { ok: true; destinations: SskDestination[] }
  | { ok: false; errors: DestinationErrors; empty: boolean } {
  const errors: DestinationErrors = {};

  rows.forEach((row, index) => {
    const rowErrors: DestinationErrors[number] = {};
    const place = row.placeText.trim();

    if (place.length < 2 || place.length > 200)
      rowErrors.placeText = "placeLength";
    if (!isDay(row.arriveOn)) rowErrors.arriveOn = "date";
    if (!isDay(row.leaveOn)) rowErrors.leaveOn = "date";
    if (!rowErrors.arriveOn && !rowErrors.leaveOn) {
      if (row.leaveOn < row.arriveOn) rowErrors.leaveOn = "leaveBeforeArrive";
      const outside = (day: string): boolean =>
        day < range.startsOn || day > range.endsOn;

      if (outside(row.arriveOn)) rowErrors.arriveOn = "outsideRange";
      if (!rowErrors.leaveOn && outside(row.leaveOn)) {
        rowErrors.leaveOn = "outsideRange";
      }
    }
    if (Object.keys(rowErrors).length > 0) errors[index] = rowErrors;
  });

  if (rows.length === 0) return { ok: false, errors, empty: true };
  if (Object.keys(errors).length > 0)
    return { ok: false, errors, empty: false };

  return {
    ok: true,
    destinations: rows.map((row) => ({
      placeText: row.placeText.trim(),
      regionCode: null,
      arriveOn: row.arriveOn,
      leaveOn: row.leaveOn
    }))
  };
}

// ---- step 4: costs ----------------------------------------------------------------------

const QUANTITY = /^\d{1,6}\.\d{2}$/;
const MONEY = /^\d{1,12}\.\d{2}$/;

/**
 * Reads what a person typed (`3`, `100000`, `100000,5`, `100000.50`) as the
 * two-place decimal string of the contract, or `null` when it is not one. A
 * thousands separator is refused rather than guessed at: `100.000` could be a
 * hundred or a hundred thousand.
 */
export function normalizeDecimal(input: string): string | null {
  const text = input.trim().replace(",", ".");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);

  if (!match) return null;

  return `${match[1]}.${(match[2] ?? "").padEnd(2, "0")}`;
}

export type CostRow = {
  component: SskCostComponent;
  memberId: string;
  fundingSource: string;
  accountCode: string;
  quantity: string;
  unitLabel: string;
  unitPrice: string;
};
/** The two fields of a cost line that take a code of the shared list (REQ-079). */
export type BudgetCodeField = "fundingSource" | "accountCode";
export const BUDGET_CODE_KIND: Record<BudgetCodeField, SskBudgetCodeKind> = {
  fundingSource: "funding_source",
  accountCode: "account_code"
};

/** What a cost line may choose from: the active entries of one kind (TST-079-4). */
export function activeBudgetCodes(
  codes: readonly SskBudgetCode[],
  kind: SskBudgetCodeKind
): SskBudgetCode[] {
  return codes.filter(
    (entry) => entry.kind === kind && entry.status === "active"
  );
}

/** Where a stored code stands. The server takes a code exactly as it is written. */
export function budgetCodeState(
  codes: readonly SskBudgetCode[],
  kind: SskBudgetCodeKind,
  code: string
): "active" | "inactive" | "unknown" {
  return (
    codes.find((entry) => entry.kind === kind && entry.code === code)?.status ??
    "unknown"
  );
}

export type CostError =
  "required" | "decimal" | "quantityPositive" | "notListed";
export type CostErrors = Record<
  number,
  Partial<
    Record<BudgetCodeField | "unitLabel" | "quantity" | "unitPrice", CostError>
  >
>;

export type CostsFormValues = {
  rows: readonly CostRow[];
  departFrom: string;
  transportMode: string;
  /** The shared list; left out while it could not be read, so the server decides. */
  codes?: readonly SskBudgetCode[];
};
export type CostsFormErrors = {
  rows: CostErrors;
  departFrom?: "required";
  transportMode?: "required";
};

/**
 * REQ-051: an order WITH cost lines must say where the journey starts and how it
 * is made (TST-051-1); an order without any asks for neither (TST-051-2), and the
 * screen does not even show those two fields then.
 */
export function checkCosts(values: CostsFormValues):
  | {
      ok: true;
      lines: SskCostLineWrite[];
      departFrom: string | null;
      transportMode: string | null;
    }
  | { ok: false; errors: CostsFormErrors } {
  const rows: CostErrors = {};
  const errors: CostsFormErrors = { rows };
  const lines: SskCostLineWrite[] = [];

  values.rows.forEach((row, index) => {
    const rowErrors: CostErrors[number] = {};
    const funding = row.fundingSource.trim();
    const unit = row.unitLabel.trim();
    const quantity = normalizeDecimal(row.quantity);
    const price = normalizeDecimal(row.unitPrice);

    const account = row.accountCode.trim();
    const listed = (field: BudgetCodeField, code: string): boolean =>
      values.codes === undefined ||
      budgetCodeState(values.codes, BUDGET_CODE_KIND[field], code) === "active";

    if (funding === "") rowErrors.fundingSource = "required";
    else if (!listed("fundingSource", funding)) {
      rowErrors.fundingSource = "notListed";
    }
    if (account !== "" && !listed("accountCode", account)) {
      rowErrors.accountCode = "notListed";
    }
    if (unit === "") rowErrors.unitLabel = "required";
    if (row.quantity.trim() === "") rowErrors.quantity = "required";
    else if (quantity === null || !QUANTITY.test(quantity)) {
      rowErrors.quantity = "decimal";
    } else if (Number(quantity) <= 0) rowErrors.quantity = "quantityPositive";
    if (row.unitPrice.trim() === "") rowErrors.unitPrice = "required";
    else if (price === null || !MONEY.test(price))
      rowErrors.unitPrice = "decimal";

    if (Object.keys(rowErrors).length > 0) {
      rows[index] = rowErrors;

      return;
    }
    lines.push({
      memberId: row.memberId === "" ? null : row.memberId,
      component: row.component,
      fundingSource: funding,
      accountCode: account === "" ? null : account,
      quantity: quantity!,
      unitLabel: unit,
      unitPrice: price!
    });
  });

  if (values.rows.length > 0) {
    if (values.departFrom.trim() === "") errors.departFrom = "required";
    if (values.transportMode.trim() === "") errors.transportMode = "required";
  }

  if (
    Object.keys(rows).length > 0 ||
    errors.departFrom !== undefined ||
    errors.transportMode !== undefined
  ) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    lines,
    departFrom: lines.length > 0 ? values.departFrom.trim() : null,
    transportMode: lines.length > 0 ? values.transportMode.trim() : null
  };
}

// ---- step 5: review ------------------------------------------------------------------

export type MissingItem =
  | "title"
  | "task"
  | "basis"
  | "period"
  | "members"
  | "destinations"
  | "departFrom"
  | "transportMode"
  /** A cost line the server refused for its code; the index counts from zero. */
  | `line.${number}.${BudgetCodeField}`;

/** The line and field of a missing item that is about a cost line. */
export function costLineOfMissing(
  item: MissingItem
): { index: number; field: BudgetCodeField } | null {
  const match = /^line\.(\d+)\.(fundingSource|accountCode)$/.exec(item);

  return match
    ? { index: Number(match[1]), field: match[2] as BudgetCodeField }
    : null;
}

/** What the server calls a field, as a missing item. */
const SERVER_FIELD_ITEM: Record<string, MissingItem> = {
  title: "title",
  taskText: "task",
  basisText: "basis",
  startsOn: "period",
  endsOn: "period",
  members: "members",
  destinations: "destinations",
  departFrom: "departFrom",
  transportMode: "transportMode"
};

/** One field of a refused submission as a missing item, when the review can name it. */
export function serverMissingItem(field: string): MissingItem | null {
  const line = /^lines\.(\d+)\.(fundingSource|accountCode)$/.exec(field);

  if (line) {
    return `line.${Number(line[1])}.${line[2] as BudgetCodeField}`;
  }

  return SERVER_FIELD_ITEM[field.split(".")[0] ?? ""] ?? null;
}

/**
 * What is still missing before the order can be submitted. The basis is asked
 * only when the order has no agenda (REQ-006, TST-006-2); the two SPD fields only
 * when it has cost (REQ-051).
 */
export function missingForSubmission(
  order: Pick<
    SskDutyOrder,
    | "agendaId"
    | "title"
    | "taskText"
    | "basisText"
    | "startsOn"
    | "endsOn"
    | "members"
    | "destinations"
    | "hasCost"
  >,
  spd: { departFrom: string | null; transportMode: string | null } | null
): MissingItem[] {
  const out: MissingItem[] = [];

  if (order.title.trim().length < 3) out.push("title");
  if (order.taskText.trim().length < 3) out.push("task");
  if (order.agendaId === null && (order.basisText ?? "").trim() === "") {
    out.push("basis");
  }
  if (!isDay(order.startsOn) || !isDay(order.endsOn)) out.push("period");
  if (order.members.length === 0) out.push("members");
  if (order.destinations.length === 0) out.push("destinations");
  if (order.hasCost && spd !== null) {
    if ((spd.departFrom ?? "").trim() === "") out.push("departFrom");
    if ((spd.transportMode ?? "").trim() === "") out.push("transportMode");
  }

  return out;
}

/** The two sides of a conflict check the review shows apart: refused, and only noted. */
export function splitConflicts<T extends { severity: "block" | "warn" }>(
  conflicts: readonly T[]
): { blocking: T[]; warnings: T[] } {
  return {
    blocking: conflicts.filter((entry) => entry.severity === "block"),
    warnings: conflicts.filter((entry) => entry.severity === "warn")
  };
}

/** The WIB calendar day of an instant, for a period typed as days. */
export function dayOfInstant(instant: string): string {
  const time = Date.parse(instant);

  if (Number.isNaN(time)) return "";

  return new Date(time + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * `550000.00` as `Rp 550.000,00`. The amount is a string the server computed and is
 * grouped by text, never turned into a number, so no rounding can creep in.
 */
export function formatMoney(amount: string): string {
  const match = /^(\d+)\.(\d{2})$/.exec(amount);

  if (!match) return amount;
  const whole = match[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  return `Rp ${whole},${match[2]}`;
}
