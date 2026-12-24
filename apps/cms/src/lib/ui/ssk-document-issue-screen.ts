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
 * - **It does not leave the reader waiting in silence.** The scan is a job that runs
 *   every few minutes. The page looks for its result, tells it with the number of the
 *   letter, and says so when it stops looking (TST-027-4).
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import type {
  SskApi,
  SskApiFailure,
  SskDocument,
  SskDutyOrder,
  SskOfficeHolder,
  SskRejectionReason,
  SskSignedFile,
  SskTemplate
} from "./ssk-api-client";
import {
  canRevoke,
  canUpload,
  checkSignedFile,
  countByType,
  formatBytes,
  isCalendarDay,
  judgedFiles,
  LOOK_EVERY_MS,
  LOOKS,
  orderIsBehind,
  waitingFiles
} from "./ssk-document-logic";
import {
  letterName,
  sayDocument,
  type SayDocument,
  type SskDocumentText,
  type SskDocumentTextKey
} from "./ssk-document-text";
import {
  DUTY_ORDER_STATUS_KEY,
  dutyOrderStatusPill,
  formatPeriod
} from "./ssk-duty-order-display";
import {
  askStepUpCodeIn,
  asWritten,
  el,
  emptyState,
  failureText,
  field,
  fill,
  formActions,
  formatCalendarDay,
  formHeading,
  formNote,
  goOnAt,
  listProblem,
  onAction,
  onSubmitAll,
  pageNotices,
  pill,
  resume,
  showErrors,
  standStill,
  stepUpDialog,
  summaryBox,
  table,
  toolButton,
  toolLink,
  toolRow,
  versionState,
  wibToday,
  wordsAbout,
  type FieldSpec,
  type SubmitContext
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
  /** How often the page looks for the result of a check; tests make it short. */
  pollMs?: number;
};

/** The id of the step-up dialog this screen renders. */
export const SSK_DOCUMENT_STEP_UP_DIALOG_ID = "ssk-document-stepup-dialog";

/** Hands the authenticator code prompt to `createSskApi({ askStepUpCode })`. */
export const askSskDocumentStepUpCode = askStepUpCodeIn(
  SSK_DOCUMENT_STEP_UP_DIALOG_ID
);

const MAX_LIST_PAGES = 5;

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

/** `unchecked`: the letter was revoked first, and the scan leaves its file as it is. */
type ScanState = SskSignedFile["scanStatus"] | "unchecked";

const SCAN_KEY: Record<ScanState, SskDocumentTextKey> = {
  pending: "scanPending",
  clean: "scanClean",
  rejected: "scanRejected",
  unchecked: "scanUnchecked"
};
const SCAN_TONE: Record<ScanState, string> = {
  pending: "warning",
  clean: "success",
  rejected: "danger",
  unchecked: "neutral"
};
const SCAN_GLYPH: Record<ScanState, string> = {
  pending: "\u2026",
  clean: "\u2713",
  rejected: "\u2715",
  unchecked: "\u2013"
};
const REJECTION_KEY: Record<SskRejectionReason, SskDocumentTextKey> = {
  encrypted: "rejectedEncrypted",
  active_content: "rejectedActiveContent",
  damaged: "rejectedDamaged",
  infected: "rejectedInfected"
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
    /** What issuing needs, asked for once. A list that is `null` then could not be read. */
    needs: "unasked" as "unasked" | "loading" | "read",
    templates: null as SskTemplate[] | null,
    holders: null as SskOfficeHolder[] | null,
    uploadFor: null as string | null,
    revokeFor: null as string | null,
    /** The files whose result this page has not told yet. */
    awaited: new Set<string>(),
    /** An answer in flight is superseded by a newer request. */
    asked: 0,
    lookUntil: 0,
    timer: undefined as ReturnType<typeof setTimeout> | undefined
  };
  const lookMs = options.pollMs ?? LOOK_EVERY_MS;

  const notices = pageNotices("ssk-doc-flash", "ssk-doc-problem");
  const head = el("div", { id: "ssk-doc-head" });
  const checks = el("div", { id: "ssk-doc-checks-host" });
  const issueHost = el("div", { id: "ssk-doc-issue-host" });
  const documentsHost = el("div", { id: "ssk-doc-documents-host" });
  const panelHost = el("div", { id: "ssk-doc-panel-host" });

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
    const asked = (state.asked += 1);
    const result = await api.listDocuments(orderId);

    if (!result.ok) return result;
    if (asked !== state.asked) return null;
    const { documents } = result.data;
    const untold = judgedFiles(documents, state.awaited);

    state.awaited = new Set(
      [...waitingFiles(documents), ...untold.map(({ file }) => file)].map(
        ({ id }) => id
      )
    );
    // The same letters are not drawn again: the reader may be marking a fingerprint.
    if (JSON.stringify(documents) !== JSON.stringify(state.documents))
      state.documents = documents;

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
        dutyOrderStatusPill(say, order.status),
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

  /** What was read of the two lists, each with the way to the screen that changes it. */
  function needsOf(order: SskDutyOrder): (Node | null)[] {
    return [
      state.templates === null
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
        : state.holders === null
          ? el(
              "p",
              { class: "state-notice", id: "ssk-doc-issuer-problem" },
              say("spdIssuerUnreadable")
            )
          : el("ul", { id: "ssk-doc-issuers" }, ...holderLines()),
      order.hasCost
        ? el("p", {}, el("a", { href: options.unitsHref }, say("unitsLink")))
        : null
    ];
  }

  /**
   * The issue itself does not need the two lists: they fill in after the first paint, and a
   * failure to read them only costs the hint.
   */
  async function loadNeeds(order: SskDutyOrder): Promise<void> {
    state.needs = "loading";
    await Promise.all([loadTemplates(), order.hasCost ? loadHolders() : null]);
    state.needs = "read";
    if (state.order) renderChecks(state.order);
  }

  /** Comes and goes with the form: nobody else needs it, and most roles may read neither list. */
  function renderChecks(order: SskDutyOrder): void {
    if (
      !caps.publish ||
      order.status !== "approved" ||
      state.documents.length
    ) {
      fill(checks);

      return;
    }
    if (state.needs === "unasked") void loadNeeds(order);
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
        ...(state.needs === "read"
          ? needsOf(order)
          : [el("p", { class: "cell-muted", role: "status" }, say("loading"))])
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
            status: say(DUTY_ORDER_STATUS_KEY[order.status]).toLowerCase()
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
    notices.clear();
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
    const result = await standStill(
      form,
      api.issueDocuments(orderId, { datedOn, rowVersion: order.rowVersion })
    );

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
      notices.complain(refusalText(result));

      return;
    }
    state.documents = result.data.documents;
    const counts = countByType(state.documents);

    await loadOrder();
    renderAll();
    notices.notify(
      say("issued", { st: String(counts.st), spd: String(counts.spd) })
    );
    keepLooking();
  }

  // ---- drawing: the letters ---------------------------------------------------------

  const documentLabel = (document: SskDocument): string =>
    letterName(say, document, state.order?.members);

  const rejectionText = ({ rejectionReason }: SskSignedFile): string =>
    say(REJECTION_KEY[rejectionReason ?? "infected"]);

  /** The file a letter shows, or the replacement that is not in force yet. */
  function fileBlock(document: SskDocument, file: SskSignedFile): HTMLElement {
    const replaces = file === document.replacement;
    const revoked = document.status === "revoked";
    const scan: ScanState =
      revoked && file.scanStatus === "pending" ? "unchecked" : file.scanStatus;
    const note = {
      clean: null,
      unchecked: say("uncheckedNote"),
      pending: say(replaces ? "replacementNote" : "pendingNote"),
      rejected: revoked
        ? null
        : `${rejectionText(file)} ${say(replaces ? "oldFileStays" : "notSignedYet")}`
    }[scan];
    const sha = el("code", { class: "ssk-doc-sha" }, file.fileSha256);

    // A 64-character fingerprint has no break point; without this it pushes a
    // 360 px page sideways. Set through the style object, never the attribute
    // (the page CSP has no `style-src` for inline attributes).
    sha.style.setProperty("overflow-wrap", "anywhere");

    return el(
      "div",
      { class: "ssk-doc-file", "data-ssk-scan": scan },
      replaces ? el("p", {}, el("strong", {}, say("replacementLabel"))) : null,
      pill(say(SCAN_KEY[scan]), SCAN_TONE[scan], SCAN_GLYPH[scan]),
      el("br"),
      el("span", { class: "cell-muted" }, `${say("fingerprint")}: `),
      sha,
      el("br"),
      el("span", { class: "cell-muted" }, formatBytes(file.byteSize)),
      file.scanStatus === "clean"
        ? toolLink(say("downloadFile"), {
            href: api.signedFileUrl(document.id, file.id),
            "data-ssk-download": document.id
          })
        : null,
      note ? el("p", { class: "cell-muted" }, note) : null
    );
  }

  function fileCell(document: SskDocument): Node {
    const { signedFile, replacement, status } = document;

    if (!signedFile)
      return el("span", { class: "cell-muted" }, say("documentsNoFile"));

    return el(
      "div",
      {},
      fileBlock(document, signedFile),
      replacement && status !== "revoked"
        ? fileBlock(document, replacement)
        : null
    );
  }

  function actionsCell(document: SskDocument): Node {
    return toolRow(
      toolLink(say("printLink"), {
        href: options.printHref(document.id),
        "data-ssk-print": document.id
      }),
      caps.update && canUpload(document)
        ? toolButton(
            document.signedFile ? say("replaceButton") : say("uploadButton"),
            { "data-ssk-upload": document.id }
          )
        : null,
      caps.revoke && canRevoke(document)
        ? toolButton(say("revokeButton"), { "data-ssk-revoke": document.id })
        : null
    );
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
          ? asWritten(
              el(
                "p",
                { class: "cell-muted", "data-ssk-revoke-reason": document.id },
                say("revokedReason", { reason: document.revokeReason })
              )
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

  const numberOf = (documentId: string): string =>
    state.documents.find((document) => document.id === documentId)?.number ??
    "";

  /** Drawn when it opens or closes, so an answer leaves the panel of another letter alone. */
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

  function closePanel(): void {
    const { uploadFor, revokeFor } = state;

    state.uploadFor = null;
    state.revokeFor = null;
    renderPanel();
    goOnAt([uploadFor ?? revokeFor], uploadFor ? "sskUpload" : "sskRevoke");
  }

  async function submitUpload({ form, data }: SubmitContext): Promise<void> {
    const documentId = form.getAttribute("data-ssk-document") ?? "";
    const summary = form.querySelector<HTMLElement>("#ssk-doc-upload-summary")!;
    const chosen = data.get("file");
    const file = chosen instanceof File && chosen.name !== "" ? chosen : null;

    notices.clear();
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
    const result = await standStill(
      form,
      api.uploadSignedFile(documentId, file)
    );

    if (!result.ok) {
      const message =
        result.code === "STATE_CONFLICT"
          ? say("errUploadState")
          : refusalText(result);

      if (form.isConnected) {
        showErrors(
          summary,
          form,
          [fileSpec],
          { [fileSpec.id]: message },
          say("errSummary")
        );
      } else {
        notices.complain(
          say("notUploaded", { number: numberOf(documentId), reason: message })
        );
      }

      return;
    }
    state.awaited.add(result.data.id);
    if (state.uploadFor === documentId) closePanel();
    await reloadAll();
    notices.notify(say("uploaded", { number: numberOf(documentId) }));
    keepLooking();
  }

  async function submitRevoke({ form, data }: SubmitContext): Promise<void> {
    const documentId = form.getAttribute("data-ssk-document") ?? "";
    const summary = form.querySelector<HTMLElement>("#ssk-doc-revoke-summary")!;
    const reason = String(data.get("reason") ?? "").trim();

    notices.clear();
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
    const result = await standStill(
      form,
      api.revokeDocument(documentId, reason)
    );

    if (!result.ok) {
      const wrongReason = wordsAbout(result, "reason");
      const message = wrongReason ?? refusalText(result);

      if (form.isConnected) {
        showErrors(
          summary,
          form,
          [reasonSpec],
          wrongReason ? { [reasonSpec.id]: message } : {},
          say("errSummary"),
          wrongReason ? undefined : message
        );
      } else {
        notices.complain(
          say("notRevoked", { number: numberOf(documentId), reason: message })
        );
      }

      return;
    }
    if ([state.revokeFor, state.uploadFor].includes(documentId)) closePanel();
    await reloadAll();
    notices.notify(say("revoked"));
    keepLooking();
  }

  // ---- loading and drawing everything ------------------------------------------------

  function renderAll(): void {
    const order = state.order;

    if (!order) return;
    renderHead(order);
    renderChecks(order);
    renderIssue(order);
    renderDocuments();
  }

  async function reloadAll(): Promise<void> {
    await Promise.all([loadOrder(), loadDocuments()]);
    renderAll();
  }

  const behind = (): boolean =>
    state.order !== null && orderIsBehind(state.order, state.documents);

  /** Tells the results that came in, and whether there were any. */
  function tellResults(): boolean {
    const judged = judgedFiles(state.documents, state.awaited);
    const numbers = judged
      .filter(({ file }) => file.scanStatus === "clean")
      .map(({ document }) => document.number);
    const refused = judged
      .filter(({ file }) => file.scanStatus === "rejected")
      .map(({ document, file }) =>
        say("checkRejected", {
          number: document.number,
          reason: rejectionText(file)
        })
      );

    for (const { file } of judged) state.awaited.delete(file.id);
    if (refused.length > 0) {
      // The line of what was done may still say that the file is being checked.
      notices.clear();
      notices.warn(refused.join(" "));
    }
    if (numbers.length > 0)
      notices.note(say("checkClean", { numbers: numbers.join(", ") }));

    return judged.length > 0;
  }

  async function look(): Promise<void> {
    const { order, documents } = state;

    await loadDocuments();
    if (behind()) await loadOrder();
    const reading = [head, documentsHost].some((host) =>
      host.contains(document.activeElement)
    );

    if (state.order && state.order !== order) renderHead(state.order);
    if (state.documents !== documents) renderDocuments();
    if (reading) resume(true);
    lookLater(tellResults());
  }

  /**
   * Until every result is told and the order says what its ST says, or the time is over.
   * After a result it looks once more in any case: the others are not far, and the word
   * that the page stops would take the place of that result.
   */
  function lookLater(told = false): void {
    clearTimeout(state.timer);
    if (state.awaited.size === 0 && !behind()) return;
    if (told || performance.now() < state.lookUntil) {
      state.timer = setTimeout(look, lookMs);
    } else if (state.awaited.size > 0) {
      notices.note(say("checkStopped"));
    }
  }

  /** Counts the time anew. By the clock, because a browser slows the timers of a hidden page. */
  function keepLooking(): void {
    state.lookUntil = performance.now() + lookMs * LOOKS;
    lookLater();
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
      head,
      checks,
      issueHost,
      ...notices.lines,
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
    keepLooking();
  }

  onSubmitAll("#ssk-doc-issue-form", submitIssue);
  onSubmitAll("#ssk-doc-upload-form", submitUpload);
  onSubmitAll("#ssk-doc-revoke-form", submitRevoke);
  onAction("[data-ssk-upload]", (button) => {
    notices.clear();
    state.uploadFor = button.getAttribute("data-ssk-upload");
    state.revokeFor = null;
    renderPanel();
    panelHost.querySelector<HTMLElement>("input")?.focus();
  });
  onAction("[data-ssk-revoke]", (button) => {
    notices.clear();
    state.revokeFor = button.getAttribute("data-ssk-revoke");
    state.uploadFor = null;
    renderPanel();
    panelHost.querySelector<HTMLElement>("textarea")?.focus();
  });
  onAction("[data-ssk-close-panel]", () => closePanel());
  onAction("[data-ssk-retry-doc]", () => start());

  void start();
}
