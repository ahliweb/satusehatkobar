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
 *   server returned, shown as text, the amount only while its line says what was
 *   saved. The screen never multiplies and never sends an amount (TST-009-1,
 *   TST-009-2).
 * - **Costs are for those who work with them (REQ-034).** A reader without the
 *   permission to read costs sees only that the order has cost or has none
 *   (TST-034-1); a refusal of the cost read is worded, not hidden (TST-034-2).
 * - **The SPD fields only when there is cost (REQ-051).** The departure place and
 *   the means of transport are not asked of an order with no cost line
 *   (TST-051-2), and are required before the step is left once it has one
 *   (TST-051-1).
 * - **The NIP is masked by the server (REQ-035).** The screen prints what the API
 *   returned and holds no other form of it.
 * - **Only what is saved is submitted (TST-011-3).** The last step names each step
 *   that holds a change nobody saved, and submits only once there is none.
 * - **A submitted order is read-only (ALG-002), and so is somebody else's.** Content
 *   changes only in a draft or a returned order, and only by its author (TST-013-5);
 *   the controls disappear instead of failing, and the note says why.
 * - **Who has it and why it came back stand at the top (REQ-013).** Both come from
 *   the timeline, which is read once together with the order and drawn below too.
 *
 * Text nodes are built with DOM calls, never `innerHTML`, so data from the API
 * cannot become markup.
 */
import {
  SSK_COST_COMPONENTS,
  type SskApi,
  type SskApiFailure,
  type SskApiResult,
  type SskBudgetCode,
  type SskConflict,
  type SskCostComponent,
  type SskCosts,
  type SskDutyOrder,
  type SskDutyOrderUpdate,
  type SskStaff,
  type SskTimeline
} from "./ssk-api-client";
import { dutyOrderFailureText } from "./ssk-duty-order-failure";
import { COMPONENT_KEY, formatPeriod } from "./ssk-duty-order-display";
import {
  BUDGET_CODE_KIND,
  DRAFT_STEPS,
  WIZARD_STEPS,
  activeBudgetCodes,
  budgetCodeState,
  checkBasics,
  checkCosts,
  checkDestinations,
  controlOf,
  costLineOfMissing,
  draftOf,
  formatMoney,
  isEditable,
  missingItems,
  serverMissingItem,
  splitConflicts,
  stepOfMissing,
  storedAmount,
  type BasicsError,
  type BudgetCodeField,
  type CostRow,
  type DraftStep,
  type DutyOrderCapabilities,
  type MissingItem,
  type MissingPart,
  type WizardDraft,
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
  fieldRow,
  fill,
  formActions,
  formatCalendarDay,
  formNote,
  inView,
  keyboardIsFree,
  onAction,
  onSubmitAll,
  pageNotices,
  refusedFields,
  section,
  sharing,
  showErrors,
  standStill,
  styled,
  summaryBox,
  table,
  toolButton,
  toolRow,
  wordsAbout,
  type Child,
  type FieldErrors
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
const SAVED_KEY: Record<DraftStep, SskDutyOrderTextKey> = {
  basics: "savedBasics",
  members: "savedMembers",
  destinations: "savedDestinations",
  costs: "savedCosts"
};
const MISSING_KEY: Record<MissingPart, SskDutyOrderTextKey> = {
  title: "missTitle",
  task: "missTask",
  basis: "missBasis",
  period: "missPeriod",
  members: "missMembers",
  destinations: "missDestinations",
  departFrom: "missDepartFrom",
  transportMode: "missTransportMode"
};
/** The missing parts that are one field of their step. */
const MISSING_FIELD: Partial<Record<MissingItem, string>> = {
  title: "title",
  task: "taskText",
  basis: "basisText",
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

const isCode = (name: string): boolean =>
  /\.(fundingSource|accountCode)$/.test(name);

type CostsState = "none" | "ok" | "denied" | "error";
/** The shared list of funding sources and account codes, as far as it was read. */
type BudgetState = "none" | "loading" | "ok" | "denied" | "error";

const MISSING_LINE_KEY: Record<BudgetCodeField, SskDutyOrderTextKey> = {
  fundingSource: "missFundingSource",
  accountCode: "missAccountCode"
};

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
    /** Read with the order; a refusal is worded where the timeline stands. */
    timeline: null as SskApiResult<SskTimeline> | null,
    costs: null as SskCosts | null,
    costsState: "none" as CostsState,
    budgetCodes: [] as SskBudgetCode[],
    budgetState: "none" as BudgetState,
    step: "basics" as WizardStepId,
    staffSearch: "",
    staff: null as SskStaff[] | null,
    /** What is wrong with the search of employees; empty when nothing is. */
    staffProblem: "",
    conflicts: null as SskConflict[] | null,
    conflictsFailed: false,
    /** What the server refused, until the step it belongs to is saved. */
    refused: [] as MissingItem[]
  };
  /** What the forms hold: as read or saved, with what was typed since. */
  const draft = {} as WizardDraft;

  const notices = pageNotices("ssk-flash", "ssk-duty-problem");
  const body = el("div", { id: "ssk-duty-detail" });
  const nav = el("nav", {
    id: "ssk-duty-steps",
    "aria-label": say("stepsLabel")
  });
  const panel = el("div", { id: "ssk-duty-panel" });
  // The timeline and the cancel control (UI-06) and the preview of the approval
  // steps (UI-05, review step) are drawn by a chunk of their own.
  const approvalHost = styled(el("div", { id: "ssk-duty-approval" }), {
    "margin-block-start": "var(--sp-5)"
  });
  const previewHost = el("div", { id: "ssk-duty-preview" });

  // ---- loading ---------------------------------------------------------------------

  /** Takes over what was read or saved. The steps not named keep what was typed. */
  function adopt(
    order: SskDutyOrder,
    steps: readonly DraftStep[],
    costs = state.costs
  ): void {
    const saved = draftOf(order, costs);

    state.order = order;
    state.costs = costs;
    state.refused = state.refused.filter(
      (item) => !steps.includes(stepOfMissing(item))
    );
    for (const step of steps) Object.assign(draft, { [step]: saved[step] });
  }

  async function loadCosts(order: SskDutyOrder): Promise<void> {
    state.costsState = "none";
    if (!caps.costsRead) return;
    const result = await api.getDutyCosts(order.id);

    if (result.ok) adopt(order, ["costs"], result.data);
    state.costsState = result.ok
      ? "ok"
      : result.code === "ACCESS_DENIED"
        ? "denied"
        : "error";
  }

  /** Read only for who may change the costs of an editable order (REQ-079). */
  async function loadBudgetCodes(): Promise<void> {
    state.budgetCodes = [];
    state.budgetState = "none";
    if (!editable() || !caps.costsRead || !caps.costsUpdate) return;
    state.budgetState = "loading";
    const result = await api.listBudgetCodes();

    if (result.ok) state.budgetCodes = result.data.items;
    state.budgetState = result.ok
      ? "ok"
      : result.code === "ACCESS_DENIED"
        ? "denied"
        : "error";
  }

  async function reload(): Promise<void> {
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

      return;
    }
    adopt(result.data, DRAFT_STEPS, null);
    [state.timeline] = await Promise.all([
      api.getDutyOrderTimeline(orderId),
      loadCosts(result.data),
      loadBudgetCodes()
    ]);
    previewHost.dataset.loaded = "";
    renderAll();
  }

  /** An order that changed or went meanwhile is read again, and the reader is told. */
  async function outdated(failure: SskApiFailure): Promise<boolean> {
    if (failure.code !== "STALE_VERSION" && failure.code !== "NOT_FOUND") {
      return false;
    }
    await reload();
    land();
    notices.complain(dutyOrderFailureText(failure, say));

    return true;
  }

  // ---- shared pieces ----------------------------------------------------------------

  const editable = (): boolean =>
    state.order !== null &&
    caps.update &&
    state.order.createdByMe &&
    isEditable(state.order.status);
  const timeline = (): SskTimeline | null =>
    state.timeline?.ok ? state.timeline.data : null;

  // ---- UI-06: the read-only detail (drawn by ssk-duty-order-detail.ts) ----------------

  const detail = createDutyOrderDetail(
    say,
    caps.costsRead,
    options.documentsHref
  );
  const { header, longerNotice, membersTable } = detail;

  function renderReadOnly(order: SskDutyOrder): void {
    fill(nav);
    fill(
      panel,
      ...detail.readOnlyChildren(
        order,
        { state: state.costsState, costs: state.costs },
        timeline()
      )
    );
  }

  // ---- UI-05: the wizard -------------------------------------------------------------

  function renderAll(): void {
    const order = state.order;

    if (!order) return;
    fill(body, nav, panel, approvalHost);
    void mountApproval(order);
    if (editable()) draw();
    else renderReadOnly(order);
  }

  async function mountApproval(order: SskDutyOrder): Promise<void> {
    const chunk = await import("./ssk-duty-order-approval");

    chunk.mountApprovalPanel(approvalHost, {
      say,
      api,
      order: () => state.order!,
      timeline: state.timeline!,
      canCancel: caps.cancel && order.createdByMe,
      reload,
      notices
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

    const steps = WIZARD_STEPS.map((step, position) => {
      const button = el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-goto": step,
          id: `ssk-duty-step-${step}`,
          "aria-current": step === state.step ? "step" : undefined
        },
        `${position + 1}. ${say(STEP_KEY[step])}`
      );

      if (step === state.step) {
        styled(button, {
          background: "var(--color-primary-soft)",
          "border-color": "var(--color-primary)",
          color: "var(--color-primary-on-soft)"
        });
      }

      return el("li", {}, button);
    });

    fill(
      nav,
      styled(el("ol", { class: "ssk-steps" }, ...steps), {
        display: "flex",
        "flex-wrap": "wrap",
        gap: "var(--sp-2)",
        "list-style": "none",
        padding: "0",
        margin: "0 0 var(--sp-3)"
      }),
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

  const heading = (): HTMLElement | null =>
    panel.querySelector<HTMLElement>(`#ssk-duty-${state.step}-heading`);

  function renderStep(errors: FieldErrors = {}): void {
    const order = state.order!;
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

    fill(panel, header(order, timeline()), intro, content);
    heading()!.tabIndex = -1;
    if (state.step === "review" && previewHost.dataset.loaded !== "1")
      void showPreview();
    if (Object.keys(errors).length > 0) show(errors);
    markUnlistedCodes();
  }

  /**
   * The whole wizard. The last step asks again who is on another duty order; what an
   * earlier check found may be about other days or people, so it is not told meanwhile.
   */
  function draw(errors?: FieldErrors): void {
    state.conflicts = null;
    state.conflictsFailed = false;
    renderNav();
    renderStep(errors);
    if (state.step === "review") void runConflicts();
  }

  const byId = (ids: string[]): HTMLElement | null | undefined =>
    ids.map((id) => document.getElementById(id)).find((node) => node);

  /**
   * Goes on at the first of these controls that is there, or at the heading. A reader who
   * has the keyboard elsewhere keeps it.
   */
  function land(...ids: string[]): void {
    const target = byId(ids) ?? heading();

    if (keyboardIsFree()) target?.focus({ preventScroll: true });
    // A row of fields is shown as a whole, as far as it fits.
    target?.closest("fieldset")?.scrollIntoView({ block: "nearest" });
    target?.scrollIntoView({ block: "nearest" });
  }

  /**
   * Draws the step again. The keyboard stays on its control; where a request took that
   * control away, it goes on at the first of `next` that is there.
   */
  function redraw(...next: string[]): void {
    const active = document.activeElement as HTMLElement;
    const inside = panel.contains(active);
    const ids = inside ? [active.id] : active === document.body ? next : [];

    renderStep();
    // The table of the approval steps is the same node as before.
    if (inside && active.isConnected) active.focus({ preventScroll: true });
    else if (ids.length > 0) land(...ids);
  }

  /** As `redraw`, for an answer: a reader who scrolled on meanwhile stays in place. */
  function answered(...next: string[]): void {
    const { scrollX, scrollY } = window;
    const active = document.activeElement!;
    const from = panel.contains(active) ? active : byId(next);
    const left = from && !inView(from);

    redraw(...next);
    if (left) scrollTo(scrollX, scrollY);
  }

  /** Reads what was typed in the step before it is left, saved or drawn again. */
  function harvest(): void {
    const read = (id: string): string =>
      panel.querySelector<HTMLInputElement>(`#ssk-duty-${id}`)?.value ?? "";

    if (state.step === "basics") {
      draft.basics = {
        title: read("title"),
        taskText: read("taskText"),
        basisText: read("basisText"),
        startsOn: read("startsOn"),
        endsOn: read("endsOn")
      };
    } else if (state.step === "members") {
      state.staffSearch = read("staff-search");
    } else if (state.step === "destinations") {
      draft.destinations = draft.destinations.map((_, index) => ({
        placeText: read(`dest-${index}-placeText`),
        arriveOn: read(`dest-${index}-arriveOn`),
        leaveOn: read(`dest-${index}-leaveOn`)
      }));
    } else if (state.step === "costs" && draft.costs.rows.length > 0) {
      draft.costs = {
        rows: draft.costs.rows.map((_, index) => ({
          component: read(`line-${index}-component`) as SskCostComponent,
          memberId: read(`line-${index}-memberId`),
          fundingSource: read(`line-${index}-fundingSource`),
          accountCode: read(`line-${index}-accountCode`),
          quantity: read(`line-${index}-quantity`),
          unitLabel: read(`line-${index}-unitLabel`),
          unitPrice: read(`line-${index}-unitPrice`)
        })),
        departFrom: read("departFrom"),
        transportMode: read("transportMode")
      };
    }
  }

  /** Changes the rows of the open step. The keyboard goes on at `next`, if it is given. */
  function changeRows(change: () => void, next?: string): void {
    harvest();
    notices.clear();
    change();
    if (next) {
      renderStep();
      land(next);
    } else redraw();
  }

  /**
   * Opens a step at its heading (rule 14 of docs/ssk/ux.md), below the message of what
   * was saved, or at the errors that led to it.
   */
  function enter(step: WizardStepId, saved = "", errors?: FieldErrors): void {
    state.step = step;
    if (step === "review") previewHost.dataset.loaded = "";
    draw(errors);
    if (panel.contains(document.activeElement)) return;
    if (saved !== "") {
      // The whole step is new, so it opens in view for a reader who scrolled on too.
      notices.note(saved);
      notices.lines[0]!.scrollIntoView({ block: "nearest" });
    } else nav.scrollIntoView({ block: "nearest" });
    land();
  }

  function goto(step: WizardStepId): void {
    harvest();
    notices.clear();
    enter(step);
  }

  /** Opens the step after one that was saved. */
  function goOn(step: DraftStep): void {
    enter(WIZARD_STEPS[WIZARD_STEPS.indexOf(step) + 1]!, say(SAVED_KEY[step]));
  }

  const stepBefore = (step: WizardStepId): WizardStepId =>
    WIZARD_STEPS[Math.max(WIZARD_STEPS.indexOf(step) - 1, 0)]!;

  /** The way back, and what leads on from the step. */
  function navButtons(next?: Child): HTMLElement {
    return formActions(
      state.step === "basics"
        ? null
        : el(
            "button",
            {
              type: "button",
              class: "btn-secondary",
              "data-ssk-back": "",
              id: "ssk-duty-back-step"
            },
            say("back")
          ),
      next
    );
  }

  const saveButton = (): HTMLElement =>
    el(
      "button",
      { type: "submit", id: "ssk-duty-save", class: "btn-primary" },
      say("saveContinue")
    );
  const continueButton = (): HTMLElement =>
    el(
      "button",
      {
        type: "button",
        class: "btn-primary",
        id: "ssk-duty-continue",
        "data-ssk-goto": "review"
      },
      say("continueNext")
    );
  /** The form of a step, with its error summary and its buttons. */
  function stepForm(
    step: WizardStepId,
    next: HTMLElement,
    ...children: Child[]
  ): HTMLFormElement {
    return el(
      "form",
      {
        id: `ssk-duty-${step}-form`,
        class: "admin-card admin-form",
        novalidate: true,
        "data-ssk-step": step,
        "aria-labelledby": `ssk-duty-${step}-heading`
      },
      summaryBox(`ssk-duty-${step}-summary`),
      ...children,
      navButtons(next)
    );
  }

  /** Shows what is wrong in the form of the open step. */
  function show(errors: FieldErrors, general?: string): void {
    const form = panel.querySelector<HTMLElement>("form[data-ssk-step]");

    if (!form) return;
    showErrors(
      form.querySelector<HTMLElement>("[id$='-summary']")!,
      form,
      Array.from(
        form.querySelectorAll<HTMLElement>(
          "input,select,textarea,[data-ssk-name]"
        )
      ).map((node) => ({
        id: node.id,
        label:
          node.dataset.sskName ??
          form.querySelector(`label[for='${node.id}']`)?.textContent ??
          node.id
      })),
      errors,
      say("errSummary"),
      general
    );
  }

  /**
   * Rule 13 of docs/ssk/ux.md: a refused save is told at each field that it names, and
   * above the form in the server's words where the form has no such field.
   */
  async function refuse(failure: SskApiFailure): Promise<void> {
    if (await outdated(failure)) return;
    const errors: FieldErrors = {};
    const rest: string[] = [];

    for (const { field: name, message } of refusedFields(failure)) {
      const id = controlOf(name);

      if (!document.getElementById(id)?.closest("form")) rest.push(message);
      else if (/\.employmentId$/.test(name)) errors[id] = say("errMemberGone");
      else errors[id] ??= isCode(name) ? say("errBudgetCode") : message;
    }
    if (rest.length === 0 && Object.keys(errors).length === 0) {
      rest.push(dutyOrderFailureText(failure, say));
    }
    show(errors, rest.join(" "));
  }

  /** Saves one step of the draft and opens the next. */
  async function save(
    step: DraftStep,
    change: Omit<SskDutyOrderUpdate, "rowVersion">
  ): Promise<void> {
    const { id, rowVersion } = state.order!;
    const result = await standStill(
      body,
      api.updateDutyOrder(id, { ...change, rowVersion })
    );

    if (!result.ok) {
      if (step === "members") {
        state.refused = [
          ...state.refused.filter((item) => stepOfMissing(item) !== step),
          ...refusedFields(result).flatMap((entry) => {
            const item = serverMissingItem(entry.field, draft.members);

            return item?.startsWith("member.") ? [item] : [];
          })
        ];
      }
      await refuse(result);

      return;
    }
    adopt(result.data, [step]);
    goOn(step);
  }

  // ---- step 1 ------------------------------------------------------------------------

  function basicsPanel(): HTMLElement {
    const order = state.order!;
    const values = draft.basics;
    const basisHint = order.agendaId
      ? say("hintBasisAgenda")
      : say("hintBasisNoAgenda");

    return section(
      "ssk-duty-basics",
      say("stepBasics"),
      stepForm(
        "basics",
        saveButton(),
        field(
          { id: "ssk-duty-title", label: say("fieldTitle") },
          el("input", { type: "text", maxlength: "200", value: values.title })
        ),
        field(
          { id: "ssk-duty-taskText", label: say("fieldTask") },
          el("textarea", { rows: "3", maxlength: "4000" }, values.taskText),
          say("hintTask")
        ),
        field(
          { id: "ssk-duty-basisText", label: say("fieldBasis") },
          el("textarea", { rows: "3", maxlength: "1000" }, values.basisText),
          basisHint
        ),
        fieldRow(
          field(
            { id: "ssk-duty-startsOn", label: say("fieldStartsOn") },
            el("input", { type: "date", value: values.startsOn })
          ),
          field(
            { id: "ssk-duty-endsOn", label: say("fieldEndsOn") },
            el("input", { type: "date", value: values.endsOn })
          )
        )
      )
    );
  }

  async function submitBasics(): Promise<void> {
    const checked = checkBasics(draft.basics);

    if (checked.ok) await save("basics", checked.body);
    else {
      show(
        Object.fromEntries(
          Object.entries(checked.errors).map(([name, error]) => [
            controlOf(name),
            say(BASICS_ERROR_KEY[error])
          ])
        )
      );
    }
  }

  // ---- step 2 ------------------------------------------------------------------------

  function membersPanel(): HTMLElement {
    const search = field(
      { id: "ssk-duty-staff-search", label: say("fieldStaffSearch") },
      el("input", {
        type: "search",
        maxlength: "100",
        value: state.staffSearch
      }),
      say("hintStaff")
    );
    // On a line of its own below the row, so that the button stays level with the field.
    const hint = styled(search.querySelector<HTMLElement>("[id$='-hint']")!, {
      "flex-basis": "100%",
      "font-size": "var(--fs-sm)",
      color: "var(--color-text-muted)"
    });
    const searchForm = el(
      "form",
      {
        id: "ssk-duty-staff-form",
        class: "admin-filter-form",
        novalidate: true,
        role: "search",
        "aria-label": say("staffLegend")
      },
      ...sharing(search),
      el(
        "button",
        { type: "submit", id: "ssk-duty-staff-submit", class: "btn-secondary" },
        say("searchStaffButton")
      ),
      hint
    );
    const results = el("div", { id: "ssk-duty-staff-results" });

    renderStaff(results);

    const marks = goneMembers();
    const form = stepForm(
      "members",
      saveButton(),
      draft.members.length === 0
        ? emptyState(say("noMembers"))
        : membersTable(
            "ssk-duty-members-table",
            say("membersCaption"),
            draft.members,
            (member, index) => {
              const id = `ssk-duty-member-${index}`;
              const mark = marks[`${id}-remove`];
              const slot = el(
                "span",
                { id: `${id}-remove-error`, class: "admin-create-error" },
                mark
              );

              slot.hidden = !mark;

              return [
                toolRow(
                  toolButton(member.isLead ? say("isLead") : say("makeLead"), {
                    id: `${id}-lead`,
                    "data-ssk-lead": String(index),
                    "aria-pressed": member.isLead ? "true" : "false"
                  })
                ),
                toolRow(
                  toolButton(say("removeMember"), {
                    id: `${id}-remove`,
                    "data-ssk-remove-member": String(index),
                    "data-ssk-name": member.name,
                    "aria-label": say("removeMemberLabel", {
                      name: member.name
                    }),
                    "aria-describedby": `${id}-remove-error`
                  }),
                  slot
                )
              ];
            }
          )
    );

    // The table has a frame of its own and needs the width of the page.
    form.classList.remove("admin-card");
    styled(form, { "max-width": "none" });

    return section(
      "ssk-duty-members",
      say("membersLegend"),
      searchForm,
      results,
      form
    );
  }

  /** The executors on the list whom the server refused, marked at their buttons. */
  function goneMembers(): FieldErrors {
    return Object.fromEntries(
      draft.members.flatMap(({ employmentId }, index) =>
        state.refused.includes(`member.${employmentId}`)
          ? [[`ssk-duty-member-${index}-remove`, say("errMemberGone")]]
          : []
      )
    );
  }

  function renderStaff(host: HTMLElement): void {
    if (state.staffProblem) {
      fill(
        host,
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-duty-staff-error"
          },
          state.staffProblem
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
                id: `ssk-duty-add-${person.employmentId}`,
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

    const wrongSearch = result.ok ? undefined : wordsAbout(result, "search");

    state.staffProblem = result.ok
      ? ""
      : wrongSearch
        ? `${say("fieldStaffSearch")}: ${wrongSearch}`
        : say("staffError");
    state.staff = result.ok ? result.data.items : null;
    const host = panel.querySelector<HTMLElement>("#ssk-duty-staff-results");

    if (host) renderStaff(host);
  }

  function addMember(employmentId: string): void {
    const person = state.staff?.find(
      (entry) => entry.employmentId === employmentId
    );

    if (!person) return;
    if (draft.members.some((member) => member.employmentId === employmentId)) {
      notices.complain(say("alreadyMember", { name: person.name }));

      return;
    }
    if (draft.members.length >= MEMBERS_MAX) {
      notices.complain(say("membersLimit"));

      return;
    }
    changeRows(() => draft.members.push({ ...person, isLead: false }));
  }

  async function submitMembers(): Promise<void> {
    if (draft.members.length === 0) show({}, say("errMembersRequired"));
    else {
      await save("members", {
        members: draft.members.map(({ employmentId, isLead }) => ({
          employmentId,
          isLead
        }))
      });
    }
  }

  // ---- step 3 ------------------------------------------------------------------------

  function destinationsPanel(): HTMLElement {
    const order = state.order!;
    const rows = draft.destinations;

    return section(
      "ssk-duty-destinations",
      say("destinationsLegend"),
      stepForm(
        "destinations",
        saveButton(),
        formNote({ class: "cell-muted" }, say("destinationHint")),
        formNote(
          { id: "ssk-duty-range", class: "cell-muted" },
          formatPeriod(order.startsOn, order.endsOn)
        ),
        ...rows.map((row, index) => {
          const id = (name: string): string => `ssk-duty-dest-${index}-${name}`;

          return fieldGroup(
            `ssk-duty-dest-${index}`,
            say("destinationRow", { n: String(index + 1) }),
            field(
              { id: id("placeText"), label: say("fieldPlace") },
              el("input", {
                type: "text",
                maxlength: "200",
                value: row.placeText
              })
            ),
            fieldRow(
              field(
                { id: id("arriveOn"), label: say("fieldArrive") },
                el("input", { type: "date", value: row.arriveOn })
              ),
              field(
                { id: id("leaveOn"), label: say("fieldLeave") },
                el("input", { type: "date", value: row.leaveOn })
              )
            ),
            toolRow(
              toolButton(say("removeMember"), {
                id: `ssk-duty-dest-${index}-remove`,
                "data-ssk-remove-dest": String(index),
                "aria-label": say("removeDestination", { n: String(index + 1) })
              })
            )
          );
        }),
        toolRow(
          toolButton(say("addDestination"), {
            id: "ssk-duty-add-dest",
            "data-ssk-add-dest": ""
          })
        )
      )
    );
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

  async function submitDestinations(): Promise<void> {
    const checked = checkDestinations(draft.destinations, state.order!);

    if (checked.ok) {
      await save("destinations", { destinations: checked.destinations });
    } else {
      show(
        destinationErrors(checked),
        checked.empty ? say("errDestinationsRequired") : undefined
      );
    }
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
        navButtons(continueButton())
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
        navButtons()
      );
    }
    const { rows } = draft.costs;
    const saved = state.costs;
    const editableCosts = caps.costsUpdate;
    const listRead = state.budgetState === "ok";
    const noFunding =
      listRead &&
      activeBudgetCodes(state.budgetCodes, "funding_source").length === 0;

    return section(
      "ssk-duty-costs",
      say("costsLegend"),
      stepForm(
        "costs",
        editableCosts ? saveButton() : continueButton(),
        formNote({ class: "cell-muted" }, say("costsIntro")),
        budgetProblem(),
        noFunding
          ? formNote(
              { id: "ssk-duty-no-funding", class: "state-notice" },
              say("noFundingSource")
            )
          : null,
        rows.length === 0
          ? formNote(
              { id: "ssk-duty-cost-empty", class: "cell-muted" },
              say("costsEmpty")
            )
          : null,
        ...rows.map((row, index) =>
          costLineGroup(row, index, saved, editableCosts)
        ),
        editableCosts && listRead && !noFunding
          ? toolRow(
              toolButton(say("addLine"), {
                id: "ssk-duty-add-line",
                "data-ssk-add-line": ""
              })
            )
          : null,
        // The two SPD fields exist only while there is a cost line (REQ-051).
        rows.length > 0
          ? fieldGroup(
              "ssk-duty-spd",
              say("spdLegend"),
              formNote({ class: "cell-muted" }, say("spdHint")),
              fieldRow(
                field(
                  { id: "ssk-duty-departFrom", label: say("fieldDepartFrom") },
                  el("input", {
                    type: "text",
                    maxlength: "160",
                    value: draft.costs.departFrom,
                    disabled: !editableCosts
                  })
                ),
                field(
                  {
                    id: "ssk-duty-transportMode",
                    label: say("fieldTransportMode")
                  },
                  el("input", {
                    type: "text",
                    maxlength: "80",
                    value: draft.costs.transportMode,
                    disabled: !editableCosts
                  })
                )
              )
            )
          : null,
        saved
          ? formNote(
              {},
              `${say("totalLabel")}: `,
              el("strong", { id: "ssk-duty-total" }, formatMoney(saved.total))
            )
          : null
      )
    );
  }

  function budgetProblem(): HTMLElement | null {
    const denied = state.budgetState === "denied";

    if (!denied && state.budgetState !== "error") return null;

    return el(
      "div",
      { id: "ssk-duty-budget-problem" },
      formNote(
        { class: "state-notice state-notice--error", role: "alert" },
        say(denied ? "budgetCodesDenied" : "budgetCodesFailed")
      ),
      denied
        ? null
        : toolButton(say("retry"), {
            id: "ssk-duty-budget-retry",
            "data-ssk-retry-budget": ""
          })
    );
  }

  /**
   * The list of one code field of a cost line: the active entries, and the stored
   * code whatever became of it, so a draft never loses what it holds unseen.
   */
  function codeList(
    codeField: BudgetCodeField,
    stored: string,
    disabled: boolean
  ): HTMLElement {
    const kind = BUDGET_CODE_KIND[codeField];
    const listRead = state.budgetState === "ok";
    const options = activeBudgetCodes(state.budgetCodes, kind).map((entry) => ({
      value: entry.code,
      label: `${entry.code}, ${entry.name}`
    }));

    if (stored !== "" && !options.some((option) => option.value === stored)) {
      const entry = state.budgetCodes.find(
        (other) => other.kind === kind && other.code === stored
      );
      const label = entry ? `${entry.code}, ${entry.name}` : stored;

      options.push({
        value: stored,
        label: !listRead
          ? label
          : say(entry ? "codeInactive" : "codeUnlisted", { option: label })
      });
    }

    return el(
      "select",
      { disabled },
      ...[
        {
          value: "",
          label: say(
            codeField === "fundingSource" ? "fundingChoose" : "accountNone"
          )
        },
        ...options
      ].map((option) =>
        el(
          "option",
          { value: option.value, selected: option.value === stored },
          option.label
        )
      )
    );
  }

  /** A stored code that may no longer be chosen says so at once, under its field. */
  function markCode(list: HTMLSelectElement, codeField: BudgetCodeField): void {
    const bad =
      state.budgetState === "ok" &&
      list.value !== "" &&
      budgetCodeState(
        state.budgetCodes,
        BUDGET_CODE_KIND[codeField],
        list.value
      ) !== "active";
    const error = panel.querySelector<HTMLElement>(`#${list.id}-error`);

    if (!error) return;
    if (bad) {
      error.textContent = say("errBudgetCode");
      list.setAttribute("aria-invalid", "true");
    } else {
      list.removeAttribute("aria-invalid");
    }
    error.hidden = !bad;
  }

  function markUnlistedCodes(): void {
    if (state.step !== "costs" || state.budgetState !== "ok") return;

    for (const codeField of Object.keys(
      BUDGET_CODE_KIND
    ) as BudgetCodeField[]) {
      panel
        .querySelectorAll<HTMLSelectElement>(`select[id$='-${codeField}']`)
        .forEach((list) => {
          // A field the server refused keeps its mark, whatever the list says.
          if (list.getAttribute("aria-invalid") !== "true") {
            markCode(list, codeField);
          }
          list.addEventListener("change", () => markCode(list, codeField));
        });
    }
  }

  function costLineGroup(
    row: CostRow,
    index: number,
    saved: SskCosts | null,
    editableCosts: boolean
  ): HTMLElement {
    const id = (name: string): string => `ssk-duty-line-${index}-${name}`;
    const order = state.order!;
    const amount = el("strong", { id: id("amount") });
    const source = el("span", { class: "cell-muted" });
    /** The amount of the server belongs to the line as it was saved. */
    const tellAmount = (): void => {
      const stored = storedAmount(
        draft.costs.rows[index]!,
        saved?.lines[index]
      );

      amount.textContent =
        stored === null ? say("amountPending") : formatMoney(stored);
      source.textContent = stored === null ? "" : say("amountFromServer");
    };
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

    const group = fieldGroup(
      `ssk-duty-line-${index}`,
      say("costLine", { n: String(index + 1) }),
      fieldRow(
        field({ id: id("component"), label: say("fieldComponent") }, component),
        field({ id: id("memberId"), label: say("fieldCostMember") }, member)
      ),
      fieldRow(
        field(
          { id: id("fundingSource"), label: say("fieldFunding") },
          codeList("fundingSource", row.fundingSource, !editableCosts)
        ),
        field(
          { id: id("accountCode"), label: say("fieldAccount") },
          codeList("accountCode", row.accountCode, !editableCosts)
        )
      ),
      fieldRow(
        field(
          { id: id("quantity"), label: say("fieldQuantity") },
          el("input", {
            type: "text",
            inputmode: "decimal",
            value: row.quantity,
            disabled: !editableCosts
          })
        ),
        field(
          { id: id("unitLabel"), label: say("fieldUnitLabel") },
          el("input", {
            type: "text",
            value: row.unitLabel,
            disabled: !editableCosts
          }),
          say("hintUnitLabel")
        )
      ),
      field(
        { id: id("unitPrice"), label: say("fieldUnitPrice") },
        el("input", {
          type: "text",
          inputmode: "decimal",
          value: row.unitPrice,
          disabled: !editableCosts
        })
      ),
      formNote({}, `${say("colAmount")}: `, amount, " ", source),
      editableCosts
        ? toolRow(
            toolButton(say("removeMember"), {
              id: id("remove"),
              "data-ssk-remove-line": String(index),
              "aria-label": say("removeLine", { n: String(index + 1) })
            })
          )
        : null
    );

    tellAmount();
    group.addEventListener("input", () => {
      harvest();
      tellAmount();
    });

    return group;
  }

  async function submitCosts(): Promise<void> {
    const checked = checkCosts({
      ...draft.costs,
      codes: state.budgetState === "ok" ? state.budgetCodes : undefined
    });

    if (!checked.ok) {
      const errors: FieldErrors = {};
      const words = {
        required: say("errRequired"),
        decimal: say("errDecimal"),
        quantityPositive: say("errQuantityPositive"),
        notListed: say("errBudgetCode")
      };

      for (const [index, row] of Object.entries(checked.errors.rows)) {
        for (const [name, error] of Object.entries(row)) {
          errors[`ssk-duty-line-${index}-${name}`] = words[error];
        }
      }
      if (checked.errors.departFrom)
        errors["ssk-duty-departFrom"] = words.required;
      if (checked.errors.transportMode)
        errors["ssk-duty-transportMode"] = words.required;
      show(errors);

      return;
    }
    const order = state.order!;
    const { lines, departFrom, transportMode } = checked;
    const result = await standStill(
      body,
      api.replaceDutyCosts(order.id, {
        lines,
        departFrom,
        transportMode,
        rowVersion: order.rowVersion
      })
    );

    if (!result.ok) {
      if (refusedFields(result).some((entry) => isCode(entry.field))) {
        // The list changed since it was read; read it again so the options say so.
        await standStill(body, loadBudgetCodes());
        renderStep();
      }
      await refuse(result);

      return;
    }
    // Whether the order has cost is for the server to say, so it is read again.
    const fresh = await standStill(body, api.getDutyOrder(order.id));

    adopt(
      {
        ...(fresh.ok ? fresh.data : order),
        rowVersion: result.data.rowVersion
      },
      ["costs"],
      result.data
    );
    goOn("costs");
  }

  // ---- step 5 ------------------------------------------------------------------------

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

  function missingWords(item: MissingItem): string {
    const line = costLineOfMissing(item);
    const [kind, name] = item.split(".");

    if (line) {
      return say(MISSING_LINE_KEY[line.field], { n: String(line.index + 1) });
    }
    if (kind === "unsaved") {
      return say("missUnsaved", { step: say(STEP_KEY[name as DraftStep]) });
    }
    const member = state.order!.members.find(
      (entry) => entry.employmentId === name
    );

    return member
      ? say("missMember", { name: member.name })
      : say(MISSING_KEY[item as MissingPart]);
  }

  /** What is marked in the step that a missing item leads to. */
  function marksOf(item: MissingItem): FieldErrors {
    const line = costLineOfMissing(item);
    const name = MISSING_FIELD[item];

    if (line) {
      return {
        [`ssk-duty-line-${line.index}-${line.field}`]: say("errBudgetCode")
      };
    }
    if (item.startsWith("member.")) return goneMembers();

    return name ? { [controlOf(name)]: say("errRequired") } : {};
  }

  function reviewPanel(): HTMLElement {
    const order = state.order!;
    const missing = missingItems(order, state.costs, state.refused, draft);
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
          ? styled(
              el(
                "ul",
                {},
                ...missing.map((item) =>
                  el(
                    "li",
                    { "data-missing": item },
                    missingWords(item),
                    " ",
                    el(
                      "button",
                      {
                        type: "button",
                        id: `ssk-duty-fix-${item}`,
                        class: "module-toggle",
                        "data-ssk-fix": item
                      },
                      say("goToStep")
                    )
                  )
                )
              ),
              { display: "grid", gap: "var(--sp-2)" }
            )
          : null
      ),
      longerNotice(order),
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
        : null,
      previewHost,
      navButtons(
        caps.submit
          ? el(
              "button",
              {
                type: "button",
                class: "btn-primary",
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
        : el("p", { id: "ssk-duty-submit-why", class: "cell-muted" }, reason)
    );
  }

  /** Asks who is on another duty order; `next` is where the keyboard goes on. */
  async function runConflicts(...next: string[]): Promise<void> {
    const order = state.order!;

    if (order.members.length === 0) {
      state.conflicts = [];
      state.conflictsFailed = false;
    } else {
      const result = await api.checkDutyConflicts({
        employmentIds: order.members.map((member) => member.employmentId),
        startsOn: order.startsOn,
        endsOn: order.endsOn,
        hasCost: order.hasCost,
        ignoreDutyOrderId: order.id
      });

      // The order was changed since: the last step asks again when it is opened.
      if (state.order !== order) return;
      state.conflictsFailed = !result.ok;
      state.conflicts = result.ok ? result.data.conflicts : null;
    }
    if (state.step === "review" && editable()) answered(...next);
  }

  async function submitOrder(): Promise<void> {
    notices.clear();
    const order = state.order!;
    const result = await standStill(
      body,
      api.submitDutyOrder(order.id, order.rowVersion)
    );

    if (!result.ok) {
      if (await outdated(result)) return;
      // What no step can name is told in the server's words.
      const rest: string[] = [];

      state.refused = refusedFields(result).flatMap((entry) => {
        const item = serverMissingItem(entry.field, order.members);

        if (!item) rest.push(entry.message);

        return item ?? [];
      });
      if (state.refused.some((item) => costLineOfMissing(item))) {
        await standStill(body, loadBudgetCodes());
      }
      renderStep();
      notices.complain(
        rest.join(" ") ||
          (state.refused.length > 0
            ? say("submitDisabledMissing")
            : dutyOrderFailureText(result, say))
      );
      land();

      return;
    }
    const { warnings } = result.data;

    await reload();
    if (warnings.length === 0) notices.notify(say("submitted"));
    else {
      notices.notify(
        `${say("submitted")} ${say("submittedWarnings")}`,
        el(
          "ul",
          { id: "ssk-duty-submit-warnings" },
          ...warnings.map((entry) =>
            el("li", {}, conflictLine({ ...entry, severity: "warn" }))
          )
        )
      );
    }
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
    ...notices.lines,
    body
  );

  const submitStep: Record<DraftStep, () => Promise<void>> = {
    basics: submitBasics,
    members: submitMembers,
    destinations: submitDestinations,
    costs: submitCosts
  };

  onSubmitAll("form[data-ssk-step]", async ({ form }) => {
    harvest();
    notices.clear();
    await submitStep[form.dataset.sskStep as DraftStep]();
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
  onAction("[data-ssk-remove-member]", ({ dataset }) =>
    changeRows(() => draft.members.splice(Number(dataset.sskRemoveMember), 1))
  );
  onAction("[data-ssk-lead]", ({ dataset }) => {
    const index = Number(dataset.sskLead);

    changeRows(() => {
      draft.members = draft.members.map((member, position) => ({
        ...member,
        isLead: position === index && !member.isLead
      }));
    });
  });
  onAction("[data-ssk-add-dest]", () => {
    const index = draft.destinations.length;
    const { startsOn } = state.order!;

    if (index >= DESTINATIONS_MAX) notices.complain(say("destinationsLimit"));
    else {
      changeRows(
        () =>
          draft.destinations.push({
            placeText: "",
            arriveOn: startsOn,
            leaveOn: startsOn
          }),
        `ssk-duty-dest-${index}-placeText`
      );
    }
  });
  onAction("[data-ssk-remove-dest]", ({ dataset }) =>
    changeRows(() =>
      draft.destinations.splice(Number(dataset.sskRemoveDest), 1)
    )
  );
  onAction("[data-ssk-add-line]", () => {
    const index = draft.costs.rows.length;

    if (index >= COST_LINES_MAX) notices.complain(say("costsLinesLimit"));
    else {
      changeRows(
        () =>
          draft.costs.rows.push({
            component: "daily_allowance",
            memberId: "",
            fundingSource: "",
            accountCode: "",
            quantity: "",
            unitLabel: "",
            unitPrice: ""
          }),
        `ssk-duty-line-${index}-component`
      );
    }
  });
  onAction("[data-ssk-remove-line]", ({ dataset }) =>
    changeRows(() => draft.costs.rows.splice(Number(dataset.sskRemoveLine), 1))
  );
  onAction("[data-ssk-check-conflicts]", (button) => runConflicts(button.id));
  onAction("[data-ssk-retry-budget]", async () => {
    await loadBudgetCodes();
    // What was typed stays: it is read from the form before the form is redrawn.
    harvest();
    answered(
      "ssk-duty-budget-retry",
      "ssk-duty-line-0-fundingSource",
      "ssk-duty-add-line"
    );
  });
  onAction("[data-ssk-fix]", (button) => {
    const item = button.dataset.sskFix as MissingItem;

    notices.clear();
    enter(stepOfMissing(item), "", marksOf(item));
  });
  onAction("[data-ssk-submit]", () => submitOrder());
  onAction("[data-ssk-retry-order]", () => void reload());

  void reload();
}
