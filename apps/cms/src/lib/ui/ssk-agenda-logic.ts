/**
 * Pure rules of the agenda screens (UI-02 list and calendar, UI-03 detail):
 * time zone arithmetic, the month grid, which controls an agenda offers and the
 * checks a form makes before it sends anything (REQ-001 to REQ-004, ALG-001).
 *
 * No DOM, no network, no clock: the screens pass the day in. The server repeats
 * every rule (the database enforces the state machine), so nothing here is a
 * safeguard; it saves a round trip and says why a control is not offered.
 *
 * ## Time
 *
 * An instant is stored in UTC and shown in WIB (Asia/Jakarta, UTC+7, no daylight
 * saving), the tenant's zone (docs/ssk/ux.md rule 8). A `datetime-local` control
 * has no zone, so it is read as WIB here and converted to UTC; reading it in the
 * browser's zone would move a letter's date for anyone outside WIB.
 */
import type { SskAgenda, SskAgendaStatus } from "./ssk-api-client";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** `2027-02-08T08:00` (WIB, as a `datetime-local` control holds it) to `2027-02-08T01:00:00Z`. */
export function wibLocalToInstant(local: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());

  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  const ms = Date.UTC(year!, month! - 1, day!, hour!, minute!) - WIB_OFFSET_MS;
  const date = new Date(ms);

  // A day or an hour that does not exist (`02-30`, `25:00`) rolls over in
  // `Date.UTC`; the round trip catches it.
  if (instantToWibLocal(date.toISOString()) !== local.trim()) return null;

  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** `2027-02-08T01:00:00Z` to `2027-02-08T08:00`, the WIB wall clock. */
export function instantToWibLocal(instant: string): string {
  const time = Date.parse(instant);

  if (Number.isNaN(time)) return "";

  return new Date(time + WIB_OFFSET_MS).toISOString().slice(0, 16);
}

/** The WIB calendar day (`2027-02-08`) of an instant. */
export function wibDayOf(instant: string): string {
  return instantToWibLocal(instant).slice(0, 10);
}

const DATE_PART = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric"
});
const TIME_PART = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

/** `8 Februari 2027, 08.00 WIB`: the month is a word (rule 8 of docs/ssk/ux.md). */
export function formatWibInstant(instant: string): string {
  const date = new Date(instant);

  if (Number.isNaN(date.getTime())) return "";

  return `${DATE_PART.format(date)}, ${TIME_PART.format(date)} WIB`;
}

/** One line for a period: the end repeats only what differs from the start. */
export function formatWibPeriod(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";
  if (wibDayOf(startsAt) === wibDayOf(endsAt)) {
    return `${DATE_PART.format(start)}, ${TIME_PART.format(start)} - ${TIME_PART.format(end)} WIB`;
  }

  return `${formatWibInstant(startsAt)} - ${formatWibInstant(endsAt)}`;
}

// ---- the month ---------------------------------------------------------------

/** `2027-02` for a WIB calendar day or an instant already reduced to one. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (number - 1) + delta;

  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The first and last calendar day of a month (`2027-02-01`, `2027-02-28`). */
export function monthBounds(month: string): { from: string; to: string } {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();

  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`
  };
}

const MONTH_NAME = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  month: "long",
  year: "numeric"
});

/** `Februari 2027`. */
export function monthLabel(month: string): string {
  return MONTH_NAME.format(new Date(`${month}-01T00:00:00Z`));
}

/** A valid `YYYY-MM`. */
export function isMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export type CalendarCell = { day: string | null };

/**
 * The weeks of a month, Monday first, as the Indonesian wall calendar has it.
 * Days outside the month are empty cells so every week has seven.
 */
export function monthWeeks(month: string): CalendarCell[][] {
  const { from, to } = monthBounds(month);
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
  const last = Number(to.slice(8, 10));
  const cells: CalendarCell[] = [];

  for (let i = 0; i < lead; i += 1) cells.push({ day: null });
  for (let d = 1; d <= last; d += 1)
    cells.push({ day: `${month}-${String(d).padStart(2, "0")}` });
  while (cells.length % 7 !== 0) cells.push({ day: null });

  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  return weeks;
}

/** Every WIB calendar day an agenda touches, from its first to its last. */
export function agendaDays(
  agenda: Pick<SskAgenda, "startsAt" | "endsAt">
): string[] {
  const first = wibDayOf(agenda.startsAt);
  const last = wibDayOf(agenda.endsAt);
  const days: string[] = [];

  if (!first || !last) return days;
  for (
    let cursor = new Date(`${first}T00:00:00Z`);
    cursor.toISOString().slice(0, 10) <= last && days.length < 366;
    cursor = new Date(cursor.getTime() + 86_400_000)
  ) {
    days.push(cursor.toISOString().slice(0, 10));
  }

  return days;
}

/** How many agendas touch each day. */
export function countByDay(
  agendas: readonly Pick<SskAgenda, "startsAt" | "endsAt">[]
): Map<string, number> {
  const counts = new Map<string, number>();

  for (const agenda of agendas) {
    for (const day of agendaDays(agenda)) {
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
  }

  return counts;
}

/** The agendas that touch a day. */
export function agendasOnDay<T extends Pick<SskAgenda, "startsAt" | "endsAt">>(
  agendas: readonly T[],
  day: string
): T[] {
  return agendas.filter((agenda) => agendaDays(agenda).includes(day));
}

// ---- what an agenda offers ---------------------------------------------------

/** What the caller may do, decided by the page with the platform's permission checks. */
export type SskAgendaCapabilities = {
  /** `ssk.agendas.create`: writing a new agenda. */
  create: boolean;
  /** `ssk.agendas.update`: changing a draft and proposing it. */
  update: boolean;
  /** `ssk.agendas.approve`: confirming or returning a proposal. */
  approve: boolean;
  /** `ssk.agendas.cancel`: cancelling. */
  cancel: boolean;
  /** `ssk.duty_orders.create`: opening a duty order from a confirmed agenda. */
  createDutyOrder: boolean;
};

export type AgendaAction =
  "edit" | "propose" | "confirm" | "return" | "cancel" | "createDutyOrder";

export type AgendaActionPlan = {
  /** Controls the screen renders and enables. */
  offered: AgendaAction[];
  /**
   * The next step of the agenda where this reader does not take it, although their role
   * takes it elsewhere, with the reason the screen gives (rule 4 of docs/ssk/ux.md).
   */
  refused: {
    action: AgendaAction;
    reason: "selfConfirm" | "notOfficer" | "otherUnit" | "unitInactive";
  }[];
};

/**
 * ALG-001 for one agenda and one reader. A draft is changed and proposed by its
 * creator; a proposal is confirmed or returned by an officer of the unit, never
 * confirmed by its creator (SOD-07); a draft, a proposal or a confirmed agenda is
 * cancelled by its creator or an officer; only a confirmed agenda opens a duty
 * order, and only for a reader who may create one for its unit while that unit is
 * active. A cancelled or completed agenda no longer changes.
 *
 * `caps` says what the reader's roles allow at all, the agenda itself whether that
 * reaches its unit: the server decides both the same way.
 */
export function planAgendaActions(
  agenda: Pick<
    SskAgenda,
    "status" | "createdByMe" | "mayDecide" | "mayCreateDutyOrder" | "unitActive"
  >,
  caps: SskAgendaCapabilities
): AgendaActionPlan {
  const offered: AgendaAction[] = [];
  const refused: AgendaActionPlan["refused"] = [];
  const status: SskAgendaStatus = agenda.status;

  if (status === "draft" && caps.update && agenda.createdByMe) {
    offered.push("edit", "propose");
  }
  if (status === "proposed" && caps.approve) {
    if (!agenda.mayDecide)
      refused.push({ action: "confirm", reason: "notOfficer" });
    else if (agenda.createdByMe)
      refused.push({ action: "confirm", reason: "selfConfirm" });
    else offered.push("confirm");
    if (agenda.mayDecide) offered.push("return");
  }
  if (status === "confirmed" && caps.createDutyOrder) {
    if (!agenda.unitActive)
      refused.push({ action: "createDutyOrder", reason: "unitInactive" });
    else if (!agenda.mayCreateDutyOrder)
      refused.push({ action: "createDutyOrder", reason: "otherUnit" });
    else offered.push("createDutyOrder");
  }
  if (
    (status === "draft" || status === "proposed" || status === "confirmed") &&
    caps.cancel &&
    (agenda.createdByMe || agenda.mayDecide)
  ) {
    offered.push("cancel");
  }

  return { offered, refused };
}

// ---- the form ------------------------------------------------------------------

export const AGENDA_TITLE_MIN = 3;
export const AGENDA_TITLE_MAX = 200;
export const AGENDA_DESCRIPTION_MAX = 2000;
export const AGENDA_LOCATION_MIN = 2;
export const AGENDA_LOCATION_MAX = 200;
export const AGENDA_REASON_MIN = 10;
export const AGENDA_REASON_MAX = 1000;

export type AgendaFormValues = {
  unitId: string;
  title: string;
  description: string;
  /** WIB wall clock, `2027-02-08T08:00`. */
  startsAt: string;
  endsAt: string;
  locationText: string;
};

export type AgendaFormField =
  "unitId" | "title" | "description" | "startsAt" | "endsAt" | "locationText";

/** The request body of a valid form: times are UTC instants, empty text is `null`. */
export type AgendaBody = {
  unitId: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  locationText: string;
};

export type AgendaFormCheck =
  | { ok: true; body: AgendaBody }
  | { ok: false; errors: Partial<Record<AgendaFormField, AgendaFormError>> };

export type AgendaFormError =
  | "required"
  | "titleLength"
  | "descriptionLength"
  | "locationLength"
  | "dateTime"
  | "endBeforeStart";

/**
 * The checks of the form before it sends anything (TST-001-2: an end that does
 * not come after the start is refused and the end field is the one marked).
 */
export function checkAgendaForm(values: AgendaFormValues): AgendaFormCheck {
  const errors: Partial<Record<AgendaFormField, AgendaFormError>> = {};
  const title = values.title.trim();
  const description = values.description.trim();
  const location = values.locationText.trim();

  if (!values.unitId) errors.unitId = "required";
  if (title.length < AGENDA_TITLE_MIN || title.length > AGENDA_TITLE_MAX)
    errors.title = title.length === 0 ? "required" : "titleLength";
  if (description.length > AGENDA_DESCRIPTION_MAX)
    errors.description = "descriptionLength";
  if (
    location.length < AGENDA_LOCATION_MIN ||
    location.length > AGENDA_LOCATION_MAX
  )
    errors.locationText = location.length === 0 ? "required" : "locationLength";

  const starts = values.startsAt ? wibLocalToInstant(values.startsAt) : null;
  const ends = values.endsAt ? wibLocalToInstant(values.endsAt) : null;

  if (!values.startsAt) errors.startsAt = "required";
  else if (!starts) errors.startsAt = "dateTime";
  if (!values.endsAt) errors.endsAt = "required";
  else if (!ends) errors.endsAt = "dateTime";
  else if (starts && Date.parse(ends) <= Date.parse(starts))
    errors.endsAt = "endBeforeStart";

  if (Object.keys(errors).length > 0 || !starts || !ends) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    body: {
      unitId: values.unitId,
      title,
      description: description === "" ? null : description,
      startsAt: starts,
      endsAt: ends,
      locationText: location
    }
  };
}

/** A reason for returning or cancelling: 10 to 1000 characters once trimmed. */
export function checkReason(value: string): "ok" | "required" | "length" {
  const reason = value.trim();

  if (reason.length === 0) return "required";

  return reason.length >= AGENDA_REASON_MIN &&
    reason.length <= AGENDA_REASON_MAX
    ? "ok"
    : "length";
}
