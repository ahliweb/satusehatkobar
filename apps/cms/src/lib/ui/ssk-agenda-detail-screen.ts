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
 *   status, the permissions the page found and what the agenda says about its reader
 *   (`createdByMe`, `mayDecide`, `mayCreateDutyOrder`) into the controls: a draft is
 *   edited and proposed by its creator; a proposal is confirmed or returned by an
 *   officer of its unit; a confirmed agenda offers "Create duty order"; every state
 *   before the end offers "Cancel". Where the reader does not take the next step, the
 *   screen says why (rule 4 of docs/ssk/ux.md): the creator who is also an officer
 *   finds the button disabled with its reason (SOD-07), somebody who holds no office in
 *   the unit, or does not work there, reads who does it (TST-002-6, TST-005-5), and
 *   where the unit is no longer active everybody reads that (TST-005-6).
 * - **The server decides.** Whether the reader's term has ended since, whether a duty
 *   order is still active, whether the version is current: the screen sends the
 *   request and says what the contract's code means. `SELF_DECISION` names the rule
 *   and asks for another officer (TST-002-2); `AGENDA_HAS_ACTIVE_ORDER` lists the
 *   tracking codes of the duty orders that stop a cancellation (TST-004-2).
 * - **A reason, always.** Returning and cancelling ask for one in a dialog (rule 5
 *   of docs/ssk/ux.md), 10 to 1000 characters. The reader of a returned or cancelled
 *   agenda finds it above the facts, with the time and the side that gave it; it goes
 *   when the agenda is confirmed (TST-002-3, TST-002-4, TST-004-3).
 * - **No duty order here.** "Create duty order" is a link to the screen that
 *   arrives with the duty order slice; this screen creates nothing of the sort.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import {
  agendaFailureText,
  agendaToFormValues,
  createAgendaForm,
  sayWith,
  type AgendaFormHandle
} from "./ssk-agenda-form";
import {
  checkReason,
  formatWibInstant,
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
  asWritten,
  askDialog,
  el,
  fact,
  fill,
  goOnTo,
  onAction,
  onSubmit,
  onSubmitAll,
  pageNotices,
  pill,
  section,
  standStill,
  styled,
  wordsAbout
} from "./ssk-ui-kit";
import { unitsToChooseFrom } from "./ssk-unit-choice";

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

/** Whose words the last return or cancellation carries. */
const REASON_KEY: Record<
  "returned" | "cancelled",
  Record<"creator" | "officer", SskAgendaTextKey>
> = {
  returned: { creator: "returnedByCreator", officer: "returnedByOfficer" },
  cancelled: { creator: "cancelledByCreator", officer: "cancelledByOfficer" }
};

type ReasonMode = "return" | "cancel";

/** Refusals that say the agenda on the screen, or what its reader may do with it, is out of date. */
const OUT_OF_DATE: readonly string[] = [
  "STALE_VERSION",
  "NOT_FOUND",
  "NOT_OFFICE_HOLDER",
  "ACCESS_DENIED"
];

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
    /** The units a draft can move to; `null` until they are known. */
    units: null as SskUnit[] | null,
    editing: false,
    reasonMode: null as ReasonMode | null
  };

  const notices = pageNotices("ssk-flash", "ssk-agenda-problem");
  const body = el("div", { id: "ssk-agenda-detail" });

  // ---- the edit form -------------------------------------------------------

  const editForm: AgendaFormHandle = createAgendaForm({
    say,
    prefix: "ssk-agendaedit",
    title: { text: say("editLegend") },
    submitLabel: say("saveDraft"),
    extra: [
      el(
        "button",
        {
          type: "button",
          class: "btn-secondary",
          id: "ssk-agendaedit-cancel",
          "data-ssk-cancel-edit": ""
        },
        say("cancelEdit")
      )
    ]
  });
  const editHost = styled(el("div", { id: "ssk-agenda-edit-host" }), {
    "margin-block-start": "var(--sp-4)"
  });

  /** The form takes the place of the actions, which act on the draft as it was saved. */
  function setEditing(editing: boolean): void {
    const actions = body.querySelector<HTMLElement>("#ssk-agenda-actions");

    state.editing = editing;
    fill(editHost, editing ? editForm.form : null);
    if (actions) actions.hidden = editing;
  }

  function openEdit(agenda: SskAgenda): void {
    const offered: Pick<SskUnit, "id" | "name">[] = state.units ?? [];

    // The unit of the draft stays, also when it was closed and is not offered any more: the
    // server asks for one of the others only when the unit is changed (TST-001-5).
    editForm.setUnits(
      offered.some((unit) => unit.id === agenda.unit.id)
        ? offered
        : [...offered, agenda.unit],
      agenda.unit.id
    );
    editForm.write(agendaToFormValues(agenda));
    editForm.clearErrors();
    if (!state.units) editForm.unitsFailed();
    setEditing(true);
    editForm.form.querySelector<HTMLElement>("#ssk-agendaedit-title")?.focus();
  }

  function leaveEdit(): void {
    setEditing(false);
    goOnTo(body.querySelector<HTMLElement>("#ssk-agenda-edit"));
  }

  // ---- the reason dialog ---------------------------------------------------

  const reasonDialog = askDialog(
    "ssk-reason",
    { id: "ssk-reason-reason", label: say("fieldReason") },
    el("textarea", { rows: "4", maxlength: "1000" }),
    {
      hint: say("hintReason"),
      cancel: say("close"),
      errSummary: say("errSummary")
    },
    "data-ssk-close-reason",
    notices
  );

  function openReason(mode: ReasonMode): void {
    state.reasonMode = mode;
    if (mode === "return") {
      reasonDialog.open(
        say("reasonReturnTitle"),
        say("confirmReturn"),
        say("reasonReturnMessage")
      );
    } else {
      reasonDialog.open(
        say("reasonCancelTitle"),
        say("confirmCancel"),
        say("reasonCancelMessage")
      );
    }
  }

  function closeReason(): void {
    reasonDialog.close();
    state.reasonMode = null;
  }

  async function submitReason(): Promise<void> {
    const agenda = state.agenda;
    const mode = state.reasonMode;

    if (!agenda || !mode) return;
    const reason = reasonDialog.value();

    if (checkReason(reason) !== "ok") {
      reasonDialog.show(undefined, say("errReason"));

      return;
    }

    const result =
      mode === "return"
        ? await api.returnAgenda(agenda.id, agenda.rowVersion, reason)
        : await api.cancelAgenda(agenda.id, agenda.rowVersion, reason);

    if (!result.ok) {
      if (OUT_OF_DATE.includes(result.code)) {
        closeReason();
        await reload();
        notices.complain(agendaFailureText(result, say));

        return;
      }
      const wrongReason = wordsAbout(result, "reason");

      reasonDialog.refuse(
        state.reasonMode === mode,
        (reason) =>
          say(mode === "return" ? "notReturned" : "notCancelled", { reason }),
        wrongReason ? undefined : agendaFailureText(result, say),
        wrongReason
      );

      return;
    }

    closeReason();
    state.agenda = result.data;
    render();
    notices.notify(say(mode === "return" ? "doneReturned" : "doneCancelled"));
  }

  // ---- the detail ----------------------------------------------------------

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

  /** Why the agenda came back or ends here; a confirmed one has left that behind. */
  function lastReason(agenda: SskAgenda): HTMLElement | null {
    const last = agenda.lastReason;

    if (!last || agenda.status === "confirmed" || agenda.status === "completed")
      return null;
    const kind = agenda.status === "cancelled" ? "cancelled" : "returned";

    return el(
      "div",
      { id: "ssk-agenda-reason", class: "state-notice" },
      say(REASON_KEY[kind][last.givenBy], { when: formatWibInstant(last.at) }),
      styled(
        asWritten(el("div", {}, say("reasonGiven", { reason: last.reason }))),
        { color: "var(--color-text)" }
      )
    );
  }

  function render(): void {
    const agenda = state.agenda;

    if (!agenda) return;
    const plan = planAgendaActions(agenda, caps);
    const offers = (action: AgendaAction): boolean =>
      plan.offered.includes(action);
    const refused = plan.refused.map((entry) => entry.reason);
    const unit = agenda.unit.name;
    const nextStep = refused.includes("notOfficer")
      ? say("noteNotOfficer", { unit })
      : refused.includes("unitInactive")
        ? say("noteUnitInactive", { unit })
        : refused.includes("otherUnit")
          ? say("noteOtherUnit", { unit })
          : null;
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
          id: "ssk-agenda-propose",
          class: "btn-primary"
        })
      );
    if (offers("confirm"))
      actions.append(
        actionButton(say("actConfirm"), "data-ssk-confirm", {
          id: "ssk-agenda-confirm",
          class: "btn-primary"
        })
      );
    if (refused.includes("selfConfirm")) {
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
            class: "btn-primary",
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
        lastReason(agenda),
        facts,
        el(
          "p",
          { id: "ssk-agenda-orders" },
          say("activeOrders", { count: String(agenda.activeDutyOrders) })
        ),
        nextStep
          ? el(
              "p",
              { id: "ssk-agenda-next-step", class: "cell-muted" },
              nextStep
            )
          : null,
        actions,
        editHost
      )
    );
    setEditing(state.editing && offers("edit"));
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
    state.editing = false;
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
    notices.clear();
    const result = await run(agenda);

    if (!result.ok) {
      if (OUT_OF_DATE.includes(result.code)) await reload();
      notices.complain(agendaFailureText(result, say));

      return;
    }

    state.agenda = result.data;
    render();
    notices.notify(say(done));
  }

  async function submitEdit(): Promise<void> {
    const agenda = state.agenda;

    if (!agenda) return;
    notices.clear();
    const form = editForm.validate();

    if (!form) return;
    const result = await standStill(
      editForm.form,
      api.updateAgenda(agenda.id, { ...form, rowVersion: agenda.rowVersion })
    );

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        await reload();
        notices.complain(agendaFailureText(result, say));

        return;
      }
      editForm.showFailure(result);

      return;
    }

    state.agenda = result.data;
    render();
    leaveEdit();
    notices.notify(say("savedDraft"));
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
    ...notices.lines,
    body,
    reasonDialog.dialog
  );

  // The edit form is built when "Edit draft" is pressed, so it is bound by selector.
  onSubmitAll("#ssk-agendaedit-form", submitEdit);
  onSubmit("ssk-reason-form", submitReason);

  onAction("[data-ssk-edit]", () => {
    if (state.agenda) openEdit(state.agenda);
  });
  onAction("[data-ssk-cancel-edit]", () => leaveEdit());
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
    if (caps.update) state.units = await unitsToChooseFrom(api, "agenda");
    await reload();
  })();
}
