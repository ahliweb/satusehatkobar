/**
 * The parts of the duty order screen that only draw: the header, the member table
 * and the read-only detail of UI-06. They live in their own file so that the
 * controller of the wizard (`ssk-duty-order-screen.ts`) stays below the per-file
 * budget of the client bundle, and they hold no state of their own: what they show
 * is what the controller passes in.
 */
import { formatWibInstant } from "./ssk-agenda-logic";
import type {
  SskCosts,
  SskDutyOrder,
  SskDutyOrderStatus,
  SskMember,
  SskTimeline
} from "./ssk-api-client";
import { endingEvent, heldSince, holderOf } from "./ssk-approval-logic";
import {
  COMPONENT_KEY,
  DUTY_ORDER_STATUS_KEY,
  dutyOrderStatusPill,
  formatPeriod
} from "./ssk-duty-order-display";
import {
  formatMoney,
  isEditable,
  longerThanAgenda,
  plainDecimal
} from "./ssk-duty-order-logic";
import type { SayDutyOrder, SskDutyOrderTextKey } from "./ssk-duty-order-text";
import {
  asWritten,
  el,
  emptyState,
  fact,
  formatCalendarDay,
  pill,
  section,
  styled,
  table,
  toolLink
} from "./ssk-ui-kit";

/** What the screen knows about the costs of the order it shows. */
export type CostsView = {
  state: "none" | "ok" | "denied" | "error";
  costs: SskCosts | null;
};

/** The statuses an order came back or ended with; each has a reason (REQ-013). */
const ENDING_KEY: Partial<Record<SskDutyOrderStatus, SskDutyOrderTextKey>> = {
  returned: "returnedBy",
  rejected: "rejectedBy",
  cancelled: "cancelledBy",
  revoked: "revokedBy"
};

/** The statuses from which an order has letters, or is waiting for them (ALG-002). */
const LETTER_STATUSES: readonly SskDutyOrderStatus[] = [
  "approved",
  "issued",
  "signed",
  "revoked"
];

export function createDutyOrderDetail(
  say: SayDutyOrder,
  costsRead: boolean,
  /** Where the letters of an order open (UI-08); left out, no link is drawn. */
  documentsHref?: (dutyOrderId: string) => string
) {
  /** Who has to act on the order now and since when; its author knows it is theirs. */
  function holderLines(
    order: SskDutyOrder,
    timeline: SskTimeline | null
  ): HTMLElement[] {
    const holder = holderOf(order.status);
    const line = (text: string) => el("p", { id: "ssk-duty-holder" }, text);

    if (holder === "author") {
      return order.createdByMe
        ? []
        : [line(say("withRole", { role: say("holderAuthor") }))];
    }
    const role =
      holder === "operator"
        ? say("holderOperator")
        : holder === "official"
          ? order.activeStep?.roleLabel
          : undefined;

    if (role === undefined) return [];
    const since = heldSince(order, timeline?.events ?? []);

    if (since === null) return [line(say("withRole", { role }))];
    const when = formatWibInstant(since);
    const step = timeline?.steps.find((entry) => entry.state === "open");

    if (step?.holderName) {
      return [
        line(say("withNameSince", { role, name: step.holderName, when }))
      ];
    }

    return [
      line(say("withRoleSince", { role, when })),
      ...(step
        ? [
            el(
              "p",
              {
                id: "ssk-duty-holder-missing",
                class: "state-notice state-notice--denied"
              },
              say("previewNoApprover", { n: String(step.stepNo), role })
            )
          ]
        : [])
    ];
  }

  /** Why the order came back or ended here, above everything that can be filled in. */
  function reasonNotice(
    order: SskDutyOrder,
    timeline: SskTimeline | null
  ): HTMLElement | null {
    const key = ENDING_KEY[order.status];

    if (!key) return null;
    const event = endingEvent(order.status, timeline?.events ?? []);

    return el(
      "div",
      { id: "ssk-duty-reason", class: "state-notice" },
      ...(event
        ? [
            say(key, {
              role: event.actorLabel,
              when: formatWibInstant(event.at)
            }),
            styled(
              asWritten(
                el(
                  "div",
                  {},
                  say("reasonGiven", { reason: event.reason ?? "-" })
                )
              ),
              { color: "var(--color-text)" }
            )
          ]
        : [say("reasonUnknown")])
    );
  }

  /** The top of UI-05, UI-06 and UI-07. Without a timeline it names no person. */
  function header(order: SskDutyOrder, timeline: SskTimeline | null): Node {
    return el(
      "div",
      { id: "ssk-duty-header" },
      el("h2", { class: "admin-section-title" }, order.title),
      el(
        "p",
        {},
        dutyOrderStatusPill(say, order.status),
        " ",
        el(
          "span",
          { id: "ssk-duty-code", class: "cell-muted" },
          `${say("codeLabel")}: ${order.trackingCode}`
        ),
        order.currentRound > 0
          ? el(
              "span",
              { id: "ssk-duty-round", class: "cell-muted" },
              ` - ${say("roundLabel", { n: String(order.currentRound) })}`
            )
          : null
      ),
      ...holderLines(order, timeline),
      reasonNotice(order, timeline),
      documentsHref && LETTER_STATUSES.includes(order.status)
        ? el(
            "p",
            { id: "ssk-duty-documents" },
            toolLink(say("openLetters"), {
              id: "ssk-duty-documents-link",
              href: documentsHref(order.id)
            })
          )
        : null
    );
  }

  /**
   * The warning about an order that lasts longer than its agenda (TST-005-4), for the
   * last step of the wizard and for the review; `null` for any other order.
   */
  function longerNotice(order: SskDutyOrder): HTMLElement | null {
    const days = longerThanAgenda(order);

    if (!days || !order.agendaPeriod) return null;
    const { startsOn, endsOn } = order.agendaPeriod;

    return el(
      "p",
      { id: "ssk-duty-longer" },
      pill(say("longerBadge"), "warning", "\u26A0"),
      " ",
      say("longerDetail", {
        agenda: formatPeriod(startsOn, endsOn),
        agendaDays: String(days.agenda),
        order: formatPeriod(order.startsOn, order.endsOn),
        orderDays: String(days.order)
      })
    );
  }

  function membersTable(
    id: string,
    caption: string,
    rows: readonly Omit<SskMember, "id">[],
    /** The last two cells of a row, "Team lead" and "Actions", while it is edited. */
    extra?: (member: Omit<SskMember, "id">, index: number) => [Node, Node]
  ): HTMLElement {
    return table(
      id,
      caption,
      [
        say("colName"),
        say("colNip"),
        say("colRank"),
        say("colPosition"),
        say("colUnit"),
        ...(extra ? [say("colLead"), say("colActions")] : [say("colLead")])
      ],
      rows.map((member, index) => [
        el("span", {}, member.name),
        el("span", { class: "ssk-nip" }, member.nipMasked ?? "-"),
        el("span", {}, member.rankGrade ?? "-"),
        el("span", {}, member.positionTitle),
        el("span", {}, member.unitName),
        ...(extra
          ? extra(member, index)
          : [el("span", {}, member.isLead ? say("isLead") : "")])
      ])
    );
  }

  function costsSection(order: SskDutyOrder, view: CostsView): HTMLElement {
    if (!costsRead) {
      return section(
        "ssk-duty-costs",
        say("costsReadOnlyTitle"),
        el(
          "p",
          { id: "ssk-duty-cost-note" },
          order.hasCost ? say("costsHasCostNoAmount") : say("costsNoCostNote")
        )
      );
    }
    if (view.state === "denied" || view.state === "error") {
      return section(
        "ssk-duty-costs",
        say("costsReadOnlyTitle"),
        el(
          "p",
          {
            class: "state-notice state-notice--error",
            role: "alert",
            id: "ssk-duty-costs-problem"
          },
          view.state === "denied" ? say("costsDenied") : say("costsLoadFailed")
        )
      );
    }
    const costs = view.costs;

    if (!costs || costs.lines.length === 0) {
      return section(
        "ssk-duty-costs",
        say("costsReadOnlyTitle"),
        el("p", { id: "ssk-duty-cost-note" }, say("costsNoCostNote"))
      );
    }

    return section(
      "ssk-duty-costs",
      say("costsReadOnlyTitle"),
      table(
        "ssk-duty-cost-table",
        say("costsCaption"),
        [
          say("fieldComponent"),
          say("fieldCostMember"),
          say("fieldFunding"),
          say("fieldQuantity"),
          say("fieldUnitPrice"),
          say("colAmount")
        ],
        costs.lines.map((line) => {
          const member = order.members.find(
            (entry) => entry.id === line.memberId
          );

          return [
            el("span", {}, say(COMPONENT_KEY[line.component])),
            el("span", {}, member ? member.name : say("memberShared")),
            el("span", {}, line.fundingSource),
            el("span", {}, `${plainDecimal(line.quantity)} ${line.unitLabel}`),
            el("span", {}, formatMoney(line.unitPrice)),
            el("span", {}, formatMoney(line.amount))
          ];
        })
      ),
      el(
        "p",
        {},
        `${say("totalLabel")}: `,
        el("strong", { id: "ssk-duty-total" }, formatMoney(costs.total))
      ),
      el(
        "p",
        {},
        `${say("fieldDepartFrom")}: `,
        el("span", { id: "ssk-duty-depart" }, costs.departFrom ?? "-")
      ),
      el(
        "p",
        {},
        `${say("fieldTransportMode")}: `,
        el("span", { id: "ssk-duty-transport" }, costs.transportMode ?? "-")
      )
    );
  }

  function readOnlyChildren(
    order: SskDutyOrder,
    view: CostsView,
    timeline: SskTimeline | null
  ): Node[] {
    const note = !isEditable(order.status)
      ? say("noteReadOnly", {
          status: say(DUTY_ORDER_STATUS_KEY[order.status])
        })
      : say(order.createdByMe ? "noteNoUpdate" : "noteNotAuthor");

    return [
      el(
        "section",
        { id: "ssk-duty-summary", class: "admin-section" },
        header(order, timeline),
        el("p", { id: "ssk-duty-note", class: "cell-muted" }, note),
        el(
          "dl",
          { id: "ssk-duty-facts" },
          ...fact(say("fieldUnit"), order.unit.name, "ssk-duty-unit"),
          ...fact(
            say("colPeriod"),
            formatPeriod(order.startsOn, order.endsOn),
            "ssk-duty-period"
          ),
          ...(order.agendaPeriod
            ? fact(
                say("agendaPeriod"),
                formatPeriod(
                  order.agendaPeriod.startsOn,
                  order.agendaPeriod.endsOn
                ),
                "ssk-duty-agenda-period"
              )
            : []),
          ...fact(
            say("fieldTask"),
            order.taskText === "" ? say("noTask") : order.taskText,
            "ssk-duty-task"
          ),
          ...fact(
            say("fieldBasis"),
            order.basisText ?? say("noBasis"),
            "ssk-duty-basis"
          ),
          ...fact(
            say("colCost"),
            order.hasCost ? say("costYes") : say("costNo"),
            "ssk-duty-hascost"
          )
        )
      ),
      section(
        "ssk-duty-members",
        say("membersLegend"),
        order.members.length === 0
          ? emptyState(say("noMembersYet"))
          : membersTable(
              "ssk-duty-members-table",
              say("membersCaption"),
              order.members
            )
      ),
      section(
        "ssk-duty-destinations",
        say("destinationsLegend"),
        order.destinations.length === 0
          ? emptyState(say("noDestinationsYet"))
          : table(
              "ssk-duty-destinations-table",
              say("destinationsLegend"),
              [say("fieldPlace"), say("fieldArrive"), say("fieldLeave")],
              order.destinations.map((destination) => [
                el("span", {}, destination.placeText),
                el("span", {}, formatCalendarDay(destination.arriveOn)),
                el("span", {}, formatCalendarDay(destination.leaveOn))
              ])
            )
      ),
      costsSection(order, view)
    ];
  }

  return { fact, header, longerNotice, membersTable, readOnlyChildren };
}
