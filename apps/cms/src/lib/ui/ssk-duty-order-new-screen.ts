/**
 * The form that starts a duty order draft (REQ-005, REQ-006), reached from the
 * "Create duty order" link of an agenda (UI-03, `?agendaId=`) or from the list
 * (UI-04) with no agenda.
 *
 * - **From an agenda.** The agenda is read and shown; its unit is the unit of the
 *   draft and the title is optional, because the server copies the title, time
 *   and place of the agenda into the draft and keeps them as they were (TST-005-1,
 *   TST-005-2). An agenda that is not confirmed offers no form, and neither does one
 *   of a unit that is no longer active (TST-005-6) or for which this person creates no
 *   duty orders (TST-005-5): the server refuses all three, and the page says why.
 * - **Without an agenda.** The person picks one of the units the server offers them, the
 *   only one being chosen already (TST-006-3), and types a title; the basis of the
 *   assignment is asked in the first step of the wizard and checked at submission
 *   (TST-006-1, TST-006-2). Where there is no unit, the page says why and who arranges
 *   it (TST-006-4).
 *
 * Creating the draft moves to the wizard of the new duty order.
 */
import { holdForNavigation } from "./admin-form-client";
import type { SskAgenda, SskApi, SskUnit } from "./ssk-api-client";
import { formatWibPeriod } from "./ssk-agenda-logic";
import { dutyOrderFailureText } from "./ssk-duty-order-failure";
import { sayDutyOrder, type SskDutyOrderText } from "./ssk-duty-order-text";
import {
  el,
  field,
  fill,
  formActions,
  formHeading,
  formNote,
  onSubmit,
  select,
  serverFieldErrors,
  showErrors,
  standStill,
  summaryBox,
  wordsAbout,
  type FieldErrors,
  type FieldSpec
} from "./ssk-ui-kit";
import { firstChoice, unitsToChooseFrom } from "./ssk-unit-choice";

export type SskDutyOrderNewOptions = {
  text: SskDutyOrderText;
  api: SskApi;
  /** The agenda the draft starts from, or `null` for a draft without one. */
  agendaId: string | null;
  /** Where the wizard of a duty order opens. */
  detailHref: (dutyOrderId: string) => string;
  listHref: string;
};

export function mountSskDutyOrderNew(
  root: HTMLElement,
  options: SskDutyOrderNewOptions
): void {
  const { text, api } = options;
  const say = sayDutyOrder(text);
  const body = el("div", { id: "ssk-duty-new-body" });
  const state = {
    agenda: null as SskAgenda | null,
    /** The units to choose from; `null` when they could not be loaded. */
    units: null as SskUnit[] | null
  };

  function buildForm(): void {
    const agenda = state.agenda;
    const units = state.units ?? [];
    const specs: FieldSpec[] = [
      { id: "ssk-dutynew-unitId", label: say("fieldUnit") },
      { id: "ssk-dutynew-title", label: say("fieldTitle") }
    ];
    const summary = summaryBox("ssk-dutynew-summary");
    const title = el("input", { type: "text", maxlength: "200" });
    const form = el(
      "form",
      {
        id: "ssk-dutynew-form",
        class: "admin-card admin-form",
        novalidate: true,
        "aria-labelledby": "ssk-dutynew-legend"
      },
      formHeading("ssk-dutynew-legend", say("newLegend")),
      formNote(
        { class: "cell-muted", id: "ssk-dutynew-hint" },
        agenda ? say("newFromAgendaHint") : say("newNoAgendaHint")
      ),
      summary,
      agenda
        ? formNote(
            { id: "ssk-dutynew-unit-fixed" },
            `${say("fieldUnit")}: `,
            el("strong", {}, agenda.unit.name)
          )
        : select(specs[0]!, [
            { value: "", label: say("unitPlaceholder") },
            ...units.map((unit) => ({ value: unit.id, label: unit.name }))
          ]),
      field(specs[1]!, title, agenda ? say("hintTitleFromAgenda") : undefined),
      formActions(
        el(
          "button",
          { type: "submit", id: "ssk-dutynew-submit", class: "btn-primary" },
          say("createDraft")
        )
      )
    );
    const unitSelect = form.querySelector<HTMLSelectElement>(
      "#ssk-dutynew-unitId"
    );

    const show = (errors: FieldErrors, general?: string): void =>
      showErrors(summary, form, specs, errors, say("errSummary"), general);

    if (unitSelect) unitSelect.value = firstChoice(units);
    fill(body, agendaSummary(), form);
    if (!agenda && !state.units)
      show({ "ssk-dutynew-unitId": say("unitsError") });

    onSubmit("ssk-dutynew-form", async () => {
      const unitId = agenda ? agenda.unit.id : (unitSelect?.value ?? "");
      const typed = title.value.trim();
      const errors: FieldErrors = {};

      if (unitId === "") errors["ssk-dutynew-unitId"] = say("errRequired");
      if (!agenda && (typed.length < 3 || typed.length > 200)) {
        errors["ssk-dutynew-title"] = say("errTitleNoAgenda");
      } else if (typed !== "" && (typed.length < 3 || typed.length > 200)) {
        errors["ssk-dutynew-title"] = say("errTitleLength");
      }
      if (Object.keys(errors).length > 0) {
        show(errors);

        return;
      }
      show({});
      const result = await standStill(
        form,
        api.createDutyOrder({
          unitId,
          ...(agenda ? { agendaId: agenda.id } : {}),
          ...(typed !== "" ? { title: typed } : {})
        })
      );

      if (!result.ok) {
        if (agenda && wordsAbout(result, "unitId")) {
          // The unit of the agenda was closed since, and this form has no field for it.
          show({}, say("errAgendaUnitInactive", { unit: agenda.unit.name }));

          return;
        }
        const byField = serverFieldErrors(result, {
          unitId: "ssk-dutynew-unitId",
          title: "ssk-dutynew-title"
        });

        show(
          byField,
          Object.keys(byField).length === 0
            ? result.code === "STATE_CONFLICT" && agenda
              ? say("errAgendaNotConfirmed")
              : dutyOrderFailureText(result, say)
            : undefined
        );

        return;
      }
      holdForNavigation();
      location.assign(options.detailHref(result.data.id));
    });
  }

  function agendaSummary(): Node | null {
    const agenda = state.agenda;

    if (!agenda) return null;

    return el(
      "section",
      {
        id: "ssk-dutynew-agenda",
        class: "admin-section",
        "aria-labelledby": "ssk-dutynew-agenda-heading"
      },
      el(
        "h2",
        { id: "ssk-dutynew-agenda-heading", class: "admin-section-title" },
        say("agendaSummary")
      ),
      el(
        "dl",
        {},
        el("dt", {}, say("fieldTitle")),
        el("dd", { id: "ssk-dutynew-agenda-title" }, agenda.title),
        el("dt", {}, say("agendaWhen")),
        el(
          "dd",
          { id: "ssk-dutynew-agenda-when" },
          formatWibPeriod(agenda.startsAt, agenda.endsAt)
        ),
        el("dt", {}, say("agendaPlace")),
        el("dd", { id: "ssk-dutynew-agenda-place" }, agenda.locationText)
      )
    );
  }

  function problem(message: string, id: string): void {
    fill(
      body,
      el(
        "p",
        { class: "state-notice state-notice--error", role: "alert", id },
        message
      ),
      el(
        "p",
        {},
        el(
          "a",
          { id: "ssk-dutynew-back", href: options.listHref },
          say("backToList")
        )
      )
    );
  }

  fill(root, body);
  void (async () => {
    fill(
      body,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );

    if (options.agendaId) {
      const result = await api.getAgenda(options.agendaId);

      if (!result.ok) {
        problem(
          result.code === "ACCESS_DENIED"
            ? text.newDenied
            : say("agendaLoadFailed"),
          "ssk-dutynew-agenda-error"
        );

        return;
      }
      state.agenda = result.data;
      if (result.data.status !== "confirmed") {
        problem(say("errAgendaNotConfirmed"), "ssk-dutynew-not-confirmed");

        return;
      }
      const unit = result.data.unit.name;

      if (!result.data.unitActive) {
        problem(
          say("errAgendaUnitInactive", { unit }),
          "ssk-dutynew-unit-inactive"
        );

        return;
      }
      if (!result.data.mayCreateDutyOrder) {
        problem(say("errAgendaOtherUnit", { unit }), "ssk-dutynew-other-unit");

        return;
      }
      buildForm();

      return;
    }
    state.units = await unitsToChooseFrom(api, "duty_order");
    if (state.units?.length === 0) {
      problem(say("noUnit"), "ssk-dutynew-no-unit");

      return;
    }
    buildForm();
  })();
}
