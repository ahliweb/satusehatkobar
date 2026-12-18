/**
 * Screen UI-03 "Detail agenda" of Satu Sehat Kobar: where one agenda stands and
 * what can be done with it next (REQ-001, REQ-002, REQ-004, ALG-001).
 *
 * ## One screen, two backends (development flow steps 11.1 and 11.3)
 *
 * Like the list (`ssk-agenda-screen.ts`), it speaks only the contract through
 * `ssk-api-client.ts`, so the mock and the real routes serve it alike.
 *
 * ## What the screen offers, and what it does not decide
 *
 * - **The next step of ALG-001, for this reader.** `planAgendaActions` turns the
 *   status, the permissions the page found and `createdByMe` into the controls: a
 *   draft is edited and proposed by its creator; a proposal is confirmed or
 *   returned by an officer; a confirmed agenda offers "Create duty order"; every
 *   state before the end offers "Cancel". A control the rule forbids is rendered
 *   with its reason rather than hidden (rule 4 of docs/ssk/ux.md): the creator who
 *   is also an officer sees why they cannot confirm their own agenda (SOD-07).
 * - **The server decides.** Whether the reader is the officer of THIS unit, whether
 *   a duty order is still active, whether the version is current: the screen sends
 *   the request and says what the contract's code means. `SELF_DECISION` names the
 *   rule and asks for another officer (TST-002-2); `AGENDA_HAS_ACTIVE_ORDER` lists
 *   the tracking codes of the duty orders that stop a cancellation (TST-004-2).
 * - **A reason, always.** Returning and cancelling ask for one in a dialog (rule 5
 *   of docs/ssk/ux.md), 10 to 1000 characters.
 * - **No duty order here.** "Create duty order" is a link to the screen that
 *   arrives with the duty order slice; this screen creates nothing of the sort.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import {
  onAction,
  onSubmit,
  onSubmitAll,
  type SubmitContext
} from "./admin-form-client";
import {
  agendaFailureText,
  agendaToFormValues,
  createAgendaForm,
  sayWith,
  type AgendaFormHandle
} from "./ssk-agenda-form";
import {
  checkReason,
  formatWibPeriod,
  planAgendaActions,
  type AgendaAction,
  type SskAgendaCapabilities
} from "./ssk-agenda-logic";
import {
  AGENDA_STATUS_GLYPH,
  AGENDA_STATUS_KEY,
  AGENDA_STATUS_TONE
} from "./ssk-agenda-screen";
import type { SskAgendaText, SskAgendaTextKey } from "./ssk-agenda-text";
import type { SskAgenda, SskApi, SskUnit } from "./ssk-api-client";
import {
  el,
  field,
  fill,
  pill,
  section,
  showErrors,
  summaryBox
} from "./ssk-ui-kit";

export type SskAgendaDetailOptions = {
  text: SskAgendaText;
  api: SskApi;
  agendaId: string;
  capabilities?: Partial<SskAgendaCapabilities>;
  /** The list this screen came from. */
  listHref: string;
  /** Where "Create duty order" leads (the duty order slice builds that screen). */
  createDutyOrderHref: (agendaId: string) => string;
};

const NOTE_KEY: Record<SskAgenda["status"], SskAgendaTextKey> = {
  draft: "noteDraft",
  proposed: "noteProposed",
  confirmed: "noteConfirmed",
  cancelled: "noteCancelled",
  completed: "noteCompleted"
};

type ReasonMode = "return" | "cancel";

export function mountSskAgendaDetail(
  root: HTMLElement,
  options: SskAgendaDetailOptions
): void {
  const { text, api, agendaId } = options;
  const caps: SskAgendaCapabilities = {
    create: true,
    update: true,
    approve: true,
    cancel: true,
    createDutyOrder: true,
    ...options.capabilities
  };
  const say = sayWith(text);

  const state = {
    agenda: null as SskAgenda | null,
    units: [] as SskUnit[],
    unitsFailed: false,
    editing: false,
    reasonMode: null as ReasonMode | null
  };

  const flash = el("p", {
    id: "ssk-flash",
    role: "status",
    class: "state-notice"
  });
  flash.hidden = true;
  const problem = el("p", {
    id: "ssk-agenda-problem",
    class: "state-notice state-notice--error",
    role: "alert"
  });
  problem.hidden = true;

  function notify(message: string): void {
    problem.hidden = true;
    flash.textContent = message;
    flash.hidden = false;
  }

  function complain(message: string): void {
    flash.hidden = true;
    problem.textContent = message;
    problem.hidden = false;
  }

  const body = el("div", { id: "ssk-agenda-detail" });

  // ---- the edit form -------------------------------------------------------

  const editForm: AgendaFormHandle = createAgendaForm({
    say,
    prefix: "ssk-agendaedit",
    legend: say("editLegend"),
    submitLabel: say("saveDraft"),
    extra: [
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          id: "ssk-agendaedit-cancel",
          "data-ssk-cancel-edit": ""
        },
        say("cancelEdit")
      )
    ]
  });
  const editHost = el("div", { id: "ssk-agenda-edit-host" });

  async function loadUnits(): Promise<void> {
    const units: SskUnit[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < 4; page += 1) {
      const result = await api.listUnits({ limit: "50", cursor });

      if (!result.ok) {
        state.unitsFailed = true;

        return;
      }
      units.push(
        ...result.data.items.filter((unit) => unit.status === "active")
      );
      if (!result.data.nextCursor) break;
      cursor = result.data.nextCursor;
    }
    state.units = units;
  }

  function openEdit(agenda: SskAgenda): void {
    const known = state.units.some((unit) => unit.id === agenda.unit.id);
    const options_ = known
      ? state.units
      : [...state.units, { id: agenda.unit.id, name: agenda.unit.name }];

    editForm.setUnits(options_, agenda.unit.id);
    if (state.unitsFailed) editForm.unitsFailed();
    editForm.write(agendaToFormValues(agenda));
    editForm.clearErrors();
    state.editing = true;
    fill(editHost, editForm.form);
    editForm.form.querySelector<HTMLElement>("#ssk-agendaedit-title")?.focus();
  }

  function closeEdit(): void {
    state.editing = false;
    fill(editHost);
  }

  // ---- the reason dialog ---------------------------------------------------

  const reasonSpec = { id: "ssk-reason-reason", label: say("fieldReason") };
  const reasonTitle = el("h3", { id: "ssk-reason-title" });
  const reasonMessage = el("p", { id: "ssk-reason-message" });
  const reasonSummary = summaryBox("ssk-reason-summary");
  const reasonSubmit = el("button", {
    type: "submit",
    id: "ssk-reason-submit"
  });
  const reasonForm = el(
    "form",
    {
      id: "ssk-reason-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-reason-title"
    },
    reasonTitle,
    reasonMessage,
    reasonSummary,
    ...field(
      reasonSpec,
      el("textarea", { rows: "4", maxlength: "1000" }),
      say("hintReason")
    ),
    el(
      "button",
      {
        type: "button",
        class: "module-toggle",
        "data-ssk-close-reason": ""
      },
      say("close")
    ),
    reasonSubmit
  );
  const reasonDialog = el(
    "dialog",
    {
      id: "ssk-reason-dialog",
      role: "dialog",
      "aria-labelledby": "ssk-reason-title",
      "aria-describedby": "ssk-reason-message"
    },
    reasonForm
  );
  const reasonInput =
    reasonForm.querySelector<HTMLTextAreaElement>("#ssk-reason-reason")!;

  function showReason(errorText?: string, fieldText?: string): void {
    showErrors(
      reasonSummary,
      reasonForm,
      [reasonSpec],
      fieldText ? { [reasonSpec.id]: fieldText } : {},
      say("errSummary"),
      errorText
    );
  }

  function openReason(mode: ReasonMode): void {
    state.reasonMode = mode;
    reasonTitle.textContent = say(
      mode === "return" ? "reasonReturnTitle" : "reasonCancelTitle"
    );
    reasonMessage.textContent = say(
      mode === "return" ? "reasonReturnMessage" : "reasonCancelMessage"
    );
    reasonSubmit.textContent = say(
      mode === "return" ? "confirmReturn" : "confirmCancel"
    );
    reasonInput.value = "";
    showReason();
    reasonDialog.showModal();
    reasonInput.focus();
  }

  function closeReason(): void {
    reasonDialog.close();
    state.reasonMode = null;
  }

  async function submitReason({ data }: SubmitContext): Promise<void> {
    const agenda = state.agenda;
    const mode = state.reasonMode;

    if (!agenda || !mode) return;
    const reason = String(data.get("reason") ?? "").trim();

    if (checkReason(reason) !== "ok") {
      showReason(undefined, say("errReason"));

      return;
    }

    const result =
      mode === "return"
        ? await api.returnAgenda(agenda.id, agenda.rowVersion, reason)
        : await api.cancelAgenda(agenda.id, agenda.rowVersion, reason);

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        closeReason();
        await reload();
        complain(agendaFailureText(result, say));

        return;
      }
      const fields = result.details?.fields;

      if (result.code === "VALIDATION_ERROR" && Array.isArray(fields)) {
        showReason(undefined, say("errReason"));

        return;
      }
      showReason(agendaFailureText(result, say));

      return;
    }

    closeReason();
    state.agenda = result.data;
    notify(say(mode === "return" ? "doneReturned" : "doneCancelled"));
    render();
  }

  // ---- the detail ----------------------------------------------------------

  function fact(label: string, value: string, id: string): Node[] {
    const dt = el("dt", {}, label);
    const dd = el("dd", { id }, value);

    dd.style.setProperty("margin", "0 0 var(--sp-3)");
    dt.style.setProperty("font-weight", "600");

    return [dt, dd];
  }

  function actionButton(
    label: string,
    attr: string,
    extra: Record<string, string | boolean> = {}
  ): HTMLElement {
    return el(
      "button",
      { type: "button", class: "module-toggle", [attr]: "", ...extra },
      label
    );
  }

  function render(): void {
    const agenda = state.agenda;

    if (!agenda) return;
    const plan = planAgendaActions(agenda, caps);
    const offers = (action: AgendaAction): boolean =>
      plan.offered.includes(action);
    const refusedSelf = plan.refused.some(
      (entry) => entry.action === "confirm" && entry.reason === "selfConfirm"
    );
    const actions = el("div", {
      class: "row-actions",
      id: "ssk-agenda-actions"
    });

    if (offers("edit"))
      actions.append(
        actionButton(say("actEdit"), "data-ssk-edit", {
          id: "ssk-agenda-edit"
        })
      );
    if (offers("propose"))
      actions.append(
        actionButton(say("actPropose"), "data-ssk-propose", {
          id: "ssk-agenda-propose"
        })
      );
    if (offers("confirm"))
      actions.append(
        actionButton(say("actConfirm"), "data-ssk-confirm", {
          id: "ssk-agenda-confirm"
        })
      );
    if (refusedSelf) {
      actions.append(
        actionButton(say("actConfirm"), "data-ssk-confirm", {
          id: "ssk-agenda-confirm",
          disabled: true,
          "aria-describedby": "ssk-agenda-self-note"
        }),
        el(
          "span",
          { id: "ssk-agenda-self-note", class: "cell-muted" },
          say("noteSelfConfirm")
        )
      );
    }
    if (offers("return"))
      actions.append(
        actionButton(say("actReturn"), "data-ssk-return", {
          id: "ssk-agenda-return"
        })
      );
    if (offers("createDutyOrder"))
      actions.append(
        el(
          "a",
          {
            id: "ssk-agenda-create-duty-order",
            class: "btn btn-primary",
            href: options.createDutyOrderHref(agenda.id)
          },
          say("actCreateDutyOrder")
        )
      );
    if (offers("cancel"))
      actions.append(
        actionButton(say("actCancel"), "data-ssk-cancel", {
          id: "ssk-agenda-cancel"
        })
      );

    const facts = el(
      "dl",
      { id: "ssk-agenda-facts" },
      ...fact(say("fieldUnit"), agenda.unit.name, "ssk-agenda-unit"),
      ...fact(
        say("colWhen"),
        formatWibPeriod(agenda.startsAt, agenda.endsAt),
        "ssk-agenda-when"
      ),
      ...fact(say("fieldPlace"), agenda.locationText, "ssk-agenda-place"),
      ...fact(
        say("fieldDescription"),
        agenda.description ?? say("noDescription"),
        "ssk-agenda-description"
      )
    );

    fill(
      body,
      section(
        "ssk-agenda-summary",
        agenda.title,
        el(
          "p",
          {},
          pill(
            say(AGENDA_STATUS_KEY[agenda.status]),
            AGENDA_STATUS_TONE[agenda.status],
            AGENDA_STATUS_GLYPH[agenda.status]
          ),
          " ",
          el(
            "span",
            { id: "ssk-agenda-note", class: "cell-muted" },
            say(NOTE_KEY[agenda.status])
          )
        ),
        facts,
        el(
          "p",
          { id: "ssk-agenda-orders" },
          say("activeOrders", { count: String(agenda.activeDutyOrders) })
        ),
        actions,
        editHost
      )
    );
    if (state.editing && !offers("edit")) closeEdit();
  }

  async function reload(): Promise<boolean> {
    fill(
      body,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.getAgenda(agendaId);

    if (!result.ok) {
      fill(
        body,
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-agenda-load-error"
          },
          result.code === "ACCESS_DENIED"
            ? text.detailDenied
            : result.code === "NOT_FOUND"
              ? say("errNotFound")
              : text.detailLoadFailed
        ),
        result.code === "ACCESS_DENIED" || result.code === "NOT_FOUND"
          ? null
          : el(
              "button",
              {
                type: "button",
                class: "module-toggle",
                "data-ssk-retry-agenda": ""
              },
              say("retry")
            )
      );
      state.agenda = null;

      return false;
    }

    state.agenda = result.data;
    closeEdit();
    render();

    return true;
  }

  // ---- the moves -----------------------------------------------------------

  async function move(
    run: (agenda: SskAgenda) => ReturnType<SskApi["proposeAgenda"]>,
    done: SskAgendaTextKey
  ): Promise<void> {
    const agenda = state.agenda;

    if (!agenda) return;
    const result = await run(agenda);

    if (!result.ok) {
      const stale = result.code === "STALE_VERSION";

      if (stale || result.code === "NOT_FOUND") await reload();
      complain(agendaFailureText(result, say));

      return;
    }

    state.agenda = result.data;
    notify(say(done));
    render();
  }

  async function submitEdit(): Promise<void> {
    const agenda = state.agenda;

    if (!agenda) return;
    const form = editForm.validate();

    if (!form) return;
    const result = await api.updateAgenda(agenda.id, {
      ...form,
      rowVersion: agenda.rowVersion
    });

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        await reload();
        complain(agendaFailureText(result, say));

        return;
      }
      editForm.showFailure(result);

      return;
    }

    state.agenda = result.data;
    closeEdit();
    notify(say("savedDraft"));
    render();
  }

  // ---- assemble ----------------------------------------------------------------

  fill(
    root,
    el(
      "p",
      {},
      el(
        "a",
        { id: "ssk-agenda-back", href: options.listHref },
        say("backToList")
      )
    ),
    flash,
    problem,
    body,
    reasonDialog
  );

  // The edit form is built when "Edit draft" is pressed, so it is bound by selector.
  onSubmitAll("#ssk-agendaedit-form", submitEdit);
  onSubmit("ssk-reason-form", submitReason);

  onAction("[data-ssk-edit]", () => {
    if (state.agenda) openEdit(state.agenda);
  });
  onAction("[data-ssk-cancel-edit]", () => {
    closeEdit();
    document.getElementById("ssk-agenda-edit")?.focus();
  });
  onAction("[data-ssk-propose]", () =>
    move(
      (agenda) => api.proposeAgenda(agenda.id, agenda.rowVersion),
      "doneProposed"
    )
  );
  onAction("[data-ssk-confirm]", () =>
    move(
      (agenda) => api.confirmAgenda(agenda.id, agenda.rowVersion),
      "doneConfirmed"
    )
  );
  onAction("[data-ssk-return]", () => openReason("return"));
  onAction("[data-ssk-cancel]", () => openReason("cancel"));
  onAction("[data-ssk-close-reason]", () => closeReason());
  onAction("[data-ssk-retry-agenda]", () => void reload());

  void (async () => {
    if (caps.update) await loadUnits();
    await reload();
  })();
}
