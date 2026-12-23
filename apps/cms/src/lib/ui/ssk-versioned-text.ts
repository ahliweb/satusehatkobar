/**
 * The user-visible strings of the two versioned configuration screens: UI-11
 * (approval flow, REQ-032) and UI-12 (letter templates, REQ-029).
 *
 * Every string is an English msgid in `locales/en.po` with its Indonesian text
 * in `locales/id.po`. The screen controllers are browser modules and cannot call
 * the server translator, so each page builds this dictionary with `t()` and hands
 * it over as JSON; a test or the mock harness builds it the same way. The two
 * screens share one dictionary because they share most of their words.
 */
import type { Translator } from "../i18n/catalog";

export type SskVersionedTextKey =
  | "loading"
  | "loadError"
  | "retry"
  | "denied"
  | "pasteCleaned"
  | "colStatus"
  | "colActions"
  | "cancel"
  | "colLevel"
  | "roleUnitHead"
  | "roleSecretary"
  | "roleAdminHead"
  | "roleFinanceVerifier"
  | "roleFinalApprover"
  | "levelDinas"
  | "levelPuskesmas"
  | "levelRumahSakit"
  | "levelUptd"
  | "errSummary"
  | "errAccessDenied"
  | "errSecondFactor"
  | "errRate"
  | "errGeneric"
  | "errNotFound"
  | "errStepUp"
  | "errStateConflict"
  | "errIdempotency"
  | "stepUpTitle"
  | "stepUpMessage"
  | "stepUpCode"
  | "stepUpConfirm"
  | "errStepUpFailed"
  | "errStepUpNotActive"
  | "errStepUpLocked"
  | "errStepUpCancelled"
  | "statusDraft"
  | "statusRetired"
  | "versionInForce"
  | "versionScheduled"
  | "versionReplaced"
  | "colVersion"
  | "colEffectiveFrom"
  | "notYetEffective"
  | "publish"
  | "publishVersion"
  | "publishMessage"
  | "fieldEffectiveFrom"
  | "hintEffectiveFrom"
  | "errEffectiveFrom"
  | "publishedDone"
  | "notPublished"
  | "selfDraftNote"
  | "immutableNote"
  | "draftFrom"
  | "errSelfDecision"
  | "errPublishState"
  | "errVersionOrder"
  | "polTitle"
  | "polDescription"
  | "polDenied"
  | "polLoadFailed"
  | "polIntro"
  | "polHeading"
  | "polCaption"
  | "polEmpty"
  | "colSteps"
  | "stepLine"
  | "stepFinal"
  | "stepWait"
  | "unitOwn"
  | "unitParent"
  | "unitInstitution"
  | "condAlways"
  | "condHasCost"
  | "condFromSubunit"
  | "polFormLegend"
  | "polFormHint"
  | "stepLegend"
  | "finalLegend"
  | "finalHint"
  | "fieldStepRole"
  | "fieldStepUnit"
  | "fieldStepCondition"
  | "fieldStepWait"
  | "hintStepWait"
  | "addStep"
  | "removeStep"
  | "savePolicy"
  | "savedPolicy"
  | "errWait"
  | "errFinalStep"
  | "errTooManySteps"
  | "tplTitle"
  | "tplDescription"
  | "tplDenied"
  | "tplLoadFailed"
  | "tplIntro"
  | "tplHeading"
  | "tplCaption"
  | "tplEmpty"
  | "colType"
  | "colLegalBasis"
  | "colSigner"
  | "colBlocks"
  | "docSt"
  | "docSpd"
  | "noSignerTitle"
  | "blockLetterhead"
  | "blockHeading"
  | "blockText"
  | "blockField"
  | "blockDutyForm"
  | "blockTravelForm"
  | "blockMembers"
  | "blockDestinations"
  | "blockItinerary"
  | "blockInitials"
  | "blockSignature"
  | "phDocumentNumber"
  | "phDocumentDate"
  | "phDocumentPlace"
  | "phUnitName"
  | "phUnitAddress"
  | "phBasis"
  | "phPurpose"
  | "phLocation"
  | "phStartsOn"
  | "phEndsOn"
  | "phSignerName"
  | "phSignerTitle"
  | "phSignerRank"
  | "phSignerNumber"
  | "tplFormLegend"
  | "tplFormHint"
  | "fieldDocType"
  | "fieldLegalBasis"
  | "hintLegalBasis"
  | "fieldSignerTitle"
  | "hintSignerTitle"
  | "blocksLegend"
  | "blockLegend"
  | "fieldBlockKind"
  | "fieldBlockText"
  | "hintBlockText"
  | "fieldBlockPlaceholder"
  | "standardBlocks"
  | "addBlock"
  | "removeBlock"
  | "moveBlockUp"
  | "moveBlockDown"
  | "saveTemplate"
  | "savedTemplate"
  | "errBlocksRequired"
  | "errBlockOtherLetter"
  | "errBlockText"
  | "errBlockPlaceholder"
  | "errLegalBasis"
  | "errSignerSpdOnly"
  | "errSignerLength"
  | "loadMore";

export type SskVersionedText = Readonly<Record<SskVersionedTextKey, string>>;

export function buildSskVersionedText(t: Translator["t"]): SskVersionedText {
  return {
    loading: t("Loading…"),
    loadError: t("The data could not be loaded."),
    retry: t("Try again"),
    denied: t("You are not allowed to view this data."),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    colStatus: t("Status"),
    colActions: t("Actions"),
    cancel: t("Cancel"),
    colLevel: t("Organization level"),
    roleUnitHead: t("Unit head"),
    roleSecretary: t("Secretary"),
    roleAdminHead: t("Head of administration"),
    roleFinanceVerifier: t("Finance verifier"),
    roleFinalApprover: t("Final approver"),
    levelDinas: t("Health office"),
    levelPuskesmas: t("Health center"),
    levelRumahSakit: t("Hospital"),
    levelUptd: t("Technical implementation unit"),
    errSummary: t("Check the marked fields."),
    errAccessDenied: t("You are not allowed to do this."),
    errSecondFactor: t(
      "This action needs two-factor authentication. Set it up under My account, then try again."
    ),
    errRate: t("Too many requests. Try again shortly."),
    errGeneric: t("The change could not be saved. Try again."),
    errNotFound: t("This record was not found."),
    errStepUp: t(
      "This action needs a recent check with your authenticator and it could not be completed. Nothing was changed."
    ),
    errStateConflict: t(
      "The request conflicts with the current state. Reload and check."
    ),
    errIdempotency: t(
      "This request key was already used for a different request. Reload and try again."
    ),
    stepUpTitle: t("Confirm it is you"),
    stepUpMessage: t(
      "This action needs a recent second-factor check. Enter the code from your authenticator app, then it continues."
    ),
    stepUpCode: t("Authenticator code"),
    stepUpConfirm: t("Verify and continue"),
    errStepUpFailed: t("The code was not accepted. Nothing was changed."),
    errStepUpNotActive: t(
      "This account has no authenticator set up, so the action cannot be confirmed yet."
    ),
    errStepUpLocked: t("Too many wrong codes. Try again later."),
    errStepUpCancelled: t(
      "The confirmation was cancelled. Nothing was changed."
    ),
    statusDraft: t("Draft"),
    statusRetired: t("Retired"),
    versionInForce: t("In force"),
    versionScheduled: t("Takes effect later"),
    versionReplaced: t("Replaced"),
    colVersion: t("Version"),
    colEffectiveFrom: t("In force from"),
    notYetEffective: t("Not set until it is published"),
    publish: t("Publish"),
    publishVersion: t("Publish version {version}"),
    publishMessage: t(
      "From the date you choose, new letters use this version. Letters that are already being approved or were already issued keep the version they started with."
    ),
    fieldEffectiveFrom: t("In force from"),
    hintEffectiveFrom: t("Not before today."),
    errEffectiveFrom: t("Choose a date that is today or later."),
    publishedDone: t("Version published."),
    notPublished: t("Version {version} was not published. {reason}"),
    selfDraftNote: t(
      "You drafted this version, so someone else must publish it."
    ),
    immutableNote: t(
      "A published version cannot be changed. Draft a new version to change it."
    ),
    draftFrom: t("Draft a new version from this one"),
    errSelfDecision: t(
      "You drafted this version, so you cannot publish it. Ask another administrator."
    ),
    errPublishState: t("This version is no longer a draft. Reload the page."),
    errVersionOrder: t(
      "A newer version was already published. Draft a new version instead."
    ),
    polTitle: t("Approval flow"),
    polDescription: t(
      "Which steps a duty letter goes through before it is approved, for each organization level."
    ),
    polDenied: t("You do not have permission to view the approval flow."),
    polLoadFailed: t(
      "The approval flow could not be loaded right now. Please try again later."
    ),
    polIntro: t(
      "Each organization level has its own approval flow. A published version cannot be changed: to change the steps, draft a new version. Duty letters that were already submitted keep the version they were submitted with."
    ),
    polHeading: t("Versions of the approval flow"),
    polCaption: t("Approval flow versions by organization level"),
    polEmpty: t("No approval flow versions yet. Draft the first one below."),
    colSteps: t("Steps"),
    stepLine: t("{no}. {role}, {unit}, {condition}"),
    stepFinal: t("final approver"),
    stepWait: t("waits at most {days} working days"),
    unitOwn: t("own unit"),
    unitParent: t("parent unit"),
    unitInstitution: t("whole institution"),
    condAlways: t("always"),
    condHasCost: t("when the letter has costs"),
    condFromSubunit: t("when it comes from a sub-unit"),
    polFormLegend: t("Draft a new version"),
    polFormHint: t(
      "The new version is saved as a draft. Another administrator publishes it."
    ),
    stepLegend: t("Step {no}"),
    finalLegend: t("Final step"),
    finalHint: t(
      "The last step is always decided by the final approver and always applies."
    ),
    fieldStepRole: t("Office held"),
    fieldStepUnit: t("Organizational unit"),
    fieldStepCondition: t("Applies"),
    fieldStepWait: t("Working days before it is marked late"),
    hintStepWait: t("Leave empty to use the default."),
    addStep: t("Add a step"),
    removeStep: t("Remove step {no}"),
    savePolicy: t("Save draft"),
    savedPolicy: t("Draft saved."),
    errWait: t("Enter a whole number of days, 1 or more."),
    errFinalStep: t(
      "The last step must be the final approver and must always apply."
    ),
    errTooManySteps: t("A flow takes at most {max} steps."),
    tplTitle: t("Letter templates"),
    tplDescription: t(
      "The structure of duty letters and travel orders, and the regulation each follows."
    ),
    tplDenied: t("You do not have permission to view the letter templates."),
    tplLoadFailed: t(
      "The letter templates could not be loaded right now. Please try again later."
    ),
    tplIntro: t(
      "A template is a list of structured blocks. A published version cannot be changed: to change the letter, draft a new version. Letters that were already issued keep the version they were issued with."
    ),
    tplHeading: t("Versions of the letter templates"),
    tplCaption: t("Letter template versions"),
    tplEmpty: t("No letter templates yet. Draft the first one below."),
    colType: t("Letter"),
    colLegalBasis: t("Legal basis"),
    colSigner: t("Signer's title"),
    colBlocks: t("Structure"),
    docSt: t("Duty letter (ST)"),
    docSpd: t("Travel order (SPD)"),
    noSignerTitle: t("None"),
    blockLetterhead: t("Letterhead"),
    blockHeading: t("Heading"),
    blockText: t("Paragraph"),
    blockField: t("Value"),
    blockDutyForm: t("Body of the duty letter"),
    blockTravelForm: t("Form of the travel order"),
    blockMembers: t("List of executors"),
    blockDestinations: t("Destinations"),
    blockItinerary: t("Back sheet of the travel order"),
    blockInitials: t("Initials boxes"),
    blockSignature: t("Signature"),
    phDocumentNumber: t("Letter number"),
    phDocumentDate: t("Letter date"),
    phDocumentPlace: t("Place of the letter"),
    phUnitName: t("Unit name"),
    phUnitAddress: t("Unit address"),
    phBasis: t("Basis of the assignment"),
    phPurpose: t("Purpose of the assignment"),
    phLocation: t("Place of the assignment"),
    phStartsOn: t("First day of the assignment"),
    phEndsOn: t("Last day of the assignment"),
    phSignerName: t("Signer's name"),
    phSignerTitle: t("Signer's title on the letter"),
    phSignerRank: t("Signer's rank"),
    phSignerNumber: t("Signer's employee number"),
    tplFormLegend: t("Draft a new template version"),
    tplFormHint: t(
      "The new version is saved as a draft. Another administrator publishes it."
    ),
    fieldDocType: t("Letter"),
    fieldLegalBasis: t("Legal basis"),
    hintLegalBasis: t(
      "The regulation whose form the letter follows, for example its article and annex."
    ),
    fieldSignerTitle: t("Signer's title"),
    hintSignerTitle: t(
      "Travel order only: the title of the official who issues it. Leave empty for a duty letter."
    ),
    blocksLegend: t("Structure of the letter"),
    blockLegend: t("Block {no}"),
    fieldBlockKind: t("Kind of block"),
    fieldBlockText: t("Text"),
    hintBlockText: t("Plain text. Angle brackets are not allowed."),
    fieldBlockPlaceholder: t("Value placed here"),
    standardBlocks: t("Use the standard structure"),
    addBlock: t("Add a block"),
    removeBlock: t("Remove block {no}"),
    moveBlockUp: t("Move block {no} up"),
    moveBlockDown: t("Move block {no} down"),
    saveTemplate: t("Save draft"),
    savedTemplate: t("Draft saved."),
    errBlocksRequired: t("Add at least one block."),
    errBlockOtherLetter: t("This block belongs to the other kind of letter."),
    errBlockText: t(
      "Enter text for this block (at most 2000 characters, no angle brackets)."
    ),
    errBlockPlaceholder: t("Choose the value to place in this block."),
    errLegalBasis: t("Enter 3 to 160 characters."),
    errSignerSpdOnly: t("Only a travel order has a signer's title."),
    errSignerLength: t("Enter at most 80 characters."),
    loadMore: t("Load more")
  };
}
