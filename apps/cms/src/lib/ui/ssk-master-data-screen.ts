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
import {
  asWritten,
  askDialog,
  askStepUpCodeIn,
  chooser,
  el,
  emptyState,
  failureText,
  field,
  fieldRow,
  fill,
  formActions,
  formHeading,
  goOnAt,
  goOnTo,
  listProblem,
  onAction,
  onSubmit,
  pageNotices,
  pill,
  section,
  select,
  serverFieldErrors,
  showErrors,
  standStill,
  stepUpDialog,
  summaryBox,
  table,
  wordsAbout,
  type FailureWords,
  type FieldErrors,
  type FieldSpec,
  type SubmitContext
} from "./ssk-ui-kit";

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
export const askSskStepUpCode = askStepUpCodeIn(SSK_STEP_UP_DIALOG_ID);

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

  // Each section speaks for itself: the page is long, and the reader works in one.
  const unitNotices = pageNotices("ssk-units-flash", "ssk-units-problem");
  const holderNotices = pageNotices("ssk-holders-flash", "ssk-holders-problem");
  const areaNotices = pageNotices("ssk-areas-flash", "ssk-areas-problem");

  const words: FailureWords = {
    accessDenied: say("errAccessDenied"),
    secondFactor: say("errSecondFactor"),
    stepUp: say("errStepUp"),
    stepUpCancelled: say("errStepUpCancelled"),
    stepUpNotActive: say("errStepUpNotActive"),
    stepUpLocked: say("errStepUpLocked"),
    stepUpFailed: say("errStepUpFailed"),
    rate: say("errRate"),
    notFound: say("errNotFound"),
    stateConflict: say("errStateConflict"),
    idempotency: say("errIdempotency"),
    // No operation of this screen decides on somebody's own work.
    selfDecision: say("errGeneric"),
    stale: say("errStale"),
    generic: say("errGeneric")
  };
  const listWords = {
    denied: say("denied"),
    loadError: say("loadError"),
    retry: say("retry")
  };

  function flag(
    box: HTMLElement,
    form: HTMLElement,
    specs: FieldSpec[],
    errors: FieldErrors,
    general?: string
  ): void {
    showErrors(box, form, specs, errors, say("errSummary"), general);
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
              : (wordsAbout(result, "search") ?? say("pickerError"));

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
  const unitLegend = formHeading("ssk-unit-legend", say("formCreateUnit"));
  const unitStatusRow = select(unitSpec("status"), [
    { value: "active", label: say("statusActive") },
    { value: "inactive", label: say("statusInactive") }
  ]);
  const unitCancel = el(
    "button",
    {
      type: "button",
      id: "ssk-unit-cancel",
      class: "btn-secondary",
      "data-ssk-cancel-edit": ""
    },
    say("cancel")
  );
  /** Where a picker says that it searches, or that nothing matches. */
  const pickerStatus = (id: string): HTMLElement =>
    el("span", { id, class: "cell-muted", role: "status" });
  const officeStatus = pickerStatus("ssk-unit-officeId-status");
  const unitForm = el(
    "form",
    {
      id: "ssk-unit-form",
      class: "admin-card admin-form",
      novalidate: true,
      "aria-labelledby": "ssk-unit-legend"
    },
    unitLegend,
    unitSummary,
    fieldRow(
      field(
        unitSpec("officeSearch"),
        el("input", {
          type: "search",
          autocomplete: "off",
          spellcheck: "false"
        })
      ),
      select(unitSpec("officeId"), [], say("hintOffice"), officeStatus)
    ),
    fieldRow(
      select(
        unitSpec("unitKind"),
        SSK_UNIT_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) }))
      ),
      select(
        unitSpec("orgLevel"),
        SSK_ORG_LEVELS.map((level) => ({
          value: level,
          label: say(LEVEL_KEY[level])
        }))
      )
    ),
    field(
      unitSpec("letterCode"),
      el("input", { type: "text", autocomplete: "off", maxlength: "20" }),
      say("hintLetterCode")
    ),
    field(
      unitSpec("letterheadAddress"),
      el("input", { type: "text", maxlength: "240" })
    ),
    field(
      unitSpec("letterheadContact"),
      el("input", { type: "text", maxlength: "240" })
    ),
    unitStatusRow,
    formActions(
      el(
        "button",
        { type: "submit", id: "ssk-unit-submit", class: "btn-primary" },
        say("saveUnit")
      ),
      unitCancel
    )
  );

  unitStatusRow.hidden = true;
  unitCancel.hidden = true;

  const input = (form: HTMLElement, id: string): HTMLInputElement =>
    form.querySelector<HTMLInputElement>(`#${id}`)!;
  const picked = (form: HTMLElement, id: string): HTMLSelectElement =>
    form.querySelector<HTMLSelectElement>(`#${id}`)!;

  const officePicker = bindPicker({
    box: input(unitForm, "ssk-unit-officeSearch"),
    list: picked(unitForm, "ssk-unit-officeId"),
    status: officeStatus,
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

  /** Reads the next page, or the list again as far as it was read before. */
  async function loadUnits(more = false): Promise<void> {
    const known = state.units.length;
    const units = more ? [...state.units] : [];
    let cursor = more ? state.unitsCursor : null;

    if (!more) {
      fill(
        unitsBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(unitsMore);
    }
    do {
      const result = await api.listUnits({
        limit: "50",
        cursor: cursor ?? undefined
      });

      if (!result.ok) {
        listProblem(
          more ? unitsMore : unitsBody,
          result,
          more ? "data-ssk-more-units" : "data-ssk-retry-units",
          listWords
        );

        return;
      }
      units.push(...result.data.items);
      cursor = result.data.nextCursor;
    } while (cursor && units.length < known);

    state.units = units;
    state.unitsCursor = cursor;
    state.unitsLoaded = true;
    renderUnits();
    if (more) goOnAt(units.slice(known).map(({ id }) => id));
  }

  function setEditing(unit: SskUnit | null): void {
    const left = state.editing;

    unitNotices.clear();
    state.editing = unit;
    unitLegend.textContent = unit ? say("formEditUnit") : say("formCreateUnit");
    unitCancel.hidden = !unit;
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
    flag(unitSummary, unitForm, unitSpecs, {});
    if (unit) goOnTo(input(unitForm, "ssk-unit-unitKind"));
    else goOnAt([left?.id], "sskEditUnit");
  }

  const unitFieldByName: Record<string, string> = Object.fromEntries(
    unitSpecs.map((spec) => [spec.id.replace("ssk-unit-", ""), spec.id])
  );

  async function submitUnit({ data }: SubmitContext): Promise<void> {
    unitNotices.clear();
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
      flag(unitSummary, unitForm, unitSpecs, errors);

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
    const result = await standStill(
      unitSection,
      state.editing
        ? api.updateUnit(state.editing.id, body)
        : api.createUnit(body)
    );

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
      } else if (result.code === "STALE_VERSION" && state.editing) {
        const { id, rowVersion } = state.editing;

        await standStill(unitSection, loadUnits());
        const current = state.units.find(
          (unit) => unit.id === id && unit.rowVersion !== rowVersion
        );

        if (current) setEditing(current);
        general = say(current ? "errUnitReloaded" : "errStale");
      } else if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result, words);
      }
      flag(unitSummary, unitForm, unitSpecs, fieldErrors, general);

      return;
    }

    flag(unitSummary, unitForm, unitSpecs, {});
    unitForm.reset();
    // Leaving edit mode also re-reads the office list: the office just
    // registered is no longer a candidate.
    setEditing(null);
    await loadUnits();
    unitNotices.notify(say("savedUnit"));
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
  const accountStatus = pickerStatus("ssk-holder-tenantUserId-status");
  const holderForm = el(
    "form",
    {
      id: "ssk-holder-form",
      class: "admin-card admin-form",
      novalidate: true,
      "aria-labelledby": "ssk-holder-legend"
    },
    formHeading("ssk-holder-legend", say("formAssign")),
    holderSummary,
    fieldRow(
      select(holderSpec("unitId"), []),
      select(
        holderSpec("roleKey"),
        SSK_ROLE_KEYS.map((role) => ({
          value: role,
          label: say(ROLE_KEY[role])
        }))
      )
    ),
    fieldRow(
      field(
        holderSpec("userSearch"),
        el("input", {
          type: "search",
          autocomplete: "off",
          spellcheck: "false"
        }),
        say("hintUser")
      ),
      select(holderSpec("tenantUserId"), [], undefined, accountStatus)
    ),
    fieldRow(
      select(
        holderSpec("capacity"),
        SSK_CAPACITIES.map((capacity) => ({
          value: capacity,
          label: say(CAPACITY_KEY[capacity])
        }))
      ),
      field(
        holderSpec("decreeRef"),
        el("input", { type: "text", autocomplete: "off", maxlength: "120" })
      )
    ),
    fieldRow(
      field(holderSpec("effectiveFrom"), el("input", { type: "date" })),
      field(
        holderSpec("effectiveTo"),
        el("input", { type: "date" }),
        say("hintTo")
      )
    ),
    formActions(
      el(
        "button",
        { type: "submit", id: "ssk-holder-submit", class: "btn-primary" },
        say("assign")
      )
    )
  );

  const accountPicker = bindPicker({
    box: input(holderForm, "ssk-holder-userSearch"),
    list: picked(holderForm, "ssk-holder-tenantUserId"),
    status: accountStatus,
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
            el(
              "div",
              {},
              pill(
                say(HOLDER_STATE_KEY[current]),
                current === "inForce" ? "success" : "neutral",
                HOLDER_STATE_GLYPH[current]
              ),
              holder.revokedAt
                ? asWritten(
                    el(
                      "div",
                      { class: "cell-muted", "data-ssk-ended": "" },
                      say("holderRevokedOn", {
                        day: formatDay(holder.revokedAt),
                        reason: holder.revokeReason ?? ""
                      })
                    )
                  )
                : null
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
      listProblem(holdersBody, result, "data-ssk-retry-holders", listWords);

      return;
    }

    state.holders = result.data.items;
    renderHolders();
  }

  async function submitHolder({ data }: SubmitContext): Promise<void> {
    holderNotices.clear();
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
      flag(holderSummary, holderForm, holderSpecs, errors);

      return;
    }

    const result = await standStill(
      holderSection,
      api.assignOfficeHolder({
        unitId: value("unitId"),
        roleKey: value("roleKey") as SskRoleKey,
        tenantUserId: value("tenantUserId"),
        capacity: value("capacity") as SskCapacity,
        decreeRef: value("decreeRef"),
        effectiveFrom: wibDayStart(value("effectiveFrom")),
        effectiveTo: value("effectiveTo")
          ? wibDayAfter(value("effectiveTo"))
          : null
      })
    );

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, holderFieldByName);
      let general: string | undefined;

      if (result.code === "HOLDER_OVERLAP") {
        fieldErrors["ssk-holder-capacity"] = say("errHolderOverlap");
      } else if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result, words);
      }
      flag(holderSummary, holderForm, holderSpecs, fieldErrors, general);

      return;
    }

    flag(holderSummary, holderForm, holderSpecs, {});
    holderForm.reset();
    accountPicker.clear();
    await loadHolders();
    holderNotices.notify(say("savedHolder"));
  }

  // Revoke asks for a reason (docs/ssk/ux.md rule 5) in a native dialog.
  const revoke = askDialog(
    "ssk-revoke",
    { id: "ssk-revoke-reason", label: say("revokeReason") },
    el("textarea", { rows: "3", maxlength: "1000" }),
    {
      hint: say("hintRevokeReason"),
      cancel: say("cancel"),
      errSummary: say("errSummary")
    },
    "data-ssk-cancel-revoke",
    holderNotices
  );

  async function submitRevoke(): Promise<void> {
    const holder = state.revoking;
    const reason = revoke.value();

    if (!holder) return;
    if (reason.length < 10) {
      revoke.show(undefined, say("errReasonShort"));

      return;
    }

    const result = await api.revokeOfficeHolder(holder.id, reason);
    // The dialog may be closed, or open for another term, by the time of the answer.
    const same = state.revoking?.id === holder.id;

    if (!result.ok) {
      const wrongReason = wordsAbout(result, "reason");

      revoke.refuse(
        same,
        (why) => say("notRevoked", { holder: holder.holderName, reason: why }),
        wrongReason
          ? undefined
          : result.code === "STATE_CONFLICT"
            ? say("errTermEnded")
            : failureText(result, words),
        wrongReason
      );

      return;
    }

    if (same) {
      revoke.close();
      state.revoking = null;
    }
    await loadHolders();
    holderNotices.notify(say("revokedHolder"));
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
      class: "admin-card admin-form",
      novalidate: true,
      "aria-label": say("areasHeading")
    },
    areasSummary,
    field(
      areaSpecs[0]!,
      el("textarea", { rows: "5", spellcheck: "false" }),
      say("hintVillages")
    ),
    formActions(
      el(
        "button",
        { type: "submit", id: "ssk-areas-submit", class: "btn-primary" },
        say("saveAreas")
      )
    )
  );
  const areasCodes = input(areasForm, "ssk-areas-villageCodes");
  /** Codes that are typed and not saved, by unit, with the version they were typed on. */
  const typedCodes = new Map<string, { text: string; rowVersion: number }>();

  areasForm.hidden = true;
  areasCodes.addEventListener("input", () => {
    if (!state.areas) return;
    const { unitId, rowVersion } = state.areas;

    typedCodes.set(unitId, { text: areasCodes.value, rowVersion });
  });

  function renderAreas(): void {
    areasForm.hidden = !state.areas || !caps.manageUnits;

    if (!state.areas) {
      fill(areasBody, el("p", { class: "cell-muted" }, say("areasPick")));

      return;
    }

    areasCodes.value =
      typedCodes.get(state.areas.unitId)?.text ??
      state.areas.villages.map((village) => village.code).join("\n");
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
    areaNotices.clear();
    state.areasUnitId = unitId;
    state.areas = null;
    (areasSelect as HTMLSelectElement).value = unitId;
    flag(areasSummary, areasForm, areaSpecs, {});
    renderAreas();
    if (!unitId) return;

    fill(
      areasBody,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.getServiceAreas(unitId);

    // Another unit was chosen meanwhile: its answer is the one to show.
    if (state.areasUnitId !== unitId) return;
    if (!result.ok) {
      listProblem(areasBody, result, "data-ssk-retry-areas", listWords);

      return;
    }

    const typed = typedCodes.get(unitId);

    state.areas = typed
      ? { ...result.data, rowVersion: typed.rowVersion }
      : result.data;
    renderAreas();
  }

  async function submitAreas({ data }: SubmitContext): Promise<void> {
    if (!state.areas) return;
    areaNotices.clear();
    const lines = String(data.get("villageCodes") ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const codes = [...new Set(lines)];

    if (codes.some((code) => !VILLAGE_CODE.test(code)) || codes.length > 100) {
      flag(areasSummary, areasForm, areaSpecs, {
        "ssk-areas-villageCodes": say("errFormat")
      });

      return;
    }

    const { unitId, rowVersion } = state.areas;
    // The list of units leads to another work area too.
    const result = await standStill(
      root,
      api.replaceServiceAreas(unitId, { villageCodes: codes, rowVersion })
    );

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
      } else if (result.code === "STALE_VERSION") {
        const typed = typedCodes.get(unitId);

        typedCodes.delete(unitId);
        await standStill(root, loadAreas(unitId));
        if (!state.areas) {
          if (typed) typedCodes.set(unitId, typed);
          areaNotices.complain(say("errStale"));

          return;
        }
        general = say("errAreasReloaded");
      } else {
        Object.assign(
          errors,
          serverFieldErrors(result, { villageCodes: "ssk-areas-villageCodes" })
        );
        if (Object.keys(errors).length === 0)
          general = failureText(result, words);
      }
      flag(areasSummary, areasForm, areaSpecs, errors, general);

      return;
    }

    typedCodes.delete(unitId);
    state.areas = result.data;
    flag(areasSummary, areasForm, areaSpecs, {});
    renderAreas();
    areaNotices.notify(say("savedAreas"));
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

  const canAssign = caps.assignHolders && caps.manageUnits;
  const unitSection = section(
    "ssk-units",
    say("unitsHeading"),
    ...unitNotices.lines,
    unitsBody,
    unitsMore,
    caps.manageUnits ? unitForm : null
  );
  const holderSection = section(
    "ssk-holders",
    say("holdersHeading"),
    ...holderNotices.lines,
    chooser(
      { id: "ssk-holder-filter", label: say("filterUnit") },
      holderFilter
    ),
    holdersBody,
    // The account picker is gated by `ssk.units.manage`, so assigning needs both
    // keys to be usable.
    canAssign ? holderForm : null
  );
  const areaSection = section(
    "ssk-areas",
    say("areasHeading"),
    ...areaNotices.lines,
    chooser({ id: "ssk-areas-unit", label: say("areasUnit") }, areasSelect),
    areasBody,
    caps.manageUnits ? areasForm : null
  );

  fill(
    root,
    unitSection,
    caps.readHolders ? holderSection : null,
    areaSection,
    caps.revokeHolders && caps.readHolders ? revoke.dialog : null,
    stepUpDialog(SSK_STEP_UP_DIALOG_ID, {
      title: say("stepUpTitle"),
      message: say("stepUpMessage"),
      code: say("stepUpCode"),
      confirm: say("stepUpConfirm"),
      cancel: say("cancel")
    })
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
    const read = loadAreas(button.dataset.sskAreas ?? "");

    areasSelect.scrollIntoView({ block: "center" });
    areasSelect.focus();
    await read;
  });
  onAction("[data-ssk-revoke]", (button) => {
    const holder = state.holders.find(
      (entry) => entry.id === button.dataset.sskRevoke
    );
    if (!holder) return;
    state.revoking = holder;
    revoke.open(
      say("revokeTitle", { holder: holder.holderName }),
      say("revoke")
    );
  });
  onAction("[data-ssk-cancel-revoke]", () => {
    revoke.close();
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
