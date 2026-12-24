/**
 * The user-visible strings of the unit and office holder screen (UI-10).
 *
 * Every string is an English msgid in `locales/en.po` with its Indonesian text
 * in `locales/id.po`. The screen controller is a browser module and cannot call
 * the server translator, so the page builds this dictionary with `t()` and
 * hands it over as JSON; a test or the mock harness builds it the same way.
 */
import type { Translator } from "../i18n/catalog";

export type SskUiTextKey =
  | "unitsHeading"
  | "holdersHeading"
  | "areasHeading"
  | "colName"
  | "colKind"
  | "colLevel"
  | "colLetterCode"
  | "colParent"
  | "colStatus"
  | "colActions"
  | "colRole"
  | "colUnit"
  | "colHolder"
  | "colCapacity"
  | "colDecree"
  | "colPeriod"
  | "colVillageCode"
  | "colVillage"
  | "noParent"
  | "statusActive"
  | "statusInactive"
  | "loading"
  | "pasteCleaned"
  | "loadError"
  | "retry"
  | "denied"
  | "loadMore"
  | "unitsEmpty"
  | "holdersEmpty"
  | "unitsCaption"
  | "holdersCaption"
  | "villagesCaption"
  | "formCreateUnit"
  | "formEditUnit"
  | "fieldOffice"
  | "hintOffice"
  | "fieldKind"
  | "fieldLevel"
  | "fieldLetterCode"
  | "hintLetterCode"
  | "fieldAddress"
  | "fieldContact"
  | "fieldStatus"
  | "saveUnit"
  | "edit"
  | "cancel"
  | "saving"
  | "errSummary"
  | "errRequired"
  | "errFormat"
  | "errDuplicateCode"
  | "errParentNotAllowed"
  | "errStale"
  | "errUnitReloaded"
  | "errAreasReloaded"
  | "errAccessDenied"
  | "errSecondFactor"
  | "errRate"
  | "errGeneric"
  | "errNotFound"
  | "errStepUp"
  | "errHolderOverlap"
  | "errAreaTaken"
  | "errOutsideParent"
  | "errReasonShort"
  | "savedUnit"
  | "savedHolder"
  | "revokedHolder"
  | "notRevoked"
  | "savedAreas"
  | "filterUnit"
  | "allUnits"
  | "formAssign"
  | "fieldHolderUnit"
  | "fieldRole"
  | "fieldUser"
  | "hintUser"
  | "fieldCapacity"
  | "fieldDecree"
  | "fieldFrom"
  | "fieldTo"
  | "hintTo"
  | "assign"
  | "revoke"
  | "revokeTitle"
  | "revokeReason"
  | "hintRevokeReason"
  | "capDefinitive"
  | "capActingVacant"
  | "capActingAbsent"
  | "holderInForce"
  | "holderNotStarted"
  | "holderEnded"
  | "holderRevoked"
  | "holderRevokedOn"
  | "untilFurtherNotice"
  | "periodRange"
  | "roleUnitHead"
  | "roleSecretary"
  | "roleAdminHead"
  | "roleFinanceVerifier"
  | "roleFinalApprover"
  | "roleCommitmentOfficer"
  | "areasPick"
  | "areasUnit"
  | "areasEmpty"
  | "fieldVillages"
  | "hintVillages"
  | "saveAreas"
  | "areaButton"
  | "kindDinas"
  | "kindSekretariat"
  | "kindSubbagian"
  | "kindBidang"
  | "kindPuskesmas"
  | "kindTuPuskesmas"
  | "kindKlaster"
  | "kindPustu"
  | "kindPoskesdes"
  | "kindRumahSakit"
  | "kindSubbagianTuRs"
  | "kindSeksiRs"
  | "kindInstalasiFarmasi"
  | "kindLab"
  | "kindSubbagianTuUptd"
  | "levelDinas"
  | "levelPuskesmas"
  | "levelRumahSakit"
  | "levelUptd"
  | "navUnits"
  | "chooseUnit"
  | "fieldOfficeSearch"
  | "officePick"
  | "officeNone"
  | "officeOption"
  | "officeOptionUnder"
  | "fieldUserSearch"
  | "userPick"
  | "userNone"
  | "userTooShort"
  | "searching"
  | "pickerError"
  | "stepUpTitle"
  | "stepUpMessage"
  | "stepUpCode"
  | "stepUpConfirm"
  | "errStepUpFailed"
  | "errStepUpNotActive"
  | "errStepUpLocked"
  | "errStepUpCancelled"
  | "errUnitConflict"
  | "errTermEnded"
  | "errStateConflict"
  | "errOutsideParentUsed"
  | "errIdempotency";

export type SskUiText = Readonly<Record<SskUiTextKey, string>>;

export function buildSskUiText(t: Translator["t"]): SskUiText {
  return {
    unitsHeading: t("Units"),
    holdersHeading: t("Office holders"),
    areasHeading: t("Work area"),
    colName: t("Name"),
    colKind: t("Unit kind"),
    colLevel: t("Organization level"),
    colLetterCode: t("Letter code"),
    colParent: t("Parent unit"),
    colStatus: t("Status"),
    colActions: t("Actions"),
    colRole: t("Office held"),
    colUnit: t("Organizational unit"),
    colHolder: t("Holder"),
    colCapacity: t("Capacity"),
    colDecree: t("Decree reference"),
    colPeriod: t("In force"),
    colVillageCode: t("Village code"),
    colVillage: t("Village"),
    noParent: t("None (top unit)"),
    statusActive: t("Active"),
    statusInactive: t("Inactive"),
    loading: t("Loading…"),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    loadError: t("The data could not be loaded."),
    retry: t("Try again"),
    denied: t("You are not allowed to view this data."),
    loadMore: t("Load more"),
    unitsEmpty: t("No units yet. Register the first unit below."),
    holdersEmpty: t("No office holders for this selection."),
    unitsCaption: t("Units and their hierarchy"),
    holdersCaption: t("Office holders with effective dates"),
    villagesCaption: t("Villages in the work area"),
    formCreateUnit: t("Register a unit"),
    formEditUnit: t("Change a unit"),
    fieldOffice: t("Office"),
    hintOffice: t(
      "Only offices that are not units yet are listed. The unit's name and its parent follow the office you choose."
    ),
    fieldKind: t("Unit kind"),
    fieldLevel: t("Organization level"),
    fieldLetterCode: t("Letter code"),
    hintLetterCode: t(
      "Capital letters, digits and hyphens, 2 to 20 characters."
    ),
    fieldAddress: t("Letterhead address (optional)"),
    fieldContact: t("Letterhead contact (optional)"),
    fieldStatus: t("Status"),
    saveUnit: t("Save unit"),
    edit: t("Edit"),
    cancel: t("Cancel"),
    saving: t("Saving…"),
    errSummary: t("Check the marked fields."),
    errRequired: t("Fill in this field."),
    errFormat: t("This value is not in the expected format."),
    errDuplicateCode: t("This letter code is already used by another unit."),
    errParentNotAllowed: t(
      "This kind of unit cannot sit under that parent. Allowed parent kinds: {kinds}."
    ),
    errStale: t("The data has changed. Reload and try again."),
    errUnitReloaded: t(
      "This unit changed since you opened it. It was reloaded; check it and try again."
    ),
    errAreasReloaded: t(
      "This work area changed since you opened it. It was reloaded; check it and try again."
    ),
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
    errHolderOverlap: t("A definitive holder already serves in that period."),
    errAreaTaken: t("Village {village} is already the work area of {unit}."),
    errOutsideParent: t(
      "Village {village} is outside the work area of the parent health center."
    ),
    errReasonShort: t("Write a reason of at least 10 characters."),
    savedUnit: t("The unit was saved."),
    savedHolder: t("The office holder was set."),
    revokedHolder: t("The term was ended."),
    notRevoked: t("The term of {holder} was not ended. {reason}"),
    savedAreas: t("The work area was saved."),
    filterUnit: t("Show office holders of"),
    allUnits: t("All units"),
    formAssign: t("Set an office holder"),
    fieldHolderUnit: t("Organizational unit"),
    fieldRole: t("Office held"),
    fieldUser: t("Account of the holder"),
    hintUser: t(
      "Type at least 2 letters of the name, then choose the login account that will receive the approval queue."
    ),
    fieldCapacity: t("Capacity"),
    fieldDecree: t("Decree reference"),
    fieldFrom: t("From (date)"),
    fieldTo: t("Until (date, last day)"),
    hintTo: t("Required for Plt and Plh."),
    assign: t("Set holder"),
    revoke: t("End term"),
    revokeTitle: t("End the term of {holder}?"),
    revokeReason: t("Reason (at least 10 characters)"),
    hintRevokeReason: t("The reason is shown in the table of office holders."),
    capDefinitive: t("Definitive"),
    capActingVacant: t("Plt, post vacant"),
    capActingAbsent: t("Plh, holder absent"),
    holderInForce: t("In force"),
    holderNotStarted: t("Not started"),
    holderEnded: t("Ended"),
    holderRevoked: t("Ended early"),
    holderRevokedOn: t("Ended on {day}. Reason: {reason}"),
    untilFurtherNotice: t("until further notice"),
    periodRange: t("{from} to {to}"),
    roleUnitHead: t("Unit head"),
    roleSecretary: t("Secretary"),
    roleAdminHead: t("Head of administration"),
    roleFinanceVerifier: t("Finance verifier"),
    roleFinalApprover: t("Final approver"),
    roleCommitmentOfficer: t("Commitment officer"),
    areasPick: t("Choose a unit to see or set its villages."),
    areasUnit: t("Organizational unit"),
    areasEmpty: t("This unit has no villages yet."),
    fieldVillages: t("Village codes (one per line)"),
    hintVillages: t(
      "Format 00.00.00.0000, at most 100. Saving replaces the whole list."
    ),
    saveAreas: t("Save work area"),
    areaButton: t("Work area"),
    kindDinas: t("Health office"),
    kindSekretariat: t("Secretariat"),
    kindSubbagian: t("Sub-division"),
    kindBidang: t("Division"),
    kindPuskesmas: t("Health center"),
    kindTuPuskesmas: t("Health center administration"),
    kindKlaster: t("Cluster"),
    kindPustu: t("Auxiliary health center"),
    kindPoskesdes: t("Village health post"),
    kindRumahSakit: t("Hospital"),
    kindSubbagianTuRs: t("Hospital administration sub-division"),
    kindSeksiRs: t("Hospital section"),
    kindInstalasiFarmasi: t("Pharmacy installation"),
    kindLab: t("Health laboratory"),
    kindSubbagianTuUptd: t("Technical unit administration sub-division"),
    levelDinas: t("Health office"),
    levelPuskesmas: t("Health center"),
    levelRumahSakit: t("Hospital"),
    levelUptd: t("Technical implementation unit"),
    navUnits: t("Units and office holders"),
    chooseUnit: t("Choose a unit"),
    fieldOfficeSearch: t("Find an office"),
    officePick: t("Choose an office"),
    officeNone: t(
      "No office matches. Offices that are already units are not listed."
    ),
    officeOption: t("{name} ({code})"),
    officeOptionUnder: t("{name} ({code}), under {parent}"),
    fieldUserSearch: t("Find an account"),
    userPick: t("Choose an account"),
    userNone: t("No account matches."),
    userTooShort: t("Type at least 2 letters to search."),
    searching: t("Searching…"),
    pickerError: t("The search could not be done. Try again."),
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
    errUnitConflict: t(
      "This office is already registered as a unit, or the offices above it loop back on themselves."
    ),
    errTermEnded: t("This term has already ended."),
    errStateConflict: t(
      "The request conflicts with the current state. Reload and check."
    ),
    errOutsideParentUsed: t(
      "A unit below this health center still serves village {village}. Remove it there first."
    ),
    errIdempotency: t(
      "This request key was already used for a different request. Reload and try again."
    )
  };
}
