/**
 * The user-visible strings of screen UI-25, the shared list of funding sources and
 * account codes (REQ-079). Every string is an English msgid in `locales/en.po` with
 * its Indonesian text in `locales/id.po`; the page builds this dictionary with `t()`
 * and hands it to the browser module as JSON, as `ssk-staff-position-text.ts` does.
 */
import type { Translator } from "../i18n/catalog";

export function buildSskBudgetCodeText(t: Translator["t"]) {
  return {
    loading: t("Loading…"),
    loadError: t("The data could not be loaded."),
    retry: t("Try again"),
    denied: t("You are not allowed to view this data."),
    pasteCleaned: t("Invisible characters cleaned from the pasted text: {n}."),
    filledBy: t(
      "The administrator of the health office fills this list. If your institution needs another funding source, ask that administrator to add it."
    ),
    noGrant: t(
      "Your role fills this list, but your account has not been given that permission yet. Ask the tenant administrator for it."
    ),
    add: t("Add entry"),

    // ---- the two lists
    fundingSource: t("Funding source"),
    accountCode: t("Account code"),
    colCode: t("Code"),
    colName: t("Explanation of the code"),
    colStatus: t("Status"),
    colActions: t("Actions"),
    statusActive: t("Active"),
    statusInactive: t("Not active"),
    change: t("Change entry"),
    emptyFunding: t("No funding source yet."),
    emptyFundingFill: t("No funding source yet. Add the first one."),
    emptyAccount: t("No account code yet."),
    emptyAccountFill: t("No account code yet. Add the first one."),

    // ---- the two forms
    changeTitle: t("Change the entry"),
    fieldKind: t("Kind"),
    hintCode: t(
      "At most 80 characters, an account code 40. It cannot be changed later."
    ),
    save: t("Save"),
    cancel: t("Cancel"),
    saved: t("Entry {code} was saved."),
    notSaved: t("Entry {code} was not saved. {reason}"),
    errSummary: t("Check the marked fields."),
    errCode: t("Enter the code."),
    errAccountLength: t("An account code has at most 40 characters."),
    errName: t("Enter the explanation."),
    errDuplicate: t("This code is already on the list."),
    errActiveTwin: t(
      "The same code is active in another letter case. Deactivate that entry first."
    ),
    errFull: t("The list of this kind already holds 500 entries."),
    errAccessDenied: t(
      "Only the administrator of the health office fills this list."
    ),
    errSecondFactor: t(
      "This action needs two-factor authentication. Set it up under My account, then try again."
    ),
    errRate: t("Too many requests. Try again shortly."),
    errIdempotency: t(
      "This request key was already used for a different request. Reload and try again."
    ),
    errStale: t("The data has changed. Reload and try again."),
    errReloaded: t(
      "This entry changed since you opened it. It was reloaded; check it and try again."
    ),
    errNotFound: t("This record was not found."),
    errGeneric: t("The change could not be saved. Try again.")
  };
}

export type SskBudgetCodeText = ReturnType<typeof buildSskBudgetCodeText>;
