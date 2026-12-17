/**
 * Screen UI-02 "Daftar dan kalender agenda" of Satu Sehat Kobar: the agendas of
 * the reader's unit as a searchable list and as a monthly calendar (REQ-003), and
 * the form that plans a new one as a draft (REQ-001).
 *
 * ## One screen, two backends (development flow steps 11.1 and 11.3)
 *
 * The screen reads and writes only through `ssk-api-client.ts`, which speaks the
 * contract, so it works the same against the repository-root mock
 * (`tools/ssk/mock.ts`) and the real routes. It renders into one root element so a
 * test can mount it on a bare page and drive it in a real browser.
 *
 * ## What the screen shows, and what it does not decide
 *
 * - **Only what the server returns.** The list is the answer of `sskAgendaList`,
 *   which narrows it to the reader's unit (TST-003-1); the screen never filters
 *   by unit itself and never counts what it was not given. The calendar counts the
 *   agendas loaded so far, and says so while more are waiting.
 * - **A period, or all dates.** The calendar is a month; the list shows that month
 *   (`from` and `to` of the contract, WIB days). "Show all dates" drops the period
 *   so a search finds an agenda whatever its month.
 * - **Four states.** Loading, empty, no result (with a button that clears the
 *   search, TST-003-2) and failed.
 * - **A draft.** Saving the form creates a draft (TST-001-1) and moves the list to
 *   the month of the new agenda, so the draft is visible where it was saved. An end
 *   that does not come after the start is refused before anything is sent and the
 *   end field is the one marked (TST-001-2); the server refuses it again.
 *
 * Text nodes are built with DOM calls, never `innerHTML`, so data from the API
 * cannot become markup.
 */
import { onAction, onSubmit, type SubmitContext } from "./admin-form-client";
import { createAgendaForm, sayWith } from "./ssk-agenda-form";
import {
  agendasOnDay,
  countByDay,
  formatWibPeriod,
  isMonth,
  monthBounds,
  monthLabel,
  monthOf,
  monthWeeks,
  shiftMonth,
  wibDayOf,
  type SskAgendaCapabilities
} from "./ssk-agenda-logic";
import type { SskAgendaText, SskAgendaTextKey } from "./ssk-agenda-text";
import {
  SSK_AGENDA_STATUSES,
  type SskAgenda,
  type SskAgendaStatus,
  type SskApi,
  type SskUnit
} from "./ssk-api-client";
import {
  el,
  emptyState,
  fill,
  formatCalendarDay,
  listProblem,
  pill,
  section,
  table,
  wibToday
} from "./ssk-ui-kit";

export type SskAgendaListCapabilities = Pick<SskAgendaCapabilities, "create">;

export type SskAgendaListOptions = {
  text: SskAgendaText;
  api: SskApi;
  capabilities?: Partial<SskAgendaListCapabilities>;
  /** Where an agenda opens; the page passes `/admin/ssk-agendas/{id}`. */
  detailHref: (agendaId: string) => string;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
};

export const AGENDA_STATUS_KEY: Record<SskAgendaStatus, SskAgendaTextKey> = {
  draft: "statusDraft",
  proposed: "statusProposed",
  confirmed: "statusConfirmed",
  cancelled: "statusCancelled",
  completed: "statusCompleted"
};
export const AGENDA_STATUS_TONE: Record<SskAgendaStatus, string> = {
  draft: "neutral",
  proposed: "warning",
  confirmed: "success",
  cancelled: "neutral",
  completed: "info"
};
export const AGENDA_STATUS_GLYPH: Record<SskAgendaStatus, string> = {
  draft: "\u270E",
  proposed: "\u2026",
  confirmed: "\u2713",
  cancelled: "\u2715",
  completed: "\u25CF"
};

const WEEKDAY_KEYS: SskAgendaTextKey[] = [
  "dayMon",
  "dayTue",
  "dayWed",
  "dayThu",
  "dayFri",
  "daySat",
  "daySun"
];

/** Units are paged 50 at a time; the form needs the whole list to choose from. */
const UNIT_PAGES_MAX = 4;

export function mountSskAgendaList(
  root: HTMLElement,
  options: SskAgendaListOptions
): void {
  const { text, api } = options;
  const caps: SskAgendaListCapabilities = {
    create: true,
    ...options.capabilities
  };
  const now = options.now ?? (() => new Date());
  const say = sayWith(text);
  const today = (): string => wibToday(now());

  const state = {
    month: monthOf(today()),
    allDates: false,
    search: "",
    status: "",
    day: null as string | null,
    items: [] as SskAgenda[],
    cursor: null as string | null,
    /** A load in flight is superseded by a newer one; only the newest renders. */
    generation: 0
  };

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

  // ---- the filter ----------------------------------------------------------

  const statusOptions = [
    { value: "", label: say("optionAllStatuses") },
    ...SSK_AGENDA_STATUSES.map((status) => ({
      value: status,
      label: say(AGENDA_STATUS_KEY[status])
    }))
  ];
  const filterForm = el(
    "form",
    {
      id: "ssk-agenda-filter",
      class: "admin-create-form",
      role: "search",
      novalidate: true,
      "aria-labelledby": "ssk-agenda-filter-legend"
    },
    el(
      "p",
      { class: "form-legend", id: "ssk-agenda-filter-legend" },
      say("filterLegend")
    ),
    el("label", { for: "ssk-agendafilter-search" }, say("fieldSearch")),
    el("input", {
      id: "ssk-agendafilter-search",
      name: "search",
      type: "search",
      maxlength: "100",
      "aria-describedby": "ssk-agendafilter-search-hint"
    }),
    el(
      "span",
      { id: "ssk-agendafilter-search-hint", class: "cell-muted" },
      say("hintSearch")
    ),
    el("label", { for: "ssk-agendafilter-status" }, say("fieldStatusFilter")),
    el(
      "select",
      { id: "ssk-agendafilter-status", name: "status" },
      ...statusOptions.map((option) =>
        el("option", { value: option.value }, option.label)
      )
    ),
    el(
      "button",
      { type: "submit", id: "ssk-agenda-search" },
      say("searchButton")
    )
  );
  const clearHost = el("div", { id: "ssk-agenda-clear-host" });
  const searchInput = filterForm.querySelector<HTMLInputElement>(
    "#ssk-agendafilter-search"
  )!;
  const statusSelect = filterForm.querySelector<HTMLSelectElement>(
    "#ssk-agendafilter-status"
  )!;
  const filtered = (): boolean => state.search !== "" || state.status !== "";

  function renderClear(): void {
    fill(
      clearHost,
      filtered()
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              id: "ssk-agenda-clear-search",
              "data-ssk-clear-search": ""
            },
            say("clearSearch")
          )
        : null
    );
  }

  // ---- the period ----------------------------------------------------------

  const periodBar = el("div", {
    id: "ssk-agenda-period",
    class: "row-actions",
    role: "group",
    "aria-label": say("headingMonth", { month: monthLabel(state.month) })
  });
  const periodLabel = el("strong", {
    id: "ssk-agenda-month",
    "aria-live": "polite"
  });

  function renderPeriod(): void {
    periodLabel.textContent = state.allDates
      ? say("headingAll")
      : monthLabel(state.month);
    periodBar.setAttribute("aria-label", periodLabel.textContent);
    fill(
      periodBar,
      state.allDates
        ? null
        : el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-shift": "-1"
            },
            say("prevMonth")
          ),
      periodLabel,
      state.allDates
        ? null
        : el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-shift": "1"
            },
            say("nextMonth")
          ),
      state.allDates
        ? null
        : el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-this-month": ""
            },
            say("thisMonth")
          ),
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-toggle-dates": ""
        },
        state.allDates ? say("showByMonth") : say("showAllDates")
      )
    );
  }

  // ---- the calendar ----------------------------------------------------------

  const calendarHost = el("div", { id: "ssk-agenda-calendar" });
  const dayNote = el("p", { id: "ssk-agenda-day-note", class: "cell-muted" });

  function renderCalendar(): void {
    if (state.allDates) {
      fill(calendarHost);
      calendarHost.hidden = true;

      return;
    }
    calendarHost.hidden = false;
    const counts = countByDay(state.items);
    const day = today();
    const weeks = monthWeeks(state.month);

    const head = el(
      "tr",
      {},
      ...WEEKDAY_KEYS.map((key) =>
        el("th", { scope: "col", abbr: say(key) }, say(key))
      )
    );
    const body = weeks.map((week) =>
      el(
        "tr",
        {},
        ...week.map((cell) => {
          const td = el("td", {});
          td.style.setProperty("text-align", "center");
          td.style.setProperty("padding", "2px");
          if (!cell.day) return td;

          const number = String(Number(cell.day.slice(8, 10)));
          const count = counts.get(cell.day) ?? 0;

          if (cell.day === day) td.setAttribute("aria-current", "date");
          if (count === 0) {
            td.append(number);

            return td;
          }

          const button = el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-day": cell.day,
              "aria-pressed": state.day === cell.day ? "true" : "false",
              "aria-label": say("calDay", {
                day: formatCalendarDay(cell.day),
                count: String(count)
              })
            },
            number
          );
          button.style.setProperty("min-inline-size", "0");
          button.style.setProperty("padding-inline", "var(--sp-1)");
          // The count sits beside the button, not inside it: the button's visible
          // text is then exactly the day number its accessible name starts with.
          td.append(
            button,
            el(
              "span",
              { class: "cell-muted", "aria-hidden": "true" },
              `\u00B7${count}`
            )
          );

          return td;
        })
      )
    );
    const grid = el(
      "table",
      { id: "ssk-agenda-calendar-table", class: "data-table" },
      el("caption", {}, say("calCaption", { month: monthLabel(state.month) })),
      el("thead", {}, head),
      el("tbody", {}, ...body)
    );
    grid.style.setProperty("table-layout", "fixed");
    grid.style.setProperty("width", "100%");

    fill(
      calendarHost,
      el("div", { class: "data-table-scroll" }, grid),
      state.cursor ? el("p", { class: "cell-muted" }, say("calMore")) : null
    );
  }

  function renderDayNote(): void {
    fill(
      dayNote,
      state.day
        ? say("calDayFilter", { day: formatCalendarDay(state.day) })
        : null,
      state.day
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-clear-day": ""
            },
            say("calClearDay")
          )
        : null
    );
    dayNote.hidden = state.day === null;
  }

  // ---- the list --------------------------------------------------------------

  const listBody = el("div", { id: "ssk-agenda-body" });
  const listMore = el("div", { id: "ssk-agenda-more" });

  function renderList(): void {
    const shown = state.day
      ? agendasOnDay(state.items, state.day)
      : state.items;

    if (shown.length === 0) {
      const none = filtered()
        ? say("listNoResults")
        : state.allDates
          ? say("listEmpty")
          : say("listNoResultsPeriod");

      fill(
        listBody,
        emptyState(none),
        filtered()
          ? el(
              "button",
              {
                type: "button",
                class: "module-toggle",
                id: "ssk-agenda-clear-search-empty",
                "data-ssk-clear-search": ""
              },
              say("clearSearch")
            )
          : null,
        !filtered() && state.allDates && caps.create
          ? el("p", { class: "cell-muted" }, say("listEmptyCreate"))
          : null
      );
    } else {
      fill(
        listBody,
        table(
          "ssk-agenda-table",
          say("tableCaption"),
          [
            say("colTitle"),
            say("colUnit"),
            say("colWhen"),
            say("colPlace"),
            say("colStatus")
          ],
          shown.map((agenda) => [
            el(
              "a",
              {
                href: options.detailHref(agenda.id),
                "data-ssk-agenda": agenda.id,
                "aria-label": say("openAgendaLabel", { title: agenda.title })
              },
              agenda.title
            ),
            document.createTextNode(agenda.unit.name),
            document.createTextNode(
              formatWibPeriod(agenda.startsAt, agenda.endsAt)
            ),
            document.createTextNode(agenda.locationText),
            pill(
              say(AGENDA_STATUS_KEY[agenda.status]),
              AGENDA_STATUS_TONE[agenda.status],
              AGENDA_STATUS_GLYPH[agenda.status]
            )
          ])
        )
      );
    }

    fill(
      listMore,
      state.cursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-agendas": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  function renderAll(): void {
    renderClear();
    renderPeriod();
    renderCalendar();
    renderDayNote();
    renderList();
  }

  async function loadAgendas(more = false): Promise<void> {
    const generation = (state.generation += 1);

    if (!more) {
      fill(
        listBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    }
    const bounds = state.allDates ? null : monthBounds(state.month);
    const result = await api.listAgendas({
      limit: "50",
      search: state.search || undefined,
      status: state.status || undefined,
      from: bounds?.from,
      to: bounds?.to,
      cursor: more ? (state.cursor ?? undefined) : undefined
    });

    if (generation !== state.generation) return;

    if (!result.ok) {
      listProblem(listBody, result, "data-ssk-retry-agendas", {
        denied: text.listDenied,
        loadError: text.listError,
        retry: say("retry")
      });
      fill(listMore);

      return;
    }

    state.items = more
      ? [...state.items, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    if (!more) state.day = null;
    renderAll();
  }

  // ---- the form ------------------------------------------------------------

  const createForm = caps.create
    ? createAgendaForm({
        say,
        prefix: "ssk-agenda",
        legend: say("formLegend"),
        hint: say("formHint"),
        submitLabel: say("saveAgenda")
      })
    : null;

  async function loadUnits(): Promise<void> {
    if (!createForm) return;
    const units: SskUnit[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < UNIT_PAGES_MAX; page += 1) {
      const result = await api.listUnits({ limit: "50", cursor });

      if (!result.ok) {
        createForm.unitsFailed();

        return;
      }
      units.push(
        ...result.data.items.filter((unit) => unit.status === "active")
      );
      if (!result.data.nextCursor) break;
      cursor = result.data.nextCursor;
    }
    createForm.setUnits(units);
  }

  async function submitCreate(_: SubmitContext): Promise<void> {
    if (!createForm) return;
    const body = createForm.validate();

    if (!body) return;
    const result = await api.createAgenda(body);

    if (!result.ok) {
      createForm.showFailure(result);

      return;
    }

    createForm.write({
      title: "",
      description: "",
      startsAt: "",
      endsAt: "",
      locationText: ""
    });
    createForm.clearErrors();
    notify(say("savedAgenda"));
    // Show the draft where it was saved: its month, with no filter in the way.
    state.search = "";
    state.status = "";
    searchInput.value = "";
    statusSelect.value = "";
    state.allDates = false;
    state.month = monthOf(wibDayOf(result.data.startsAt));
    await loadAgendas();
  }

  // ---- assemble ----------------------------------------------------------------

  fill(
    root,
    flash,
    el("p", { class: "cell-muted", id: "ssk-agenda-intro" }, say("listIntro")),
    section(
      "ssk-agendas",
      say("listTitle"),
      filterForm,
      clearHost,
      periodBar,
      calendarHost,
      dayNote,
      listBody,
      listMore
    ),
    createForm
      ? section("ssk-agenda-new", say("formLegend"), createForm.form)
      : null
  );
  // The legend of the form repeats the section heading; keep the heading only.
  createForm?.form.querySelector(".form-legend")?.remove();
  createForm?.form.setAttribute("aria-labelledby", "ssk-agenda-new-heading");
  renderAll();

  onSubmit("ssk-agenda-filter", async () => {
    state.search = searchInput.value.trim();
    state.status = statusSelect.value;
    await loadAgendas();
  });
  onSubmit("ssk-agenda-form", submitCreate);

  onAction("[data-ssk-clear-search]", async () => {
    state.search = "";
    state.status = "";
    searchInput.value = "";
    statusSelect.value = "";
    await loadAgendas();
    searchInput.focus();
  });
  onAction("[data-ssk-shift]", async (button) => {
    const next = shiftMonth(state.month, Number(button.dataset.sskShift));

    if (!isMonth(next)) return;
    state.month = next;
    await loadAgendas();
  });
  onAction("[data-ssk-this-month]", async () => {
    state.month = monthOf(today());
    await loadAgendas();
  });
  onAction("[data-ssk-toggle-dates]", async () => {
    state.allDates = !state.allDates;
    await loadAgendas();
  });
  onAction("[data-ssk-day]", (button) => {
    const day = button.dataset.sskDay ?? null;

    state.day = state.day === day ? null : day;
    renderCalendar();
    renderDayNote();
    renderList();
  });
  onAction("[data-ssk-clear-day]", () => {
    state.day = null;
    renderCalendar();
    renderDayNote();
    renderList();
  });
  onAction("[data-ssk-more-agendas]", () => loadAgendas(true));
  onAction("[data-ssk-retry-agendas]", () => loadAgendas());

  void loadAgendas();
  void loadUnits();
}
