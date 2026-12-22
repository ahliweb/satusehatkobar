/**
 * Screen UI-07 "Antrean dan tinjauan" of Satu Sehat Kobar: the duty orders that wait
 * for the reader's decision, the review of one of them, and the decision itself
 * (REQ-016 to REQ-022).
 *
 * One controller, two views of one page: the queue (`?task` absent) and the review
 * of one step (`?task=<id>`). The screen reads and writes only through
 * `ssk-api-client.ts`, so it works the same against the contract mock and the real
 * routes.
 *
 * ## What the screen shows, and what it does not decide
 *
 * - **The queue is the server's list.** It shows what `sskApprovalTaskList`
 *   returns, in the order returned (the longest waiting first, REQ-021), and marks
 *   a step the server calls late. It never counts, sorts or filters by itself, and
 *   there is no control that skips or hurries a step (REQ-021).
 * - **A review is of one round.** The decision carries the fingerprint of the
 *   round the reader opened (`contentSha256` of the task). When the order was
 *   submitted again meanwhile, the server answers `STALE_ROUND` and the screen
 *   reloads the review instead of deciding on content nobody read (TST-011-2).
 * - **What changed is marked, not computed.** The sections the server names in
 *   `changedSections` carry a badge (TST-020-2); the screen compares nothing.
 * - **A reason is asked where the decision needs one.** Returning and rejecting
 *   need 10 to 1000 characters, flagged on the field when missing (TST-019-1);
 *   approving asks for none.
 * - **The server decides who may.** Not the creator or an executor (SOD-01, SOD-02),
 *   not a second step of one person (SOD-03), only the holder of the office now
 *   (REQ-017). Each refusal is worded; the screen never infers eligibility.
 * - **Costs are for those who read them (REQ-034).** The amounts are read only for
 *   a reader who holds the cost permission, as in the duty order detail.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction, onSubmitAll, type SubmitContext } from "./admin-form-client";
import { formatWibInstant } from "./ssk-agenda-logic";
import type {
  SskApi,
  SskApiFailure,
  SskApprovalTask,
  SskChangedSection,
  SskCosts,
  SskDecision,
  SskDutyOrder,
  SskTimeline
} from "./ssk-api-client";
import { reasonIsValid } from "./ssk-approval-logic";
import { sectionName, timelineSection } from "./ssk-approval-parts";
import { createDutyOrderDetail } from "./ssk-duty-order-detail";
import { DUTY_ORDER_STATUS_KEY } from "./ssk-duty-order-display";
import { dutyOrderFailureText } from "./ssk-duty-order-failure";
import {
  sayDutyOrder,
  type SayDutyOrder,
  type SskDutyOrderText
} from "./ssk-duty-order-text";
import {
  el,
  emptyState,
  field,
  fill,
  listProblem,
  pill,
  showErrors,
  summaryBox,
  table,
  type FieldSpec
} from "./ssk-ui-kit";

export type SskApprovalQueueCapabilities = {
  /** Read the amounts of the order under review (`ssk.duty_costs.read`). */
  costsRead: boolean;
  /** Reject needs its own key, `ssk.duty_decisions.reject`; the API enforces it again. */
  reject: boolean;
};

export type SskApprovalQueueOptions = {
  text: SskDutyOrderText;
  api: SskApi;
  /** The step under review, from `?task=`; `null` shows the queue. */
  taskId: string | null;
  capabilities?: Partial<SskApprovalQueueCapabilities>;
  /** Where the review of one step opens. */
  reviewHref: (taskId: string) => string;
  /** The queue itself. */
  queueHref: string;
};

const MAX_TASK_PAGES = 10;

/** What the contract's decision refusals say, in the words of the screen. */
function decisionFailureText(
  failure: SskApiFailure,
  say: SayDutyOrder
): string {
  switch (failure.code) {
    case "STALE_ROUND":
      return say("errStaleRound");
    case "ALREADY_DECIDED":
      return say("errAlreadyDecided");
    case "SELF_DECISION":
      return say("errSelfDecision");
    case "NOT_OFFICE_HOLDER":
      return say("errNotOfficeHolder");
    default:
      return dutyOrderFailureText(failure, say);
  }
}

export function mountSskApprovals(
  root: HTMLElement,
  options: SskApprovalQueueOptions
): void {
  const { text, api } = options;
  const caps: SskApprovalQueueCapabilities = {
    costsRead: true,
    reject: true,
    ...options.capabilities
  };
  const say = sayDutyOrder(text);
  const state = {
    items: [] as SskApprovalTask[],
    cursor: null as string | null,
    task: null as SskApprovalTask | null,
    decided: false
  };
  const flash = el("p", {
    id: "ssk-approval-flash",
    role: "status",
    class: "state-notice"
  });
  const problem = el("p", {
    id: "ssk-approval-problem",
    class: "state-notice state-notice--error",
    role: "alert"
  });

  flash.hidden = true;
  problem.hidden = true;
  const body = el("div", { id: "ssk-approval-body" });
  const more = el("div", { id: "ssk-approval-more" });

  const notify = (message: string): void => {
    problem.hidden = true;
    flash.textContent = message;
    flash.hidden = false;
  };
  const complain = (message: string): void => {
    flash.hidden = true;
    problem.textContent = message;
    problem.hidden = false;
  };

  // ---- the queue -------------------------------------------------------------------

  function queueRow(task: SskApprovalTask): Node[] {
    return [
      el("span", { class: "ssk-code" }, task.dutyOrder.trackingCode),
      el("a", { href: options.reviewHref(task.id) }, task.dutyOrder.title),
      el("span", {}, task.dutyOrder.unitName),
      el("span", {}, `${task.stepNo}. ${task.roleLabel}`),
      el("span", {}, formatWibInstant(task.openedAt)),
      el(
        "span",
        {},
        task.isLate ? pill(say("lateBadge"), "danger", "!") : null,
        task.hasOverlapWarning
          ? pill(say("overlapBadge"), "warning", "\u26A0")
          : null
      ),
      el(
        "a",
        {
          class: "module-toggle",
          href: options.reviewHref(task.id),
          "data-ssk-review": task.id
        },
        say("openReview")
      )
    ];
  }

  function renderQueue(): void {
    if (state.items.length === 0) {
      fill(body, emptyState(say("queueEmpty")));
      fill(more);

      return;
    }
    fill(
      body,
      table(
        "ssk-approval-table",
        say("queueCaption"),
        [
          say("colCode"),
          say("colOrder"),
          say("colUnit"),
          say("colStepRole"),
          say("colWaitingSince"),
          say("colNote"),
          say("colActions")
        ],
        state.items.map(queueRow)
      )
    );
    fill(
      more,
      state.cursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              id: "ssk-approval-more-button",
              "data-ssk-more": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function loadQueue(append: boolean): Promise<void> {
    if (!append) {
      fill(
        body,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(more);
    }
    const result = await api.listApprovalTasks({
      cursor: append ? (state.cursor ?? "") : ""
    });

    if (!result.ok) {
      listProblem(body, result, "data-ssk-retry-queue", {
        denied: text.queueDenied,
        secondFactor: text.queueSecondFactor,
        loadError: text.queueLoadFailed,
        retry: say("retry")
      });

      return;
    }
    state.items = append
      ? [...state.items, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    renderQueue();
  }

  // ---- the review ------------------------------------------------------------------

  /** Finds the step among the reader's tasks, paging until it is found or the list ends. */
  async function findTask(
    taskId: string
  ): Promise<SskApprovalTask | SskApiFailure | null> {
    let cursor = "";

    for (let page = 0; page < MAX_TASK_PAGES; page += 1) {
      const result = await api.listApprovalTasks({ cursor, limit: "50" });

      if (!result.ok) return result;
      const found = result.data.items.find((item) => item.id === taskId);

      if (found) return found;
      if (!result.data.nextCursor) return null;
      cursor = result.data.nextCursor;
    }

    return null;
  }

  function markChanged(
    node: Node,
    changed: readonly SskChangedSection[]
  ): void {
    const flags: [SskChangedSection, string][] = [
      ["basics", "ssk-duty-summary"],
      ["members", "ssk-duty-members"],
      ["destinations", "ssk-duty-destinations"],
      ["costs", "ssk-duty-costs"]
    ];

    for (const [name, id] of flags) {
      if (!changed.includes(name)) continue;
      const heading = (node as Element).querySelector?.(
        `#${id}-heading, #${id} h2`
      );

      heading?.append(" ", pill(say("changedBadge"), "warning", "\u2260"));
      (node as Element)
        .querySelector(`#${id}`)
        ?.setAttribute("data-changed", name);
    }
  }

  const reasonSpec: FieldSpec = {
    id: "ssk-decide-reason",
    label: say("fieldDecisionReason")
  };

  function decisionForm(task: SskApprovalTask): HTMLElement {
    const summary = summaryBox("ssk-decide-summary");
    const choices: [SskDecision, string][] = [
      ["approve", say("decisionApprove")],
      ["return", say("decisionReturn")],
      ...(caps.reject
        ? ([["reject", say("decisionReject")]] as [SskDecision, string][])
        : [])
    ];

    return el(
      "form",
      {
        id: "ssk-decide-form",
        class: "admin-create-form",
        novalidate: true,
        "aria-labelledby": "ssk-decide-legend",
        "data-task": task.id
      },
      el(
        "p",
        { class: "form-legend", id: "ssk-decide-legend" },
        say("decideLegend")
      ),
      summary,
      el(
        "fieldset",
        { id: "ssk-decide-choice" },
        el("legend", {}, say("decideLegend")),
        ...choices.map(([value, label]) =>
          el(
            "label",
            { for: `ssk-decide-${value}` },
            el("input", {
              type: "radio",
              id: `ssk-decide-${value}`,
              name: "decision",
              value
            }),
            " ",
            label
          )
        ),
        el("span", {
          id: "ssk-decide-choice-error",
          class: "admin-create-error"
        })
      ),
      ...field(
        reasonSpec,
        el("textarea", { rows: "4", maxlength: "1000" }),
        say("hintDecisionReason")
      ),
      el(
        "button",
        { type: "submit", id: "ssk-decide-send" },
        say("sendDecision")
      )
    );
  }

  async function submitDecision({ form, data }: SubmitContext): Promise<void> {
    const task = state.task;
    const decision = String(data.get("decision") ?? "") as SskDecision | "";
    const reason = String(data.get("reason") ?? "").trim();
    const summary = form.querySelector<HTMLElement>("#ssk-decide-summary")!;
    const choiceError = form.querySelector<HTMLElement>(
      "#ssk-decide-choice-error"
    )!;

    if (!task || state.decided) return;
    // Clears every earlier error first; the choice error below is shown after it.
    showErrors(summary, form, [reasonSpec], {}, say("errSummary"));
    if (decision === "") {
      showErrors(
        summary,
        form,
        [],
        {},
        say("errSummary"),
        say("errDecisionChoose")
      );
      choiceError.textContent = say("errDecisionChoose");
      choiceError.hidden = false;

      return;
    }
    if (decision !== "approve" && !reasonIsValid(reason)) {
      showErrors(
        summary,
        form,
        [reasonSpec],
        { [reasonSpec.id]: say("errDecisionReason") },
        say("errSummary")
      );

      return;
    }
    const result = await api.decideApproval(task.id, {
      decision,
      ...(decision === "approve" ? {} : { reason }),
      contentSha256: task.contentSha256
    });

    if (!result.ok) {
      if (result.code === "STALE_ROUND" || result.code === "NOT_FOUND") {
        await openReview(task.id);
        complain(decisionFailureText(result, say));

        return;
      }
      if (result.code === "VALIDATION_ERROR") {
        showErrors(
          summary,
          form,
          [reasonSpec],
          { [reasonSpec.id]: say("errDecisionReason") },
          say("errSummary")
        );

        return;
      }
      complain(decisionFailureText(result, say));

      return;
    }
    state.decided = true;
    const { dutyOrderStatus, nextRoleLabel } = result.data;

    fill(
      body,
      el(
        "p",
        {},
        el(
          "a",
          { id: "ssk-approval-back", href: options.queueHref },
          say("backToQueue")
        )
      )
    );
    notify(
      decision === "return"
        ? say("decidedReturned")
        : decision === "reject"
          ? say("decidedRejected")
          : nextRoleLabel
            ? say("decidedApproved", { role: nextRoleLabel })
            : dutyOrderStatus === "approved"
              ? say("decidedFinal")
              : say("decidedApproved", { role: "-" })
    );
  }

  async function openReview(taskId: string): Promise<void> {
    state.decided = false;
    fill(
      body,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const found = await findTask(taskId);

    if (found === null) {
      state.task = null;
      fill(
        body,
        el(
          "p",
          { id: "ssk-approval-gone", class: "state-notice" },
          say("reviewTaskGone")
        ),
        el(
          "p",
          {},
          el(
            "a",
            { id: "ssk-approval-back", href: options.queueHref },
            say("backToQueue")
          )
        )
      );

      return;
    }
    if ("ok" in found) {
      listProblem(body, found, "data-ssk-retry-review", {
        denied: text.queueDenied,
        secondFactor: text.queueSecondFactor,
        loadError: text.queueLoadFailed,
        retry: say("retry")
      });

      return;
    }
    state.task = found;
    const orderId = found.dutyOrder.id;
    const [order, timeline, costs] = await Promise.all([
      api.getDutyOrder(orderId),
      api.getDutyOrderTimeline(orderId),
      caps.costsRead ? api.getDutyCosts(orderId) : Promise.resolve(null)
    ]);

    if (!order.ok) {
      listProblem(body, order, "data-ssk-retry-review", {
        denied: text.queueDenied,
        loadError: text.queueLoadFailed,
        retry: say("retry")
      });

      return;
    }
    renderReview(found, order.data, timeline.ok ? timeline.data : null, costs);
  }

  function renderReview(
    task: SskApprovalTask,
    order: SskDutyOrder,
    timeline: SskTimeline | null,
    costs: { ok: boolean; data?: SskCosts; code?: string } | null
  ): void {
    const detail = createDutyOrderDetail(say, caps.costsRead);
    const view = {
      state:
        !caps.costsRead || costs === null
          ? ("none" as const)
          : costs.ok
            ? ("ok" as const)
            : costs.code === "ACCESS_DENIED"
              ? ("denied" as const)
              : ("error" as const),
      costs: costs?.ok ? (costs.data ?? null) : null
    };
    const content = el(
      "div",
      { id: "ssk-approval-content" },
      ...detail.readOnlyChildren(order, view)
    );
    const changed = timeline?.changedSections ?? [];

    markChanged(content, changed);
    fill(
      body,
      el(
        "p",
        {},
        el(
          "a",
          { id: "ssk-approval-back", href: options.queueHref },
          say("backToQueue")
        )
      ),
      el(
        "p",
        { id: "ssk-approval-which" },
        say("reviewWaitingFor", {
          n: String(task.stepNo),
          role: task.roleLabel
        }),
        " ",
        say("reviewRound", { n: String(order.currentRound) }),
        " - ",
        say(DUTY_ORDER_STATUS_KEY[order.status])
      ),
      task.isLate
        ? el(
            "p",
            { id: "ssk-approval-late" },
            pill(say("lateBadge"), "danger", "!")
          )
        : null,
      task.hasOverlapWarning
        ? el(
            "p",
            { id: "ssk-approval-overlap" },
            pill(say("overlapBadge"), "warning", "\u26A0")
          )
        : null,
      changed.length > 0
        ? el(
            "p",
            { id: "ssk-approval-changed", class: "state-notice" },
            say("reviewChanged", {
              list: changed.map((name) => sectionName(say, name)).join(", ")
            })
          )
        : null,
      content,
      timeline
        ? timelineSection(say, timeline)
        : el(
            "p",
            {
              id: "ssk-duty-timeline-problem",
              class: "state-notice state-notice--error",
              role: "alert"
            },
            say("timelineFailed")
          ),
      decisionForm(task)
    );
  }

  // ---- assemble ----------------------------------------------------------------------

  fill(
    root,
    flash,
    problem,
    options.taskId === null
      ? el("p", { class: "cell-muted" }, say("queueIntro"))
      : null,
    body,
    more
  );

  // The form is drawn after the review is read, so the listener is delegated.
  onSubmitAll("#ssk-decide-form", submitDecision);
  document.addEventListener("change", (event) => {
    const target = event.target;

    if (target instanceof HTMLInputElement && target.name === "decision") {
      problem.hidden = true;
    }
  });
  onAction("[data-ssk-more]", () => loadQueue(true));
  onAction("[data-ssk-retry-queue]", () => loadQueue(false));
  onAction("[data-ssk-retry-review]", () =>
    options.taskId ? openReview(options.taskId) : Promise.resolve()
  );

  if (options.taskId === null) void loadQueue(false);
  else void openReview(options.taskId);
}
