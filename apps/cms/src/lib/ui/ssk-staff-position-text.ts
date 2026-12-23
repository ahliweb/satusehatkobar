/**
 * The user-visible strings of the rank and position section of screen UI-10
 * (REQ-078). Every string is an English msgid in `locales/en.po` with its Indonesian
 * text in `locales/id.po`; the page builds this dictionary with `t()` and hands it to
 * the browser module as JSON, as `ssk-master-data-text.ts` does.
 *
 * The groups named with each travel class are those of Perbup 2/2024 article 7. Who
 * decides the class of a person outside the civil service is its paragraph (2).
 */
import type { Translator } from "../i18n/catalog";

export function buildSskStaffPositionText(t: Translator["t"]) {
  return {
    heading: t("Rank and position of the employees"),
    intro: t(
      "Duty orders and travel orders print what is recorded here. Until then the rank and the travel class are printed as dots."
    ),
    loading: t("Loading…"),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    loadError: t("The data could not be loaded."),
    retry: t("Try again"),
    denied: t("You are not allowed to view this data."),
    loadMore: t("Load more"),

    // ---- the list
    fieldSearch: t("Employee name"),
    fieldRecorded: t("Recorded data"),
    showAll: t("All employees"),
    showMissing: t("Not filled in yet"),
    apply: t("Show the employees"),
    errSearch: t("Type at least 2 letters to search."),
    caption: t("Employees of your units, by name"),
    colEmployee: t("Employee"),
    colUnit: t("Employee unit"),
    colPosition: t("Position and rank"),
    colClass: t("Travel class"),
    colFrom: t("Valid since"),
    colActions: t("Actions"),
    missing: t("Not filled in yet"),
    noRank: t("No rank"),
    jobTitle: t("Personnel data: {title}"),
    otherUnit: t("Recorded for {unit}, so it is not printed."),
    upcoming: t("From {date}: {position}, class {travelClass}"),
    fillIn: t("Fill in"),
    change: t("Update"),
    emptyAll: t(
      "No employee works in your units yet. An employee appears here once the personnel data places them in a unit."
    ),
    emptyMissing: t("Every employee of your units has been filled in."),
    emptySearch: t("No employee matches."),

    // ---- the form
    formTitle: t("Rank and position of {name}"),
    fieldRank: t("Rank and grade"),
    hintRank: t(
      "For example Penata Muda, III/a. Leave it empty for an employee outside the civil service."
    ),
    fieldTitle: t("Position as printed on the letter"),
    fieldClass: t("Class of official travel"),
    classChoose: t("Choose a class"),
    classA: t("A: state officials, heads of the regional council"),
    classB: t("B: echelon II, members of the regional council"),
    classC: t("C: echelon III and IV, other civil servants, PPPK"),
    hintClass: t(
      "Perbup 2/2024 article 7. For an employee outside the civil service the budget holder (PA/KPA) decides."
    ),
    fieldFrom: t("Effective from"),
    hintFrom: t(
      "Used by letters submitted from this day on. A day in the future is allowed."
    ),
    hintCurrent: t(
      "What is recorded now is valid since {date}. Enter that day to correct a mistake in it."
    ),
    hintUpcoming: t(
      "Already recorded from {date}: {position}, class {travelClass}. Enter that day to replace it."
    ),
    save: t("Save"),
    cancel: t("Cancel"),
    saved: t("The position of {name} was saved."),
    savedLater: t("The position of {name} was saved. It is valid from {date}."),
    notSaved: t("The position of {name} was not saved. {reason}"),
    errSummary: t("Check the marked fields."),
    errTitle: t("Enter the position."),
    errClass: t("Choose a travel class."),
    errDay: t("Enter a date."),
    errEmployee: t(
      "This employee no longer works in one of your units. Close this form and show the employees again."
    ),
    errAccessDenied: t("You are not allowed to do this."),
    errSecondFactor: t(
      "This action needs two-factor authentication. Set it up under My account, then try again."
    ),
    errRate: t("Too many requests. Try again shortly."),
    errIdempotency: t(
      "This request key was already used for a different request. Reload and try again."
    ),
    errGeneric: t("The change could not be saved. Try again.")
  };
}

export type SskStaffPositionText = ReturnType<typeof buildSskStaffPositionText>;
