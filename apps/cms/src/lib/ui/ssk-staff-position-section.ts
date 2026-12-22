/**
 * The section "Rank and position of the employees" of screen UI-10 (REQ-078): the
 * employees of the administrator's units, what is recorded for each, and the form that
 * records it. It is mounted in its own root, next to `ssk-master-data-screen.ts`.
 *
 * What the section shows is what `sskStaffPositionList` and `sskStaffPositionRecord`
 * answer. Two things follow from the contract and are easy to miss:
 *
 * - `current` can belong to a unit the person has left. It is then not printed, so the
 *   person counts as not filled in, and the row says where the entry comes from.
 * - Nothing is edited in place. Saving records a position from a day on, and the
 *   answer is the whole row, which replaces the one on the page. The list keeps its
 *   place and its filter, so an administrator can work down it.
 *
 * The form can be closed, and opened for somebody else, while an answer is on its way.
 * That answer is told above the list, with the name of the person it is about, and
 * leaves the open form alone. A refusal waits until no form covers the page.
 */
import { onAction, onSubmit } from "./admin-form-client";
import type {
  SskApi,
  SskApiFailure,
  SskStaffPosition,
  SskStaffPositionEntry,
  SskTravelClass
} from "./ssk-api-client";
import type { SskStaffPositionText } from "./ssk-staff-position-text";
import {
  el,
  emptyState,
  field,
  fill,
  formatCalendarDay,
  listProblem,
  pill,
  section,
  select,
  serverFieldErrors,
  showErrors,
  summaryBox,
  table,
  wibToday,
  type Child,
  type FieldErrors,
  type FieldSpec
} from "./ssk-ui-kit";

export type SskStaffPositionOptions = {
  text: SskStaffPositionText;
  api: SskApi;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
};

/** The recorded position that letters print now, if there is one. */
function inForce(entry: SskStaffPositionEntry): SskStaffPosition | null {
  return entry.current?.unitId === entry.unitId ? entry.current : null;
}

function titleAndRank(position: SskStaffPosition): string {
  return position.rankGrade
    ? `${position.positionTitle} (${position.rankGrade})`
    : position.positionTitle;
}

function styled<T extends HTMLElement>(
  node: T,
  properties: Record<string, string>
): T {
  for (const [name, value] of Object.entries(properties)) {
    node.style.setProperty(name, value);
  }

  return node;
}

/** One control under its label, with the hint and the error below it. */
function group(...children: Child[]): HTMLElement {
  return el("div", { class: "admin-field" }, ...children);
}

export function mountSskStaffPositions(
  root: HTMLElement,
  options: SskStaffPositionOptions
): void {
  const { text, api } = options;
  const now = options.now ?? (() => new Date());
  const say = (
    key: keyof SskStaffPositionText,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  const state = {
    entries: [] as SskStaffPositionEntry[],
    cursor: null as string | null,
    search: "",
    missing: false,
    generation: 0,
    editing: null as SskStaffPositionEntry | null
  };

  // ---- the list ------------------------------------------------------------------

  /** A message above the list, until the next form opens or the list is read again. */
  function notice(id: string, role: string, className: string): HTMLElement {
    const node = el("p", { id, role, class: className });

    node.hidden = true;

    return node;
  }

  const flash = notice("ssk-position-flash", "status", "state-notice");
  const problem = notice(
    "ssk-position-problem",
    "alert",
    "state-notice state-notice--error"
  );

  function tell(node: HTMLElement, words: string): void {
    node.textContent = words;
    node.hidden = false;
  }

  function clearNotices(): void {
    flash.hidden = true;
    problem.hidden = true;
  }

  const listBody = el("div", { id: "ssk-position-body" });
  const listMore = el("div", { id: "ssk-position-more" });
  const filterForm = el(
    "form",
    {
      id: "ssk-position-filter",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-positions-heading"
    },
    styled(
      group(
        ...field(
          { id: "ssk-position-search", label: say("fieldSearch") },
          el("input", { type: "search", autocomplete: "off", maxlength: "100" })
        )
      ),
      { flex: "2 1 16rem" }
    ),
    styled(
      group(
        ...select(
          { id: "ssk-position-recorded", label: say("fieldRecorded") },
          [
            { value: "", label: say("showAll") },
            { value: "missing", label: say("showMissing") }
          ]
        )
      ),
      { flex: "1 1 12rem" }
    ),
    el("button", { type: "submit", id: "ssk-position-apply" }, say("apply"))
  );

  const muted = (words: string): HTMLElement =>
    styled(el("span", { class: "cell-muted" }, words), { display: "block" });

  function upcomingWords(
    key: "upcoming" | "hintUpcoming",
    position: SskStaffPosition
  ): string {
    return say(key, {
      date: formatCalendarDay(position.effectiveFrom),
      position: titleAndRank(position),
      travelClass: position.travelClass
    });
  }

  function positionCell(entry: SskStaffPositionEntry): HTMLElement {
    const printed = inForce(entry);

    return el(
      "div",
      {},
      printed
        ? el("span", {}, printed.positionTitle)
        : pill(say("missing"), "warning", "\u2026"),
      printed ? muted(printed.rankGrade ?? say("noRank")) : null,
      !printed && entry.current
        ? muted(say("otherUnit", { unit: entry.current.unitName }))
        : null,
      !printed && !entry.current && entry.jobTitle
        ? muted(say("jobTitle", { title: entry.jobTitle }))
        : null,
      entry.upcoming ? muted(upcomingWords("upcoming", entry.upcoming)) : null
    );
  }

  function entryRow(entry: SskStaffPositionEntry): Node[] {
    const printed = inForce(entry);
    const action = printed || entry.upcoming ? say("change") : say("fillIn");

    return [
      el(
        "div",
        {},
        el("span", { class: "cell-name" }, entry.name),
        entry.nipMasked
          ? styled(muted(entry.nipMasked), { "white-space": "nowrap" })
          : null
      ),
      el("span", {}, entry.unitName),
      positionCell(entry),
      el("span", {}, printed?.travelClass ?? "-"),
      el("span", {}, printed ? formatCalendarDay(printed.effectiveFrom) : "-"),
      el(
        "div",
        { class: "row-actions" },
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            "data-ssk-position-edit": entry.employmentId,
            "aria-label": `${action}: ${entry.name}`
          },
          action
        )
      )
    ];
  }

  function emptyWords(): string {
    if (state.search) return say("emptySearch");

    return state.missing ? say("emptyMissing") : say("emptyAll");
  }

  function renderList(): void {
    fill(
      listBody,
      state.entries.length === 0
        ? emptyState(emptyWords())
        : table(
            "ssk-positions-table",
            say("caption"),
            [
              say("colEmployee"),
              say("colUnit"),
              say("colPosition"),
              say("colClass"),
              say("colFrom"),
              say("colActions")
            ],
            state.entries.map(entryRow)
          )
    );
    fill(
      listMore,
      state.cursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-positions": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  function focusRow(employmentId: string | undefined): void {
    root
      .querySelector<HTMLElement>(
        `[data-ssk-position-edit="${CSS.escape(employmentId ?? "")}"]`
      )
      ?.focus();
  }

  /** Reads the first page, or the next one below the rows that are there. */
  async function load(more: boolean): Promise<void> {
    const generation = ++state.generation;

    if (!more) {
      fill(
        listBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(listMore);
    }

    const result = await api.listStaffPositions({
      search: state.search,
      missing: state.missing ? "true" : "",
      cursor: more ? (state.cursor ?? "") : ""
    });

    if (generation !== state.generation) return;
    if (!result.ok) {
      listProblem(
        more ? listMore : listBody,
        result,
        more ? "data-ssk-more-positions" : "data-ssk-retry-positions",
        {
          denied: say("denied"),
          loadError: say("loadError"),
          retry: say("retry"),
          secondFactor: say("errSecondFactor")
        }
      );

      return;
    }

    state.entries = more
      ? [...state.entries, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    renderList();
    if (more) focusRow(result.data.items[0]?.employmentId);
  }

  // ---- the form ------------------------------------------------------------------

  const specs = {
    rankGrade: { id: "ssk-position-rankGrade", label: say("fieldRank") },
    positionTitle: {
      id: "ssk-position-positionTitle",
      label: say("fieldTitle")
    },
    travelClass: { id: "ssk-position-travelClass", label: say("fieldClass") },
    effectiveFrom: {
      id: "ssk-position-effectiveFrom",
      label: say("fieldFrom")
    }
  } satisfies Record<string, FieldSpec>;
  const summary = summaryBox("ssk-position-summary");
  const formTitle = styled(el("h3", { id: "ssk-position-title" }), {
    margin: "0"
  });
  const dayHint = (id: string): HTMLElement =>
    styled(el("p", { id, class: "cell-muted" }), { margin: "0" });
  const currentHint = dayHint("ssk-position-current");
  const upcomingHint = dayHint("ssk-position-upcoming");
  const form = el(
    "form",
    {
      id: "ssk-position-form",
      class: "admin-form",
      novalidate: true,
      "aria-labelledby": "ssk-position-title"
    },
    formTitle,
    summary,
    group(
      ...field(
        specs.positionTitle,
        el("input", { type: "text", autocomplete: "off", maxlength: "160" })
      )
    ),
    group(
      ...field(
        specs.rankGrade,
        el("input", { type: "text", autocomplete: "off", maxlength: "80" }),
        say("hintRank")
      )
    ),
    group(
      ...select(
        specs.travelClass,
        [
          { value: "", label: say("classChoose") },
          { value: "A", label: say("classA") },
          { value: "B", label: say("classB") },
          { value: "C", label: say("classC") }
        ],
        say("hintClass")
      )
    ),
    group(
      ...field(
        specs.effectiveFrom,
        el("input", { type: "date" }),
        say("hintFrom")
      ),
      currentHint,
      upcomingHint
    ),
    el(
      "div",
      { class: "row-actions" },
      el(
        "button",
        { type: "submit", id: "ssk-position-save", class: "btn-primary" },
        say("save")
      ),
      el(
        "button",
        {
          type: "button",
          class: "btn-secondary",
          "data-ssk-position-cancel": ""
        },
        say("cancel")
      )
    )
  );
  // The box of the admin's cards in place of the browser's own black frame.
  const dialog = styled(
    el(
      "dialog",
      { id: "ssk-position-dialog", "aria-labelledby": "ssk-position-title" },
      form
    ),
    {
      "box-sizing": "border-box",
      width: "min(36rem, calc(100vw - 2rem))",
      padding: "var(--sp-5)",
      border: "1px solid var(--color-border)",
      "border-radius": "var(--radius-md)",
      background: "var(--color-surface)",
      color: "var(--color-text)",
      "box-shadow": "var(--shadow-lg)"
    }
  );
  const control = (spec: FieldSpec): HTMLInputElement =>
    form.querySelector<HTMLInputElement>(`#${spec.id}`)!;

  // Both are part of what a screen reader says about the day.
  control(specs.effectiveFrom).setAttribute(
    "aria-describedby",
    `${control(specs.effectiveFrom).getAttribute("aria-describedby")} ${currentHint.id} ${upcomingHint.id}`
  );

  function hint(node: HTMLElement, words: string | null): void {
    node.hidden = words === null;
    node.textContent = words ?? "";
  }

  function show(errors: FieldErrors, general?: string): void {
    showErrors(
      summary,
      form,
      Object.values(specs),
      errors,
      say("errSummary"),
      general
    );
  }

  function openForm(entry: SskStaffPositionEntry): void {
    const printed = inForce(entry);
    // An entry of a former unit still gives the rank and the class, which move with
    // the person; the position is the one of the new unit when personnel data has it.
    const known = printed ?? entry.current ?? entry.upcoming;

    clearNotices();
    // A copy, so each opening is told from the one before, also for the same person.
    state.editing = { ...entry };
    formTitle.textContent = say("formTitle", { name: entry.name });
    control(specs.positionTitle).value = printed
      ? printed.positionTitle
      : (entry.jobTitle ?? known?.positionTitle ?? "");
    control(specs.rankGrade).value = known?.rankGrade ?? "";
    control(specs.travelClass).value = known?.travelClass ?? "";
    control(specs.effectiveFrom).value = wibToday(now());
    hint(
      currentHint,
      printed &&
        say("hintCurrent", { date: formatCalendarDay(printed.effectiveFrom) })
    );
    hint(
      upcomingHint,
      entry.upcoming && upcomingWords("hintUpcoming", entry.upcoming)
    );
    show({});
    dialog.showModal();
    control(specs.positionTitle).focus();
  }

  /** The refusals that belong to no field. */
  function refusal(failure: SskApiFailure): string {
    const fields = failure.details?.fields;

    if (
      Array.isArray(fields) &&
      fields.some(
        (entry: { field?: unknown }) => entry.field === "employmentId"
      )
    ) {
      return say("errEmployee");
    }

    switch (failure.code) {
      case "ACCESS_DENIED":
        return say("errAccessDenied");
      case "MFA_ENROLMENT_REQUIRED":
        return say("errSecondFactor");
      case "RATE_LIMITED":
        return say("errRate");
      case "IDEMPOTENCY_CONFLICT":
        return say("errIdempotency");
      default:
        return say("errGeneric");
    }
  }

  async function save(data: FormData): Promise<void> {
    const entry = state.editing;

    if (!entry) return;

    const value = (name: string): string => String(data.get(name) ?? "").trim();
    const effectiveFrom = value("effectiveFrom");
    const errors: FieldErrors = {};

    if (!value("positionTitle"))
      errors[specs.positionTitle.id] = say("errTitle");
    if (!value("travelClass")) errors[specs.travelClass.id] = say("errClass");
    if (!effectiveFrom) errors[specs.effectiveFrom.id] = say("errDay");
    if (Object.keys(errors).length > 0) {
      show(errors);

      return;
    }

    const result = await api.recordStaffPosition({
      employmentId: entry.employmentId,
      rankGrade: value("rankGrade") || null,
      positionTitle: value("positionTitle"),
      travelClass: value("travelClass") as SskTravelClass,
      effectiveFrom
    });

    const stillOpen = dialog.open && state.editing === entry;

    if (!result.ok) {
      const refused = serverFieldErrors(
        result,
        Object.fromEntries(
          Object.entries(specs).map(([name, spec]) => [name, spec.id])
        )
      );
      const [first] = Object.values(refused);

      const reason = first ?? refusal(result);
      const tellRefusal = (): void =>
        tell(problem, say("notSaved", { name: entry.name, reason }));

      if (stillOpen) {
        show(refused, first ? undefined : reason);
      } else if (dialog.open) {
        dialog.addEventListener("close", tellRefusal, { once: true });
      } else {
        tellRefusal();
      }

      return;
    }

    // The answer is the row as the list would show it. It stays on the page even when
    // the filter is "not filled in yet", so the administrator sees what was saved.
    state.entries = state.entries.map((other) =>
      other.employmentId === result.data.employmentId ? result.data : other
    );
    if (stillOpen) dialog.close();
    renderList();
    tell(
      flash,
      effectiveFrom > wibToday(now())
        ? say("savedLater", {
            name: result.data.name,
            date: formatCalendarDay(effectiveFrom)
          })
        : say("saved", { name: result.data.name })
    );
    if (stillOpen) focusRow(result.data.employmentId);
  }

  // ---- the page ------------------------------------------------------------------

  fill(
    root,
    section(
      "ssk-positions",
      say("heading"),
      el("p", { class: "cell-muted" }, say("intro")),
      filterForm,
      flash,
      problem,
      listBody,
      listMore
    ),
    dialog
  );

  onSubmit("ssk-position-filter", async ({ data }) => {
    const search = String(data.get("search") ?? "").trim();
    const error = filterForm.querySelector<HTMLElement>(
      "#ssk-position-search-error"
    )!;
    const box = filterForm.querySelector("#ssk-position-search")!;
    const tooShort = search.length === 1;

    error.textContent = tooShort ? say("errSearch") : "";
    error.hidden = !tooShort;
    if (tooShort) {
      box.setAttribute("aria-invalid", "true");

      return;
    }
    box.removeAttribute("aria-invalid");
    clearNotices();
    state.search = search;
    state.missing = data.get("recorded") === "missing";
    await load(false);
  });
  onSubmit("ssk-position-form", ({ data }) => save(data));
  onAction("[data-ssk-position-edit]", (button) => {
    const entry = state.entries.find(
      (other) => other.employmentId === button.dataset.sskPositionEdit
    );

    if (entry) openForm(entry);
  });
  onAction("[data-ssk-position-cancel]", () => dialog.close());
  onAction("[data-ssk-more-positions]", () => load(true));
  onAction("[data-ssk-retry-positions]", () => load(false));

  void load(false);
}
