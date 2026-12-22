/**
 * Screen UI-08 "Penerbitan dokumen" for ONE duty order: what is needed before the
 * letters can be issued (the template in force, UI-12, and the signer of the
 * travel orders, UI-10), the issuing itself, the letters with their numbers, the
 * signed scan of each and the revocation (REQ-023 to REQ-028, REQ-050).
 *
 * The screen reads and writes only through `ssk-api-client.ts`, so it works the
 * same against the contract mock and the real routes. What it does NOT do, on
 * purpose:
 *
 * - **It never takes or builds a number.** The number of every letter is what the
 *   server returned (ALG-004: one transaction, no gap, no repeat). A second press of
 *   the button while the first is pending is ignored (single flight), and an order
 *   that is not approved is not offered the control at all (TST-023-2).
 * - **It does not decide who may.** An order is issued by a letter officer who did
 *   not decide on it (SOD-04), a letter is revoked by the final approver and with a
 *   fresh confirmation of identity (TST-028-2), and each refusal is worded; the
 *   screen infers no eligibility. The checks above the form are hints, and the
 *   server refuses an issue that lacks a template or a signer without taking a
 *   number (TST-050-2).
 * - **It never edits an issued letter.** There is no edit control: a letter is
 *   frozen with the template version it was issued with (TST-025-1), and a wrong
 *   one is revoked and issued again.
 * - **It sends a file only after looking at it.** Size and the first bytes of the
 *   content are checked (a renamed file is not a PDF, TST-027-2); the server checks
 *   again, scans the file, and offers it for download only when it is clean.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction, onSubmitAll, type SubmitContext } from "./admin-form-client";
import type {
  SskApi,
  SskApiFailure,
  SskDocument,
  SskDutyOrder,
  SskOfficeHolder,
  SskTemplate
} from "./ssk-api-client";
import {
  canRevoke,
  canUpload,
  checkSignedFile,
  countByType,
  formatBytes,
  hasPendingFile,
  isCalendarDay
} from "./ssk-document-logic";
import {
  sayDocument,
  type SayDocument,
  type SskDocumentText,
  type SskDocumentTextKey
} from "./ssk-document-text";
import { formatPeriod } from "./ssk-duty-order-display";
import {
  askStepUpCodeIn,
  el,
  emptyState,
  failureText,
  field,
  fill,
  formActions,
  formatCalendarDay,
  formHeading,
  formNote,
  listProblem,
  pill,
  showErrors,
  stepUpDialog,
  summaryBox,
  table,
  versionState,
  wibToday,
  type FieldSpec
} from "./ssk-ui-kit";
import { reasonIsValid } from "./ssk-approval-logic";

export type SskDocumentCapabilities = {
  /** Issue the letters (`ssk.documents.publish`). */
  publish: boolean;
  /** Upload the signed file (`ssk.documents.update`). */
  update: boolean;
  /** Revoke a letter (`ssk.documents.revoke`). */
  revoke: boolean;
};

export type SskDocumentIssueOptions = {
  text: SskDocumentText;
  api: SskApi;
  orderId: string;
  listHref: string;
  /** Where the duty order itself opens (UI-06). */
  orderHref: string;
  /** Where the print preview of one document opens (UI-09). */
  printHref: (documentId: string) => string;
  templatesHref: string;
  unitsHref: string;
  capabilities?: Partial<SskDocumentCapabilities>;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
  /** How long a pending file waits before the screen looks again; tests make it short. */
  pollMs?: number;
};

/** The id of the step-up dialog this screen renders. */
export const SSK_DOCUMENT_STEP_UP_DIALOG_ID = "ssk-document-stepup-dialog";

/** Hands the authenticator code prompt to `createSskApi({ askStepUpCode })`. */
export const askSskDocumentStepUpCode = askStepUpCodeIn(
  SSK_DOCUMENT_STEP_UP_DIALOG_ID
);

const MAX_POLLS = 24;
const MAX_LIST_PAGES = 5;

const ORDER_STATUS_KEY: Record<string, SskDocumentTextKey> = {
  approved: "statusApproved",
  issued: "statusIssued",
  signed: "statusSigned",
  revoked: "statusRevoked"
};
const DOCUMENT_STATUS_KEY: Record<SskDocument["status"], SskDocumentTextKey> = {
  issued: "statusIssued",
  signed: "statusSigned",
  revoked: "statusRevoked"
};
const DOCUMENT_STATUS_TONE: Record<SskDocument["status"], string> = {
  issued: "warning",
  signed: "success",
  revoked: "danger"
};
const DOCUMENT_STATUS_GLYPH: Record<SskDocument["status"], string> = {
  issued: "\u2026",
  signed: "\u2713",
  revoked: "\u2715"
};

/**
 * The file chooser. A native file input is as wide as its chosen name, which pushes
 * a 360 px page sideways; the width is bounded through the style object, never the
 * attribute (the page CSP has no `style-src` for inline attributes).
 */
function fileInput(): HTMLInputElement {
  const input = el("input", {
    type: "file",
    accept: "application/pdf,.pdf"
  }) as HTMLInputElement;

  input.style.setProperty("max-inline-size", "100%");

  return input;
}

export function mountSskDocumentIssue(
  root: HTMLElement,
  options: SskDocumentIssueOptions
): void {
  const { text, api, orderId } = options;
  const say: SayDocument = sayDocument(text);
  const clock = options.now ?? (() => new Date());
  const caps: SskDocumentCapabilities = {
    publish: true,
    update: true,
    revoke: true,
    ...options.capabilities
  };
  const state = {
    order: null as SskDutyOrder | null,
    documents: [] as SskDocument[],
    templates: null as SskTemplate[] | null,
    holders: null as SskOfficeHolder[] | null,
    uploadFor: null as string | null,
    revokeFor: null as string | null,
    polls: 0,
    timer: null as ReturnType<typeof setTimeout> | null
  };

  const flash = el("p", {
    id: "ssk-doc-flash",
    role: "status",
    class: "state-notice"
  });
  const problem = el("p", {
    id: "ssk-doc-problem",
    class: "state-notice state-notice--error",
    role: "alert"
  });

  flash.hidden = true;
  problem.hidden = true;
  const head = el("div", { id: "ssk-doc-head" });
  const checks = el("div", { id: "ssk-doc-checks-host" });
  const issueHost = el("div", { id: "ssk-doc-issue-host" });
  const documentsHost = el("div", { id: "ssk-doc-documents-host" });
  const panelHost = el("div", { id: "ssk-doc-panel-host" });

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

  const words = {
    accessDenied: say("errAccessDenied"),
    secondFactor: say("errSecondFactor"),
    stepUp: say("stepUpRequired"),
    stepUpCancelled: say("stepUpCancelled"),
    stepUpNotActive: say("stepUpNotActive"),
    stepUpLocked: say("stepUpLocked"),
    stepUpFailed: say("stepUpFailed"),
    rate: say("errRate"),
    notFound: say("errNotFound"),
    stateConflict: say("errStateConflict"),
    idempotency: say("errIdempotency"),
    selfDecision: say("errSelfDecision"),
    generic: say("errGeneric")
  };

  /** What the contract's refusals say, in the words of the screen. */
  function refusalText(failure: SskApiFailure): string {
    switch (failure.code) {
      case "NOT_APPROVED":
        return say("errNotApproved");
      case "TEMPLATE_NOT_PUBLISHED":
        return say("errTemplateNotPublished");
      case "NO_SPD_ISSUER":
        return say("errNoSpdIssuer");
      case "NOT_OFFICE_HOLDER":
        return say("errNotFinalApprover");
      case "STALE_VERSION":
        return say("errStale");
      case "PAYLOAD_TOO_LARGE":
        return say("errFileTooLarge");
      case "UNSUPPORTED_FILE":
        return say("errNotPdf");
      case "NETWORK_ERROR":
        return say("errNetwork");
      case "VALIDATION_ERROR":
        return say("errValidation");
      default:
        return failureText(failure, words);
    }
  }

  // ---- reading --------------------------------------------------------------------

  async function loadOrder(): Promise<SskApiFailure | null> {
    const result = await api.getDutyOrder(orderId);

    if (!result.ok) return result;
    state.order = result.data;

    return null;
  }

  async function loadDocuments(): Promise<SskApiFailure | null> {
    const result = await api.listDocuments(orderId);

    if (!result.ok) return result;
    state.documents = result.data.documents;

    return null;
  }

  async function loadTemplates(): Promise<void> {
    const found: SskTemplate[] = [];
    let cursor = "";

    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const result = await api.listTemplates({ cursor, limit: "50" });

      if (!result.ok) {
        state.templates = null;

        return;
      }
      found.push(...result.data.items);
      if (!result.data.nextCursor) break;
      cursor = result.data.nextCursor;
    }
    state.templates = found;
  }

  async function loadHolders(): Promise<void> {
    const found: SskOfficeHolder[] = [];
    let cursor = "";

    for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
      const result = await api.listOfficeHolders({
        activeOn: wibToday(clock()),
        cursor,
        limit: "50"
      });

      if (!result.ok) {
        state.holders = null;

        return;
      }
      found.push(...result.data.items);
      if (!result.data.nextCursor) break;
      cursor = result.data.nextCursor;
    }
    state.holders = found;
  }

  // ---- drawing: the header and the checks (UI-12, UI-10) -----------------------------

  function renderHead(order: SskDutyOrder): void {
    const status = ORDER_STATUS_KEY[order.status];

    fill(
      head,
      el(
        "h2",
        { class: "admin-section-title", id: "ssk-doc-order-title" },
        order.title
      ),
      el(
        "p",
        {},
        status
          ? pill(
              say(status),
              order.status === "revoked" ? "danger" : "success",
              "\u2713"
            )
          : el("span", {}, order.status),
        " ",
        el(
          "span",
          { id: "ssk-doc-order-code", class: "cell-muted" },
          `${say("codeLabel")}: ${order.trackingCode}`
        ),
        " - ",
        el(
          "span",
          { id: "ssk-doc-order-period", class: "cell-muted" },
          `${say("periodLabel")}: ${formatPeriod(order.startsOn, order.endsOn)}`
        ),
        " - ",
        el(
          "span",
          { class: "cell-muted" },
          `${say("unitLabel")}: ${order.unit.name}`
        ),
        " - ",
        el(
          "span",
          { class: "cell-muted", id: "ssk-doc-order-cost" },
          order.hasCost ? say("costYes") : say("costNo")
        )
      ),
      el(
        "p",
        {},
        el(
          "a",
          { href: options.orderHref, id: "ssk-doc-order-link" },
          say("backToOrder")
        )
      )
    );
  }

  function templateLine(kind: "st" | "spd", id: string): HTMLElement {
    const today = wibToday(clock());
    const group = (state.templates ?? []).filter(
      (template) => template.documentType === kind
    );
    const inForce = group.find(
      (template) => versionState(template, group, today) === "inForce"
    );
    const kindWord = kind === "st" ? say("typeSt") : say("typeSpd");

    if (!inForce) {
      return el(
        "li",
        { id, "data-ssk-check": "template-missing" },
        say("templateMissing", { kind: kindWord })
      );
    }

    return el(
      "li",
      { id, "data-ssk-check": "template-ok" },
      say(kind === "st" ? "templateStInForce" : "templateSpdInForce", {
        n: String(inForce.version),
        date: formatCalendarDay(inForce.effectiveFrom ?? today)
      })
    );
  }

  function holderLines(): Node[] {
    const now = clock().getTime();
    const issuers = (state.holders ?? []).filter(
      (holder) =>
        holder.roleKey === "commitment_officer" &&
        holder.revokedAt === null &&
        (holder.effectiveTo === null ||
          new Date(holder.effectiveTo).getTime() > now)
    );

    if (issuers.length === 0) {
      return [
        el(
          "li",
          { id: "ssk-doc-issuer-none", "data-ssk-check": "issuer-missing" },
          say("spdIssuerNone")
        )
      ];
    }

    return issuers.map((holder) =>
      el(
        "li",
        { "data-ssk-check": "issuer-ok", class: "ssk-doc-issuer" },
        `${holder.holderName}, ${holder.roleLabel}`
      )
    );
  }

  function renderChecks(order: SskDutyOrder): void {
    const templatesProblem = state.templates === null;
    const holdersProblem = order.hasCost && state.holders === null;

    fill(
      checks,
      el(
        "section",
        {
          id: "ssk-doc-checks",
          class: "admin-section",
          "aria-labelledby": "ssk-doc-checks-heading"
        },
        el(
          "h2",
          { id: "ssk-doc-checks-heading", class: "admin-section-title" },
          say("checksHeading")
        ),
        el("p", { class: "cell-muted" }, say("checksIntro")),
        templatesProblem
          ? el(
              "p",
              { class: "state-notice", id: "ssk-doc-templates-problem" },
              say("templateUnreadable")
            )
          : el(
              "ul",
              { id: "ssk-doc-templates" },
              templateLine("st", "ssk-doc-template-st"),
              order.hasCost ? templateLine("spd", "ssk-doc-template-spd") : null
            ),
        el(
          "p",
          {},
          el("a", { href: options.templatesHref }, say("templatesLink"))
        ),
        el("h3", {}, say("spdIssuerHeading")),
        !order.hasCost
          ? el(
              "p",
              { id: "ssk-doc-issuer-note", class: "cell-muted" },
              say("spdIssuerNotNeeded")
            )
          : holdersProblem
            ? el(
                "p",
                { class: "state-notice", id: "ssk-doc-issuer-problem" },
                say("spdIssuerUnreadable")
              )
            : el("ul", { id: "ssk-doc-issuers" }, ...holderLines()),
        order.hasCost
          ? el("p", {}, el("a", { href: options.unitsHref }, say("unitsLink")))
          : null
      )
    );
  }

  // ---- drawing: the issue form ------------------------------------------------------

  const datedSpec: FieldSpec = {
    id: "ssk-doc-dated",
    label: say("fieldDatedOn")
  };

  function renderIssue(order: SskDutyOrder): void {
    if (state.documents.length > 0) {
      fill(issueHost);

      return;
    }
    if (order.status !== "approved") {
      fill(
        issueHost,
        el(
          "p",
          { id: "ssk-doc-not-approved", class: "state-notice" },
          say("notApprovedNote", {
            status: ORDER_STATUS_KEY[order.status]
              ? say(ORDER_STATUS_KEY[order.status]!).toLowerCase()
              : order.status
          })
        )
      );

      return;
    }
    if (!caps.publish) {
      fill(
        issueHost,
        el(
          "p",
          { id: "ssk-doc-no-publish", class: "state-notice" },
          say("noPublishNote")
        )
      );

      return;
    }
    const spdCount = order.members.length;

    fill(
      issueHost,
      el(
        "section",
        {
          id: "ssk-doc-issue",
          class: "admin-section",
          "aria-labelledby": "ssk-doc-issue-heading"
        },
        el(
          "h2",
          { id: "ssk-doc-issue-heading", class: "admin-section-title" },
          say("issueHeading")
        ),
        el(
          "p",
          { id: "ssk-doc-issue-summary", class: "cell-muted" },
          order.hasCost
            ? say("issueSummaryWithSpd", { n: String(spdCount) })
            : say("issueSummaryStOnly")
        ),
        el(
          "form",
          {
            id: "ssk-doc-issue-form",
            class: "admin-card admin-form",
            novalidate: true,
            "aria-labelledby": "ssk-doc-issue-heading"
          },
          summaryBox("ssk-doc-issue-summary-box"),
          field(
            datedSpec,
            el("input", {
              type: "date",
              value: wibToday(clock()),
              required: true
            }),
            say("hintDatedOn")
          ),
          formActions(
            el(
              "button",
              {
                type: "submit",
                id: "ssk-doc-issue-send",
                class: "btn-primary"
              },
              say("issueButton")
            )
          )
        )
      )
    );
  }

  async function submitIssue({ form, data }: SubmitContext): Promise<void> {
    const order = state.order;
    const summary = form.querySelector<HTMLElement>(
      "#ssk-doc-issue-summary-box"
    )!;
    const datedOn = String(data.get("dated") ?? "").trim();

    if (!order) return;
    if (!isCalendarDay(datedOn)) {
      showErrors(
        summary,
        form,
        [datedSpec],
        { [datedSpec.id]: say("errDatedOn") },
        say("errSummary")
      );

      return;
    }
    showErrors(summary, form, [datedSpec], {}, say("errSummary"));
    const result = await api.issueDocuments(orderId, {
      datedOn,
      rowVersion: order.rowVersion
    });

    if (!result.ok) {
      if (result.code === "VALIDATION_ERROR") {
        showErrors(
          summary,
          form,
          [datedSpec],
          { [datedSpec.id]: say("errDatedOn") },
          say("errSummary")
        );

        return;
      }
      if (result.code === "STALE_VERSION" || result.code === "NOT_APPROVED") {
        await reloadAll();
      }
      complain(refusalText(result));

      return;
    }
    state.documents = result.data.documents;
    const counts = countByType(state.documents);

    await loadOrder();
    renderAll();
    notify(say("issued", { st: String(counts.st), spd: String(counts.spd) }));
    schedulePoll();
  }

  // ---- drawing: the letters ---------------------------------------------------------

  function documentLabel(document: SskDocument): string {
    if (document.documentType === "st") return say("typeSt");
    const member = state.order?.members.find(
      (entry) => entry.id === document.memberId
    );

    return member ? say("typeSpdFor", { name: member.name }) : say("typeSpd");
  }

  function fileCell(document: SskDocument): Node {
    const file = document.signedFile;

    if (!file)
      return el("span", { class: "cell-muted" }, say("documentsNoFile"));

    const scanTone =
      file.scanStatus === "clean"
        ? "success"
        : file.scanStatus === "pending"
          ? "warning"
          : "danger";
    const scanGlyph =
      file.scanStatus === "clean"
        ? "\u2713"
        : file.scanStatus === "pending"
          ? "\u2026"
          : "\u2715";
    const scanWord =
      file.scanStatus === "clean"
        ? say("scanClean")
        : file.scanStatus === "pending"
          ? say("scanPending")
          : say("scanRejected");

    const sha = el("code", { class: "ssk-doc-sha" }, file.fileSha256);

    // A 64-character fingerprint has no break point; without this it pushes a
    // 360 px page sideways. Set through the style object, never the attribute
    // (the page CSP has no `style-src` for inline attributes).
    sha.style.setProperty("overflow-wrap", "anywhere");

    return el(
      "div",
      { class: "ssk-doc-file", "data-ssk-scan": file.scanStatus },
      pill(scanWord, scanTone, scanGlyph),
      el("br"),
      el("span", { class: "cell-muted" }, `${say("fingerprint")}: `),
      sha,
      el("br"),
      el("span", { class: "cell-muted" }, formatBytes(file.byteSize)),
      file.scanStatus === "clean"
        ? el(
            "a",
            {
              class: "module-toggle",
              href: api.signedFileUrl(document.id, file.id),
              "data-ssk-download": document.id
            },
            say("downloadFile")
          )
        : null,
      file.scanStatus === "pending"
        ? el("p", { class: "cell-muted" }, say("pendingNote"))
        : null,
      file.scanStatus === "rejected"
        ? el("p", { class: "cell-muted" }, say("rejectedNote"))
        : null
    );
  }

  function actionsCell(document: SskDocument): Node {
    const cell = el("div", { class: "row-actions" });

    cell.append(
      el(
        "a",
        {
          class: "module-toggle",
          href: options.printHref(document.id),
          "data-ssk-print": document.id
        },
        say("printLink")
      )
    );
    if (caps.update && canUpload(document)) {
      cell.append(
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            "data-ssk-upload": document.id
          },
          document.signedFile ? say("replaceButton") : say("uploadButton")
        )
      );
    }
    if (caps.revoke && canRevoke(document)) {
      cell.append(
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            "data-ssk-revoke": document.id
          },
          say("revokeButton")
        )
      );
    }

    return cell;
  }

  function documentRow(document: SskDocument): Node[] {
    return [
      el(
        "span",
        { class: "ssk-code", "data-ssk-number": document.id },
        document.number
      ),
      el("span", {}, documentLabel(document)),
      el("span", {}, formatCalendarDay(document.datedOn)),
      el(
        "span",
        { "data-ssk-template-version": document.id },
        say("templateVersion", { n: String(document.templateVersion) })
      ),
      el(
        "div",
        {},
        pill(
          say(DOCUMENT_STATUS_KEY[document.status]),
          DOCUMENT_STATUS_TONE[document.status],
          DOCUMENT_STATUS_GLYPH[document.status]
        ),
        document.status === "revoked" && document.revokeReason
          ? el(
              "p",
              { class: "cell-muted", "data-ssk-revoke-reason": document.id },
              say("revokedReason", { reason: document.revokeReason })
            )
          : null,
        document.status === "revoked" && !document.revokeReason
          ? el("p", { class: "cell-muted" }, say("revokedSpdNote"))
          : null
      ),
      fileCell(document),
      actionsCell(document)
    ];
  }

  function renderDocuments(): void {
    if (state.documents.length === 0) {
      fill(documentsHost, emptyState(say("documentsEmpty")));

      return;
    }
    fill(
      documentsHost,
      el(
        "section",
        {
          id: "ssk-doc-documents",
          class: "admin-section",
          "aria-labelledby": "ssk-doc-documents-heading"
        },
        el(
          "h2",
          { id: "ssk-doc-documents-heading", class: "admin-section-title" },
          say("documentsHeading")
        ),
        table(
          "ssk-doc-table",
          say("documentsCaption"),
          [
            say("colNumber"),
            say("colType"),
            say("colDate"),
            say("colTemplate"),
            say("colStatus"),
            say("colFile"),
            say("colActions")
          ],
          state.documents.map(documentRow)
        )
      )
    );
  }

  // ---- drawing: the upload and revoke panels -----------------------------------------

  const fileSpec: FieldSpec = { id: "ssk-doc-file", label: say("fieldFile") };
  const reasonSpec: FieldSpec = {
    id: "ssk-doc-reason",
    label: say("fieldRevokeReason")
  };

  function renderPanel(): void {
    const upload = state.documents.find(
      (document) => document.id === state.uploadFor
    );
    const revoke = state.documents.find(
      (document) => document.id === state.revokeFor
    );

    if (upload) {
      fill(
        panelHost,
        el(
          "form",
          {
            id: "ssk-doc-upload-form",
            class: "admin-card admin-form",
            novalidate: true,
            "aria-labelledby": "ssk-doc-upload-heading",
            "data-ssk-document": upload.id
          },
          formHeading(
            "ssk-doc-upload-heading",
            say("uploadHeading", { number: upload.number })
          ),
          formNote({ class: "cell-muted" }, say("uploadIntro")),
          summaryBox("ssk-doc-upload-summary"),
          field(fileSpec, fileInput(), say("hintFile")),
          formActions(
            el(
              "button",
              {
                type: "submit",
                id: "ssk-doc-upload-send",
                class: "btn-primary"
              },
              say("uploadSend")
            ),
            el(
              "button",
              {
                type: "button",
                class: "btn-secondary",
                "data-ssk-close-panel": ""
              },
              say("uploadCancel")
            )
          )
        )
      );

      return;
    }
    if (revoke) {
      fill(
        panelHost,
        el(
          "form",
          {
            id: "ssk-doc-revoke-form",
            class: "admin-card admin-form",
            novalidate: true,
            "aria-labelledby": "ssk-doc-revoke-heading",
            "data-ssk-document": revoke.id
          },
          formHeading(
            "ssk-doc-revoke-heading",
            say("revokeHeading", { number: revoke.number })
          ),
          formNote({ class: "cell-muted" }, say("revokeIntro")),
          summaryBox("ssk-doc-revoke-summary"),
          field(
            reasonSpec,
            el("textarea", { rows: "3", maxlength: "1000" }),
            say("hintRevokeReason")
          ),
          formActions(
            el(
              "button",
              {
                type: "submit",
                id: "ssk-doc-revoke-send",
                class: "btn-primary"
              },
              say("revokeSend")
            ),
            el(
              "button",
              {
                type: "button",
                class: "btn-secondary",
                "data-ssk-close-panel": ""
              },
              say("uploadCancel")
            )
          )
        )
      );

      return;
    }
    fill(panelHost);
  }

  async function submitUpload({ form, data }: SubmitContext): Promise<void> {
    const documentId = form.getAttribute("data-ssk-document") ?? "";
    const summary = form.querySelector<HTMLElement>("#ssk-doc-upload-summary")!;
    const chosen = data.get("file");
    const file = chosen instanceof File && chosen.name !== "" ? chosen : null;

    if (!file) {
      showErrors(
        summary,
        form,
        [fileSpec],
        { [fileSpec.id]: say("errFileChoose") },
        say("errSummary")
      );

      return;
    }
    const problemKind = await checkSignedFile(file);

    if (problemKind) {
      const message =
        problemKind === "empty"
          ? say("errFileEmpty")
          : problemKind === "too_large"
            ? say("errFileTooLarge")
            : say("errNotPdf");

      showErrors(
        summary,
        form,
        [fileSpec],
        { [fileSpec.id]: message },
        say("errSummary")
      );

      return;
    }
    showErrors(summary, form, [fileSpec], {}, say("errSummary"));
    const result = await api.uploadSignedFile(documentId, file);

    if (!result.ok) {
      const message =
        result.code === "STATE_CONFLICT"
          ? say("errUploadState")
          : refusalText(result);

      showErrors(
        summary,
        form,
        [fileSpec],
        { [fileSpec.id]: message },
        say("errSummary")
      );

      return;
    }
    state.uploadFor = null;
    await reloadAll();
    notify(say("uploaded"));
    schedulePoll();
  }

  async function submitRevoke({ form, data }: SubmitContext): Promise<void> {
    const documentId = form.getAttribute("data-ssk-document") ?? "";
    const summary = form.querySelector<HTMLElement>("#ssk-doc-revoke-summary")!;
    const reason = String(data.get("reason") ?? "").trim();

    if (!reasonIsValid(reason)) {
      showErrors(
        summary,
        form,
        [reasonSpec],
        { [reasonSpec.id]: say("errRevokeReason") },
        say("errSummary")
      );

      return;
    }
    showErrors(summary, form, [reasonSpec], {}, say("errSummary"));
    const result = await api.revokeDocument(documentId, reason);

    if (!result.ok) {
      if (result.code === "VALIDATION_ERROR") {
        showErrors(
          summary,
          form,
          [reasonSpec],
          { [reasonSpec.id]: say("errRevokeReason") },
          say("errSummary")
        );

        return;
      }
      showErrors(summary, form, [], {}, say("errSummary"), refusalText(result));

      return;
    }
    state.revokeFor = null;
    await reloadAll();
    notify(say("revoked"));
  }

  // ---- loading and drawing everything ------------------------------------------------

  function renderAll(): void {
    const order = state.order;

    if (!order) return;
    renderHead(order);
    renderChecks(order);
    renderIssue(order);
    renderDocuments();
    renderPanel();
  }

  async function reloadAll(): Promise<void> {
    await Promise.all([loadOrder(), loadDocuments()]);
    renderAll();
  }

  function schedulePoll(): void {
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = null;
    if (!hasPendingFile(state.documents) || state.polls >= MAX_POLLS) return;
    state.timer = setTimeout(async () => {
      state.polls += 1;
      await loadDocuments();
      renderDocuments();
      schedulePoll();
    }, options.pollMs ?? 5000);
  }

  async function start(): Promise<void> {
    fill(
      root,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const [orderFailure, documentsFailure] = await Promise.all([
      loadOrder(),
      loadDocuments()
    ]);
    const failure = orderFailure ?? documentsFailure;

    if (failure || !state.order) {
      const target = el("div", { id: "ssk-doc-load-problem" });

      listProblem(
        target,
        failure ?? { ok: false, code: "NOT_FOUND", details: null },
        "data-ssk-retry-doc",
        {
          denied: text.issueDenied,
          loadError:
            failure?.code === "NOT_FOUND"
              ? say("errNotFound")
              : text.issueLoadFailed,
          retry: say("retry")
        }
      );
      fill(root, target);

      return;
    }
    fill(
      root,
      el(
        "p",
        {},
        el(
          "a",
          { href: options.listHref, id: "ssk-doc-back" },
          say("backToList")
        )
      ),
      flash,
      problem,
      head,
      checks,
      issueHost,
      documentsHost,
      panelHost,
      stepUpDialog(SSK_DOCUMENT_STEP_UP_DIALOG_ID, {
        title: say("stepUpTitle"),
        message: say("stepUpMessage"),
        code: say("stepUpCode"),
        confirm: say("stepUpConfirm"),
        cancel: say("uploadCancel")
      })
    );
    renderAll();
    schedulePoll();
    // The checks read two lists the issue itself does not need; they fill in after
    // the first paint, and a failure to read them only costs the hint.
    void Promise.all([
      loadTemplates(),
      state.order.hasCost ? loadHolders() : Promise.resolve()
    ]).then(() => {
      if (state.order) renderChecks(state.order);
    });
  }

  onSubmitAll("#ssk-doc-issue-form", submitIssue);
  onSubmitAll("#ssk-doc-upload-form", submitUpload);
  onSubmitAll("#ssk-doc-revoke-form", submitRevoke);
  onAction("[data-ssk-upload]", (button) => {
    state.uploadFor = button.getAttribute("data-ssk-upload");
    state.revokeFor = null;
    renderPanel();
    panelHost.querySelector<HTMLElement>("input")?.focus();
  });
  onAction("[data-ssk-revoke]", (button) => {
    state.revokeFor = button.getAttribute("data-ssk-revoke");
    state.uploadFor = null;
    renderPanel();
    panelHost.querySelector<HTMLElement>("textarea")?.focus();
  });
  onAction("[data-ssk-close-panel]", () => {
    state.uploadFor = null;
    state.revokeFor = null;
    renderPanel();
  });
  onAction("[data-ssk-retry-doc]", () => start());

  void start();
}
