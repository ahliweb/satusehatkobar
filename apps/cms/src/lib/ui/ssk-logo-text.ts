/**
 * The user-visible strings of the letterhead logo section of screen UI-10 (REQ-080).
 * Every string is an English msgid in `locales/en.po` with its Indonesian text in
 * `locales/id.po`; the page builds this dictionary with `t()` and hands it to the
 * browser module as JSON, as `ssk-staff-position-text.ts` does.
 */
import type { Translator } from "../i18n/catalog";

export function buildSskLogoText(t: Translator["t"]) {
  return {
    heading: t("Letterhead logos"),
    intro: t(
      "Printed on duty orders and travel orders issued after a logo is saved. Letters already issued do not change."
    ),
    loading: t("Loading…"),
    loadError: t("The data could not be loaded."),
    retry: t("Try again"),
    denied: t("You are not allowed to view this data."),

    // ---- the list
    caption: t("Places on the letterhead"),
    colPlace: t("Place on the letterhead"),
    colLogo: t("Logo"),
    colActions: t("Actions"),
    regionLogo: t("Region logo"),
    unitLogo: t("Logo of {unit}"),
    regionWhere: t("Left, on the letters of every institution"),
    unitWhere: t("Right, on the letters of this institution"),
    none: t("None yet"),
    meta: t("{type}, {width} x {height} pixels, uploaded {date}"),
    upload: t("Upload"),
    replace: t("Replace"),
    remove: t("Take off"),
    regionManaged: t("Managed by the health office administrator"),
    unitManaged: t("Managed by the administrator of this institution"),

    // ---- the upload dialog
    regionNote: t("This logo is printed on the letters of every institution."),
    fieldFile: t("Image file"),
    hintFile: t(
      "PNG or JPEG, at most 1 MB and 4000 pixels per side. A PNG with a transparent background looks best on paper."
    ),
    previewAlt: t("Selected image"),
    previewSize: t("{width} x {height} pixels"),
    save: t("Save"),
    cancel: t("Cancel"),
    errFileMissing: t("Choose an image file."),
    errTooLarge: t("The image is larger than 1 MB."),
    errType: t("The file content is not PNG or JPEG."),
    errSide: t("An image side is at most 4000 pixels."),
    errUnreadable: t("The image size cannot be read from the file."),
    errBroken: t(
      "The image file is damaged or incomplete. Choose another file."
    ),
    saved: t("{logo} was saved. Letters issued from now on carry it."),
    notSaved: t("{logo} was not saved. {reason}"),

    // ---- the removal dialog
    removeTitleRegion: t("Take off the region logo?"),
    removeTitleUnit: t("Take off the logo of {unit}?"),
    removeMessage: t(
      "Letters issued after this do not carry that logo. Letters already issued do not change."
    ),
    removeConfirm: t("Take off the logo"),
    removed: t("{logo} was taken off the letterhead."),
    notRemoved: t("{logo} was not taken off. {reason}"),
    changed: t("This logo was already replaced or taken off."),

    errSummary: t("Check the marked fields."),
    errAccessDenied: t("You are not allowed to do this."),
    errSecondFactor: t(
      "This action needs two-factor authentication. Set it up under My account, then try again."
    ),
    errRate: t("Too many requests. Try again shortly."),
    errIdempotency: t(
      "This request key was already used for a different request. Reload and try again."
    ),
    errNotFound: t("This record was not found."),
    errGeneric: t("The change could not be saved. Try again.")
  };
}

export type SskLogoText = ReturnType<typeof buildSskLogoText>;
