/**
 * Screen UI-01 "Beranda" of Satu Sehat Kobar: what waits for the reader today
 * (REQ-022). For the holder of an office it is the approval steps that became
 * active for them: how many, and for each one the tracking code with a link to
 * its review.
 *
 * The screen reads only through `ssk-api-client.ts` and shows what
 * `sskApprovalTaskList` returns. A step that was skipped never reaches the list,
 * so it is never shown as a task (TST-022-2); the screen filters nothing and
 * counts only the rows it was given. A reader who holds no deciding key never
 * asks (the page passes `tasks: false`) and sees the empty state.
 *
 * An official without a second factor is refused the deciding key (OD-11), so
 * the page passes `tasks: false` for them too, with `secondFactorMissing`. Tasks
 * may well wait for that reader, so the screen says the list is not shown and
 * never that nothing waits; the notice the page renders above gives the reason.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction } from "./admin-form-client";
import type { SskApi, SskApprovalTask } from "./ssk-api-client";
import { sayDutyOrder, type SskDutyOrderText } from "./ssk-duty-order-text";
import { el, emptyState, fill, listProblem, pill, section } from "./ssk-ui-kit";

export type SskHomeCapabilities = {
  /** The reader decides on duty orders, so approval tasks can wait for them. */
  tasks: boolean;
  /**
   * The reader would decide but has no enrolled second factor, so `tasks` is
   * false for that reason alone (OD-11, REQ-077).
   */
  secondFactorMissing?: boolean;
};

export type SskHomeOptions = {
  text: SskDutyOrderText;
  api: SskApi;
  capabilities?: Partial<SskHomeCapabilities>;
  reviewHref: (taskId: string) => string;
  queueHref: string;
};

export function mountSskHome(root: HTMLElement, options: SskHomeOptions): void {
  const { text, api } = options;
  const caps: SskHomeCapabilities = { tasks: true, ...options.capabilities };
  const say = sayDutyOrder(text);
  const body = el("div", { id: "ssk-home-body" });

  function render(items: readonly SskApprovalTask[]): void {
    if (items.length === 0) {
      fill(body, emptyState(say("homeTasksNone")));

      return;
    }
    fill(
      body,
      section(
        "ssk-home-tasks",
        say("homeTasksTitle"),
        el(
          "p",
          { id: "ssk-home-count", role: "status" },
          say("homeTasksCount", { n: String(items.length) })
        ),
        el(
          "ul",
          { id: "ssk-home-task-list" },
          ...items.map((task) =>
            el(
              "li",
              { "data-task": task.id },
              el(
                "a",
                { href: options.reviewHref(task.id) },
                say("homeTaskLink", { code: task.dutyOrder.trackingCode })
              ),
              " - ",
              `${task.stepNo}. ${task.roleLabel}`,
              task.isLate ? " " : null,
              task.isLate ? pill(say("lateBadge"), "danger", "!") : null
            )
          )
        ),
        el(
          "p",
          {},
          el(
            "a",
            {
              id: "ssk-home-open-queue",
              class: "btn btn-primary",
              href: options.queueHref
            },
            say("homeOpenQueue")
          )
        )
      )
    );
  }

  async function load(): Promise<void> {
    if (!caps.tasks) {
      if (caps.secondFactorMissing) {
        // Not "nothing waits": the list is withheld, not empty.
        fill(
          body,
          el(
            "div",
            { id: "ssk-home-tasks-hidden" },
            emptyState(say("homeTasksHidden"))
          )
        );
      } else {
        render([]);
      }

      return;
    }
    fill(
      body,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    // The server returns the longest waiting first; fifty rows are the summary and the
    // queue screen holds the rest.
    const result = await api.listApprovalTasks({ limit: "50" });

    if (!result.ok) {
      listProblem(body, result, "data-ssk-retry-home", {
        denied: text.homeDenied,
        secondFactor: text.homeSecondFactor,
        loadError: text.homeLoadFailed,
        retry: say("retry")
      });

      return;
    }
    render(result.data.items);
  }

  fill(root, body);
  onAction("[data-ssk-retry-home]", load);
  void load();
}
