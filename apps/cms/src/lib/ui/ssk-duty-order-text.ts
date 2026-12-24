/**
 * The user-visible strings of the duty order draft screens: UI-04 (list), the
 * form that starts a draft, and UI-05/UI-06 (the wizard and the detail), REQ-005
 * to REQ-010, REQ-034, REQ-035 and REQ-051.
 *
 * Every string is an English msgid in `locales/en.po` with its Indonesian text
 * in `locales/id.po`. The screen controllers are browser modules and cannot call
 * the server translator, so each page builds this dictionary with `t()` and hands
 * it over as JSON; a test or the mock harness builds it the same way. The three
 * screens share one dictionary because they share most of their words.
 */
import type { Translator } from "../i18n/catalog";

export function buildSskDutyOrderText(t: Translator["t"]) {
  return {
    // ---- shared
    loading: t("Loading…"),
    retry: t("Try again"),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    colStatus: t("Status"),
    colName: t("Name"),
    colNip: t("NIP"),
    colRank: t("Rank and grade"),
    colPosition: t("Job position"),
    colUnit: t("Employee unit"),
    colLead: t("Team lead"),
    colActions: t("Actions"),
    fieldUnit: t("Organizing unit"),
    fieldTitle: t("Title"),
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
    errRequired: t("Fill in this field."),
    errTitleLength: t("Enter 3 to 200 characters."),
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
      "The duty order changed since you opened it. It was reloaded; check it and try again."
    ),
    errValidation: t("Check the marked fields."),
    unitsError: t(
      "The units could not be loaded. Reload the page to choose one."
    ),
    unitPlaceholder: t("Choose a unit"),
    noUnit: t(
      "You are not registered as working in an active unit today, so you cannot create a duty order yet. Ask the personnel division to record where you work. If that is recorded, ask the administrator of your institution to check how the unit is registered."
    ),

    // ---- UI-04: the list
    listTitle: t("Duty orders"),
    listDescription: t(
      "Find your duty orders, see who holds them now and start a new one."
    ),
    listDenied: t("You are not allowed to view duty orders."),
    listLoadFailed: t(
      "Duty orders could not be loaded right now. Please try again later."
    ),
    listIntro: t("The duty orders you can see, newest first."),
    filterLegend: t("Find duty orders"),
    fieldSearch: t("Search title or tracking code"),
    fieldStatusFilter: t("Status"),
    optionAllStatuses: t("All statuses"),
    mineOnly: t("Only the duty orders I created or carry out"),
    searchButton: t("Search"),
    clearSearch: t("Clear search"),
    createOrder: t("Create duty order"),
    tableCaption: t("Duty orders"),
    colCode: t("Tracking code"),
    colTitle: t("Title"),
    colPeriod: t("Period"),
    agendaPeriod: t("Agenda dates"),
    colMembers: t("Number of members"),
    colCost: t("Cost"),
    colHolder: t("Now with"),
    noHolder: t("No one"),
    holderAuthor: t("Its author"),
    holderOperator: t("Letter operator"),
    loadMore: t("Load more"),
    listEmpty: t("There are no duty orders yet."),
    listNoResults: t("No duty order matches your search."),
    listError: t("The duty orders could not be loaded."),

    // ---- the form that starts a draft
    newTitle: t("Create duty order"),
    newDescription: t(
      "Start a duty order as a draft from a confirmed agenda, or without an agenda."
    ),
    newDenied: t("You are not allowed to create a duty order."),
    newLoadFailed: t(
      "The form could not be loaded right now. Please try again later."
    ),
    newLegend: t("Start a duty order"),
    newFromAgendaHint: t(
      "The draft copies the title, time and place of this agenda. A later change to the agenda does not change the duty order."
    ),
    newNoAgendaHint: t(
      "A duty order without an agenda needs its own title, and its basis is asked in the next step."
    ),
    agendaSummary: t("From the agenda"),
    agendaWhen: t("Time of the activity"),
    agendaPlace: t("Place"),
    agendaLoadFailed: t(
      "The agenda could not be loaded, so a duty order cannot be started from it."
    ),
    hintTitleFromAgenda: t("Leave empty to use the title of the agenda."),
    errTitleNoAgenda: t(
      "Enter a title of 3 to 200 characters: there is no agenda to take it from."
    ),
    errAgendaNotConfirmed: t(
      "The agenda must be confirmed before a duty order is created from it."
    ),
    errAgendaOtherUnit: t(
      "You do not work in {unit}, so its own staff create the duty order from this agenda."
    ),
    errAgendaUnitInactive: t(
      "{unit} is no longer active, so no new duty order can be created for it. If the activity goes ahead, plan it in a unit that is still active."
    ),
    createDraft: t("Create the draft"),

    // ---- UI-05 and UI-06: the wizard and the detail
    detailTitle: t("Duty order"),
    detailDescription: t(
      "Fill in a duty order step by step, or see where a submitted one stands."
    ),
    detailDenied: t("You are not allowed to view this duty order."),
    detailLoadFailed: t(
      "The duty order could not be loaded right now. Please try again later."
    ),
    backToList: t("Back to the duty orders"),
    stepsLabel: t("Steps of the duty order"),
    stepBasics: t("Basis and period"),
    stepMembers: t("Duty order members"),
    stepDestinations: t("Destinations"),
    stepCosts: t("Costs"),
    stepReview: t("Check and submit"),
    stepOf: t("Step {n} of {total}: {name}"),
    back: t("Back"),
    saveContinue: t("Save and continue"),
    continueNext: t("Continue"),
    codeLabel: t("Tracking code"),
    roundLabel: t("Round {n}"),
    withRole: t("Now with: {role}"),
    withRoleSince: t("Now with: {role}, since {when}"),
    withNameSince: t("Now with: {role} ({name}), since {when}"),
    returnedBy: t("Returned by {role} on {when}."),
    rejectedBy: t("Rejected by {role} on {when}."),
    cancelledBy: t("Cancelled by its author on {when}."),
    revokedBy: t("Revoked by {role} on {when}."),
    reasonGiven: t("Reason: {reason}"),
    reasonUnknown: t(
      "The reason could not be loaded right now. Reload this page to read it."
    ),
    noteDraft: t("A draft can be changed until it is submitted."),
    noteReturned: t(
      "This duty order was returned for changes. Fix it and submit it again."
    ),
    noteReadOnly: t(
      "This duty order can no longer be changed here. Its status is {status}."
    ),
    noteNoUpdate: t("You can read this duty order but not change it."),
    noteNotAuthor: t("Only its author can change this duty order."),
    fromAgenda: t("This duty order comes from an agenda."),
    noAgenda: t("This duty order has no agenda, so it needs a basis."),

    // step 1
    fieldTask: t("Task of the duty order"),
    hintTask: t("What the members are to do. No personal data."),
    fieldBasis: t("Basis of the assignment"),
    hintBasisNoAgenda: t(
      "Required before submission, because this duty order has no agenda."
    ),
    hintBasisAgenda: t("Optional: the duty order comes from an agenda."),
    fieldStartsOn: t("Starts on"),
    fieldEndsOn: t("Ends on"),
    errTaskLength: t("Enter 3 to 4000 characters."),
    errBasisLength: t("Enter at most 1000 characters."),
    errDate: t("Enter a valid date."),
    errEndBeforeStart: t("The end date must not be before the start date."),
    savedBasics: t("The basis and period were saved."),
    noTask: t("No task yet."),
    noBasis: t("No basis."),

    // step 2
    membersLegend: t("Duty order members"),
    staffLegend: t("Find an employee"),
    fieldStaffSearch: t("Name of the employee"),
    hintStaff: t(
      "The NIP is shown with only its last four characters. The position that applies on the day of submission is saved with the duty order."
    ),
    searchStaffButton: t("Search employees"),
    staffEmpty: t("No employee matches."),
    staffError: t("The employees could not be loaded."),
    staffResultsCaption: t("Employees found"),
    addMember: t("Add"),
    addMemberLabel: t("Add {name}"),
    removeMember: t("Remove"),
    removeMemberLabel: t("Remove {name}"),
    makeLead: t("Make lead"),
    isLead: t("Team lead"),
    membersCaption: t("Members of the duty order"),
    noMembers: t("No member yet. Find an employee above and add them."),
    noMembersYet: t("No member yet."),
    alreadyMember: t("{name} is already a member."),
    membersLimit: t("A duty order has at most 100 members."),
    errMembersRequired: t("Choose at least one member."),
    errMemberGone: t("Can no longer be chosen. Take this person off the list."),
    savedMembers: t("The members were saved."),

    // step 3
    destinationsLegend: t("Destinations"),
    destinationHint: t(
      "In the order of the journey. Every date must fall inside the period of the duty order."
    ),
    destinationRow: t("Destination {n}"),
    fieldPlace: t("Place"),
    fieldArrive: t("Arrives on"),
    fieldLeave: t("Leaves on"),
    addDestination: t("Add a destination"),
    removeDestination: t("Remove destination {n}"),
    errPlaceLength: t("Enter 2 to 200 characters."),
    errLeaveBeforeArrive: t("The leaving date must not be before the arrival."),
    errOutsideRange: t(
      "The date must be inside the period of the duty order ({from} to {to})."
    ),
    errDestinationsRequired: t("Add at least one destination."),
    noDestinationsYet: t("No destination yet."),
    savedDestinations: t("The destinations were saved."),
    destinationsLimit: t("A duty order has at most 30 destinations."),

    // step 4
    costsLegend: t("Costs"),
    costsIntro: t(
      "Add a line for each cost. The amounts and the total are computed by the server when you save."
    ),
    costsHasCostNoAmount: t(
      "This duty order has cost. The amounts are shown only to the people who work with them."
    ),
    costsNoCostNote: t("This duty order has no cost."),
    costsDenied: t("You are not allowed to see the costs of this duty order."),
    costsLoadFailed: t("The costs could not be loaded."),
    costsEmpty: t(
      "No cost line. Without a cost line the duty order has no cost, and the departure place and the means of transport are not asked."
    ),
    costLine: t("Cost line {n}"),
    fieldComponent: t("Component"),
    componentDailyAllowance: t("Daily allowance"),
    componentTransport: t("Transport"),
    componentLodging: t("Lodging"),
    componentRepresentation: t("Representation"),
    componentOther: t("Other"),
    fieldCostMember: t("For"),
    memberShared: t("All members (shared)"),
    fieldFunding: t("Funding source"),
    fundingChoose: t("Choose a funding source"),
    fieldAccount: t("Account code (optional)"),
    accountNone: t("Not filled in"),
    codeInactive: t("{option} (not active)"),
    codeUnlisted: t("{option} (not on the list)"),
    errBudgetCode: t(
      "This code is not on the list or is no longer active. Choose one from the list."
    ),
    noFundingSource: t(
      "There is no funding source to choose yet. The administrator of the health office fills the list."
    ),
    budgetCodesDenied: t(
      "Your account may not read the list of funding sources and account codes yet, so costs cannot be entered. Ask the tenant administrator for that permission."
    ),
    budgetCodesFailed: t(
      "The list of funding sources and account codes could not be loaded. The lines already saved can still be read."
    ),
    fieldQuantity: t("Volume"),
    fieldUnitLabel: t("Unit"),
    hintUnitLabel: t("For example: day, night, time, person."),
    fieldUnitPrice: t("Unit price (Rp)"),
    colAmount: t("Amount (Rp)"),
    amountFromServer: t("Computed by the server"),
    amountPending: t("Shown after saving"),
    totalLabel: t("Total as saved (Rp)"),
    addLine: t("Add a cost line"),
    removeLine: t("Remove cost line {n}"),
    spdLegend: t("Travel order (SPD)"),
    spdHint: t("Asked because this duty order has cost lines."),
    fieldDepartFrom: t("Departs from"),
    fieldTransportMode: t("Means of transport"),
    errDecimal: t(
      "Enter a number with at most two decimals, for example 100000 or 100000,50."
    ),
    errQuantityPositive: t("The quantity must be more than zero."),
    savedCosts: t("The costs were saved."),
    costsLinesLimit: t("A duty order has at most 300 cost lines."),
    costsCaption: t("Cost lines of the duty order"),

    // step 5
    reviewLegend: t("Check before submitting"),
    reviewIntro: t(
      "Submitting sends the duty order for review. After that its content cannot be changed."
    ),
    missingTitle: t("Still missing"),
    goToStep: t("Go to this step"),
    missingNone: t("Everything required is filled in."),
    missTitle: t("The title."),
    missTask: t("The task."),
    missBasis: t(
      "The basis of the assignment (this duty order has no agenda)."
    ),
    missPeriod: t("The period."),
    missMembers: t("At least one member."),
    missMember: t(
      "{name} can no longer be a member. Take them off the list or choose someone else."
    ),
    missDestinations: t("At least one destination."),
    missDepartFrom: t("The departure place (the duty order has cost)."),
    missTransportMode: t("The means of transport (the duty order has cost)."),
    missFundingSource: t(
      "The funding source of cost line {n} is not on the list or is no longer active."
    ),
    missAccountCode: t(
      "The account code of cost line {n} is not on the list or is no longer active."
    ),
    missUnsaved: t("Changes in the step {step} are not saved."),
    longerBadge: t("Longer than its agenda"),
    longerDetail: t(
      "Agenda: {agenda}, days: {agendaDays}. This duty order: {order}, days: {orderDays}."
    ),
    conflictsLegend: t("Clashes with other duty orders"),
    conflictsHint: t(
      "A member who is on another duty order on the same dates is shown here. Two duty orders that both have cost cannot overlap."
    ),
    checkConflicts: t("Check for clashes"),
    conflictsNone: t("No clash found."),
    conflictsFailed: t("The clash check could not be run."),
    conflictBlock: t(
      "{name} is on {code} from {from} to {to}. Both duty orders have cost, so this one cannot be submitted."
    ),
    conflictWarn: t(
      "{name} is also on {code} from {from} to {to}. This is allowed, and the approver will see the warning."
    ),
    submit: t("Submit the duty order"),
    submitDisabledMissing: t("Fill in what is missing before submitting."),
    submitDisabledBlocked: t("Resolve the clash that blocks submission."),
    submitted: t("The duty order was submitted for review."),
    submittedWarnings: t(
      "It was submitted with these warnings, which the approver will see:"
    ),
    errMemberConflict: t(
      "A member is already on another duty order with cost on the same dates ({codes}). Change the members or the dates."
    ),
    errMemberConflictNoCode: t(
      "A member is already on another duty order with cost on the same dates. Change the members or the dates."
    ),
    errPolicyNotPublished: t(
      "The approval flow for this level has not been published yet. Ask the administrator."
    ),
    errNoApprover: t(
      "No official can decide one of the steps. Ask the administrator."
    ),

    // ---- S1/14: approval steps, timeline, preview, cancel, queue, review, decision and home (UI-01, UI-05 to UI-07)
    stepsTitle: t("Approval steps"),
    stepsCaption: t("The steps of this approval round"),
    colStep: t("Step"),
    colStepRole: t("Office held"),
    colStepHolder: t("Official"),
    colCapacity: t("Capacity"),
    colStepState: t("State"),
    colNote: t("Note"),
    capacityDefinitive: t("Definitive"),
    capacityActingVacant: t("Plt (acting, office vacant)"),
    capacityActingAbsent: t("Plh (acting, holder absent)"),
    noStepHolder: t("Not assigned"),
    stepWaiting: t("Waiting its turn"),
    stepOpen: t("Waiting for a decision"),
    stepApproved: t("Approved"),
    stepReturned: t("Returned"),
    stepRejected: t("Rejected"),
    stepSkipped: t("Skipped"),
    stepClosed: t("Closed"),
    skipNoCost: t(
      "The duty order has no cost, so the finance step is skipped."
    ),
    skipNotSubunit: t(
      "The duty order is not from a subunit, so this step is skipped."
    ),
    skipSameOfficer: t("The same official decides at a later step, once."),
    finalStep: t("Final approval"),
    timelineTitle: t("Timeline"),
    timelineEventsCaption: t(
      "Everything that happened to this duty order, every round"
    ),
    timelineEmpty: t("Nothing has been recorded for this duty order yet."),
    timelineFailed: t("The timeline could not be loaded right now."),
    timelineDenied: t("You are not allowed to see the timeline."),
    colWhen: t("When"),
    colWho: t("By"),
    colWhat: t("What"),
    colReason: t("Reason"),
    colRound: t("Round"),
    eventCreated: t("Created"),
    eventSubmitted: t("Submitted for review"),
    eventDecision: t("Decision"),
    eventIssued: t("Issued"),
    eventSigned: t("Signed"),
    eventRevoked: t("Revoked"),
    eventCancelled: t("Cancelled"),
    previewTitle: t("Approval steps that will apply"),
    previewIntro: t(
      "These are the steps and the officials as they stand today. They are fixed when you submit."
    ),
    previewFailed: t("The approval steps could not be loaded right now."),
    previewNoApprover: t(
      "No official can decide step {n} ({role}). Ask the administrator to appoint a replacement."
    ),
    previewLoading: t("Loading the approval steps…"),
    previewMissingPositions: t(
      "No rank and travel class in force today are recorded for the members below. If you submit now, their letters print dots there. The administrator of their institution records them under Units and office holders."
    ),
    cancelOrder: t("Cancel the duty order"),
    cancelTitle: t("Cancel this duty order"),
    cancelMessage: t(
      "Say why this duty order is cancelled. The reason stays on the record and the duty order stays readable."
    ),
    cancelConfirm: t("Cancel the duty order"),
    closeDialog: t("Close"),
    fieldReason: t("Reason"),
    hintReason: t("10 to 1000 characters."),
    errReason: t("Enter a reason of 10 to 1000 characters."),
    cancelDone: t("The duty order was cancelled. It stays readable."),
    cancelRefused: t("The duty order was not cancelled. {reason}"),
    openLetters: t("Open the letters"),
    cancelIssued: t(
      "An issued duty order cannot be cancelled. An official revokes it instead."
    ),
    queueTitle: t("Approvals"),
    queueDescription: t(
      "The duty orders that wait for your decision, and the review that comes before it."
    ),
    queueDenied: t("You are not allowed to decide on duty orders."),
    queueSecondFactor: t(
      "This screen needs two-factor authentication. Set it up under My account, then open this screen again."
    ),
    queueLoadFailed: t(
      "The approvals could not be loaded right now. Please try again later."
    ),
    queueIntro: t(
      "The duty orders that wait for your decision, the longest waiting first."
    ),
    queueEmpty: t("No duty order is waiting for your decision."),
    queueCaption: t("Duty orders waiting for your decision"),
    colOrder: t("Duty order"),
    colWaitingSince: t("Waiting since"),
    lateBadge: t("Late"),
    overlapBadge: t("Clashes with another duty order"),
    openReview: t("Review"),
    fieldQueueSearch: t("Search"),
    reviewTitle: t("Review before deciding"),
    reviewDescription: t(
      "Read the duty order as it was submitted, then approve, return or reject it."
    ),
    backToQueue: t("Back to the approvals"),
    reviewTaskGone: t(
      "This step no longer waits for you. It was decided, or the duty order was submitted again."
    ),
    reviewRound: t("Round {n}"),
    reviewWaitingFor: t("You decide step {n}: {role}."),
    reviewChanged: t("Changed since the previous round: {list}."),
    changedBadge: t("Changed since the previous round"),
    sectionBasics: t("Basis and period"),
    sectionMembers: t("Members"),
    sectionDestinations: t("Destinations"),
    sectionCosts: t("Costs"),
    decideLegend: t("Your decision"),
    decisionApprove: t("Approve"),
    decisionReturn: t("Return to the creator"),
    decisionReject: t("Reject"),
    fieldDecisionReason: t("Reason"),
    hintDecisionReason: t(
      "Required to return or reject. 10 to 1000 characters."
    ),
    sendDecision: t("Send the decision"),
    errDecisionChoose: t("Choose a decision."),
    errDecisionReason: t(
      "Enter a reason of 10 to 1000 characters to return or reject."
    ),
    decidedApproved: t("Approved. Next: {role}."),
    decidedFinal: t(
      "Approved. This was the final approval; the duty order is approved."
    ),
    decidedReturned: t(
      "Returned. The creator can read your reason and submit again."
    ),
    decidedRejected: t(
      "Rejected. The duty order ends here and its creator can read your reason."
    ),
    errStaleRound: t(
      "The duty order was submitted again since you opened it. The review was reloaded; read it again before deciding."
    ),
    errAlreadyDecided: t(
      "This step was already decided, or you already decided another step of this round."
    ),
    errSelfDecision: t(
      "You created or carry out this duty order, so you cannot decide it. Another official has to."
    ),
    errNotOfficeHolder: t("You do not hold the office of this step now."),
    homeTitle: t("Satu Sehat Kobar"),
    homeDescription: t("What waits for you today."),
    homeDenied: t("You are not allowed to see this page."),
    homeSecondFactor: t(
      "The parts of this screen that need two-factor authentication are hidden until you set it up under My account and open this screen again."
    ),
    homeLoadFailed: t(
      "Your tasks could not be loaded right now. Please try again later."
    ),
    homeTasksTitle: t("Waiting for you"),
    homeTasksCount: t("{n} waiting"),
    homeTasksCountMore: t("More than {n} waiting"),
    homeTasksNone: t("Nothing waits for you."),
    homeTasksHidden: t(
      "The duty orders that wait for your decision are not shown."
    ),
    homeTasksFailed: t(
      "The duty orders that wait for your decision could not be loaded."
    ),
    homeAgendasFailed: t("The agendas that wait for you could not be loaded."),
    homeOrdersFailed: t(
      "The duty orders to fix or to issue could not be loaded."
    ),
    homeStep: t("{code}, waits for your decision as {role} since {since}"),
    homeProposal: t("Agenda, waits for your confirmation since {since}"),
    homeReturnedAgenda: t("Agenda, sent back to you on {since}"),
    homeReturnedOrder: t("{code}, sent back to you on {since}"),
    homeApprovedOrder: t("{code}, approved on {since}, ready to issue"),
    homeCheck: t("Check"),
    homeFix: t("Fix"),
    homeIssue: t("Issue"),
    homeOpenQueue: t("Open the approvals"),

    // read-only costs
    costsReadOnlyTitle: t("Costs")
  };
}

export type SskDutyOrderText = ReturnType<typeof buildSskDutyOrderText>;
export type SskDutyOrderTextKey = keyof SskDutyOrderText;

/** Replaces `{name}` in a dictionary string. */
export function sayDutyOrder(text: SskDutyOrderText) {
  return (
    key: SskDutyOrderTextKey,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
}

export type SayDutyOrder = ReturnType<typeof sayDutyOrder>;
