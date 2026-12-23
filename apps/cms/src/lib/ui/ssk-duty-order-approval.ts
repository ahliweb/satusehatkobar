/**
 * What UI-05 and UI-06 add for the approval of a duty order: the steps that will
 * apply before submitting (REQ-014, REQ-015, REQ-040) with the executors whose
 * position is not recorded (REQ-078), and, once the order exists, its timeline with
 * every round and the way to cancel it (REQ-012, REQ-013, REQ-020).
 *
 * It is a chunk of its own, loaded by the controller after the order is read: the
 * controller (`ssk-duty-order-screen.ts`) is close to the per-file budget of the
 * client bundle, and a reader who only edits a draft never needs the timeline.
 *
 * ## What the screen shows, and what it does not decide
 *
 * - **The server forms the steps.** The preview and the timeline print the steps
 *   the server returned: who holds each, in which capacity, and why one was
 *   skipped. The screen never works out a flow, a holder or a skip (ALG-003).
 * - **Cancel is a reason and a version.** It sends the version the order was read
 *   at and a reason of 10 to 1000 characters; the server decides whether the order
 *   can still be cancelled. An issued order is not offered the control, and the
 *   note says an official revokes it instead (TST-012-2).
 * - **The timeline is for readers of the order.** A caller the server refuses is
 *   told so in words; the screen never infers the timeline from the order.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction, onSubmitAll } from "./admin-form-client";
import type { SskApi, SskDutyOrder } from "./ssk-api-client";
import { isCancellable, isIssued, reasonIsValid } from "./ssk-approval-logic";
import { stepsTable, timelineSection } from "./ssk-approval-parts";
import { dutyOrderFailureText } from "./ssk-duty-order-failure";
import type { SayDutyOrder } from "./ssk-duty-order-text";
import {
  askDialog,
  el,
  fill,
  section,
  toolLink,
  type AskDialog,
  type PageNotices
} from "./ssk-ui-kit";

export type ApprovalPanelOptions = {
  say: SayDutyOrder;
  api: SskApi;
  /** The order as it is now: every saved step gives it a new version. */
  order: () => SskDutyOrder;
  /** The reader holds `ssk.duty_orders.cancel`. */
  canCancel: boolean;
  /** Reads the order again and redraws the screen. */
  reload: () => Promise<unknown>;
  notices: PageNotices;
  /**
   * Where the letters of an approved, issued or revoked order open (UI-08). Left
   * out, the link is not drawn.
   */
  documentsHref?: (dutyOrderId: string) => string;
};

/** The statuses from which an order has letters, or is waiting for them (ALG-002). */
const LETTER_STATUSES = ["approved", "issued", "signed", "revoked"];

let current: { options: ApprovalPanelOptions; dialog: AskDialog } | null = null;
let bound = false;

function bindOnce(): void {
  if (bound) return;
  bound = true;
  onAction("[data-ssk-cancel-order]", () => {
    if (!current) return;
    const { say } = current.options;

    current.dialog.open(
      say("cancelTitle"),
      say("cancelConfirm"),
      say("cancelMessage")
    );
  });
  onAction("[data-ssk-close-reason]", () => current?.dialog.close());
  onSubmitAll("#ssk-cancel-form", async () => {
    if (!current) return;
    const { dialog, options } = current;
    const { say, api, notices } = options;
    const order = options.order();
    const reason = dialog.value();

    if (!reasonIsValid(reason)) {
      dialog.show(undefined, say("errReason"));

      return;
    }
    const result = await api.cancelDutyOrder(
      order.id,
      order.rowVersion,
      reason
    );

    if (result.ok) {
      dialog.close();
      await options.reload();
      notices.notify(say("cancelDone"));

      return;
    }
    if (
      result.code === "STALE_VERSION" ||
      result.code === "NOT_FOUND" ||
      result.code === "STATE_CONFLICT"
    ) {
      dialog.close();
      await options.reload();
      notices.complain(
        result.code === "STATE_CONFLICT"
          ? say("cancelIssued")
          : dutyOrderFailureText(result, say)
      );

      return;
    }
    const wrongReason = result.code === "VALIDATION_ERROR";

    dialog.refuse(
      true,
      (reason) => say("cancelRefused", { reason }),
      wrongReason ? undefined : dutyOrderFailureText(result, say),
      wrongReason ? say("errReason") : undefined
    );
  });
}

/**
 * Draws the timeline of an order and, when the reader may and the status allows,
 * the control that cancels it.
 */
export async function mountApprovalPanel(
  host: HTMLElement,
  options: ApprovalPanelOptions
): Promise<void> {
  const { say, api } = options;
  const order = options.order();
  const dialog = askDialog(
    "ssk-cancel",
    { id: "ssk-cancel-reason", label: say("fieldReason") },
    el("textarea", { rows: "4", maxlength: "1000" }),
    {
      hint: say("hintReason"),
      cancel: say("closeDialog"),
      errSummary: say("errSummary")
    },
    "data-ssk-close-reason",
    options.notices
  );

  current = { options, dialog };
  bindOnce();

  const cancellable = isCancellable(order.status);
  const issued = isIssued(order.status);
  const control = el("div", { id: "ssk-duty-cancel" });

  if (options.canCancel && cancellable) {
    fill(
      control,
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          id: "ssk-duty-cancel-open",
          "data-ssk-cancel-order": ""
        },
        say("cancelOrder")
      )
    );
  } else if (options.canCancel && issued) {
    fill(
      control,
      el(
        "p",
        { id: "ssk-duty-cancel-note", class: "cell-muted" },
        say("cancelIssued")
      )
    );
  }
  const letters =
    options.documentsHref && LETTER_STATUSES.includes(order.status)
      ? el(
          "p",
          { id: "ssk-duty-documents" },
          toolLink(say("openLetters"), {
            id: "ssk-duty-documents-link",
            href: options.documentsHref(order.id)
          })
        )
      : null;
  const timeline = el(
    "div",
    { id: "ssk-duty-timeline-host" },
    el("p", { class: "cell-muted", role: "status" }, say("loading"))
  );

  fill(host, letters, control, timeline, dialog.dialog);

  const result = await api.getDutyOrderTimeline(order.id);

  if (!result.ok) {
    fill(
      timeline,
      el(
        "p",
        {
          id: "ssk-duty-timeline-problem",
          class: "state-notice state-notice--error",
          role: "alert"
        },
        result.code === "ACCESS_DENIED"
          ? say("timelineDenied")
          : say("timelineFailed")
      )
    );

    return;
  }
  fill(timeline, timelineSection(say, result.data));
}

/**
 * Names the executors whose letters would print dots (TST-078-10). A warning and not
 * a refusal: the owner decided that the order can still be submitted (OD-28).
 */
function missingPositions(
  say: SayDutyOrder,
  members: readonly { name: string }[]
): HTMLElement | null {
  if (members.length === 0) return null;

  const notice = el(
    "div",
    {
      id: "ssk-duty-missing-positions",
      class: "state-notice state-notice--denied",
      role: "alert"
    },
    el(
      "p",
      {},
      el("span", { "aria-hidden": "true" }, "\u26A0"),
      " ",
      say("previewMissingPositions")
    ),
    el("ul", {}, ...members.map((member) => el("li", {}, member.name)))
  );

  notice.style.setProperty("margin-block-start", "var(--sp-3)");

  return notice;
}

/**
 * Draws the steps that would apply if the order were submitted now (UI-05, the
 * review step). A refusal the server gives is worded: no flow published for the
 * level (TST-014-2) and no official who can decide a step (TST-018-1).
 */
export async function mountApprovalPreview(
  host: HTMLElement,
  options: { say: SayDutyOrder; api: SskApi; orderId: string }
): Promise<void> {
  const { say, api, orderId } = options;

  fill(
    host,
    el("p", { class: "cell-muted", role: "status" }, say("previewLoading"))
  );
  const result = await api.getApprovalPreview(orderId);

  if (!result.ok) {
    const stepNo = result.details?.stepNo;
    const role = result.details?.roleLabel;
    const text =
      result.code === "POLICY_NOT_PUBLISHED"
        ? say("errPolicyNotPublished")
        : result.code === "NO_ELIGIBLE_APPROVER"
          ? typeof stepNo === "number" && typeof role === "string"
            ? say("previewNoApprover", { n: String(stepNo), role })
            : say("errNoApprover")
          : result.code === "ACCESS_DENIED"
            ? say("errAccessDenied")
            : say("previewFailed");

    fill(
      host,
      el(
        "p",
        {
          id: "ssk-duty-preview-problem",
          class: "state-notice state-notice--error",
          role: "alert"
        },
        text
      )
    );

    return;
  }
  fill(
    host,
    section(
      "ssk-duty-preview-section",
      say("previewTitle"),
      el("p", { class: "cell-muted" }, say("previewIntro")),
      stepsTable(
        say,
        "ssk-duty-preview-table",
        say("previewTitle"),
        result.data.steps
      )
    ),
    missingPositions(say, result.data.membersWithoutPosition)
  );
}
