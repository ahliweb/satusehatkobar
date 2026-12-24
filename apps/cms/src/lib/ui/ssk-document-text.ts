/**
 * The user-visible strings of the document screens of Satu Sehat Kobar: UI-08
 * (the list of orders ready for issue, the number book and the issuing of one
 * duty order, with the signed file and the revocation) and UI-09 (the print
 * preview), REQ-023 to REQ-028, REQ-049, REQ-050.
 *
 * Every string is an English msgid in `locales/en.po` with its Indonesian text in
 * `locales/id.po`. The screen controllers are browser modules and cannot call the
 * server translator, so each page builds this dictionary with `t()` and hands it
 * over as JSON; a test or the mock harness builds it the same way. The three
 * screens share one dictionary because they share most of their words.
 */
import type { Translator } from "../i18n/catalog";
import type { SskDocument, SskMember } from "./ssk-api-client";

export function buildSskDocumentText(t: Translator["t"]) {
  return {
    // ---- shared
    loading: t("Loading…"),
    retry: t("Try again"),
    loadMore: t("Load more"),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    colNumber: t("Letter number"),
    colType: t("Kind"),
    colDate: t("Dated"),
    colTemplate: t("Template"),
    colStatus: t("Status"),
    colFile: t("Signed file"),
    colActions: t("Actions"),
    colCode: t("Code"),
    colTitle: t("Title"),
    colUnit: t("Organizing unit"),
    colPeriod: t("Period"),
    colCost: t("Cost"),
    colYear: t("Year"),
    colReason: t("Reason"),
    typeSt: t("Duty order (ST)"),
    typeSpd: t("Travel order (SPD)"),
    typeSpdFor: t("Travel order (SPD) for {name}"),
    templateVersion: t("Version {n}"),
    statusDraft: t("Draft"),
    statusInReview: t("In review"),
    statusReturned: t("Returned"),
    statusApproved: t("Approved"),
    statusIssued: t("Issued"),
    statusSigned: t("Signed"),
    statusRejected: t("Rejected"),
    statusCancelled: t("Cancelled"),
    statusRevoked: t("Revoked"),
    costYes: t("With cost"),
    costNo: t("No cost"),
    errSummary: t("Check the marked fields."),
    errAccessDenied: t("You are not allowed to do this."),
    errSecondFactor: t(
      "This action needs two-factor authentication. Set it up under My account, then try again."
    ),
    errRate: t("Too many requests. Try again shortly."),
    errGeneric: t("The change could not be saved. Try again."),
    errNotFound: t("This record was not found."),
    errStateConflict: t(
      "The request conflicts with the current state. Reload and check."
    ),
    errIdempotency: t(
      "This request was already received with different content. Reload and check."
    ),
    errValidation: t("Check the marked fields."),
    errStale: t(
      "The duty order changed since you opened it. The page was reloaded; check it and try again."
    ),
    errNetwork: t("The server could not be reached. Try again."),

    // ---- UI-08: the list and the number book
    listTitle: t("Letters"),
    listDescription: t(
      "Issue the approved duty orders, follow the letter numbers and upload the signed scans."
    ),
    listDenied: t("You are not allowed to see this page."),
    listLoadFailed: t(
      "The letters could not be loaded right now. Please try again later."
    ),
    ordersHeading: t("Duty orders"),
    ordersIntro: t(
      "An approved duty order waits here for its letters. Open one to issue, print, upload the signed scan or revoke."
    ),
    filterStatus: t("Show"),
    ordersCaption: t("Duty orders by status"),
    ordersEmpty: t("No duty order has this status."),
    openOrder: t("Open the letters of this order"),
    ledgerHeading: t("Number book"),
    ledgerIntro: t(
      "Every number ever used, including the ones that were revoked. A number is never used twice."
    ),
    ledgerCaption: t("Letter numbers of the selected year"),
    ledgerEmpty: t("No letter number matches."),
    ledgerYear: t("Year"),
    ledgerKind: t("Kind"),
    ledgerSearch: t("Search a number"),
    ledgerAll: t("All kinds"),
    ledgerApply: t("Show numbers"),
    ledgerIssued: t("In use"),
    ledgerVoid: t("Void"),
    errYear: t("Enter a year of four digits."),

    // ---- UI-08: one duty order
    issueTitle: t("Letters of a duty order"),
    issueDescription: t(
      "Issue the letters of one approved duty order, print them and upload the signed scans."
    ),
    issueDenied: t("You are not allowed to see this page."),
    issueLoadFailed: t(
      "The duty order could not be loaded right now. Please try again later."
    ),
    backToList: t("Back to the letters"),
    backToOrder: t("Open the duty order"),
    codeLabel: t("Code"),
    periodLabel: t("Period"),
    unitLabel: t("Organizing unit"),
    checksHeading: t("Before you issue"),
    checksIntro: t(
      "The letters take the template version and the signers that are in force when you issue. They never change afterwards."
    ),
    templateStInForce: t("Duty order (ST) template: version {n}, from {date}."),
    templateSpdInForce: t(
      "Travel order (SPD) template: version {n}, from {date}."
    ),
    templateMissing: t(
      "No published template is in force for {kind}. Issuing is refused until one is published."
    ),
    templateUnreadable: t("The templates could not be read."),
    templatesLink: t("Open the letter templates"),
    spdIssuerHeading: t("Signer of the travel orders"),
    spdIssuerNone: t(
      "No commitment officer is registered. A duty order with cost cannot be issued until one is."
    ),
    spdIssuerNotNeeded: t(
      "This duty order has no cost, so only the ST is issued."
    ),
    spdIssuerUnreadable: t("The register of office holders could not be read."),
    unitsLink: t("Open the units and office holders"),
    issueHeading: t("Issue"),
    fieldDatedOn: t("Date of the letters"),
    hintDatedOn: t(
      "The numbers are taken when you press Issue, in one step, and cannot be taken back."
    ),
    issueSummaryStOnly: t("Issuing makes 1 ST."),
    issueSummaryWithSpd: t(
      "Issuing makes 1 ST and {n} SPD, one for each executor."
    ),
    issueButton: t("Issue the letters"),
    errDatedOn: t("Enter a date."),
    notApprovedNote: t(
      "Only an approved duty order can be issued. This one is {status}, so no number is taken."
    ),
    noPublishNote: t("Your role cannot issue letters."),
    issued: t("The letters were issued: {st} ST and {spd} SPD."),
    errNotApproved: t(
      "The duty order is not approved, so no number was taken. Reload and check."
    ),
    errTemplateNotPublished: t(
      "No template is in force for a letter of this order. Publish one first; no number was taken."
    ),
    errNoSpdIssuer: t(
      "No commitment officer is registered for the travel orders. Register one first; no number was taken."
    ),
    errSelfDecision: t(
      "You decided on this duty order, so you cannot issue its letters. Another letter officer has to."
    ),
    documentsHeading: t("Letters"),
    documentsCaption: t("Letters issued for this duty order"),
    documentsEmpty: t("No letter was issued for this duty order yet."),
    documentsNoFile: t("No signed file"),
    printLink: t("Print"),
    uploadButton: t("Upload signed PDF"),
    replaceButton: t("Upload another file"),
    revokeButton: t("Revoke"),
    revokedReason: t("Revoked: {reason}"),
    revokedSpdNote: t("Revoked together with its ST."),
    scanPending: t("Being checked"),
    scanClean: t("Checked, clean"),
    scanRejected: t("Rejected by the check"),
    scanUnchecked: t("Not checked"),
    fingerprint: t("Fingerprint (SHA-256)"),
    downloadFile: t("Download"),
    pendingNote: t(
      "The file is being checked and cannot be opened yet. If it is clean, the letter is signed at once; if it is rejected, the reason appears here."
    ),
    uncheckedNote: t(
      "The letter was revoked before the check of this file ended."
    ),
    rejectedEncrypted: t(
      "This PDF is locked. Save it again without a password, then upload it."
    ),
    rejectedActiveContent: t(
      "This PDF carries a script, a form or an attachment. Scan the letter straight to PDF, then upload it."
    ),
    rejectedDamaged: t(
      "This file is damaged or not a complete PDF. Scan the letter again, then upload it."
    ),
    rejectedInfected: t(
      "The scanner found a threat in this file. Do not open it; scan the letter again from paper, and tell the system administrator."
    ),
    notSignedYet: t("The letter is not signed yet."),
    replacementLabel: t("Replacement file"),
    replacementNote: t(
      "The file above stays in force until this replacement is clean."
    ),
    oldFileStays: t("The old file stays in force."),

    // ---- upload
    uploadHeading: t("Upload the signed scan of {number}"),
    uploadIntro: t(
      "A PDF of at most 10 MB. It is stored privately and can be opened only after it passed the check."
    ),
    fieldFile: t("PDF file"),
    hintFile: t("The file must be a real PDF; a renamed file is refused."),
    uploadSend: t("Upload"),
    uploadCancel: t("Cancel"),
    errFileChoose: t("Choose a PDF file."),
    errFileEmpty: t("The file is empty."),
    errFileTooLarge: t("The file is larger than 10 MB."),
    errNotPdf: t("This is not a PDF file, so nothing was uploaded."),
    errUploadState: t(
      "This letter cannot take a signed file now, for example because it was revoked."
    ),
    notUploaded: t("The file for {number} was not saved. {reason}"),
    uploaded: t(
      "The file for {number} was uploaded and is being checked. The result appears here."
    ),
    checkClean: t(
      "The file for {numbers} passed the check. The letter is signed now."
    ),
    checkRejected: t("The check rejected the file for {number}. {reason}"),
    checkStopped: t(
      "This page stopped waiting for the result of the check. Reload it later to see the result."
    ),

    // ---- revoke
    revokeHeading: t("Revoke {number}"),
    revokeIntro: t(
      "Revoking is for the final approver. Every travel order of this duty order is revoked with it, the number stays in the book as void and the printout is marked REVOKED."
    ),
    fieldRevokeReason: t("Reason"),
    hintRevokeReason: t(
      "10 to 1000 characters. It is kept in the number book."
    ),
    revokeSend: t("Revoke the letter"),
    errRevokeReason: t("Enter 10 to 1000 characters."),
    errNotFinalApprover: t(
      "Only the final approver of this duty order can revoke its letters."
    ),
    revoked: t("The letter was revoked. Its number stays in the book as void."),
    notRevoked: t("The letter {number} was not revoked. {reason}"),
    stepUpTitle: t("Confirm it is you"),
    stepUpMessage: t("Enter the code of your authenticator app to continue."),
    stepUpCode: t("Authenticator code"),
    stepUpConfirm: t("Verify and continue"),
    stepUpRequired: t(
      "This needs a recent confirmation of your identity. Try again and enter the code."
    ),
    stepUpCancelled: t(
      "Nothing was changed because the confirmation was cancelled."
    ),
    stepUpNotActive: t(
      "Two-step verification is not set up on your account, so this cannot be confirmed."
    ),
    stepUpLocked: t("Too many wrong codes. Wait a while and try again."),
    stepUpFailed: t("The code was not accepted. Nothing was changed."),

    // ---- UI-09: the print preview
    printTitle: t("Print preview"),
    printDescription: t("Check the letter, then print it on paper."),
    printDenied: t("You are not allowed to see this page."),
    printLoadFailed: t(
      "The letter could not be loaded right now. Please try again later."
    ),
    printMissing: t("This letter was not found."),
    printFacts: t("The letter"),
    printOpen: t("Open the print form"),
    printNow: t("Print"),
    printOpensTab: t("The print form opens in its own tab."),
    printRevokedNote: t(
      "This letter is revoked. The printout is marked REVOKED and is not a valid letter."
    ),
    printChecklistHeading: t("Before you print"),
    printCheckPaper: t("Use plain A4 paper of at least 70 grams."),
    printCheckInk: t("Sign and initial in dark blue ink; the stamp is purple."),
    printCheckSt: t(
      "The ST is one sheet. Sign it and, if it has initials, collect them."
    ),
    printCheckSpd: t(
      "The SPD prints on two A4 sheets, front and back. The back has the arrival and departure columns for the places visited."
    ),
    printCheckPaperOnly: t("The SPD is signed on paper."),
    printSiblingsHeading: t("Other letters of this duty order"),
    printSiblingOpen: t("Open the preview")
  };
}

export type SskDocumentText = ReturnType<typeof buildSskDocumentText>;
export type SskDocumentTextKey = keyof SskDocumentText;

/** Replaces `{name}` in a dictionary string. */
export function sayDocument(text: SskDocumentText) {
  return (
    key: SskDocumentTextKey,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

export type SayDocument = ReturnType<typeof sayDocument>;

/** What a letter is called: an SPD by its executor, as far as the duty order is known. */
export function letterName(
  say: SayDocument,
  letter: SskDocument,
  members: readonly SskMember[] = []
): string {
  if (letter.documentType === "st") return say("typeSt");
  const executor = members.find(({ id }) => id === letter.memberId);

  return executor ? say("typeSpdFor", { name: executor.name }) : say("typeSpd");
}
