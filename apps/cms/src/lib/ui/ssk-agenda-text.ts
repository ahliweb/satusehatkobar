/**
 * The user-visible strings of the agenda screens: UI-02 (list and calendar) and
 * UI-03 (detail), REQ-001 to REQ-004.
 *
 * Every string is an English msgid in `locales/en.po` with its Indonesian text
 * in `locales/id.po`. The screen controllers are browser modules and cannot call
 * the server translator, so each page builds this dictionary with `t()` and hands
 * it over as JSON; a test or the mock harness builds it the same way. The two
 * screens share one dictionary because they share most of their words.
 */
import type { Translator } from "../i18n/catalog";

export function buildSskAgendaText(t: Translator["t"]) {
  return {
    // ---- both screens
    loading: t("Loading…"),
    retry: t("Try again"),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    close: t("Close"),
    colStatus: t("Status"),
    colActions: t("Actions"),
    fieldUnit: t("Organizing unit"),
    fieldTitle: t("Title"),
    fieldDescription: t("Description"),
    fieldStarts: t("Starts (WIB)"),
    fieldEnds: t("Ends (WIB)"),
    fieldPlace: t("Place"),
    statusDraft: t("Draft"),
    statusProposed: t("Proposed"),
    statusConfirmed: t("Confirmed"),
    statusCancelled: t("Cancelled"),
    statusCompleted: t("Completed"),
    returnedMark: t("Returned"),
    errSummary: t("Check the marked fields."),
    errRequired: t("Fill in this field."),
    errTitleLength: t("Enter 3 to 200 characters."),
    errDescriptionLength: t("Enter at most 2000 characters."),
    errLocationLength: t("Enter 2 to 200 characters."),
    errDateTime: t("Enter a valid date and time."),
    errEndBeforeStart: t("The end must be after the start."),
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
      "This request was already sent with different content. Reload and try again."
    ),
    errStale: t(
      "The agenda changed since you opened it. It was reloaded; check it and try again."
    ),
    unitsError: t(
      "The units could not be loaded. Reload the page to choose one."
    ),
    unitPlaceholder: t("Choose a unit"),
    noUnit: t(
      "You are not registered as working in an active unit today, so you cannot plan an agenda yet. Ask the personnel division to record where you work. If that is recorded, ask the administrator of your institution to check how the unit is registered."
    ),
    hintDescription: t(
      "No personal data: no names, phone numbers or patient details."
    ),

    // ---- UI-02: the list and the calendar
    listTitle: t("Agendas"),
    listDescription: t(
      "Plan the activities of your unit, propose them to your unit head and find them again."
    ),
    listDenied: t("You are not allowed to view agendas."),
    listLoadFailed: t(
      "Agendas could not be loaded right now. Please try again later."
    ),
    listIntro: t(
      "The agendas of your unit. A confirmed agenda is the basis for a duty order."
    ),
    headingMonth: t("Agendas of {month}"),
    headingAll: t("All agendas"),
    filterLegend: t("Find agendas"),
    fieldSearch: t("Search title or place"),
    fieldStatusFilter: t("Status"),
    optionAllStatuses: t("All statuses"),
    searchButton: t("Search"),
    clearSearch: t("Clear search"),
    prevMonth: t("Previous month"),
    nextMonth: t("Next month"),
    thisMonth: t("This month"),
    showAllDates: t("Show all dates"),
    showByMonth: t("Show by month"),
    calCaption: t("Calendar of {month}: days that have agendas"),
    calDay: t("{day}: {count} agendas"),
    calDayFilter: t("Showing the agendas of {day}."),
    calClearDay: t("Show the whole period"),
    calMore: t(
      "The calendar counts the agendas loaded so far. Load more to complete it."
    ),
    dayMon: t("Mon"),
    dayTue: t("Tue"),
    dayWed: t("Wed"),
    dayThu: t("Thu"),
    dayFri: t("Fri"),
    daySat: t("Sat"),
    daySun: t("Sun"),
    tableCaption: t("Agendas in the selected period"),
    colTitle: t("Title"),
    colUnit: t("Organizing unit"),
    colWhen: t("Time of the activity"),
    colPlace: t("Place"),
    openAgendaLabel: t("Open {title}"),
    loadMore: t("Load more"),
    listEmpty: t("There are no agendas yet."),
    listEmptyCreate: t("Use the form below to plan the first one."),
    listNoResults: t("No agenda matches your search."),
    listNoResultsPeriod: t("There is no agenda in this period."),
    listError: t("The agendas could not be loaded."),
    formLegend: t("Plan an agenda"),
    formHint: t(
      "An agenda starts as a draft that only you can change. Propose it to your unit head to have it confirmed."
    ),
    saveAgenda: t("Save as draft"),
    savedAgenda: t("The agenda was saved as a draft."),

    // ---- UI-03: the detail
    detailTitle: t("Agenda detail"),
    detailDescription: t("See where an agenda stands and what comes next."),
    detailDenied: t("You are not allowed to view this agenda."),
    detailLoadFailed: t(
      "The agenda could not be loaded right now. Please try again later."
    ),
    backToList: t("Back to the agendas"),
    activeOrders: t("Active duty orders: {count}"),
    noDescription: t("No description."),
    noteDraft: t("A draft can be changed. Propose it when it is ready."),
    noteProposed: t(
      "Waiting for an officer of the unit to confirm or return it."
    ),
    noteConfirmed: t("Confirmed. A duty order can now be created from it."),
    noteCancelled: t("Cancelled. A cancelled agenda no longer changes."),
    noteCompleted: t("Completed. A completed agenda no longer changes."),
    noteSelfConfirm: t(
      "You created this agenda, so another officer of the unit confirms it."
    ),
    noteNotOfficer: t(
      "Only an authorized officer of {unit} can decide on this agenda."
    ),
    noteOtherUnit: t(
      "You do not work in {unit}, so its own staff create the duty order from this agenda."
    ),
    noteUnitInactive: t(
      "{unit} is no longer active, so no new duty order can be created for it. If the activity goes ahead, plan it in a unit that is still active."
    ),
    returnedByOfficer: t("Returned by an officer of the unit on {when}."),
    returnedByCreator: t("Returned by its author on {when}."),
    cancelledByOfficer: t("Cancelled by an officer of the unit on {when}."),
    cancelledByCreator: t("Cancelled by its author on {when}."),
    reasonGiven: t("Reason: {reason}"),
    actEdit: t("Edit draft"),
    actPropose: t("Propose to the unit head"),
    actConfirm: t("Confirm agenda"),
    actReturn: t("Return for changes"),
    actCancel: t("Cancel agenda"),
    actCreateDutyOrder: t("Create duty order"),
    editLegend: t("Edit the draft"),
    saveDraft: t("Save the draft"),
    cancelEdit: t("Discard changes"),
    savedDraft: t("The draft was saved."),
    reasonReturnTitle: t("Return the agenda"),
    reasonCancelTitle: t("Cancel the agenda"),
    reasonReturnMessage: t(
      "The reason goes back with the agenda so its author can fix it."
    ),
    reasonCancelMessage: t("The reason is kept with the agenda."),
    fieldReason: t("Reason"),
    hintReason: t("At least 10 characters."),
    errReason: t("Enter a reason of 10 to 1000 characters."),
    confirmReturn: t("Return the agenda"),
    confirmCancel: t("Cancel the agenda"),
    doneProposed: t("The agenda was proposed to the unit head."),
    doneConfirmed: t("The agenda is confirmed."),
    doneReturned: t("The agenda was returned as a draft."),
    doneCancelled: t("The agenda was cancelled."),
    notReturned: t("The agenda was not returned. {reason}"),
    notCancelled: t("The agenda was not cancelled. {reason}"),
    errSelfDecision: t(
      "You cannot confirm an agenda you created. Ask another authorized officer of this unit to confirm it."
    ),
    errNotOfficeHolder: t(
      "You do not currently hold an office in this unit, so you cannot confirm its agenda."
    ),
    errActiveOrders: t(
      "This agenda still has active duty orders ({codes}). Resolve them first."
    ),
    errActiveOrdersNoCode: t(
      "This agenda still has active duty orders. Resolve them first."
    )
  };
}

export type SskAgendaText = ReturnType<typeof buildSskAgendaText>;
export type SskAgendaTextKey = keyof SskAgendaText;
