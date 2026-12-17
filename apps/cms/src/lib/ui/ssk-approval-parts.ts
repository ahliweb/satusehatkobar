/**
 * The parts that draw an approval round: the steps with who holds each and why a
 * step was skipped, the events of the timeline, and the reason dialog of an
 * action that must say why (REQ-012, REQ-013, REQ-014, REQ-015, REQ-019, REQ-020).
 *
 * They hold no state of their own and call no API: what they show is what the
 * server returned, in the words of the screen. The duty order screen (UI-05,
 * UI-06) and the approvals screen (UI-07) share them, so neither imports the
 * other's controller.
 *
 * A status is always text plus a glyph (rule 2 of docs/ssk/ux.md), and a skipped
 * step carries the reason in words, not only a colour.
 */
import { formatWibInstant } from "./ssk-agenda-logic";
import type {
  SskApprovalStep,
  SskCapacity,
  SskChangedSection,
  SskSkipReason,
  SskStepState,
  SskTimeline,
  SskTimelineEvent
} from "./ssk-api-client";
import type { SayDutyOrder, SskDutyOrderTextKey } from "./ssk-duty-order-text";
import {
  el,
  field,
  pill,
  section,
  showErrors,
  summaryBox,
  table,
  type FieldSpec
} from "./ssk-ui-kit";

const STATE_KEY: Record<SskStepState, SskDutyOrderTextKey> = {
  waiting: "stepWaiting",
  open: "stepOpen",
  approved: "stepApproved",
  returned: "stepReturned",
  rejected: "stepRejected",
  skipped: "stepSkipped",
  closed: "stepClosed"
};
const STATE_TONE: Record<SskStepState, string> = {
  waiting: "neutral",
  open: "warning",
  approved: "success",
  returned: "warning",
  rejected: "danger",
  skipped: "neutral",
  closed: "neutral"
};
const STATE_GLYPH: Record<SskStepState, string> = {
  waiting: "\u2026",
  open: "\u25B6",
  approved: "\u2713",
  returned: "\u21A9",
  rejected: "\u2715",
  skipped: "\u2192",
  closed: "\u2715"
};
const SKIP_KEY: Record<SskSkipReason, SskDutyOrderTextKey> = {
  no_cost: "skipNoCost",
  not_subunit: "skipNotSubunit",
  same_officer: "skipSameOfficer"
};
const CAPACITY_KEY: Record<SskCapacity, SskDutyOrderTextKey> = {
  definitive: "capacityDefinitive",
  acting_vacant: "capacityActingVacant",
  acting_absent: "capacityActingAbsent"
};
const EVENT_KEY: Record<SskTimelineEvent["kind"], SskDutyOrderTextKey> = {
  created: "eventCreated",
  submitted: "eventSubmitted",
  decision: "eventDecision",
  issued: "eventIssued",
  signed: "eventSigned",
  revoked: "eventRevoked",
  cancelled: "eventCancelled"
};
const SECTION_KEY: Record<SskChangedSection, SskDutyOrderTextKey> = {
  basics: "sectionBasics",
  members: "sectionMembers",
  destinations: "sectionDestinations",
  costs: "sectionCosts"
};

export function sectionName(
  say: SayDutyOrder,
  name: SskChangedSection
): string {
  return say(SECTION_KEY[name]);
}

/** The steps of one round, in order, with the holder, the capacity and the note. */
export function stepsTable(
  say: SayDutyOrder,
  id: string,
  caption: string,
  steps: readonly SskApprovalStep[]
): HTMLElement {
  return table(
    id,
    caption,
    [
      say("colStep"),
      say("colStepRole"),
      say("colStepHolder"),
      say("colCapacity"),
      say("colStepState"),
      say("colNote")
    ],
    steps.map((step) => [
      el(
        "span",
        { "data-step-no": String(step.stepNo) },
        String(step.stepNo),
        step.isFinal ? ` (${say("finalStep")})` : ""
      ),
      el("span", {}, step.roleLabel, " - ", step.unitName),
      el("span", {}, step.holderName ?? say("noStepHolder")),
      el("span", {}, step.capacity ? say(CAPACITY_KEY[step.capacity]) : "-"),
      pill(
        say(STATE_KEY[step.state]),
        STATE_TONE[step.state],
        STATE_GLYPH[step.state]
      ),
      el("span", {}, step.skipReason ? say(SKIP_KEY[step.skipReason]) : "")
    ])
  );
}

/** Every event of every round: the role that acted, when, what and why. */
export function eventsTable(
  say: SayDutyOrder,
  id: string,
  events: readonly SskTimelineEvent[]
): HTMLElement {
  return table(
    id,
    say("timelineEventsCaption"),
    [
      say("colWhen"),
      say("colRound"),
      say("colWho"),
      say("colWhat"),
      say("colReason")
    ],
    events.map((event) => [
      el("span", {}, formatWibInstant(event.at)),
      el("span", {}, event.round === null ? "-" : String(event.round)),
      el("span", {}, event.actorLabel),
      el("span", {}, say(EVENT_KEY[event.kind]), ": ", event.summary),
      el("span", {}, event.reason ?? "")
    ])
  );
}

/** The timeline section of UI-06: the steps of the running round, then the events. */
export function timelineSection(
  say: SayDutyOrder,
  timeline: SskTimeline
): HTMLElement {
  return section(
    "ssk-duty-timeline",
    say("timelineTitle"),
    timeline.steps.length > 0
      ? stepsTable(
          say,
          "ssk-duty-steps-table",
          say("stepsCaption"),
          timeline.steps
        )
      : null,
    timeline.events.length === 0
      ? el("p", { id: "ssk-duty-timeline-empty" }, say("timelineEmpty"))
      : eventsTable(say, "ssk-duty-events-table", timeline.events)
  );
}

// ---- the reason dialog -----------------------------------------------------------------

export type ReasonDialog = {
  dialog: HTMLDialogElement;
  form: HTMLFormElement;
  open(title: string, message: string, confirm: string): void;
  close(): void;
  /** Shows a refusal in the summary, optionally against the reason field. */
  show(general?: string, fieldText?: string): void;
  value(): string;
};

/**
 * A modal that asks for a reason (ux rule 5). The caller binds the submit of
 * `form` with `onSubmit(`${idPrefix}-form`, ...)` and the close button with
 * `[data-ssk-close-reason]`.
 */
export function createReasonDialog(
  say: SayDutyOrder,
  idPrefix: string
): ReasonDialog {
  const spec: FieldSpec = {
    id: `${idPrefix}-reason`,
    label: say("fieldReason")
  };
  const title = el("h3", { id: `${idPrefix}-title` });
  const message = el("p", { id: `${idPrefix}-message` });
  const summary = summaryBox(`${idPrefix}-summary`);
  const confirmButton = el("button", {
    type: "submit",
    id: `${idPrefix}-submit`
  });
  const form = el(
    "form",
    {
      id: `${idPrefix}-form`,
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": `${idPrefix}-title`
    },
    title,
    message,
    summary,
    ...field(
      spec,
      el("textarea", { rows: "4", maxlength: "1000" }),
      say("hintReason")
    ),
    el(
      "button",
      { type: "button", class: "module-toggle", "data-ssk-close-reason": "" },
      say("closeDialog")
    ),
    confirmButton
  );
  const dialog = el(
    "dialog",
    {
      id: `${idPrefix}-dialog`,
      role: "dialog",
      "aria-labelledby": `${idPrefix}-title`,
      "aria-describedby": `${idPrefix}-message`
    },
    form
  );
  const input = form.querySelector<HTMLTextAreaElement>(`#${spec.id}`)!;
  const show = (general?: string, fieldText?: string): void =>
    showErrors(
      summary,
      form,
      [spec],
      fieldText ? { [spec.id]: fieldText } : {},
      say("errSummary"),
      general
    );

  return {
    dialog,
    form,
    open(heading, text, confirm) {
      title.textContent = heading;
      message.textContent = text;
      confirmButton.textContent = confirm;
      input.value = "";
      show();
      dialog.showModal();
      input.focus();
    },
    close: () => dialog.close(),
    show,
    value: () => input.value.trim()
  };
}
