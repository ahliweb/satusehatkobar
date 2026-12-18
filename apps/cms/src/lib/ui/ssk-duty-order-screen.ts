/**
 * Screens UI-05 "Wizard Surat Tugas" and UI-06 "Detail" of Satu Sehat Kobar: one
 * duty order, filled in step by step while it is a draft (or returned), and read
 * as a whole once it has been submitted (REQ-005 to REQ-010, REQ-034, REQ-035,
 * REQ-051).
 *
 * ## One screen, two backends (development flow steps 11.1 and 11.3)
 *
 * The screen reads and writes only through `ssk-api-client.ts`, which speaks the
 * contract, so it works the same against the repository-root mock
 * (`tools/ssk/mock.ts`) and the real routes.
 *
 * ## What the screen shows, and what it does not decide
 *
 * - **Steps, not one long form.** Basis and period, members, destinations, costs,
 *   and a last step that checks what is missing and submits. Each step saves on its
 *   own (`sskDutyOrderUpdate`, `sskDutyCostsReplace`) so a person can leave and
 *   come back; the steps are links too, because the order in which a person
 *   remembers things is not the order of the form.
 * - **Costs are the server's arithmetic (REQ-009).** A cost line is typed as a
 *   quantity and a unit price; the amount of a line and the total are what the
 *   server returned, shown as text. The screen never multiplies and never sends an
 *   amount (TST-009-1, TST-009-2).
 * - **Costs are for those who work with them (REQ-034).** A reader without the
 *   permission to read costs sees only that the order has cost or has none
 *   (TST-034-1); a refusal of the cost read is worded, not hidden (TST-034-2).
 * - **The SPD fields only when there is cost (REQ-051).** The departure place and
 *   the means of transport are not asked of an order with no cost line
 *   (TST-051-2), and are required before the step is left once it has one
 *   (TST-051-1).
 * - **The NIP is masked by the server (REQ-035).** The screen prints what the API
 *   returned and holds no other form of it.
 * - **A submitted order is read-only (ALG-002).** Content changes only in a draft
 *   or a returned order; the controls disappear instead of failing, and the note
 *   says why.
 *
 * Text nodes are built with DOM calls, never `innerHTML`, so data from the API
 * cannot become markup.
 */
import { onAction, onSubmitAll, type SubmitContext } from "./admin-form-client";
import {
  SSK_COST_COMPONENTS,
  type SskApi,
  type SskConflict,
  type SskCostComponent,
  type SskCosts,
  type SskDutyOrder,
  type SskMember,
  type SskStaff
} from "./ssk-api-client";
import { dutyOrderFailureText } from "./ssk-duty-order-failure";
import { COMPONENT_KEY, formatPeriod } from "./ssk-duty-order-display";
import {
  WIZARD_STEPS,
  checkBasics,
  checkCosts,
  checkDestinations,
  formatMoney,
  isEditable,
  missingForSubmission,
  splitConflicts,
  type BasicsError,
  type BasicsField,
  type CostRow,
  type DestinationRow,
  type DutyOrderCapabilities,
  type MissingItem,
  type WizardStepId
} from "./ssk-duty-order-logic";
import {
  sayDutyOrder,
  type SskDutyOrderText,
  type SskDutyOrderTextKey
} from "./ssk-duty-order-text";
import {
  el,
  emptyState,
  field,
  fieldGroup,
  fill,
  formatCalendarDay,
  section,
  serverFieldErrors,
  showErrors,
  summaryBox,
  table,
  type Child,
  type FieldErrors,
  type FieldSpec
} from "./ssk-ui-kit";

export type SskDutyOrderOptions = {
  text: SskDutyOrderText;
  api: SskApi;
  orderId: string;
  listHref: string;
  /** Where the letters of an order open (UI-08); left out, no link is drawn. */
  documentsHref?: (dutyOrderId: string) => string;
  capabilities?: Partial<DutyOrderCapabilities>;
};

const STEP_KEY: Record<WizardStepId, SskDutyOrderTextKey> = {
  basics: "stepBasics",
  members: "stepMembers",
  destinations: "stepDestinations",
  costs: "stepCosts",
  review: "stepReview"
};
const MISSING_KEY: Record<MissingItem, SskDutyOrderTextKey> = {
  title: "missTitle",
  task: "missTask",
  basis: "missBasis",
  period: "missPeriod",
  members: "missMembers",
  destinations: "missDestinations",
  departFrom: "missDepartFrom",
  transportMode: "missTransportMode"
};
/** The step where each missing item is fixed. */
const MISSING_STEP: Record<MissingItem, WizardStepId> = {
  title: "basics",
  task: "basics",
  basis: "basics",
  period: "basics",
  members: "members",
  destinations: "destinations",
  departFrom: "costs",
  transportMode: "costs"
};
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
const BASICS_ERROR_KEY: Record<BasicsError, SskDutyOrderTextKey> = {
  required: "errRequired",
  titleLength: "errTitleLength",
  taskLength: "errTaskLength",
  basisLength: "errBasisLength",
  date: "errDate",
  endBeforeStart: "errEndBeforeStart"
};
const MEMBERS_MAX = 100;
const DESTINATIONS_MAX = 30;
const COST_LINES_MAX = 300;

type CostsState = "none" | "ok" | "denied" | "error";

export async function mountSskDutyOrder(
  root: HTMLElement,
  options: SskDutyOrderOptions
): Promise<void> {
  // The drawing code is its own chunk: the controller alone would pass the
  // per-file budget of the client bundle, and a chunk that is always needed once
  // the screen opens costs nothing more than the file it was.
  const { createDutyOrderDetail } = await import("./ssk-duty-order-detail");

  const { text, api, orderId } = options;
  const caps: DutyOrderCapabilities = {
    create: true,
    update: true,
    costsRead: true,
    costsUpdate: true,
    submit: true,
    cancel: true,
    ...options.capabilities
  };
  const say = sayDutyOrder(text);

  const state = {
    order: null as SskDutyOrder | null,
    costs: null as SskCosts | null,
    costsState: "none" as CostsState,
    step: "basics" as WizardStepId,
    basics: {
      title: "",
      taskText: "",
      basisText: "",
      startsOn: "",
      endsOn: ""
    },
    members: [] as Omit<SskMember, "id">[],
    destRows: [] as DestinationRow[],
    costRows: [] as CostRow[],
    departFrom: "",
    transportMode: "",
    staff: null as SskStaff[] | null,
    staffFailed: false,
    conflicts: null as SskConflict[] | null,
    conflictsFailed: false,
    serverMissing: [] as MissingItem[],
    /** Errors to show on the next render of a step (a missing item flagged from the review). */
    pendingErrors: {} as FieldErrors
  };

  const flash = el("p", {
    id: "ssk-flash",
    role: "status",
    class: "state-notice"
  });
  flash.hidden = true;
  const problem = el("p", {
    id: "ssk-duty-problem",
    class: "state-notice state-notice--error",
    role: "alert"
  });
  problem.hidden = true;
  const body = el("div", { id: "ssk-duty-detail" });
  const nav = el("nav", {
    id: "ssk-duty-steps",
    "aria-label": say("stepsLabel")
  });
  const panel = el("div", { id: "ssk-duty-panel" });
  // The timeline and the cancel control (UI-06) and the preview of the approval
  // steps (UI-05, review step) are drawn by a chunk of their own.
  const approvalHost = el("div", { id: "ssk-duty-approval" });
  const previewHost = el("div", { id: "ssk-duty-preview" });

  const notify = (message: string, extra: Node[] = []): void => {
    problem.hidden = true;
    fill(flash, message, ...extra);
    flash.hidden = false;
  };
  const complain = (message: string): void => {
    flash.hidden = true;
    problem.textContent = message;
    problem.hidden = false;
  };
  const clearNotices = (): void => {
    flash.hidden = true;
    problem.hidden = true;
  };

  // ---- loading ---------------------------------------------------------------------

  function adopt(order: SskDutyOrder): void {
    state.order = order;
    state.basics = {
      title: order.title,
      taskText: order.taskText,
      basisText: order.basisText ?? "",
      startsOn: order.startsOn,
      endsOn: order.endsOn
    };
    state.members = order.members.map(({ id: _id, ...member }) => member);
    state.destRows = order.destinations.map((destination) => ({
      placeText: destination.placeText,
      arriveOn: destination.arriveOn,
      leaveOn: destination.leaveOn
    }));
  }

  function adoptCosts(costs: SskCosts): void {
    state.costs = costs;
    state.costsState = "ok";
    state.costRows = costs.lines.map((line) => ({
      component: line.component,
      memberId: line.memberId ?? "",
      fundingSource: line.fundingSource,
      accountCode: line.accountCode ?? "",
      quantity: line.quantity,
      unitLabel: line.unitLabel,
      unitPrice: line.unitPrice
    }));
    state.departFrom = costs.departFrom ?? "";
    state.transportMode = costs.transportMode ?? "";
  }

  async function loadCosts(order: SskDutyOrder): Promise<void> {
    state.costs = null;
    state.costsState = "none";
    state.costRows = [];
    state.departFrom = "";
    state.transportMode = "";
    if (!caps.costsRead) return;
    const result = await api.getDutyCosts(order.id);

    if (result.ok) adoptCosts(result.data);
    else
      state.costsState = result.code === "ACCESS_DENIED" ? "denied" : "error";
  }

  async function reload(): Promise<boolean> {
    fill(
      body,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.getDutyOrder(orderId);

    if (!result.ok) {
      fill(
        body,
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-duty-load-error"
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
                "data-ssk-retry-order": ""
              },
              say("retry")
            )
      );
      state.order = null;

      return false;
    }
    adopt(result.data);
    await loadCosts(result.data);
    state.conflicts = null;
    state.conflictsFailed = false;
    previewHost.dataset.loaded = "";
    renderAll();

    return true;
  }

  /** Re-reads the order after a write that moved server-derived fields (`hasCost`). */
  async function refreshOrder(): Promise<void> {
    const result = await api.getDutyOrder(orderId);

    if (result.ok && state.order) {
      const keep = { ...state };

      adopt(result.data);
      state.destRows = keep.destRows;
      state.basics = keep.basics;
    }
  }

  // ---- shared pieces ----------------------------------------------------------------

  const editable = (): boolean =>
    state.order !== null && caps.update && isEditable(state.order.status);

  // ---- UI-06: the read-only detail (drawn by ssk-duty-order-detail.ts) ----------------

  const detail = createDutyOrderDetail(say, caps.costsRead);
  const { header, membersTable } = detail;

  function renderReadOnly(order: SskDutyOrder): void {
    fill(nav);
    fill(
      panel,
      ...detail.readOnlyChildren(order, {
        state: state.costsState,
        costs: state.costs
      })
    );
  }

  // ---- UI-05: the wizard -------------------------------------------------------------

  function renderAll(): void {
    const order = state.order;

    if (!order) return;
    fill(body, nav, panel, approvalHost);
    void mountApproval(order);
    if (!editable()) {
      renderReadOnly(order);

      return;
    }
    renderNav();
    renderStep();
  }

  async function mountApproval(order: SskDutyOrder): Promise<void> {
    const chunk = await import("./ssk-duty-order-approval");

    await chunk.mountApprovalPanel(approvalHost, {
      say,
      api,
      order,
      canCancel: caps.cancel,
      documentsHref: options.documentsHref,
      reload,
      notify,
      complain
    });
  }

  async function showPreview(): Promise<void> {
    previewHost.dataset.loaded = "1";
    const chunk = await import("./ssk-duty-order-approval");

    await chunk.mountApprovalPreview(previewHost, {
      say,
      api,
      orderId: orderId
    });
  }

  function renderNav(): void {
    const index = WIZARD_STEPS.indexOf(state.step);

    fill(
      nav,
      el(
        "ol",
        {
          class: "ssk-steps",
          style:
            "display:flex;flex-wrap:wrap;gap:var(--sp-2);list-style:none;padding:0;margin:0 0 var(--sp-3)"
        },
        ...WIZARD_STEPS.map((step, position) => {
          const current = step === state.step;
          const button = el(
            "button",
            {
              type: "button",
              class: current ? "btn btn-primary" : "module-toggle",
              "data-ssk-goto": step,
              id: `ssk-duty-step-${step}`,
              "aria-current": current ? "step" : undefined
            },
            `${position + 1}. ${say(STEP_KEY[step])}`
          );

          return el("li", {}, button);
        })
      ),
      el(
        "p",
        { id: "ssk-duty-step-of", class: "cell-muted" },
        say("stepOf", {
          n: String(index + 1),
          total: String(WIZARD_STEPS.length),
          name: say(STEP_KEY[state.step])
        })
      )
    );
  }

  function renderStep(): void {
    const order = state.order!;
    const heading = header(order);
    const intro = el(
      "p",
      { id: "ssk-duty-note", class: "cell-muted" },
      order.status === "returned" ? say("noteReturned") : say("noteDraft"),
      " ",
      order.agendaId ? say("fromAgenda") : say("noAgenda")
    );
    const content =
      state.step === "basics"
        ? basicsPanel()
        : state.step === "members"
          ? membersPanel()
          : state.step === "destinations"
            ? destinationsPanel()
            : state.step === "costs"
              ? costsPanel()
              : reviewPanel();

    fill(panel, heading, intro, content);
    if (state.step === "review" && previewHost.dataset.loaded !== "1")
      void showPreview();
    const pending = state.pendingErrors;

    state.pendingErrors = {};
    if (Object.keys(pending).length > 0) {
      const form = panel.querySelector<HTMLFormElement>("form[data-ssk-step]");
      const summary = form?.querySelector<HTMLElement>("[id$='-summary']");
      const specs = Array.from(
        form?.querySelectorAll<HTMLElement>("input,select,textarea") ?? []
      ).map((node) => ({
        id: node.id,
        label:
          form?.querySelector(`label[for='${node.id}']`)?.textContent ?? node.id
      }));

      if (form && summary)
        showErrors(summary, form, specs, pending, say("errSummary"));
    }
  }

  function harvest(): void {
    if (state.step === "basics") {
      const value = (name: BasicsField): string =>
        panel.querySelector<HTMLInputElement>(`#ssk-duty-${name}`)?.value ??
        state.basics[name];

      state.basics = {
        title: value("title"),
        taskText: value("taskText"),
        basisText: value("basisText"),
        startsOn: value("startsOn"),
        endsOn: value("endsOn")
      };
    } else if (state.step === "destinations") {
      state.destRows = state.destRows.map((_, index) => ({
        placeText:
          panel.querySelector<HTMLInputElement>(
            `#ssk-duty-dest-${index}-placeText`
          )?.value ?? "",
        arriveOn:
          panel.querySelector<HTMLInputElement>(
            `#ssk-duty-dest-${index}-arriveOn`
          )?.value ?? "",
        leaveOn:
          panel.querySelector<HTMLInputElement>(
            `#ssk-duty-dest-${index}-leaveOn`
          )?.value ?? ""
      }));
    } else if (state.step === "costs" && caps.costsUpdate) {
      const read = (selector: string): string =>
        panel.querySelector<HTMLInputElement>(selector)?.value ?? "";

      state.costRows = state.costRows.map((_, index) => ({
        component: (read(`#ssk-duty-line-${index}-component`) ||
          "other") as SskCostComponent,
        memberId: read(`#ssk-duty-line-${index}-memberId`),
        fundingSource: read(`#ssk-duty-line-${index}-fundingSource`),
        accountCode: read(`#ssk-duty-line-${index}-accountCode`),
        quantity: read(`#ssk-duty-line-${index}-quantity`),
        unitLabel: read(`#ssk-duty-line-${index}-unitLabel`),
        unitPrice: read(`#ssk-duty-line-${index}-unitPrice`)
      }));
      if (panel.querySelector("#ssk-duty-departFrom")) {
        state.departFrom = read("#ssk-duty-departFrom");
        state.transportMode = read("#ssk-duty-transportMode");
      }
    }
  }

  function goto(step: WizardStepId): void {
    harvest();
    clearNotices();
    state.step = step;
    if (step === "review") previewHost.dataset.loaded = "";
    renderNav();
    renderStep();
    if (step === "review") void runConflicts();
    panel.querySelector<HTMLElement>("h2")?.focus();
  }

  const stepBefore = (step: WizardStepId): WizardStepId =>
    WIZARD_STEPS[Math.max(WIZARD_STEPS.indexOf(step) - 1, 0)]!;

  function navButtons(submitLabel?: string): Child[] {
    return [
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-back": "",
          id: "ssk-duty-back-step"
        },
        say("back")
      ),
      submitLabel
        ? el("button", { type: "submit", id: "ssk-duty-save" }, submitLabel)
        : null
    ];
  }

  /** The common frame of a step: a form with its error summary and its buttons. */
  function stepForm(
    step: WizardStepId,
    legend: string,
    children: Child[],
    submitLabel?: string
  ): { form: HTMLFormElement; summary: HTMLElement } {
    const summary = summaryBox(`ssk-duty-${step}-summary`);
    const form = el(
      "form",
      {
        id: `ssk-duty-${step}-form`,
        class: "admin-create-form",
        novalidate: true,
        "data-ssk-step": step,
        "aria-labelledby": `ssk-duty-${step}-legend`
      },
      el("p", { class: "form-legend", id: `ssk-duty-${step}-legend` }, legend),
      summary,
      ...children,
      ...navButtons(submitLabel)
    );

    return { form, summary };
  }

  function specsOf(form: HTMLElement): FieldSpec[] {
    return Array.from(
      form.querySelectorAll<HTMLElement>("input,select,textarea")
    )
      .filter((node) => node.id !== "")
      .map((node) => ({
        id: node.id,
        label:
          form.querySelector(`label[for='${node.id}']`)?.textContent ?? node.id
      }));
  }

  function show(
    form: HTMLElement,
    errors: FieldErrors,
    general?: string
  ): void {
    const summary = form.querySelector<HTMLElement>("[id$='-summary']");

    if (summary)
      showErrors(
        summary,
        form,
        specsOf(form),
        errors,
        say("errSummary"),
        general
      );
  }

  /** Writes the changed part of the draft; returns whether it was saved. */
  async function save(
    form: HTMLElement,
    body_: Parameters<SskApi["updateDutyOrder"]>[1],
    byField: Record<string, string> = {}
  ): Promise<boolean> {
    const order = state.order;

    if (!order) return false;
    const result = await api.updateDutyOrder(order.id, body_);

    if (result.ok) {
      const keep = {
        basics: state.basics,
        destRows: state.destRows,
        members: state.members
      };

      adopt(result.data);
      // The fields this write did not carry stay as the person left them.
      if (body_.title === undefined) state.basics = keep.basics;
      if (body_.destinations === undefined) state.destRows = keep.destRows;
      if (body_.members === undefined) state.members = keep.members;
      show(form, {});

      return true;
    }
    if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
      await reload();
      complain(dutyOrderFailureText(result, say));

      return false;
    }
    const mapped = serverFieldErrors(result, byField);

    show(
      form,
      mapped,
      Object.keys(mapped).length === 0
        ? dutyOrderFailureText(result, say)
        : undefined
    );

    return false;
  }

  // ---- step 1 ------------------------------------------------------------------------

  function basicsPanel(): HTMLElement {
    const order = state.order!;
    const values = state.basics;
    const basisHint = order.agendaId
      ? say("hintBasisAgenda")
      : say("hintBasisNoAgenda");
    const { form } = stepForm(
      "basics",
      say("stepBasics"),
      [
        ...field(
          { id: "ssk-duty-title", label: say("fieldTitle") },
          el("input", { type: "text", maxlength: "200", value: values.title })
        ),
        ...field(
          { id: "ssk-duty-taskText", label: say("fieldTask") },
          el("textarea", { rows: "3", maxlength: "4000" }, values.taskText),
          say("hintTask")
        ),
        ...field(
          { id: "ssk-duty-basisText", label: say("fieldBasis") },
          el("textarea", { rows: "3", maxlength: "1000" }, values.basisText),
          basisHint
        ),
        ...field(
          { id: "ssk-duty-startsOn", label: say("fieldStartsOn") },
          el("input", { type: "date", value: values.startsOn })
        ),
        ...field(
          { id: "ssk-duty-endsOn", label: say("fieldEndsOn") },
          el("input", { type: "date", value: values.endsOn })
        )
      ],
      say("saveContinue")
    );

    form.querySelector("#ssk-duty-back-step")?.remove();

    return section("ssk-duty-basics", say("stepBasics"), form);
  }

  async function submitBasics(form: HTMLFormElement): Promise<void> {
    harvest();
    const checked = checkBasics(state.basics);

    if (!checked.ok) {
      const errors: FieldErrors = {};

      for (const [name, error] of Object.entries(checked.errors)) {
        errors[`ssk-duty-${name}`] = say(
          BASICS_ERROR_KEY[error as BasicsError]
        );
      }
      show(form, errors);

      return;
    }
    const order = state.order!;
    const saved = await save(
      form,
      { ...checked.body, rowVersion: order.rowVersion },
      {
        title: "ssk-duty-title",
        taskText: "ssk-duty-taskText",
        basisText: "ssk-duty-basisText",
        startsOn: "ssk-duty-startsOn",
        endsOn: "ssk-duty-endsOn"
      }
    );

    if (!saved) return;
    notify(say("savedBasics"));
    state.step = "members";
    renderNav();
    renderStep();
  }

  // ---- step 2 ------------------------------------------------------------------------

  function membersPanel(): HTMLElement {
    const searchForm = el(
      "form",
      {
        id: "ssk-duty-staff-form",
        class: "admin-create-form",
        novalidate: true,
        role: "search",
        "aria-labelledby": "ssk-duty-staff-legend"
      },
      el(
        "p",
        { class: "form-legend", id: "ssk-duty-staff-legend" },
        say("staffLegend")
      ),
      ...field(
        { id: "ssk-duty-staff-search", label: say("fieldStaffSearch") },
        el("input", { type: "search", maxlength: "100" }),
        say("hintStaff")
      ),
      el(
        "button",
        { type: "submit", id: "ssk-duty-staff-submit" },
        say("searchStaffButton")
      )
    );
    const results = el("div", { id: "ssk-duty-staff-results" });

    renderStaff(results);

    const { form } = stepForm(
      "members",
      say("membersLegend"),
      [
        state.members.length === 0
          ? emptyState(say("noMembers"))
          : membersTable(
              "ssk-duty-members-table",
              say("membersCaption"),
              state.members,
              (member, index) =>
                el(
                  "span",
                  { class: "row-actions" },
                  el(
                    "button",
                    {
                      type: "button",
                      class: member.isLead
                        ? "btn btn-primary"
                        : "module-toggle",
                      "data-ssk-lead": String(index),
                      "aria-pressed": member.isLead ? "true" : "false"
                    },
                    member.isLead ? say("isLead") : say("makeLead")
                  ),
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      "data-ssk-remove-member": String(index),
                      "aria-label": say("removeMemberLabel", {
                        name: member.name
                      })
                    },
                    say("removeMember")
                  )
                )
            )
      ],
      say("saveContinue")
    );

    return section(
      "ssk-duty-members",
      say("membersLegend"),
      searchForm,
      results,
      form
    );
  }

  function renderStaff(host: HTMLElement): void {
    if (state.staffFailed) {
      fill(
        host,
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-duty-staff-error"
          },
          say("staffError")
        )
      );

      return;
    }
    if (state.staff === null) {
      fill(host);

      return;
    }
    if (state.staff.length === 0) {
      fill(host, emptyState(say("staffEmpty")));

      return;
    }
    fill(
      host,
      table(
        "ssk-duty-staff-table",
        say("staffResultsCaption"),
        [
          say("colName"),
          say("colNip"),
          say("colRank"),
          say("colPosition"),
          say("colUnit"),
          say("colActions")
        ],
        state.staff.map((person) => [
          el("span", {}, person.name),
          el("span", { class: "ssk-nip" }, person.nipMasked ?? "-"),
          el("span", {}, person.rankGrade ?? "-"),
          el("span", {}, person.positionTitle),
          el("span", {}, person.unitName),
          el(
            "span",
            { class: "row-actions" },
            el(
              "button",
              {
                type: "button",
                class: "module-toggle",
                "data-ssk-add-member": person.employmentId,
                "aria-label": say("addMemberLabel", { name: person.name })
              },
              say("addMember")
            )
          )
        ])
      )
    );
  }

  async function searchStaff(): Promise<void> {
    const input = panel.querySelector<HTMLInputElement>(
      "#ssk-duty-staff-search"
    );
    const result = await api.searchStaff({ search: input?.value.trim() ?? "" });

    state.staffFailed = !result.ok;
    state.staff = result.ok ? result.data.items : null;
    const host = panel.querySelector<HTMLElement>("#ssk-duty-staff-results");

    if (host) renderStaff(host);
  }

  function addMember(employmentId: string): void {
    const person = state.staff?.find(
      (entry) => entry.employmentId === employmentId
    );

    if (!person) return;
    if (state.members.some((member) => member.employmentId === employmentId)) {
      complain(say("alreadyMember", { name: person.name }));

      return;
    }
    if (state.members.length >= MEMBERS_MAX) {
      complain(say("membersLimit"));

      return;
    }
    clearNotices();
    state.members = [...state.members, { ...person, isLead: false }];
    renderStep();
  }

  async function submitMembers(form: HTMLFormElement): Promise<void> {
    if (state.members.length === 0) {
      show(form, {}, say("errMembersRequired"));

      return;
    }
    const order = state.order!;
    const saved = await save(
      form,
      {
        rowVersion: order.rowVersion,
        members: state.members.map((member) => ({
          employmentId: member.employmentId,
          isLead: member.isLead
        }))
      },
      { members: "ssk-duty-staff-search" }
    );

    if (!saved) return;
    notify(say("savedMembers"));
    state.step = "destinations";
    renderNav();
    renderStep();
  }

  // ---- step 3 ------------------------------------------------------------------------

  function destinationsPanel(): HTMLElement {
    const order = state.order!;
    const rows = state.destRows;
    const { form } = stepForm(
      "destinations",
      say("destinationsLegend"),
      [
        el("p", { class: "cell-muted" }, say("destinationHint")),
        el(
          "p",
          { id: "ssk-duty-range", class: "cell-muted" },
          formatPeriod(order.startsOn, order.endsOn)
        ),
        ...rows.map((row, index) =>
          fieldGroup(
            `ssk-duty-dest-${index}`,
            say("destinationRow", { n: String(index + 1) }),
            ...field(
              {
                id: `ssk-duty-dest-${index}-placeText`,
                label: say("fieldPlace")
              },
              el("input", {
                type: "text",
                maxlength: "200",
                value: row.placeText
              })
            ),
            ...field(
              {
                id: `ssk-duty-dest-${index}-arriveOn`,
                label: say("fieldArrive")
              },
              el("input", { type: "date", value: row.arriveOn })
            ),
            ...field(
              {
                id: `ssk-duty-dest-${index}-leaveOn`,
                label: say("fieldLeave")
              },
              el("input", { type: "date", value: row.leaveOn })
            ),
            el(
              "button",
              {
                type: "button",
                class: "module-toggle",
                "data-ssk-remove-dest": String(index),
                "aria-label": say("removeDestination", { n: String(index + 1) })
              },
              say("removeMember")
            )
          )
        ),
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            id: "ssk-duty-add-dest",
            "data-ssk-add-dest": ""
          },
          say("addDestination")
        )
      ],
      say("saveContinue")
    );

    return section("ssk-duty-destinations", say("destinationsLegend"), form);
  }

  function destinationErrors(
    checked: Extract<ReturnType<typeof checkDestinations>, { ok: false }>
  ): FieldErrors {
    const order = state.order!;
    const errors: FieldErrors = {};
    const words: Record<string, string> = {
      placeLength: say("errPlaceLength"),
      date: say("errDate"),
      leaveBeforeArrive: say("errLeaveBeforeArrive"),
      outsideRange: say("errOutsideRange", {
        from: formatCalendarDay(order.startsOn),
        to: formatCalendarDay(order.endsOn)
      })
    };

    for (const [index, row] of Object.entries(checked.errors)) {
      for (const [name, error] of Object.entries(row)) {
        errors[`ssk-duty-dest-${index}-${name}`] =
          words[error as string] ?? say("errGeneric");
      }
    }

    return errors;
  }

  async function submitDestinations(form: HTMLFormElement): Promise<void> {
    harvest();
    const order = state.order!;
    const checked = checkDestinations(state.destRows, {
      startsOn: order.startsOn,
      endsOn: order.endsOn
    });

    if (!checked.ok) {
      show(
        form,
        destinationErrors(checked),
        checked.empty ? say("errDestinationsRequired") : undefined
      );

      return;
    }
    const result = await api.updateDutyOrder(order.id, {
      rowVersion: order.rowVersion,
      destinations: checked.destinations
    });

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        await reload();
        complain(dutyOrderFailureText(result, say));

        return;
      }
      // `destinations.1.leaveOn` names the row and the field the server marked.
      const errors: FieldErrors = {};
      const fields = result.details?.fields;

      if (Array.isArray(fields)) {
        for (const entry of fields as { field?: string; message?: string }[]) {
          const match = /^destinations\.(\d+)\.(\w+)$/.exec(entry.field ?? "");

          if (match)
            errors[`ssk-duty-dest-${match[1]}-${match[2]}`] = say(
              "errOutsideRange",
              {
                from: formatCalendarDay(order.startsOn),
                to: formatCalendarDay(order.endsOn)
              }
            );
        }
      }
      show(
        form,
        errors,
        Object.keys(errors).length === 0
          ? dutyOrderFailureText(result, say)
          : undefined
      );

      return;
    }
    const keep = { basics: state.basics, members: state.members };

    adopt(result.data);
    state.basics = keep.basics;
    state.members = keep.members;
    notify(say("savedDestinations"));
    state.step = "costs";
    renderNav();
    renderStep();
  }

  // ---- step 4 ------------------------------------------------------------------------

  function costsPanel(): HTMLElement {
    const order = state.order!;

    if (!caps.costsRead) {
      return section(
        "ssk-duty-costs",
        say("costsLegend"),
        el(
          "p",
          { id: "ssk-duty-cost-note" },
          order.hasCost ? say("costsHasCostNoAmount") : say("costsNoCostNote")
        ),
        el("p", {}, ...navButtons()),
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            id: "ssk-duty-continue",
            "data-ssk-goto": "review"
          },
          say("continueNext")
        )
      );
    }
    if (state.costsState === "denied" || state.costsState === "error") {
      return section(
        "ssk-duty-costs",
        say("costsLegend"),
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-duty-costs-problem"
          },
          state.costsState === "denied"
            ? say("costsDenied")
            : say("costsLoadFailed")
        ),
        el("p", {}, ...navButtons())
      );
    }
    const rows = state.costRows;
    const saved = state.costs;
    const editableCosts = caps.costsUpdate;
    const { form } = stepForm(
      "costs",
      say("costsLegend"),
      [
        el("p", { class: "cell-muted" }, say("costsIntro")),
        rows.length === 0
          ? el(
              "p",
              { id: "ssk-duty-cost-empty", class: "cell-muted" },
              say("costsEmpty")
            )
          : null,
        ...rows.map((row, index) =>
          costLineGroup(row, index, saved, editableCosts)
        ),
        editableCosts
          ? el(
              "button",
              {
                type: "button",
                class: "module-toggle",
                id: "ssk-duty-add-line",
                "data-ssk-add-line": ""
              },
              say("addLine")
            )
          : null,
        // The two SPD fields exist only while there is a cost line (REQ-051).
        rows.length > 0
          ? fieldGroup(
              "ssk-duty-spd",
              say("spdLegend"),
              el(
                "p",
                { class: "cell-muted", style: "flex:1 1 100%;margin:0" },
                say("spdHint")
              ),
              ...field(
                { id: "ssk-duty-departFrom", label: say("fieldDepartFrom") },
                el("input", {
                  type: "text",
                  maxlength: "160",
                  value: state.departFrom,
                  disabled: !editableCosts
                })
              ),
              ...field(
                {
                  id: "ssk-duty-transportMode",
                  label: say("fieldTransportMode")
                },
                el("input", {
                  type: "text",
                  maxlength: "80",
                  value: state.transportMode,
                  disabled: !editableCosts
                })
              )
            )
          : null,
        saved
          ? el(
              "p",
              {},
              `${say("totalLabel")}: `,
              el("strong", { id: "ssk-duty-total" }, formatMoney(saved.total))
            )
          : null
      ].filter((node): node is HTMLElement => node !== null),
      editableCosts ? say("saveContinue") : undefined
    );

    if (!editableCosts) {
      form.append(
        el(
          "button",
          {
            type: "button",
            class: "btn btn-primary",
            id: "ssk-duty-continue",
            "data-ssk-goto": "review"
          },
          say("continueNext")
        )
      );
    }

    return section("ssk-duty-costs", say("costsLegend"), form);
  }

  function costLineGroup(
    row: CostRow,
    index: number,
    saved: SskCosts | null,
    editableCosts: boolean
  ): HTMLElement {
    const id = (name: string): string => `ssk-duty-line-${index}-${name}`;
    const order = state.order!;
    const line = saved?.lines[index];
    const unchanged =
      line !== undefined &&
      line.component === row.component &&
      (line.memberId ?? "") === row.memberId &&
      line.fundingSource === row.fundingSource.trim() &&
      (line.accountCode ?? "") === row.accountCode.trim() &&
      line.quantity === row.quantity &&
      line.unitLabel === row.unitLabel.trim() &&
      line.unitPrice === row.unitPrice;
    const component = el(
      "select",
      { disabled: !editableCosts },
      ...SSK_COST_COMPONENTS.map((value) =>
        el(
          "option",
          { value, selected: value === row.component },
          say(COMPONENT_KEY[value])
        )
      )
    );
    const member = el(
      "select",
      { disabled: !editableCosts },
      el(
        "option",
        { value: "", selected: row.memberId === "" },
        say("memberShared")
      ),
      ...order.members.map((entry) =>
        el(
          "option",
          { value: entry.id, selected: entry.id === row.memberId },
          entry.name
        )
      )
    );

    return fieldGroup(
      `ssk-duty-line-${index}`,
      say("costLine", { n: String(index + 1) }),
      ...field(
        { id: id("component"), label: say("fieldComponent") },
        component
      ),
      ...field({ id: id("memberId"), label: say("fieldCostMember") }, member),
      ...field(
        { id: id("fundingSource"), label: say("fieldFunding") },
        el("input", {
          type: "text",
          value: row.fundingSource,
          disabled: !editableCosts
        }),
        say("hintFunding")
      ),
      ...field(
        { id: id("accountCode"), label: say("fieldAccount") },
        el("input", {
          type: "text",
          value: row.accountCode,
          disabled: !editableCosts
        })
      ),
      ...field(
        { id: id("quantity"), label: say("fieldQuantity") },
        el("input", {
          type: "text",
          inputmode: "decimal",
          value: row.quantity,
          disabled: !editableCosts
        })
      ),
      ...field(
        { id: id("unitLabel"), label: say("fieldUnitLabel") },
        el("input", {
          type: "text",
          value: row.unitLabel,
          disabled: !editableCosts
        }),
        say("hintUnitLabel")
      ),
      ...field(
        { id: id("unitPrice"), label: say("fieldUnitPrice") },
        el("input", {
          type: "text",
          inputmode: "decimal",
          value: row.unitPrice,
          disabled: !editableCosts
        })
      ),
      el(
        "p",
        { style: "flex:1 1 100%;margin:0" },
        `${say("colAmount")}: `,
        el(
          "strong",
          { id: id("amount") },
          unchanged && line ? formatMoney(line.amount) : say("amountPending")
        ),
        " ",
        el(
          "span",
          { class: "cell-muted" },
          unchanged ? say("amountFromServer") : ""
        )
      ),
      editableCosts
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-remove-line": String(index),
              "aria-label": say("removeLine", { n: String(index + 1) })
            },
            say("removeMember")
          )
        : null
    );
  }

  async function submitCosts(form: HTMLFormElement): Promise<void> {
    harvest();
    const checked = checkCosts({
      rows: state.costRows,
      departFrom: state.departFrom,
      transportMode: state.transportMode
    });

    if (!checked.ok) {
      const errors: FieldErrors = {};
      const words = {
        required: say("errRequired"),
        decimal: say("errDecimal"),
        quantityPositive: say("errQuantityPositive")
      };

      for (const [index, row] of Object.entries(checked.errors.rows)) {
        for (const [name, error] of Object.entries(row)) {
          errors[`ssk-duty-line-${index}-${name}`] =
            words[error as keyof typeof words];
        }
      }
      if (checked.errors.departFrom)
        errors["ssk-duty-departFrom"] = words.required;
      if (checked.errors.transportMode)
        errors["ssk-duty-transportMode"] = words.required;
      show(form, errors);

      return;
    }
    const order = state.order!;
    const result = await api.replaceDutyCosts(order.id, {
      lines: checked.lines,
      departFrom: checked.departFrom,
      transportMode: checked.transportMode,
      rowVersion: order.rowVersion
    });

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        await reload();
        complain(dutyOrderFailureText(result, say));

        return;
      }
      const errors: FieldErrors = {};
      const fields = result.details?.fields;

      if (Array.isArray(fields)) {
        for (const entry of fields as { field?: string }[]) {
          const match = /^lines\.(\d+)\.(\w+)$/.exec(entry.field ?? "");

          if (match)
            errors[`ssk-duty-line-${match[1]}-${match[2]}`] = say("errDecimal");
          else if (entry.field === "departFrom")
            errors["ssk-duty-departFrom"] = say("errRequired");
          else if (entry.field === "transportMode")
            errors["ssk-duty-transportMode"] = say("errRequired");
        }
      }
      show(
        form,
        errors,
        Object.keys(errors).length === 0
          ? dutyOrderFailureText(result, say)
          : undefined
      );

      return;
    }
    adoptCosts(result.data);
    order.rowVersion = result.data.rowVersion;
    await refreshOrder();
    if (state.order) state.order.rowVersion = result.data.rowVersion;
    notify(say("savedCosts"));
    state.step = "review";
    renderNav();
    renderStep();
    void runConflicts();
  }

  // ---- step 5 ------------------------------------------------------------------------

  function missingItems(): MissingItem[] {
    const order = state.order!;
    const spd =
      state.costsState === "ok"
        ? {
            departFrom: state.costs?.departFrom ?? null,
            transportMode: state.costs?.transportMode ?? null
          }
        : null;
    const own = missingForSubmission(order, spd);

    return [...new Set([...own, ...state.serverMissing])];
  }

  function conflictLine(conflict: SskConflict): string {
    return say(
      conflict.severity === "block" ? "conflictBlock" : "conflictWarn",
      {
        name: conflict.name,
        code: conflict.otherTrackingCode,
        from: formatCalendarDay(conflict.overlapFrom),
        to: formatCalendarDay(conflict.overlapTo)
      }
    );
  }

  function reviewPanel(): HTMLElement {
    const order = state.order!;
    const missing = missingItems();
    const split = splitConflicts(state.conflicts ?? []);
    const blocked = split.blocking.length > 0;
    const reason =
      missing.length > 0
        ? say("submitDisabledMissing")
        : blocked
          ? say("submitDisabledBlocked")
          : "";
    const canSubmit = caps.submit && missing.length === 0 && !blocked;

    return section(
      "ssk-duty-review",
      say("reviewLegend"),
      el("p", { class: "cell-muted" }, say("reviewIntro")),
      el(
        "div",
        { id: "ssk-duty-missing" },
        el(
          "h3",
          {},
          missing.length > 0 ? say("missingTitle") : say("missingNone")
        ),
        missing.length > 0
          ? el(
              "ul",
              {},
              ...missing.map((item) =>
                el(
                  "li",
                  { "data-missing": item },
                  say(MISSING_KEY[item]),
                  " ",
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      "data-ssk-fix": item
                    },
                    say("goToStep")
                  )
                )
              )
            )
          : null
      ),
      el(
        "div",
        { id: "ssk-duty-conflicts" },
        el("h3", {}, say("conflictsLegend")),
        el("p", { class: "cell-muted" }, say("conflictsHint")),
        state.conflictsFailed
          ? el(
              "p",
              {
                class: "state-notice state-notice--error",
                role: "alert",
                id: "ssk-duty-conflicts-error"
              },
              say("conflictsFailed")
            )
          : state.conflicts === null
            ? el("p", { class: "cell-muted", role: "status" }, say("loading"))
            : state.conflicts.length === 0
              ? el("p", { id: "ssk-duty-conflicts-none" }, say("conflictsNone"))
              : el(
                  "ul",
                  { id: "ssk-duty-conflict-list" },
                  ...state.conflicts.map((conflict) =>
                    el(
                      "li",
                      { "data-severity": conflict.severity },
                      el(
                        "span",
                        { "aria-hidden": "true" },
                        conflict.severity === "block" ? "\u2715" : "\u26A0"
                      ),
                      " ",
                      conflictLine(conflict)
                    )
                  )
                ),
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            id: "ssk-duty-check-conflicts",
            "data-ssk-check-conflicts": ""
          },
          say("checkConflicts")
        )
      ),
      previewHost,
      el(
        "p",
        {},
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            id: "ssk-duty-back-step",
            "data-ssk-back": ""
          },
          say("back")
        ),
        " ",
        caps.submit
          ? el(
              "button",
              {
                type: "button",
                class: "btn btn-primary",
                id: "ssk-duty-submit",
                "data-ssk-submit": "",
                disabled: !canSubmit,
                "aria-describedby":
                  reason === "" ? undefined : "ssk-duty-submit-why"
              },
              say("submit")
            )
          : null
      ),
      reason === ""
        ? null
        : el("p", { id: "ssk-duty-submit-why", class: "cell-muted" }, reason),
      el(
        "p",
        { class: "cell-muted" },
        `${say("colCost")}: ${order.hasCost ? say("costYes") : say("costNo")}`
      ),
      state.costs && state.costs.lines.length > 0
        ? el(
            "p",
            {},
            `${say("totalLabel")}: `,
            el(
              "strong",
              { id: "ssk-duty-review-total" },
              formatMoney(state.costs.total)
            )
          )
        : null
    );
  }

  async function runConflicts(): Promise<void> {
    const order = state.order;

    if (!order || order.members.length === 0) {
      state.conflicts = [];
      state.conflictsFailed = false;
      if (state.step === "review") renderStep();

      return;
    }
    const result = await api.checkDutyConflicts({
      employmentIds: order.members.map((member) => member.employmentId),
      startsOn: order.startsOn,
      endsOn: order.endsOn,
      hasCost: order.hasCost,
      ignoreDutyOrderId: order.id
    });

    state.conflictsFailed = !result.ok;
    state.conflicts = result.ok ? result.data.conflicts : null;
    if (state.step === "review" && editable()) {
      renderStep();
    }
  }

  async function submitOrder(): Promise<void> {
    const order = state.order;

    if (!order) return;
    state.serverMissing = [];
    const result = await api.submitDutyOrder(order.id, order.rowVersion);

    if (!result.ok) {
      if (result.code === "STALE_VERSION" || result.code === "NOT_FOUND") {
        await reload();
        complain(dutyOrderFailureText(result, say));

        return;
      }
      if (result.code === "VALIDATION_ERROR") {
        const fields = result.details?.fields;

        if (Array.isArray(fields)) {
          for (const entry of fields as { field?: string }[]) {
            const item =
              SERVER_FIELD_ITEM[(entry.field ?? "").split(".")[0] ?? ""];

            if (item) state.serverMissing.push(item);
          }
        }
        renderStep();
      }
      complain(dutyOrderFailureText(result, say));

      return;
    }
    const warnings = result.data.warnings;

    await reload();
    notify(
      warnings.length > 0
        ? `${say("submitted")} ${say("submittedWarnings")}`
        : say("submitted"),
      warnings.length > 0
        ? [
            el(
              "ul",
              { id: "ssk-duty-submit-warnings" },
              ...warnings.map((entry) =>
                el("li", {}, conflictLine({ ...entry, severity: "warn" }))
              )
            )
          ]
        : []
    );
  }

  // ---- assemble ----------------------------------------------------------------------

  fill(
    root,
    el(
      "p",
      {},
      el(
        "a",
        { id: "ssk-duty-back", href: options.listHref },
        say("backToList")
      )
    ),
    flash,
    problem,
    body
  );

  const handlers: Record<string, (form: HTMLFormElement) => Promise<void>> = {
    basics: submitBasics,
    members: submitMembers,
    destinations: submitDestinations,
    costs: submitCosts
  };

  onSubmitAll("form[data-ssk-step]", async ({ form }: SubmitContext) => {
    clearNotices();
    await handlers[form.dataset.sskStep ?? ""]?.(form);
  });
  onSubmitAll("#ssk-duty-staff-form", async () => {
    await searchStaff();
  });
  onAction("[data-ssk-goto]", (button) => {
    goto(button.dataset.sskGoto as WizardStepId);
  });
  onAction("[data-ssk-back]", () => goto(stepBefore(state.step)));
  onAction("[data-ssk-add-member]", (button) =>
    addMember(button.dataset.sskAddMember ?? "")
  );
  onAction("[data-ssk-remove-member]", (button) => {
    const index = Number(button.dataset.sskRemoveMember);

    state.members = state.members.filter((_, position) => position !== index);
    renderStep();
  });
  onAction("[data-ssk-lead]", (button) => {
    const index = Number(button.dataset.sskLead);

    state.members = state.members.map((member, position) => ({
      ...member,
      isLead: position === index ? !member.isLead : false
    }));
    renderStep();
  });
  onAction("[data-ssk-add-dest]", () => {
    harvest();
    if (state.destRows.length >= DESTINATIONS_MAX) {
      complain(say("destinationsLimit"));

      return;
    }
    const order = state.order!;

    state.destRows = [
      ...state.destRows,
      { placeText: "", arriveOn: order.startsOn, leaveOn: order.startsOn }
    ];
    renderStep();
  });
  onAction("[data-ssk-remove-dest]", (button) => {
    harvest();
    const index = Number(button.dataset.sskRemoveDest);

    state.destRows = state.destRows.filter((_, position) => position !== index);
    renderStep();
  });
  onAction("[data-ssk-add-line]", () => {
    harvest();
    if (state.costRows.length >= COST_LINES_MAX) {
      complain(say("costsLinesLimit"));

      return;
    }
    state.costRows = [
      ...state.costRows,
      {
        component: "daily_allowance",
        memberId: "",
        fundingSource: "",
        accountCode: "",
        quantity: "",
        unitLabel: "",
        unitPrice: ""
      }
    ];
    renderStep();
  });
  onAction("[data-ssk-remove-line]", (button) => {
    harvest();
    const index = Number(button.dataset.sskRemoveLine);

    state.costRows = state.costRows.filter((_, position) => position !== index);
    renderStep();
  });
  onAction("[data-ssk-check-conflicts]", () => runConflicts());
  onAction("[data-ssk-fix]", (button) => {
    const item = button.dataset.sskFix as MissingItem;
    const target = MISSING_STEP[item];
    const flagged: Partial<Record<MissingItem, string>> = {
      title: "ssk-duty-title",
      task: "ssk-duty-taskText",
      basis: "ssk-duty-basisText",
      departFrom: "ssk-duty-departFrom",
      transportMode: "ssk-duty-transportMode"
    };

    goto(target);
    const id = flagged[item];

    if (id && panel.querySelector(`#${id}`)) {
      state.pendingErrors = { [id]: say("errRequired") };
      renderStep();
    }
  });
  onAction("[data-ssk-submit]", () => submitOrder());
  onAction("[data-ssk-retry-order]", () => void reload());

  void reload();
}
