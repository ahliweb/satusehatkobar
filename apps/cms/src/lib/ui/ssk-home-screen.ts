/**
 * Screen UI-01 "Beranda" of Satu Sehat Kobar: what waits for the reader, the longest
 * waiting on top, each with one link to where it is done (REQ-022, REQ-082).
 *
 * The screen reads three lists through `ssk-api-client.ts`: the approval steps of the
 * reader's office, and the agendas and duty orders of which the server says that they wait
 * for the reader (`awaitingMe`). It shows what they return: a step that was skipped never
 * reaches the first list (TST-022-2), and what waits for someone else never reaches the
 * others (TST-082-5). A list behind a permission that the reader lacks is not asked for.
 *
 * A list that could not be read is named, and then the screen never says that nothing waits
 * (TST-082-7). The same holds for an official without a second factor, who is refused the
 * deciding key (OD-11): the page passes `tasks: false` with `secondFactorMissing`, and the
 * notice the page renders above gives the reason.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { formatWibInstant } from "./ssk-agenda-logic";
import type {
  SskApi,
  SskApiFailure,
  SskApiResult,
  SskPage
} from "./ssk-api-client";
import {
  sayDutyOrder,
  type SskDutyOrderText,
  type SskDutyOrderTextKey
} from "./ssk-duty-order-text";
import {
  whatWaits,
  type SskWaitingEntry,
  type SskWaitingKind
} from "./ssk-home-logic";
import {
  el,
  emptyState,
  fill,
  listProblem,
  onAction,
  pill,
  section,
  styled,
  toolLink,
  toolRow,
  type Child
} from "./ssk-ui-kit";

export type SskHomeCapabilities = {
  /** The reader decides on duty orders, so approval steps can wait for them. */
  tasks: boolean;
  /** The reader may read agendas, so one can wait for them. */
  agendas: boolean;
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
  agendaHref: (agendaId: string) => string;
  orderHref: (dutyOrderId: string) => string;
  /** The page where the letters of a duty order are issued. */
  lettersHref: (dutyOrderId: string) => string;
  queueHref: string;
};

type Answer<T> = false | SskApiResult<SskPage<T>>;

/** The server returns the longest waiting first; more than these are only counted. */
const LIMIT = "50";

const itemsOf = <T>(answer: Answer<T>): readonly T[] =>
  answer && answer.ok ? answer.data.items : [];

export function mountSskHome(root: HTMLElement, options: SskHomeOptions): void {
  const { text, api } = options;
  const caps: SskHomeCapabilities = {
    tasks: true,
    agendas: true,
    ...options.capabilities
  };
  const say = sayDutyOrder(text);
  const body = el("div", { id: "ssk-home-body" });
  const KINDS: Record<
    SskWaitingKind,
    {
      line: SskDutyOrderTextKey;
      action: SskDutyOrderTextKey;
      href: (id: string) => string;
    }
  > = {
    step: {
      line: "homeStep",
      action: "openReview",
      href: options.reviewHref
    },
    proposal: {
      line: "homeProposal",
      action: "homeCheck",
      href: options.agendaHref
    },
    returnedAgenda: {
      line: "homeReturnedAgenda",
      action: "homeFix",
      href: options.agendaHref
    },
    returnedOrder: {
      line: "homeReturnedOrder",
      action: "homeFix",
      href: options.orderHref
    },
    approvedOrder: {
      line: "homeApprovedOrder",
      action: "homeIssue",
      href: options.lettersHref
    }
  };

  /** Only the first row has the main button of the screen (rule 1 of docs/ssk/ux.md). */
  function row(entry: SskWaitingEntry, index: number): HTMLElement {
    const { line, action, href } = KINDS[entry.kind];
    const title = `ssk-home-title-${entry.id}`;
    const link = `ssk-home-link-${entry.id}`;

    return styled(
      el(
        "li",
        {},
        styled(
          el(
            "div",
            {},
            el("strong", { id: title }, entry.title),
            entry.late ? " " : null,
            entry.late ? pill(say("lateBadge"), "danger", "!") : null,
            styled(
              el(
                "p",
                {},
                say(line, {
                  code: entry.code,
                  role: entry.role,
                  since: formatWibInstant(entry.since)
                })
              ),
              { margin: "0" }
            )
          ),
          {
            flex: "1 1 16rem",
            "min-inline-size": "0",
            "overflow-wrap": "anywhere"
          }
        ),
        el(
          "a",
          {
            id: link,
            class: index === 0 ? "btn-primary" : "btn-secondary",
            href: href(entry.id),
            // Several rows can offer the same action, so its name says for which one.
            "aria-labelledby": `${link} ${title}`
          },
          say(action)
        )
      ),
      {
        display: "flex",
        "flex-wrap": "wrap",
        "align-items": "center",
        gap: "var(--sp-2) var(--sp-4)",
        padding: "var(--sp-3) var(--sp-4)",
        border: "1px solid var(--color-border)",
        "border-radius": "var(--radius-md)",
        background: "var(--color-surface)"
      }
    );
  }

  function list(entries: readonly SskWaitingEntry[], more: boolean): Child[] {
    if (entries.length === 0) return [];

    return [
      el(
        "p",
        { id: "ssk-home-count", role: "status" },
        say(more ? "homeTasksCountMore" : "homeTasksCount", {
          n: String(entries.length)
        })
      ),
      el(
        "ul",
        { id: "ssk-home-task-list", class: "admin-dashboard-action-list" },
        ...entries.map(row)
      ),
      // The queue holds steps only.
      entries.some(({ kind }) => kind === "step")
        ? toolRow(
            toolLink(say("homeOpenQueue"), {
              id: "ssk-home-open-queue",
              href: options.queueHref
            })
          )
        : null
    ];
  }

  function problem(
    failure: SskApiFailure,
    denied: string,
    loadError: string,
    secondFactor?: string
  ): HTMLElement {
    const notice = el("div");

    listProblem(notice, failure, "data-ssk-retry-home", {
      denied,
      loadError,
      secondFactor,
      retry: say("retry")
    });

    return notice;
  }

  function show(...children: Child[]): void {
    fill(body, section("ssk-home-tasks", say("homeTasksTitle"), ...children));
  }

  async function load(): Promise<void> {
    const mine = { awaitingMe: "true", limit: LIMIT };

    show(el("p", { class: "cell-muted", role: "status" }, say("loading")));
    const [tasks, agendas, orders] = await Promise.all([
      caps.tasks && api.listApprovalTasks({ limit: LIMIT }),
      caps.agendas && api.listAgendas(mine),
      api.listDutyOrders(mine)
    ]);
    const asked = [
      { answer: tasks, words: say("homeTasksFailed") },
      { answer: agendas, words: say("homeAgendasFailed") },
      { answer: orders, words: say("homeOrdersFailed") }
    ].filter(({ answer }) => answer !== false);
    const problems = asked.flatMap(({ answer, words }) =>
      answer && !answer.ok
        ? [problem(answer, words, words, text.homeSecondFactor)]
        : []
    );
    const hidden = !caps.tasks && caps.secondFactorMissing;
    const entries = whatWaits({
      tasks: itemsOf(tasks),
      agendas: itemsOf(agendas),
      orders: itemsOf(orders)
    });

    show(
      // The duty orders need the permission of the page, so their refusal speaks for it.
      ...(problems.length === asked.length && !orders.ok
        ? [problem(orders, text.homeDenied, text.homeLoadFailed)]
        : problems),
      // Not "nothing waits": the steps are withheld, there may well be some.
      hidden
        ? el(
            "p",
            { id: "ssk-home-tasks-hidden", class: "state-notice" },
            say("homeTasksHidden")
          )
        : null,
      ...list(
        entries,
        asked.some(
          ({ answer }) => answer && answer.ok && answer.data.nextCursor !== null
        )
      ),
      entries.length + problems.length === 0 && !hidden
        ? emptyState(say("homeTasksNone"))
        : null
    );
  }

  fill(root, body);
  onAction("[data-ssk-retry-home]", load);
  void load();
}
