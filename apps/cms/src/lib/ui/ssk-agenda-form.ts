/**
 * The agenda form (REQ-001) and the words for a refusal, shared by the list
 * screen (UI-02, which creates a draft) and the detail screen (UI-03, which edits
 * one). The form is built with DOM calls and `textContent`, never `innerHTML`.
 *
 * Time is typed in WIB: the two `datetime-local` controls carry no zone, and
 * `ssk-agenda-logic.ts` reads them as the tenant's zone (UTC+7).
 */
import type { SskApiFailure, SskUnit } from "./ssk-api-client";
import {
  checkAgendaForm,
  instantToWibLocal,
  type AgendaBody,
  type AgendaFormError,
  type AgendaFormField,
  type AgendaFormValues
} from "./ssk-agenda-logic";
import type { SskAgendaText, SskAgendaTextKey } from "./ssk-agenda-text";
import {
  el,
  field,
  fieldRow,
  formActions,
  formHeading,
  formNote,
  select,
  serverFieldErrors,
  showErrors,
  summaryBox,
  type FieldErrors,
  type FieldSpec
} from "./ssk-ui-kit";
import { firstChoice } from "./ssk-unit-choice";

/** Replaces `{name}` in a dictionary string. */
export function sayWith(text: SskAgendaText) {
  return (key: SskAgendaTextKey, values: Record<string, string> = {}): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

export type Say = ReturnType<typeof sayWith>;

const FORM_ERROR_KEY: Record<AgendaFormError, SskAgendaTextKey> = {
  required: "errRequired",
  titleLength: "errTitleLength",
  descriptionLength: "errDescriptionLength",
  locationLength: "errLocationLength",
  dateTime: "errDateTime",
  endBeforeStart: "errEndBeforeStart"
};

/**
 * What a refusal that is not tied to a field means for the person. The codes are
 * the contract's; the screen words them itself and never shows the server's text.
 */
export function agendaFailureText(failure: SskApiFailure, say: Say): string {
  switch (failure.code) {
    case "ACCESS_DENIED":
      return say("errAccessDenied");
    case "MFA_ENROLMENT_REQUIRED":
      return say("errSecondFactor");
    case "RATE_LIMITED":
      return say("errRate");
    case "NOT_FOUND":
      return say("errNotFound");
    case "STATE_CONFLICT":
      return say("errStateConflict");
    case "IDEMPOTENCY_CONFLICT":
      return say("errIdempotency");
    case "STALE_VERSION":
      return say("errStale");
    case "SELF_DECISION":
      return say("errSelfDecision");
    case "NOT_OFFICE_HOLDER":
      return say("errNotOfficeHolder");
    case "AGENDA_HAS_ACTIVE_ORDER": {
      const codes = failure.details?.trackingCodes;
      const list = Array.isArray(codes)
        ? codes.filter((code): code is string => typeof code === "string")
        : [];

      return list.length > 0
        ? say("errActiveOrders", { codes: list.join(", ") })
        : say("errActiveOrdersNoCode");
    }
    default:
      return say("errGeneric");
  }
}

export type AgendaFormHandle = {
  form: HTMLFormElement;
  /**
   * The units the person can organise an agenda for. `selected`, or what was chosen before,
   * stays if it is in the list; otherwise the only unit there is becomes the choice.
   */
  setUnits(
    units: readonly Pick<SskUnit, "id" | "name">[],
    selected?: string
  ): void;
  /** The units could not be loaded: the control says so and the form cannot be sent. */
  unitsFailed(): void;
  read(): AgendaFormValues;
  write(values: Partial<AgendaFormValues>): void;
  /** Client-side check; shows the errors and returns the body, or `null`. */
  validate(): AgendaBody | null;
  /** Shows what the server said about the fields, or a general line. */
  showFailure(failure: SskApiFailure): void;
  clearErrors(): void;
};

export type AgendaFormOptions = {
  say: Say;
  /** `ssk-agenda` or `ssk-agendaedit`: the prefix of every id in the form. */
  prefix: string;
  /** The heading of the form, or the id of the heading that already stands above it. */
  title: { text: string } | { headingId: string };
  hint?: string;
  submitLabel: string;
  /** Extra buttons placed after the submit button (a cancel, say). */
  extra?: Node[];
};

const FIELD_ORDER: AgendaFormField[] = [
  "unitId",
  "title",
  "description",
  "startsAt",
  "endsAt",
  "locationText"
];

export function createAgendaForm(options: AgendaFormOptions): AgendaFormHandle {
  const { say, prefix } = options;
  const id = (name: AgendaFormField): string => `${prefix}-${name}`;
  const label: Record<AgendaFormField, string> = {
    unitId: say("fieldUnit"),
    title: say("fieldTitle"),
    description: say("fieldDescription"),
    startsAt: say("fieldStarts"),
    endsAt: say("fieldEnds"),
    locationText: say("fieldPlace")
  };
  const specs: FieldSpec[] = FIELD_ORDER.map((name) => ({
    id: id(name),
    label: label[name]
  }));
  const specOf = (name: AgendaFormField): FieldSpec => ({
    id: id(name),
    label: label[name]
  });
  const summary = summaryBox(`${prefix}-summary`);
  const { title } = options;
  const headingId = "headingId" in title ? title.headingId : `${prefix}-legend`;

  const description = el("textarea", { rows: "3", maxlength: "2000" });
  const form = el(
    "form",
    {
      id: `${prefix}-form`,
      class: "admin-card admin-form",
      novalidate: true,
      "aria-labelledby": headingId
    },
    "text" in title ? formHeading(headingId, title.text) : null,
    options.hint ? formNote({ class: "cell-muted" }, options.hint) : null,
    summary,
    select(specOf("unitId"), [{ value: "", label: say("unitPlaceholder") }]),
    field(specOf("title"), el("input", { type: "text", maxlength: "200" })),
    field(specOf("description"), description, say("hintDescription")),
    fieldRow(
      field(specOf("startsAt"), el("input", { type: "datetime-local" })),
      field(specOf("endsAt"), el("input", { type: "datetime-local" }))
    ),
    field(
      specOf("locationText"),
      el("input", { type: "text", maxlength: "200" })
    ),
    formActions(
      el(
        "button",
        { type: "submit", id: `${prefix}-submit`, class: "btn-primary" },
        options.submitLabel
      ),
      ...(options.extra ?? [])
    )
  );

  const control = (name: AgendaFormField) =>
    form.querySelector<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >(`#${id(name)}`)!;

  function show(errors: FieldErrors, general?: string): void {
    showErrors(summary, form, specs, errors, say("errSummary"), general);
  }

  return {
    form,
    setUnits(units, selected) {
      const unitSelect = control("unitId") as HTMLSelectElement;
      const keep = selected ?? unitSelect.value;

      unitSelect.replaceChildren(
        el("option", { value: "" }, say("unitPlaceholder")),
        ...units.map((unit) => el("option", { value: unit.id }, unit.name))
      );
      unitSelect.value = units.some((unit) => unit.id === keep)
        ? keep
        : firstChoice(units);
    },
    unitsFailed() {
      show({ [id("unitId")]: say("unitsError") });
    },
    read() {
      return {
        unitId: control("unitId").value,
        title: control("title").value,
        description: control("description").value,
        startsAt: control("startsAt").value,
        endsAt: control("endsAt").value,
        locationText: control("locationText").value
      };
    },
    write(values) {
      for (const name of FIELD_ORDER) {
        const value = values[name];

        if (value !== undefined) control(name).value = value;
      }
    },
    validate() {
      const checked = checkAgendaForm(this.read());

      if (checked.ok) {
        show({});

        return checked.body;
      }

      const errors: FieldErrors = {};

      for (const name of FIELD_ORDER) {
        const error = checked.errors[name];

        if (error) errors[id(name)] = say(FORM_ERROR_KEY[error]);
      }
      show(errors);

      return null;
    },
    showFailure(failure) {
      const byField = serverFieldErrors(failure, {
        unitId: id("unitId"),
        title: id("title"),
        description: id("description"),
        startsAt: id("startsAt"),
        endsAt: id("endsAt"),
        locationText: id("locationText")
      });

      show(
        byField,
        Object.keys(byField).length === 0
          ? agendaFailureText(failure, say)
          : undefined
      );
    },
    clearErrors() {
      show({});
    }
  };
}

/** The form fields of an agenda that is already stored, as the edit form starts them. */
export function agendaToFormValues(agenda: {
  unit: { id: string };
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  locationText: string;
}): AgendaFormValues {
  return {
    unitId: agenda.unit.id,
    title: agenda.title,
    description: agenda.description ?? "",
    startsAt: instantToWibLocal(agenda.startsAt),
    endsAt: instantToWibLocal(agenda.endsAt),
    locationText: agenda.locationText
  };
}
