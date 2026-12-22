/**
 * Screen UI-10 "Unit dan pejabat" of Satu Sehat Kobar: units and their
 * hierarchy (REQ-030, REQ-038), the register of office holders with effective
 * dates (REQ-031) and the work area of a unit (REQ-039).
 *
 * ## One screen, two backends (development flow steps 11.1 and 11.3)
 *
 * The screen reads and writes only through `ssk-api-client.ts`, which speaks the
 * contract. It never learns who answers: the real routes (slices S1/03 and
 * S1/04) or the repository-root mock `tools/ssk/mock.ts`. The controller renders
 * everything into one root element so a test can mount it on a bare page and
 * drive it in a real browser.
 *
 * ## What the screen decides, and what it does not
 *
 * - **Which controls it shows.** The page computes the caller's capabilities
 *   (`SskScreenCapabilities`) with the same permission checks the API applies
 *   and hands them over. A capability not held removes the control (and the
 *   office-holder section when `ssk.office_holders.read` is missing). That is a
 *   convenience only: the API enforces every key again and its `ACCESS_DENIED` is
 *   answered in words.
 * - **Pickers.** The office and the account of a form are chosen from a search
 *   (`sskOfficeSearch`, `sskAccountSearch`), never typed as identifiers.
 * - **Step-up.** `assign` and `revoke` are `x-step-up` operations. On
 *   `STEP_UP_REQUIRED` the client asks for the authenticator code in a native
 *   dialog, verifies it at the platform endpoint and sends the same request
 *   again (see `ssk-api-client.ts`); this file renders the dialog and the words.
 * - **Dates.** `effectiveTo` is exclusive in the contract. The form takes the
 *   LAST day a holder serves, and the screen sends the start of the next WIB day.
 * - **Error codes.** Every refusal is mapped from the contract's code to a
 *   catalogue text; only the per-field validation messages the server sends are
 *   shown as they are.
 * - **Values awaiting the owner.** Nothing here fixes an approval wait, a
 *   numbering pattern or an official title; role names are neutral descriptions.
 *
 * Text nodes are built with DOM calls, never `innerHTML`, so data from the API
 * cannot become markup.
 */
import { onAction, onSubmit, type SubmitContext } from "./admin-form-client";
import {
  promptStepUpCode,
  STEP_UP_CANCELLED,
  STEP_UP_FAILED
} from "./commerce-stepup-client";
import {
  SSK_CAPACITIES,
  SSK_ORG_LEVELS,
  SSK_ROLE_KEYS,
  SSK_UNIT_KINDS,
  type SskApi,
  type SskApiFailure,
  type SskCapacity,
  type SskOfficeHolder,
  type SskOrgLevel,
  type SskRoleKey,
  type SskServiceAreas,
  type SskUnit,
  type SskUnitKind
} from "./ssk-api-client";
import type { SskUiText, SskUiTextKey } from "./ssk-master-data-text";
import { tableCaption } from "./ssk-ui-kit";

/**
 * What the caller may do, decided by the page with the platform's permission
 * checks. Every flag defaults to true so a bare harness page shows everything.
 */
export type SskScreenCapabilities = {
  /** `ssk.units.manage`: registering and changing units, setting work areas, the pickers. */
  manageUnits: boolean;
  /** `ssk.office_holders.read`: the register of office holders. */
  readHolders: boolean;
  /** `ssk.office_holders.assign` (and the account picker of `ssk.units.manage`). */
  assignHolders: boolean;
  /** `ssk.office_holders.revoke`. */
  revokeHolders: boolean;
};

export type SskScreenOptions = {
  text: SskUiText;
  api: SskApi;
  capabilities?: Partial<SskScreenCapabilities>;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
};

/** The id of the step-up dialog this screen renders. */
export const SSK_STEP_UP_DIALOG_ID = "ssk-stepup-dialog";

/** Hands the authenticator code prompt to `createSskApi({ askStepUpCode })`. */
export function askSskStepUpCode(): Promise<string | null> {
  return promptStepUpCode(SSK_STEP_UP_DIALOG_ID);
}

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | boolean | undefined>;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (value === true) node.setAttribute(name, "");
    else node.setAttribute(name, value);
  }

  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(
      typeof child === "string" ? document.createTextNode(child) : child
    );
  }

  return node;
}

function fill(target: HTMLElement, ...children: Child[]): void {
  target.replaceChildren(
    ...children.filter(
      (child): child is Node | string =>
        child !== null && child !== undefined && child !== false
    )
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LETTER_CODE = /^[A-Z0-9-]{2,20}$/;
const VILLAGE_CODE = /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/;

const DAY = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric"
});

/**
 * The contract writes a date-time in UTC (`2027-01-02T17:00:00Z`), so a day the
 * admin picks is turned into the instant its WIB day starts.
 */
function wibInstant(day: string): string {
  return new Date(`${day}T00:00:00+07:00`).toISOString().replace(".000Z", "Z");
}

/** `2027-01-03` to the start of that day in WIB, as the contract's UTC date-time. */
export function wibDayStart(day: string): string {
  return wibInstant(day);
}

/**
 * The last day a holder serves, as an instant. The register stores an end
 * instant (`effective_to > effective_from`), and an admin thinks in days, so
 * "until 7 January" is sent as the start of 8 January in WIB. The contract
 * states that `effectiveTo` is exclusive (`[effectiveFrom, effectiveTo)`), so a
 * term that starts at that instant does not overlap this one.
 */
export function wibDayAfter(day: string): string {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);

  return wibInstant(next.toISOString().slice(0, 10));
}

function formatDay(instant: string): string {
  return DAY.format(new Date(instant));
}

function formatLastDay(instant: string): string {
  return DAY.format(new Date(new Date(instant).getTime() - 1));
}

type HolderState = "inForce" | "notStarted" | "ended" | "revoked";

export function holderState(holder: SskOfficeHolder, now: Date): HolderState {
  if (holder.revokedAt) return "revoked";
  if (new Date(holder.effectiveFrom) > now) return "notStarted";
  if (holder.effectiveTo && new Date(holder.effectiveTo) <= now) return "ended";

  return "inForce";
}

/** Parents before children, siblings by name; an orphan is shown as a top unit. */
export function orderUnits(
  units: readonly SskUnit[]
): { unit: SskUnit; depth: number }[] {
  const ids = new Set(units.map((unit) => unit.id));
  const children = new Map<string | null, SskUnit[]>();

  for (const unit of units) {
    const key =
      unit.parentUnitId && ids.has(unit.parentUnitId)
        ? unit.parentUnitId
        : null;
    children.set(key, [...(children.get(key) ?? []), unit]);
  }

  const out: { unit: SskUnit; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (key: string | null, depth: number): void => {
    for (const unit of (children.get(key) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, "id")
    )) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      out.push({ unit, depth });
      walk(unit.id, depth + 1);
    }
  };
  walk(null, 0);
  // Units that could not be reached from a top unit are shown rather than hidden.
  for (const unit of units) {
    if (!seen.has(unit.id)) out.push({ unit, depth: 0 });
  }

  return out;
}

const KIND_KEY: Record<SskUnitKind, SskUiTextKey> = {
  dinas: "kindDinas",
  sekretariat: "kindSekretariat",
  subbagian: "kindSubbagian",
  bidang: "kindBidang",
  puskesmas: "kindPuskesmas",
  tata_usaha_puskesmas: "kindTuPuskesmas",
  klaster: "kindKlaster",
  pustu: "kindPustu",
  poskesdes: "kindPoskesdes",
  rumah_sakit: "kindRumahSakit",
  subbagian_tu_rs: "kindSubbagianTuRs",
  seksi_rs: "kindSeksiRs",
  instalasi_farmasi: "kindInstalasiFarmasi",
  laboratorium_kesehatan: "kindLab",
  subbagian_tu_uptd: "kindSubbagianTuUptd"
};
const LEVEL_KEY: Record<SskOrgLevel, SskUiTextKey> = {
  dinas: "levelDinas",
  puskesmas: "levelPuskesmas",
  rumah_sakit: "levelRumahSakit",
  uptd: "levelUptd"
};
const ROLE_KEY: Record<SskRoleKey, SskUiTextKey> = {
  unit_head: "roleUnitHead",
  secretary: "roleSecretary",
  admin_head: "roleAdminHead",
  finance_verifier: "roleFinanceVerifier",
  final_approver: "roleFinalApprover",
  commitment_officer: "roleCommitmentOfficer"
};
const CAPACITY_KEY: Record<SskCapacity, SskUiTextKey> = {
  definitive: "capDefinitive",
  acting_vacant: "capActingVacant",
  acting_absent: "capActingAbsent"
};
const HOLDER_STATE_KEY: Record<HolderState, SskUiTextKey> = {
  inForce: "holderInForce",
  notStarted: "holderNotStarted",
  ended: "holderEnded",
  revoked: "holderRevoked"
};
const HOLDER_STATE_GLYPH: Record<HolderState, string> = {
  inForce: "\u2713",
  notStarted: "\u2026",
  ended: "\u2013",
  revoked: "\u2715"
};

type FieldErrors = Record<string, string>;
type FieldSpec = { id: string; label: string };

export function mountSskMasterData(
  root: HTMLElement,
  options: SskScreenOptions
): void {
  const { text, api } = options;
  const caps: SskScreenCapabilities = {
    manageUnits: true,
    readHolders: true,
    assignHolders: true,
    revokeHolders: true,
    ...options.capabilities
  };
  const now = options.now ?? (() => new Date());
  const say = (
    key: SskUiTextKey,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");

  const state = {
    units: [] as SskUnit[],
    unitsCursor: null as string | null,
    unitsLoaded: false,
    editing: null as SskUnit | null,
    holders: [] as SskOfficeHolder[],
    holderFilter: "",
    areas: null as SskServiceAreas | null,
    areasUnitId: "",
    revoking: null as SskOfficeHolder | null
  };

  const unitName = (id: string | null): string =>
    id ? (state.units.find((unit) => unit.id === id)?.name ?? "") : "";
  const kindLabel = (kind: string): string =>
    kind in KIND_KEY ? say(KIND_KEY[kind as SskUnitKind]) : kind;

  // ---- shared building blocks --------------------------------------------

  const flash = el("p", {
    id: "ssk-flash",
    role: "status",
    class: "state-notice"
  });
  flash.hidden = true;

  function notify(message: string): void {
    flash.textContent = message;
    flash.hidden = false;
  }

  function field(spec: FieldSpec, input: HTMLElement, hint?: string): Child[] {
    input.id = spec.id;
    input.setAttribute("name", spec.id.replace(/^ssk-[a-z]+-/, ""));
    const describedBy = [hint ? `${spec.id}-hint` : "", `${spec.id}-error`]
      .filter(Boolean)
      .join(" ");
    input.setAttribute("aria-describedby", describedBy);
    const error = el("span", {
      id: `${spec.id}-error`,
      class: "admin-create-error"
    });
    error.hidden = true;

    return [
      el("label", { for: spec.id }, spec.label),
      input,
      hint
        ? el("span", { id: `${spec.id}-hint`, class: "cell-muted" }, hint)
        : null,
      error
    ];
  }

  function select(
    spec: FieldSpec,
    options_: { value: string; label: string }[],
    hint?: string
  ): Child[] {
    return field(
      spec,
      el(
        "select",
        {},
        ...options_.map((option) =>
          el("option", { value: option.value }, option.label)
        )
      ),
      hint
    );
  }

  function summaryBox(id: string): HTMLElement {
    const box = el("div", {
      id,
      class: "admin-create-error",
      role: "alert",
      tabindex: "-1"
    });
    box.hidden = true;

    return box;
  }

  /** Rule 6 of docs/ssk/ux.md: the summary sits above the form and links to each field. */
  function showErrors(
    box: HTMLElement,
    form: HTMLElement,
    specs: FieldSpec[],
    errors: FieldErrors,
    general?: string
  ): void {
    form.querySelectorAll<HTMLElement>("[id$='-error']").forEach((node) => {
      node.hidden = true;
      node.textContent = "";
    });
    form
      .querySelectorAll("[aria-invalid]")
      .forEach((node) => node.removeAttribute("aria-invalid"));

    const items: Node[] = [];

    for (const spec of specs) {
      const message = errors[spec.id];
      if (!message) continue;
      const inline = form.querySelector<HTMLElement>(`#${spec.id}-error`);
      if (inline) {
        inline.textContent = message;
        inline.hidden = false;
      }
      form.querySelector(`#${spec.id}`)?.setAttribute("aria-invalid", "true");
      items.push(
        el(
          "li",
          {},
          el("a", { href: `#${spec.id}` }, `${spec.label}: ${message}`)
        )
      );
    }

    if (items.length === 0 && !general) {
      box.hidden = true;
      box.replaceChildren();

      return;
    }

    fill(
      box,
      el("strong", {}, say("errSummary")),
      general ? el("p", {}, general) : null,
      items.length ? el("ul", {}, ...items) : null
    );
    box.hidden = false;
    box.focus();
  }

  function failureText(failure: SskApiFailure): string {
    switch (failure.code) {
      case "ACCESS_DENIED":
        return say("errAccessDenied");
      case "MFA_ENROLMENT_REQUIRED":
        return say("errSecondFactor");
      case "STEP_UP_REQUIRED":
        return say("errStepUp");
      case STEP_UP_CANCELLED:
        return say("errStepUpCancelled");
      case STEP_UP_FAILED:
        switch (failure.details?.reason) {
          case "MFA_NOT_ACTIVE":
            return say("errStepUpNotActive");
          case "MFA_LOCKED":
            return say("errStepUpLocked");
          default:
            return say("errStepUpFailed");
        }
      case "RATE_LIMITED":
        return say("errRate");
      case "STALE_VERSION":
        return say("errStale");
      case "NOT_FOUND":
        return say("errNotFound");
      case "STATE_CONFLICT":
        return say("errStateConflict");
      case "IDEMPOTENCY_CONFLICT":
        return say("errIdempotency");
      default:
        return say("errGeneric");
    }
  }

  /** Server field names to the ids of one form. */
  function serverFieldErrors(
    failure: SskApiFailure,
    byName: Record<string, string>
  ): FieldErrors {
    const out: FieldErrors = {};
    const fields = failure.details?.fields;

    if (Array.isArray(fields)) {
      for (const entry of fields as { field?: string; message?: string }[]) {
        const base = (entry.field ?? "").split(".")[0] ?? "";
        const id = byName[base];
        if (id && entry.message) out[id] = out[id] ?? entry.message;
      }
    }

    return out;
  }

  function table(
    id: string,
    captionText: string,
    headers: string[],
    rows: Node[][]
  ): HTMLElement {
    const captionId = `${id}-caption`;

    return el(
      "div",
      {
        class: "data-table-scroll",
        role: "region",
        tabindex: "0",
        "aria-labelledby": captionId
      },
      el(
        "table",
        { id, class: "data-table data-table--stack" },
        tableCaption(captionId, captionText),
        el(
          "thead",
          {},
          el(
            "tr",
            {},
            ...headers.map((name) => el("th", { scope: "col" }, name))
          )
        ),
        el(
          "tbody",
          {},
          ...rows.map((cells) => {
            const row = el(
              "tr",
              {},
              ...cells.map((cell, index) => {
                const td = el("td", { "data-label": headers[index] });
                // A cell of buttons stacks label-over-control on a narrow screen
                // (admin-screens.css), as the offices screen does.
                if (
                  cell instanceof HTMLElement &&
                  cell.classList.contains("row-actions")
                ) {
                  td.classList.add("stacked-block");
                }
                td.append(cell);

                return td;
              })
            );
            // The stacked card of admin.css is `width: 100%` with a margin on
            // both sides, which is 12 px wider than its container at 360 px.
            row.style.setProperty("margin-inline", "0");

            return row;
          })
        )
      )
    );
  }

  function emptyState(message: string): HTMLElement {
    return el(
      "div",
      { class: "empty-state" },
      el(
        "span",
        { class: "empty-state-icon", "aria-hidden": "true" },
        "\u2302"
      ),
      el("span", { class: "empty-state-title" }, message)
    );
  }

  function pill(label: string, tone: string, glyph: string): HTMLElement {
    return el(
      "span",
      { class: "admin-status-pill", "data-tone": tone },
      el("span", { "aria-hidden": "true" }, glyph),
      " ",
      label
    );
  }

  function listProblem(
    target: HTMLElement,
    failure: SskApiFailure,
    retryAttr: string
  ): void {
    fill(
      target,
      el(
        "p",
        { class: "state-notice state-notice--error", role: "alert" },
        failure.code === "ACCESS_DENIED" ? say("denied") : say("loadError")
      ),
      failure.code === "ACCESS_DENIED"
        ? null
        : el(
            "button",
            { type: "button", class: "module-toggle", [retryAttr]: "" },
            say("retry")
          )
    );
  }

  /**
   * A search box that fills a `<select>` (a native combobox-free pattern that
   * screen readers and keyboards already handle). Only the latest answer is
   * kept, so a slow reply to an old term cannot overwrite a newer one. The
   * option that is selected stays in the list when a new search does not return it.
   */
  function bindPicker<T>(config: {
    box: HTMLInputElement;
    list: HTMLSelectElement;
    status: HTMLElement;
    minLength: number;
    search: (
      term: string
    ) => Promise<{ ok: true; data: { items: T[] } } | SskApiFailure>;
    option: (item: T) => { value: string; label: string };
    placeholder: string;
    none: string;
    tooShort?: string;
  }) {
    let latest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function render(items: { value: string; label: string }[]): void {
      const chosen = config.list.value;
      const chosenLabel = config.list.selectedOptions[0]?.textContent ?? "";
      const options_ = items.map((item) =>
        el("option", { value: item.value }, item.label)
      );

      if (chosen && !items.some((item) => item.value === chosen)) {
        options_.unshift(el("option", { value: chosen }, chosenLabel));
      }
      fill(
        config.list,
        el("option", { value: "" }, config.placeholder),
        ...options_
      );
      config.list.value = chosen;
    }

    async function run(term: string): Promise<void> {
      const mine = ++latest;

      if (term.length < config.minLength) {
        render([]);
        config.status.textContent = config.tooShort ?? "";

        return;
      }

      config.status.textContent = say("searching");
      const result = await config.search(term);

      if (mine !== latest) return;

      if (!result.ok) {
        // The offices and the accounts are read behind a permission that needs the
        // second factor (OD-11); the staff search is not, and never answers that code.
        config.status.textContent =
          result.code === "ACCESS_DENIED"
            ? say("denied")
            : result.code === "MFA_ENROLMENT_REQUIRED"
              ? say("errSecondFactor")
              : say("pickerError");

        return;
      }

      render(result.data.items.map(config.option));
      config.status.textContent =
        result.data.items.length === 0 ? config.none : "";
    }

    config.box.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(config.box.value.trim()), 250);
    });

    return {
      run,
      /** Back to nothing chosen and an empty search. */
      clear(): void {
        config.box.value = "";
        config.list.value = "";
        void run("");
      }
    };
  }

  // ---- units ---------------------------------------------------------------

  const unitSpecs: FieldSpec[] = [
    { id: "ssk-unit-officeSearch", label: say("fieldOfficeSearch") },
    { id: "ssk-unit-officeId", label: say("fieldOffice") },
    { id: "ssk-unit-unitKind", label: say("fieldKind") },
    { id: "ssk-unit-orgLevel", label: say("fieldLevel") },
    { id: "ssk-unit-letterCode", label: say("fieldLetterCode") },
    { id: "ssk-unit-letterheadAddress", label: say("fieldAddress") },
    { id: "ssk-unit-letterheadContact", label: say("fieldContact") },
    { id: "ssk-unit-status", label: say("fieldStatus") }
  ];
  const unitSpec = (name: string): FieldSpec =>
    unitSpecs.find((spec) => spec.id === `ssk-unit-${name}`)!;

  const unitsBody = el("div", { id: "ssk-units-body" });
  const unitsMore = el("div", { id: "ssk-units-more" });
  const unitSummary = summaryBox("ssk-unit-summary");
  const unitLegend = el(
    "p",
    { class: "form-legend", id: "ssk-unit-legend" },
    say("formCreateUnit")
  );
  const unitStatusRow = el("div", { id: "ssk-unit-status-row" });
  unitStatusRow.hidden = true;
  const unitForm = el(
    "form",
    {
      id: "ssk-unit-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-unit-legend"
    },
    unitLegend,
    unitSummary,
    ...field(
      unitSpec("officeSearch"),
      el("input", { type: "search", autocomplete: "off", spellcheck: "false" })
    ),
    ...select(unitSpec("officeId"), [], say("hintOffice")),
    el("span", {
      id: "ssk-unit-officeId-status",
      class: "cell-muted",
      role: "status"
    }),
    ...select(
      unitSpec("unitKind"),
      SSK_UNIT_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) }))
    ),
    ...select(
      unitSpec("orgLevel"),
      SSK_ORG_LEVELS.map((level) => ({
        value: level,
        label: say(LEVEL_KEY[level])
      }))
    ),
    ...field(
      unitSpec("letterCode"),
      el("input", { type: "text", autocomplete: "off", maxlength: "20" }),
      say("hintLetterCode")
    ),
    ...field(
      unitSpec("letterheadAddress"),
      el("input", { type: "text", maxlength: "240" })
    ),
    ...field(
      unitSpec("letterheadContact"),
      el("input", { type: "text", maxlength: "240" })
    ),
    unitStatusRow,
    el("button", { type: "submit", id: "ssk-unit-submit" }, say("saveUnit")),
    el(
      "button",
      {
        type: "button",
        id: "ssk-unit-cancel",
        class: "module-toggle",
        "data-ssk-cancel-edit": ""
      },
      say("cancel")
    )
  );
  fill(
    unitStatusRow,
    ...select(unitSpec("status"), [
      { value: "active", label: say("statusActive") },
      { value: "inactive", label: say("statusInactive") }
    ])
  );
  (unitForm.querySelector("#ssk-unit-cancel") as HTMLElement).hidden = true;

  const input = (form: HTMLElement, id: string): HTMLInputElement =>
    form.querySelector<HTMLInputElement>(`#${id}`)!;
  const picked = (form: HTMLElement, id: string): HTMLSelectElement =>
    form.querySelector<HTMLSelectElement>(`#${id}`)!;

  const officePicker = bindPicker({
    box: input(unitForm, "ssk-unit-officeSearch"),
    list: picked(unitForm, "ssk-unit-officeId"),
    status: unitForm.querySelector<HTMLElement>("#ssk-unit-officeId-status")!,
    minLength: 0,
    search: (term) =>
      api.searchOffices({ search: term || undefined, limit: "25" }),
    option: (office) => ({
      value: office.officeId,
      label: office.parentUnitName
        ? say("officeOptionUnder", {
            name: office.name,
            code: office.code,
            parent: office.parentUnitName
          })
        : say("officeOption", { name: office.name, code: office.code })
    }),
    placeholder: say("officePick"),
    none: say("officeNone")
  });

  function renderUnits(): void {
    const ordered = orderUnits(state.units);

    if (state.units.length === 0) {
      fill(unitsBody, emptyState(say("unitsEmpty")));
    } else {
      const grid = table(
        "ssk-units-table",
        say("unitsCaption"),
        [
          say("colName"),
          say("colKind"),
          say("colLevel"),
          say("colLetterCode"),
          say("colParent"),
          say("colStatus"),
          say("colActions")
        ],
        ordered.map(({ unit, depth }) => {
          const name = el(
            "span",
            { class: "cell-name", "data-depth": String(depth) },
            unit.name
          );
          name.style.setProperty("padding-inline-start", `${depth * 1.25}rem`);

          return [
            name,
            document.createTextNode(kindLabel(unit.unitKind)),
            document.createTextNode(say(LEVEL_KEY[unit.orgLevel])),
            el("span", { class: "cell-code" }, unit.letterCode),
            document.createTextNode(
              unitName(unit.parentUnitId) || say("noParent")
            ),
            pill(
              unit.status === "active"
                ? say("statusActive")
                : say("statusInactive"),
              unit.status === "active" ? "success" : "neutral",
              unit.status === "active" ? "\u2713" : "\u2013"
            ),
            el(
              "div",
              { class: "row-actions" },
              caps.manageUnits
                ? el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      "data-ssk-edit-unit": unit.id,
                      "aria-label": `${say("edit")}: ${unit.name}`
                    },
                    say("edit")
                  )
                : null,
              el(
                "button",
                {
                  type: "button",
                  class: "module-toggle",
                  "data-ssk-areas": unit.id,
                  "aria-label": `${say("areaButton")}: ${unit.name}`
                },
                say("areaButton")
              )
            )
          ];
        })
      );
      fill(unitsBody, grid);
    }

    fill(
      unitsMore,
      state.unitsCursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-units": ""
            },
            say("loadMore")
          )
        : null
    );
    syncUnitSelects();
  }

  async function loadUnits(more = false): Promise<void> {
    if (!more)
      fill(
        unitsBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    const result = await api.listUnits({
      limit: "50",
      cursor: more ? (state.unitsCursor ?? undefined) : undefined
    });

    if (!result.ok) {
      listProblem(unitsBody, result, "data-ssk-retry-units");

      return;
    }

    state.units = more
      ? [...state.units, ...result.data.items]
      : result.data.items;
    state.unitsCursor = result.data.nextCursor;
    state.unitsLoaded = true;
    renderUnits();
  }

  function setEditing(unit: SskUnit | null): void {
    state.editing = unit;
    unitLegend.textContent = unit ? say("formEditUnit") : say("formCreateUnit");
    (unitForm.querySelector("#ssk-unit-cancel") as HTMLElement).hidden = !unit;
    unitStatusRow.hidden = !unit;
    // The office of a registered unit does not change, and it is no longer a
    // candidate: show it as the one fixed choice while editing.
    const officeList = picked(unitForm, "ssk-unit-officeId");
    const officeBox = input(unitForm, "ssk-unit-officeSearch");

    officeList.disabled = Boolean(unit);
    officeBox.disabled = Boolean(unit);
    if (unit) {
      fill(officeList, el("option", { value: unit.officeId }, unit.name));
      officeList.value = unit.officeId;
      officeBox.value = "";
    } else {
      officePicker.clear();
    }
    input(unitForm, "ssk-unit-unitKind").value =
      unit?.unitKind ?? SSK_UNIT_KINDS[0]!;
    input(unitForm, "ssk-unit-orgLevel").value =
      unit?.orgLevel ?? SSK_ORG_LEVELS[0]!;
    input(unitForm, "ssk-unit-letterCode").value = unit?.letterCode ?? "";
    input(unitForm, "ssk-unit-letterheadAddress").value =
      unit?.letterheadAddress ?? "";
    input(unitForm, "ssk-unit-letterheadContact").value =
      unit?.letterheadContact ?? "";
    input(unitForm, "ssk-unit-status").value = unit?.status ?? "active";
    showErrors(unitSummary, unitForm, unitSpecs, {});
    if (unit) input(unitForm, "ssk-unit-unitKind").focus();
  }

  const unitFieldByName: Record<string, string> = Object.fromEntries(
    unitSpecs.map((spec) => [spec.id.replace("ssk-unit-", ""), spec.id])
  );

  async function submitUnit({ data }: SubmitContext): Promise<void> {
    const value = (name: string): string => String(data.get(name) ?? "").trim();
    const errors: FieldErrors = {};
    // A disabled field is not part of the form data, so an edit reads the office
    // from the unit it edits.
    const officeId = state.editing ? state.editing.officeId : value("officeId");

    if (!UUID.test(officeId))
      errors["ssk-unit-officeId"] = officeId
        ? say("errFormat")
        : say("errRequired");
    if (!LETTER_CODE.test(value("letterCode")))
      errors["ssk-unit-letterCode"] = value("letterCode")
        ? say("errFormat")
        : say("errRequired");

    if (Object.keys(errors).length > 0) {
      showErrors(unitSummary, unitForm, unitSpecs, errors);

      return;
    }

    const body = {
      officeId,
      unitKind: value("unitKind") as SskUnitKind,
      orgLevel: value("orgLevel") as SskOrgLevel,
      letterCode: value("letterCode"),
      letterheadAddress: value("letterheadAddress") || null,
      letterheadContact: value("letterheadContact") || null,
      ...(state.editing
        ? {
            status: value("status") as "active" | "inactive",
            rowVersion: state.editing.rowVersion
          }
        : {})
    };
    const result = state.editing
      ? await api.updateUnit(state.editing.id, body)
      : await api.createUnit(body);

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, unitFieldByName);
      let general: string | undefined;

      if (result.code === "DUPLICATE_CODE") {
        fieldErrors["ssk-unit-letterCode"] = say("errDuplicateCode");
      } else if (result.code === "PARENT_NOT_ALLOWED") {
        const allowed = result.details?.allowedParents;
        const kinds = Array.isArray(allowed)
          ? allowed.map((kind) => kindLabel(String(kind))).join(", ")
          : "";
        fieldErrors["ssk-unit-unitKind"] = say("errParentNotAllowed", {
          kinds
        });
      } else if (result.code === "STATE_CONFLICT") {
        fieldErrors["ssk-unit-officeId"] = say("errUnitConflict");
      } else if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result);
      }
      showErrors(unitSummary, unitForm, unitSpecs, fieldErrors, general);

      return;
    }

    showErrors(unitSummary, unitForm, unitSpecs, {});
    unitForm.reset();
    // Leaving edit mode also re-reads the office list: the office just
    // registered is no longer a candidate.
    setEditing(null);
    notify(say("savedUnit"));
    await loadUnits();
  }

  // ---- office holders --------------------------------------------------------

  const holderSpecs: FieldSpec[] = [
    { id: "ssk-holder-unitId", label: say("fieldHolderUnit") },
    { id: "ssk-holder-roleKey", label: say("fieldRole") },
    { id: "ssk-holder-userSearch", label: say("fieldUserSearch") },
    { id: "ssk-holder-tenantUserId", label: say("fieldUser") },
    { id: "ssk-holder-capacity", label: say("fieldCapacity") },
    { id: "ssk-holder-decreeRef", label: say("fieldDecree") },
    { id: "ssk-holder-effectiveFrom", label: say("fieldFrom") },
    { id: "ssk-holder-effectiveTo", label: say("fieldTo") }
  ];
  const holderSpec = (name: string): FieldSpec =>
    holderSpecs.find((spec) => spec.id === `ssk-holder-${name}`)!;
  const holderFieldByName: Record<string, string> = Object.fromEntries(
    holderSpecs.map((spec) => [spec.id.replace("ssk-holder-", ""), spec.id])
  );

  const holdersBody = el("div", { id: "ssk-holders-body" });
  const holderFilter = el("select", { id: "ssk-holder-filter" });
  const holderSummary = summaryBox("ssk-holder-summary");
  const holderForm = el(
    "form",
    {
      id: "ssk-holder-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-holder-legend"
    },
    el(
      "p",
      { class: "form-legend", id: "ssk-holder-legend" },
      say("formAssign")
    ),
    holderSummary,
    ...select(holderSpec("unitId"), []),
    ...select(
      holderSpec("roleKey"),
      SSK_ROLE_KEYS.map((role) => ({ value: role, label: say(ROLE_KEY[role]) }))
    ),
    ...field(
      holderSpec("userSearch"),
      el("input", { type: "search", autocomplete: "off", spellcheck: "false" }),
      say("hintUser")
    ),
    ...select(holderSpec("tenantUserId"), []),
    el("span", {
      id: "ssk-holder-tenantUserId-status",
      class: "cell-muted",
      role: "status"
    }),
    ...select(
      holderSpec("capacity"),
      SSK_CAPACITIES.map((capacity) => ({
        value: capacity,
        label: say(CAPACITY_KEY[capacity])
      }))
    ),
    ...field(
      holderSpec("decreeRef"),
      el("input", { type: "text", autocomplete: "off", maxlength: "120" })
    ),
    ...field(holderSpec("effectiveFrom"), el("input", { type: "date" })),
    ...field(
      holderSpec("effectiveTo"),
      el("input", { type: "date" }),
      say("hintTo")
    ),
    el("button", { type: "submit", id: "ssk-holder-submit" }, say("assign"))
  );

  const accountPicker = bindPicker({
    box: input(holderForm, "ssk-holder-userSearch"),
    list: picked(holderForm, "ssk-holder-tenantUserId"),
    status: holderForm.querySelector<HTMLElement>(
      "#ssk-holder-tenantUserId-status"
    )!,
    minLength: 2,
    search: (term) => api.searchAccounts({ search: term, limit: "25" }),
    option: (account) => ({ value: account.tenantUserId, label: account.name }),
    placeholder: say("userPick"),
    none: say("userNone"),
    tooShort: say("userTooShort")
  });

  function renderHolders(): void {
    if (state.holders.length === 0) {
      fill(holdersBody, emptyState(say("holdersEmpty")));

      return;
    }

    const today = now();
    fill(
      holdersBody,
      table(
        "ssk-holders-table",
        say("holdersCaption"),
        [
          say("colRole"),
          say("colUnit"),
          say("colHolder"),
          say("colCapacity"),
          say("colDecree"),
          say("colPeriod"),
          say("colStatus"),
          say("colActions")
        ],
        state.holders.map((holder) => {
          const current = holderState(holder, today);
          const period = say("periodRange", {
            from: formatDay(holder.effectiveFrom),
            to: holder.effectiveTo
              ? formatLastDay(holder.effectiveTo)
              : say("untilFurtherNotice")
          });

          return [
            document.createTextNode(holder.roleLabel),
            document.createTextNode(holder.unitName),
            document.createTextNode(holder.holderName),
            document.createTextNode(say(CAPACITY_KEY[holder.capacity])),
            el("span", { class: "cell-code" }, holder.decreeRef),
            document.createTextNode(period),
            pill(
              say(HOLDER_STATE_KEY[current]),
              current === "inForce" ? "success" : "neutral",
              HOLDER_STATE_GLYPH[current]
            ),
            holder.revokedAt || !caps.revokeHolders
              ? document.createTextNode("")
              : el(
                  "div",
                  { class: "row-actions" },
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      "data-ssk-revoke": holder.id,
                      "aria-label": `${say("revoke")}: ${holder.holderName}, ${holder.roleLabel}`
                    },
                    say("revoke")
                  )
                )
          ];
        })
      )
    );
  }

  async function loadHolders(): Promise<void> {
    fill(
      holdersBody,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.listOfficeHolders({
      limit: "50",
      unitId: state.holderFilter || undefined
    });

    if (!result.ok) {
      listProblem(holdersBody, result, "data-ssk-retry-holders");

      return;
    }

    state.holders = result.data.items;
    renderHolders();
  }

  async function submitHolder({ data }: SubmitContext): Promise<void> {
    const value = (name: string): string => String(data.get(name) ?? "").trim();
    const errors: FieldErrors = {};
    const acting = value("capacity") !== "definitive";

    if (!value("unitId")) errors["ssk-holder-unitId"] = say("errRequired");
    if (!UUID.test(value("tenantUserId")))
      errors["ssk-holder-tenantUserId"] = value("tenantUserId")
        ? say("errFormat")
        : say("errRequired");
    if (value("decreeRef").length < 3)
      errors["ssk-holder-decreeRef"] = value("decreeRef")
        ? say("errFormat")
        : say("errRequired");
    if (!value("effectiveFrom"))
      errors["ssk-holder-effectiveFrom"] = say("errRequired");
    if (acting && !value("effectiveTo"))
      errors["ssk-holder-effectiveTo"] = say("errRequired");
    if (
      value("effectiveTo") &&
      value("effectiveFrom") &&
      value("effectiveTo") < value("effectiveFrom")
    ) {
      errors["ssk-holder-effectiveTo"] = say("errFormat");
    }

    if (Object.keys(errors).length > 0) {
      showErrors(holderSummary, holderForm, holderSpecs, errors);

      return;
    }

    const result = await api.assignOfficeHolder({
      unitId: value("unitId"),
      roleKey: value("roleKey") as SskRoleKey,
      tenantUserId: value("tenantUserId"),
      capacity: value("capacity") as SskCapacity,
      decreeRef: value("decreeRef"),
      effectiveFrom: wibDayStart(value("effectiveFrom")),
      effectiveTo: value("effectiveTo")
        ? wibDayAfter(value("effectiveTo"))
        : null
    });

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, holderFieldByName);
      let general: string | undefined;

      if (result.code === "HOLDER_OVERLAP") {
        fieldErrors["ssk-holder-capacity"] = say("errHolderOverlap");
      } else if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result);
      }
      showErrors(holderSummary, holderForm, holderSpecs, fieldErrors, general);

      return;
    }

    showErrors(holderSummary, holderForm, holderSpecs, {});
    holderForm.reset();
    accountPicker.clear();
    notify(say("savedHolder"));
    await loadHolders();
  }

  // Revoke asks for a reason (docs/ssk/ux.md rule 5) in a native dialog.
  const revokeSummary = summaryBox("ssk-revoke-summary");
  const revokeTitle = el("h3", { id: "ssk-revoke-title" });
  const revokeSpecs: FieldSpec[] = [
    { id: "ssk-revoke-reason", label: say("revokeReason") }
  ];
  const revokeForm = el(
    "form",
    { id: "ssk-revoke-form", class: "admin-create-form", novalidate: true },
    revokeSummary,
    ...field(revokeSpecs[0]!, el("textarea", { rows: "3", maxlength: "1000" })),
    el("button", { type: "submit", id: "ssk-revoke-submit" }, say("revoke")),
    el(
      "button",
      { type: "button", class: "module-toggle", "data-ssk-cancel-revoke": "" },
      say("cancel")
    )
  );
  const revokeDialog = el(
    "dialog",
    { id: "ssk-revoke-dialog", "aria-labelledby": "ssk-revoke-title" },
    revokeTitle,
    revokeForm
  );

  async function submitRevoke({ data }: SubmitContext): Promise<void> {
    const reason = String(data.get("reason") ?? "").trim();

    if (!state.revoking) return;
    if (reason.length < 10) {
      showErrors(revokeSummary, revokeForm, revokeSpecs, {
        "ssk-revoke-reason": say("errReasonShort")
      });

      return;
    }

    const result = await api.revokeOfficeHolder(state.revoking.id, reason);

    if (!result.ok) {
      showErrors(
        revokeSummary,
        revokeForm,
        revokeSpecs,
        {},
        result.code === "STATE_CONFLICT"
          ? say("errTermEnded")
          : failureText(result)
      );

      return;
    }

    showErrors(revokeSummary, revokeForm, revokeSpecs, {});
    revokeDialog.close();
    revokeForm.reset();
    state.revoking = null;
    notify(say("revokedHolder"));
    await loadHolders();
  }

  // ---- work area ---------------------------------------------------------------

  const areaSpecs: FieldSpec[] = [
    { id: "ssk-areas-villageCodes", label: say("fieldVillages") }
  ];
  const areasBody = el("div", { id: "ssk-areas-body" });
  const areasSelect = el("select", { id: "ssk-areas-unit" });
  const areasSummary = summaryBox("ssk-areas-summary");
  const areasForm = el(
    "form",
    {
      id: "ssk-areas-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-label": say("areasHeading")
    },
    areasSummary,
    ...field(
      areaSpecs[0]!,
      el("textarea", { rows: "5", spellcheck: "false" }),
      say("hintVillages")
    ),
    el("button", { type: "submit", id: "ssk-areas-submit" }, say("saveAreas"))
  );
  areasForm.hidden = true;

  function renderAreas(): void {
    areasForm.hidden = !state.areas || !caps.manageUnits;

    if (!state.areas) {
      fill(areasBody, el("p", { class: "cell-muted" }, say("areasPick")));

      return;
    }

    input(areasForm, "ssk-areas-villageCodes").value = state.areas.villages
      .map((village) => village.code)
      .join("\n");
    fill(
      areasBody,
      state.areas.villages.length === 0
        ? emptyState(say("areasEmpty"))
        : table(
            "ssk-areas-table",
            say("villagesCaption"),
            [say("colVillageCode"), say("colVillage")],
            state.areas.villages.map((village) => [
              el("span", { class: "cell-code" }, village.code),
              document.createTextNode(village.name)
            ])
          )
    );
  }

  async function loadAreas(unitId: string): Promise<void> {
    state.areasUnitId = unitId;
    (areasSelect as HTMLSelectElement).value = unitId;
    showErrors(areasSummary, areasForm, areaSpecs, {});

    if (!unitId) {
      state.areas = null;
      renderAreas();

      return;
    }

    fill(
      areasBody,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.getServiceAreas(unitId);

    if (!result.ok) {
      state.areas = null;
      areasForm.hidden = true;
      listProblem(areasBody, result, "data-ssk-retry-areas");

      return;
    }

    state.areas = result.data;
    renderAreas();
  }

  async function submitAreas({ data }: SubmitContext): Promise<void> {
    if (!state.areas) return;
    const lines = String(data.get("villageCodes") ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const codes = [...new Set(lines)];

    if (codes.some((code) => !VILLAGE_CODE.test(code)) || codes.length > 100) {
      showErrors(areasSummary, areasForm, areaSpecs, {
        "ssk-areas-villageCodes": say("errFormat")
      });

      return;
    }

    const result = await api.replaceServiceAreas(state.areas.unitId, {
      villageCodes: codes,
      rowVersion: state.areas.rowVersion
    });

    if (!result.ok) {
      const errors: FieldErrors = {};
      let general: string | undefined;

      if (result.code === "AREA_TAKEN") {
        errors["ssk-areas-villageCodes"] = say("errAreaTaken", {
          village: String(result.details?.villageCode ?? ""),
          unit: String(result.details?.unitName ?? "")
        });
      } else if (result.code === "OUTSIDE_PARENT_AREA") {
        const village = String(result.details?.villageCode ?? "");
        errors["ssk-areas-villageCodes"] =
          result.details?.reason === "used_by_child"
            ? say("errOutsideParentUsed", { village })
            : say("errOutsideParent", { village });
      } else {
        Object.assign(
          errors,
          serverFieldErrors(result, { villageCodes: "ssk-areas-villageCodes" })
        );
        if (Object.keys(errors).length === 0) general = failureText(result);
      }
      showErrors(areasSummary, areasForm, areaSpecs, errors, general);

      return;
    }

    state.areas = result.data;
    showErrors(areasSummary, areasForm, areaSpecs, {});
    renderAreas();
    notify(say("savedAreas"));
  }

  // ---- unit pickers ----------------------------------------------------------

  function syncUnitSelects(): void {
    const options_ = (blank?: string) => [
      ...(blank ? [el("option", { value: "" }, blank)] : []),
      ...orderUnits(state.units).map(({ unit }) =>
        el("option", { value: unit.id }, unit.name)
      )
    ];
    const keep = (select_: HTMLElement, blank?: string): void => {
      const previous = (select_ as HTMLSelectElement).value;
      fill(select_, ...options_(blank));
      (select_ as HTMLSelectElement).value = previous;
    };

    keep(holderFilter, say("allUnits"));
    keep(input(holderForm, "ssk-holder-unitId"), say("chooseUnit"));
    keep(areasSelect, say("chooseUnit"));
  }

  // ---- assemble ----------------------------------------------------------------

  const section = (
    id: string,
    heading: string,
    ...children: Child[]
  ): HTMLElement =>
    el(
      "section",
      { id, class: "admin-section", "aria-labelledby": `${id}-heading` },
      el("h2", { id: `${id}-heading`, class: "admin-section-title" }, heading),
      ...children
    );

  // The step-up prompt: a native dialog, filled in by `promptStepUpCode`
  // (commerce-stepup-client.ts, the helper the other admin screens use).
  const stepUpDialog = el(
    "dialog",
    {
      id: SSK_STEP_UP_DIALOG_ID,
      role: "alertdialog",
      "aria-labelledby": "ssk-stepup-title",
      "aria-describedby": "ssk-stepup-message"
    },
    el(
      "div",
      { class: "admin-create-form" },
      el("h3", { id: "ssk-stepup-title" }, say("stepUpTitle")),
      el("p", { id: "ssk-stepup-message" }, say("stepUpMessage")),
      el("label", { for: "ssk-stepup-code" }, say("stepUpCode")),
      el("input", {
        id: "ssk-stepup-code",
        name: "code",
        type: "text",
        inputmode: "numeric",
        autocomplete: "one-time-code",
        spellcheck: "false",
        maxlength: "20"
      }),
      el(
        "button",
        { type: "button", class: "module-toggle", "data-stepup-cancel": "" },
        say("cancel")
      ),
      el(
        "button",
        { type: "button", id: "ssk-stepup-confirm", "data-stepup-confirm": "" },
        say("stepUpConfirm")
      )
    )
  );

  const canAssign = caps.assignHolders && caps.manageUnits;

  fill(
    root,
    flash,
    section(
      "ssk-units",
      say("unitsHeading"),
      unitsBody,
      unitsMore,
      caps.manageUnits ? unitForm : null
    ),
    caps.readHolders
      ? section(
          "ssk-holders",
          say("holdersHeading"),
          el("label", { for: "ssk-holder-filter" }, say("filterUnit")),
          holderFilter,
          holdersBody,
          // The account picker is gated by `ssk.units.manage`, so assigning
          // needs both keys to be usable.
          canAssign ? holderForm : null
        )
      : null,
    section(
      "ssk-areas",
      say("areasHeading"),
      el("label", { for: "ssk-areas-unit" }, say("areasUnit")),
      areasSelect,
      areasBody,
      caps.manageUnits ? areasForm : null
    ),
    caps.revokeHolders && caps.readHolders ? revokeDialog : null,
    stepUpDialog
  );
  renderAreas();

  onSubmit("ssk-unit-form", submitUnit);
  onSubmit("ssk-holder-form", submitHolder);
  onSubmit("ssk-revoke-form", submitRevoke);
  onSubmit("ssk-areas-form", submitAreas);

  onAction("[data-ssk-edit-unit]", (button) => {
    const unit = state.units.find(
      (entry) => entry.id === button.dataset.sskEditUnit
    );
    if (unit) setEditing(unit);
  });
  onAction("[data-ssk-cancel-edit]", () => setEditing(null));
  onAction("[data-ssk-more-units]", () => loadUnits(true));
  onAction("[data-ssk-retry-units]", () => loadUnits());
  onAction("[data-ssk-retry-holders]", () => loadHolders());
  onAction("[data-ssk-retry-areas]", () => loadAreas(state.areasUnitId));
  onAction("[data-ssk-areas]", async (button) => {
    const id = button.dataset.sskAreas ?? "";
    await loadAreas(id);
    areasSelect.scrollIntoView({ block: "center" });
    areasSelect.focus();
  });
  onAction("[data-ssk-revoke]", (button) => {
    const holder = state.holders.find(
      (entry) => entry.id === button.dataset.sskRevoke
    );
    if (!holder) return;
    state.revoking = holder;
    revokeTitle.textContent = say("revokeTitle", { holder: holder.holderName });
    showErrors(revokeSummary, revokeForm, revokeSpecs, {});
    revokeForm.reset();
    revokeDialog.showModal();
    input(revokeForm, "ssk-revoke-reason").focus();
  });
  onAction("[data-ssk-cancel-revoke]", () => {
    revokeDialog.close();
    state.revoking = null;
  });

  holderFilter.addEventListener("change", () => {
    state.holderFilter = (holderFilter as HTMLSelectElement).value;
    void loadHolders();
  });
  areasSelect.addEventListener("change", () => {
    void loadAreas((areasSelect as HTMLSelectElement).value);
  });

  void loadUnits();
  if (caps.readHolders) void loadHolders();
  if (caps.manageUnits) void officePicker.run("");
  if (canAssign) accountPicker.clear();
}
