/**
 * The section "Letterhead logos" of screen UI-10 (REQ-080): the region logo that
 * duty orders and travel orders carry on the left, the logo each institution carries
 * on the right, and the forms that upload and take them off. It is mounted in its own
 * root, next to `ssk-master-data-screen.ts`.
 *
 * The places, their order and who may change which come from `sskLogoList`. A
 * missing control protects nothing; the API and the database refuse.
 *
 * A form can be closed, and opened for another place, while an answer is on its way.
 * That answer is told on the page with the name of its place and leaves the open
 * form alone.
 */
import { onAction, onSubmit } from "./admin-form-client";
import { readPixelDimensions, sniffImageType } from "./media-image-header";
import type {
  SskApi,
  SskApiFailure,
  SskLogo,
  SskLogoPlace
} from "./ssk-api-client";
import type { SskLogoText } from "./ssk-logo-text";
import {
  dialogBox,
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
  pageNotices,
  pill,
  refusedFields,
  section,
  serverFieldErrors,
  showErrors,
  styled,
  summaryBox,
  table,
  wibToday,
  type FieldErrors,
  type FieldSpec,
  type FailureWords
} from "./ssk-ui-kit";

export type SskLogoOptions = {
  text: SskLogoText;
  api: SskApi;
};

/** The limits of `sskLogoUpload`. The server decides; these save a refused upload. */
const MAX_BYTES = 1_048_576;
const MAX_SIDE = 4000;

/** The `place` of the region logo; every other place is the id of its unit. */
const REGION = "region";

type Picture =
  | {
      ok: true;
      bytes: Uint8Array<ArrayBuffer>;
      type: "image/png" | "image/jpeg";
      width: number;
      height: number;
    }
  | { ok: false; reason: string };

/** One opening of a dialog; a new object each time, so a late answer can tell. */
type Opening = { place: string; name: string };

const placeKey = (entry: SskLogoPlace): string => entry.unit?.id ?? REGION;

export function mountSskLogos(
  root: HTMLElement,
  options: SskLogoOptions
): void {
  const { text, api } = options;
  const say = (
    key: keyof SskLogoText,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  const logoName = (entry: SskLogoPlace): string =>
    entry.unit ? say("unitLogo", { unit: entry.unit.name }) : say("regionLogo");
  const state = {
    items: [] as SskLogoPlace[],
    generation: 0,
    /** Counts the choices of a file, so an earlier one read late is dropped. */
    picking: 0,
    uploading: null as Opening | null,
    removing: null as (Opening & { logoId: string }) | null
  };
  const entryAt = (place: string): SskLogoPlace | undefined =>
    state.items.find((entry) => placeKey(entry) === place);

  // ---- the list ------------------------------------------------------------------

  const notices = pageNotices("ssk-logo-flash", "ssk-logo-problem");
  const body = el("div", { id: "ssk-logo-body" });
  const muted = (words: string): HTMLElement =>
    styled(el("span", { class: "cell-muted" }, words), { display: "block" });

  /**
   * On white in both themes, so a transparent logo stays readable. In line, so it stands
   * on the side of its words: left in a table, right in the card of a narrow screen.
   */
  function thumbnail(logo: SskLogo, alt: string): HTMLElement {
    return styled(el("img", { src: api.logoImageUrl(logo.id), alt }), {
      display: "inline-block",
      "vertical-align": "top",
      width: "64px",
      height: "64px",
      "object-fit": "contain",
      "box-sizing": "border-box",
      padding: "2px",
      background: "#fff",
      border: "1px solid var(--color-border)",
      "border-radius": "var(--radius-md)"
    });
  }

  function logoCell(entry: SskLogoPlace): HTMLElement {
    const logo = entry.logo;

    if (!logo) return pill(say("none"), "neutral", "\u2013");

    return el(
      "div",
      {},
      thumbnail(logo, logoName(entry)),
      muted(
        say("meta", {
          type: logo.mediaType === "image/png" ? "PNG" : "JPEG",
          width: String(logo.width),
          height: String(logo.height),
          date: formatCalendarDay(wibToday(new Date(logo.uploadedAt)))
        })
      )
    );
  }

  function actionCell(entry: SskLogoPlace): HTMLElement {
    if (!entry.canManage) {
      return muted(say(entry.unit ? "unitManaged" : "regionManaged"));
    }

    const button = (label: string, attribute: string): HTMLElement =>
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          [attribute]: placeKey(entry),
          "aria-label": `${label}: ${logoName(entry)}`
        },
        label
      );

    return el(
      "div",
      { class: "row-actions" },
      button(say(entry.logo ? "replace" : "upload"), "data-ssk-logo-upload"),
      entry.logo ? button(say("remove"), "data-ssk-logo-remove") : null
    );
  }

  function row(entry: SskLogoPlace): Node[] {
    return [
      el(
        "div",
        {},
        el(
          "span",
          { class: "cell-name" },
          entry.unit ? entry.unit.name : say("regionLogo")
        ),
        muted(say(entry.unit ? "unitWhere" : "regionWhere"))
      ),
      logoCell(entry),
      actionCell(entry)
    ];
  }

  /** Reads the list. `quiet` keeps what is on the page until the answer is there. */
  async function load(quiet = false): Promise<void> {
    const generation = ++state.generation;

    if (!quiet) {
      fill(
        body,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    }

    const result = await api.listLogos();

    if (generation !== state.generation) return;
    if (!result.ok) {
      listProblem(body, result, "data-ssk-logo-retry", {
        denied: say("denied"),
        loadError: say("loadError"),
        retry: say("retry"),
        secondFactor: say("errSecondFactor")
      });

      return;
    }
    state.items = result.data.items;
    fill(
      body,
      state.items.length === 0
        ? emptyState(say("none"))
        : table(
            "ssk-logo-table",
            say("caption"),
            [say("colPlace"), say("colLogo"), say("colActions")],
            state.items.map(row)
          )
    );
  }

  /**
   * The list draws its buttons anew, so the focus they had goes to the one of the same
   * place. A reader who went on to another section keeps it there.
   */
  function focusPlace(place: string): void {
    const active = document.activeElement;
    // Right after closing, the focus may still be reported inside the dialog.
    const lost =
      active === document.body ||
      upload.dialog.contains(active) ||
      removal.dialog.contains(active);

    if (!lost) return;

    root
      .querySelector<HTMLElement>(
        `[data-ssk-logo-upload="${CSS.escape(place)}"]`
      )
      ?.focus({ preventScroll: true });
  }

  // ---- the forms -----------------------------------------------------------------

  const failureWords: FailureWords = {
    accessDenied: say("errAccessDenied"),
    secondFactor: say("errSecondFactor"),
    stepUp: say("errGeneric"),
    stepUpCancelled: say("errGeneric"),
    stepUpNotActive: say("errGeneric"),
    stepUpLocked: say("errGeneric"),
    stepUpFailed: say("errGeneric"),
    rate: say("errRate"),
    notFound: say("errNotFound"),
    stateConflict: say("changed"),
    idempotency: say("errIdempotency"),
    selfDecision: say("errGeneric"),
    generic: say("errGeneric")
  };

  const cancelButton = (): HTMLElement =>
    el(
      "button",
      { type: "button", class: "btn-secondary", "data-ssk-logo-cancel": "" },
      say("cancel")
    );

  /** One dialog with its form: a title, the summary, the fields, Batal and the submit. */
  function formDialog(
    prefix: string,
    submit: string,
    ...fields: HTMLElement[]
  ) {
    const title = formHeading(`${prefix}-title`);
    const summary = summaryBox(`${prefix}-summary`);
    const form = el(
      "form",
      {
        id: `${prefix}-form`,
        class: "admin-form",
        novalidate: true,
        "aria-labelledby": `${prefix}-title`
      },
      title,
      summary,
      ...fields,
      formActions(
        cancelButton(),
        el(
          "button",
          { type: "submit", id: `${prefix}-submit`, class: "btn-primary" },
          submit
        )
      )
    );
    const dialog = dialogBox(
      { id: `${prefix}-dialog`, "aria-labelledby": `${prefix}-title` },
      form
    );

    return {
      dialog,
      form,
      title,
      show(specs: FieldSpec[], errors: FieldErrors, general?: string): void {
        showErrors(summary, form, specs, errors, say("errSummary"), general);
      }
    };
  }

  const imageSpec = { id: "ssk-logo-image", label: say("fieldFile") };
  const regionNote = formNote(
    { id: "ssk-logo-region-note" },
    say("regionNote")
  );
  const fileInput = el("input", {
    type: "file",
    accept: "image/png,image/jpeg"
  });
  const preview = el("div", { id: "ssk-logo-preview" });
  const upload = formDialog(
    "ssk-logo-upload",
    say("save"),
    regionNote,
    field(imageSpec, fileInput, say("hintFile"), preview)
  );
  const removeMessage = formNote(
    { id: "ssk-logo-remove-message" },
    say("removeMessage")
  );
  const removal = formDialog(
    "ssk-logo-remove",
    say("removeConfirm"),
    removeMessage
  );

  removal.dialog.setAttribute("aria-describedby", removeMessage.id);

  // An answer may have redrawn the list under an open dialog, taking away the button
  // that the browser would give the focus back to.
  for (const [view, opening] of [
    [upload, () => state.uploading],
    [removal, () => state.removing]
  ] as const) {
    view.dialog.addEventListener("close", () => {
      const place = opening()?.place;

      if (place) focusPlace(place);
    });
  }

  async function inspect(file: File | undefined): Promise<Picture> {
    const refuse = (key: keyof SskLogoText): Picture => ({
      ok: false,
      reason: say(key)
    });

    if (!file || file.size === 0) return refuse("errFileMissing");
    if (file.size > MAX_BYTES) return refuse("errTooLarge");

    const bytes = new Uint8Array(
      await file.arrayBuffer().catch(() => new ArrayBuffer(0))
    );
    const type = sniffImageType(bytes);

    if (type !== "image/png" && type !== "image/jpeg") return refuse("errType");

    const size = readPixelDimensions(bytes, type);

    if (!size || size.width === 0 || size.height === 0) {
      return refuse("errUnreadable");
    }
    if (size.width > MAX_SIDE || size.height > MAX_SIDE) {
      return refuse("errSide");
    }

    // The header can be right and the rest broken or missing. An `img` would still
    // show the half that is there.
    const drawn = await createImageBitmap(new Blob([bytes], { type })).catch(
      () => null
    );

    if (!drawn) return refuse("errBroken");
    drawn.close();

    return { ok: true, bytes, type, ...size };
  }

  /** A `data:` address, because the content policy refuses `blob:`. */
  function dataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve) => {
      const reader = new FileReader();

      reader.addEventListener("load", () => resolve(String(reader.result)));
      reader.readAsDataURL(blob);
    });
  }

  async function pick(): Promise<void> {
    const picking = ++state.picking;
    const file = fileInput.files?.[0];

    fill(preview);
    upload.show([imageSpec], {});
    if (!file) return;

    const picture = await inspect(file);

    if (picking !== state.picking) return;
    if (!picture.ok) {
      upload.show([imageSpec], { [imageSpec.id]: picture.reason });

      return;
    }

    const source = await dataUrl(
      new Blob([picture.bytes], { type: picture.type })
    );

    if (picking !== state.picking) return;
    fill(
      preview,
      styled(el("img", { src: source, alt: say("previewAlt") }), {
        display: "block",
        "max-width": "100%",
        "max-height": "10rem",
        background: "#fff",
        border: "1px solid var(--color-border)"
      }),
      muted(
        say("previewSize", {
          width: String(picture.width),
          height: String(picture.height)
        })
      )
    );
  }

  function openUpload(entry: SskLogoPlace): void {
    notices.clear();
    state.picking += 1;
    state.uploading = { place: placeKey(entry), name: logoName(entry) };
    (upload.form as HTMLFormElement).reset();
    fill(preview);
    upload.title.textContent = logoName(entry);
    regionNote.hidden = entry.unit !== null;
    upload.show([imageSpec], {});
    upload.dialog.showModal();
    fileInput.focus();
  }

  function openRemoval(entry: SskLogoPlace): void {
    if (!entry.logo) return;

    notices.clear();
    state.removing = {
      place: placeKey(entry),
      name: logoName(entry),
      logoId: entry.logo.id
    };
    removal.title.textContent = entry.unit
      ? say("removeTitleUnit", { unit: entry.unit.name })
      : say("removeTitleRegion");
    removal.show([], {});
    removal.dialog.showModal();
  }

  /** Where a refusal belongs: the file field, or the summary of the dialog. */
  function uploadErrors(failure: SskApiFailure): FieldErrors {
    if (failure.code === "PAYLOAD_TOO_LARGE") {
      return { [imageSpec.id]: say("errTooLarge") };
    }
    if (failure.code === "UNSUPPORTED_FILE") {
      return { [imageSpec.id]: say("errType") };
    }

    return serverFieldErrors(failure, { image: imageSpec.id });
  }

  async function send(): Promise<void> {
    // Both are read before the first wait: the dialog may move on meanwhile.
    const opening = state.uploading;
    const file = fileInput.files?.[0];

    if (!opening) return;

    const stillOpen = (): boolean =>
      upload.dialog.open && state.uploading === opening;
    const picture = await inspect(file);

    // Closed during the check: nothing was sent yet, and nothing will be.
    if (!stillOpen()) return;
    if (!picture.ok) {
      fill(preview);
      upload.show([imageSpec], { [imageSpec.id]: picture.reason });

      return;
    }

    const result = await api.uploadLogo(
      opening.place,
      file!,
      picture.type,
      entryAt(opening.place)?.logo?.id ?? null
    );
    const same = stillOpen();

    if (!result.ok) {
      const errors = uploadErrors(result);
      const [first] = Object.values(errors);
      const reason =
        first ??
        refusedFields(result)[0]?.message ??
        failureText(result, failureWords);

      if (same) {
        upload.show([imageSpec], errors, first ? undefined : reason);
      } else {
        notices.complain(say("notSaved", { logo: opening.name, reason }));
      }

      return;
    }
    if (same) upload.dialog.close();
    await load(true);
    if (same) focusPlace(opening.place);
    notices.notify(say("saved", { logo: opening.name }));
  }

  async function retire(): Promise<void> {
    const opening = state.removing;

    if (!opening) return;

    const result = await api.retireLogo(opening.logoId);
    const same = removal.dialog.open && state.removing === opening;

    if (!result.ok && result.code !== "STATE_CONFLICT") {
      const reason = failureText(result, failureWords);

      if (same) removal.show([], {}, reason);
      else {
        notices.complain(say("notRemoved", { logo: opening.name, reason }));
      }

      return;
    }
    if (same) removal.dialog.close();
    await load(true);
    if (same) focusPlace(opening.place);
    if (result.ok) notices.notify(say("removed", { logo: opening.name }));
    else {
      // Somebody else was first: the list now shows what is in force.
      notices.complain(
        same
          ? say("changed")
          : say("notRemoved", { logo: opening.name, reason: say("changed") })
      );
    }
  }

  // ---- the page ------------------------------------------------------------------

  fill(
    root,
    section(
      "ssk-logo",
      say("heading"),
      el("p", { class: "cell-muted" }, say("intro")),
      ...notices.lines,
      body
    ),
    upload.dialog,
    removal.dialog
  );

  fileInput.addEventListener("change", () => void pick());
  onSubmit("ssk-logo-upload-form", () => send());
  onSubmit("ssk-logo-remove-form", () => retire());
  onAction("[data-ssk-logo-upload]", (button) => {
    const entry = entryAt(button.dataset.sskLogoUpload!);

    if (entry) openUpload(entry);
  });
  onAction("[data-ssk-logo-remove]", (button) => {
    const entry = entryAt(button.dataset.sskLogoRemove!);

    if (entry) openRemoval(entry);
  });
  onAction("[data-ssk-logo-cancel]", (button) => {
    button.closest("dialog")?.close();
  });
  onAction("[data-ssk-logo-retry]", () => load());

  void load();
}
