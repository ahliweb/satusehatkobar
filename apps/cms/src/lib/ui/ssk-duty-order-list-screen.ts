/**
 * Screen UI-04 "Daftar Surat Tugas" of Satu Sehat Kobar: the duty orders the
 * reader can see, who holds each of them now, and the way into a new draft
 * (REQ-005, REQ-006).
 *
 * The screen reads only through `ssk-api-client.ts`, so it works the same against
 * the contract mock and the real routes. It shows what `sskDutyOrderList` returns
 * and never filters by unit or counts what it was not given: the scope of the rows
 * is the server's (and the database's). Cost appears as a yes or no (REQ-034);
 * the amounts are a separate read that this screen never makes.
 *
 * Four states, as every list (rule 3 of docs/ssk/ux.md): loading, empty, no
 * result (with a button that clears the search) and failed. Text nodes are built
 * with DOM calls, never `innerHTML`.
 */
import {
  SSK_DUTY_ORDER_STATUSES,
  type SskApi,
  type SskDutyOrderItem
} from "./ssk-api-client";
import { holderOf } from "./ssk-approval-logic";
import { sayDutyOrder, type SskDutyOrderText } from "./ssk-duty-order-text";
import {
  DUTY_ORDER_STATUS_KEY,
  dutyOrderStatusPill,
  formatPeriod
} from "./ssk-duty-order-display";
import {
  choice,
  el,
  emptyState,
  field,
  fill,
  goOnAt,
  goOnTo,
  listProblem,
  onAction,
  onSubmit,
  select,
  sharing,
  table
} from "./ssk-ui-kit";

export type SskDutyOrderListCapabilities = { create: boolean };

export type SskDutyOrderListOptions = {
  text: SskDutyOrderText;
  api: SskApi;
  capabilities?: Partial<SskDutyOrderListCapabilities>;
  /** Where one duty order opens; the page passes `/admin/ssk-duty-orders/{id}`. */
  detailHref: (dutyOrderId: string) => string;
  /** Where a new draft starts. */
  newHref: string;
};

export function mountSskDutyOrderList(
  root: HTMLElement,
  options: SskDutyOrderListOptions
): void {
  const { text, api } = options;
  const caps: SskDutyOrderListCapabilities = {
    create: true,
    ...options.capabilities
  };
  const say = sayDutyOrder(text);
  const state = {
    search: "",
    status: "",
    mine: false,
    items: [] as SskDutyOrderItem[],
    cursor: null as string | null,
    generation: 0
  };

  const body = el("div", { id: "ssk-duty-list-body" });
  const more = el("div", { id: "ssk-duty-list-more" });

  const form = el(
    "form",
    {
      id: "ssk-duty-filter-form",
      class: "admin-filter-form",
      novalidate: true,
      "aria-label": say("filterLegend")
    },
    ...sharing(
      field(
        { id: "ssk-duty-search", label: say("fieldSearch") },
        el("input", { type: "search", maxlength: "100" })
      ),
      select({ id: "ssk-duty-status", label: say("fieldStatusFilter") }, [
        { value: "", label: say("optionAllStatuses") },
        ...SSK_DUTY_ORDER_STATUSES.map((status) => ({
          value: status,
          label: say(DUTY_ORDER_STATUS_KEY[status])
        }))
      ])
    ),
    choice(
      { id: "ssk-duty-mine", label: say("mineOnly") },
      { type: "checkbox", name: "mine" }
    ),
    el(
      "button",
      { type: "submit", id: "ssk-duty-search-submit", class: "btn-secondary" },
      say("searchButton")
    ),
    el(
      "button",
      {
        type: "button",
        class: "btn-secondary",
        id: "ssk-duty-clear",
        "data-ssk-clear": ""
      },
      say("clearSearch")
    )
  );

  const control = <T extends HTMLElement>(id: string): T =>
    form.querySelector<T>(`#${id}`)!;

  /** Who has to act on the order now (REQ-013); the server names the office of a step. */
  function holder(item: SskDutyOrderItem): string {
    const who = holderOf(item.status);

    return who === "author"
      ? say("holderAuthor")
      : who === "operator"
        ? say("holderOperator")
        : (item.activeRoleLabel ?? say("noHolder"));
  }

  function row(item: SskDutyOrderItem): Node[] {
    return [
      el("span", { class: "ssk-code" }, item.trackingCode),
      el(
        "a",
        { href: options.detailHref(item.id), "data-ssk-row": item.id },
        item.title
      ),
      el("span", {}, item.unitName),
      el("span", {}, formatPeriod(item.startsOn, item.endsOn)),
      el("span", {}, String(item.memberCount)),
      el("span", {}, item.hasCost ? say("costYes") : say("costNo")),
      dutyOrderStatusPill(say, item.status),
      el("span", {}, holder(item))
    ];
  }

  function render(): void {
    if (state.items.length === 0) {
      const filtered = state.search !== "" || state.status !== "" || state.mine;

      fill(
        body,
        emptyState(filtered ? say("listNoResults") : say("listEmpty")),
        filtered
          ? el(
              "button",
              { type: "button", class: "module-toggle", "data-ssk-clear": "" },
              say("clearSearch")
            )
          : null
      );
      fill(more);

      return;
    }

    fill(
      body,
      table(
        "ssk-duty-table",
        say("tableCaption"),
        [
          say("colCode"),
          say("colTitle"),
          say("colUnit"),
          say("colPeriod"),
          say("colMembers"),
          say("colCost"),
          say("colStatus"),
          say("colHolder")
        ],
        state.items.map(row)
      )
    );
    fill(
      more,
      state.cursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function load(append: boolean): Promise<void> {
    const generation = ++state.generation;

    if (!append) {
      fill(
        body,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(more);
    }
    const result = await api.listDutyOrders({
      search: state.search,
      status: state.status,
      mine: state.mine ? "true" : "",
      cursor: append ? (state.cursor ?? "") : ""
    });

    if (generation !== state.generation) return;
    if (!result.ok) {
      listProblem(
        append ? more : body,
        result,
        append ? "data-ssk-more" : "data-ssk-retry-list",
        {
          denied: text.listDenied,
          loadError: say("listError"),
          retry: say("retry"),
          search: say("fieldSearch")
        }
      );

      return;
    }
    state.items = append
      ? [...state.items, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    render();
    if (append) goOnAt(result.data.items.map(({ id }) => id));
  }

  fill(
    root,
    el("p", { class: "cell-muted" }, say("listIntro")),
    caps.create
      ? el(
          "p",
          {},
          el(
            "a",
            {
              id: "ssk-duty-create",
              class: "btn-primary",
              href: options.newHref
            },
            say("createOrder")
          )
        )
      : null,
    form,
    body,
    more
  );

  onSubmit("ssk-duty-filter-form", async () => {
    state.search = control<HTMLInputElement>("ssk-duty-search").value.trim();
    state.status = control<HTMLSelectElement>("ssk-duty-status").value;
    state.mine = control<HTMLInputElement>("ssk-duty-mine").checked;
    await load(false);
  });
  onAction("[data-ssk-clear]", async () => {
    control<HTMLInputElement>("ssk-duty-search").value = "";
    control<HTMLSelectElement>("ssk-duty-status").value = "";
    control<HTMLInputElement>("ssk-duty-mine").checked = false;
    state.search = "";
    state.status = "";
    state.mine = false;
    await load(false);
    goOnTo(control("ssk-duty-search"));
  });
  onAction("[data-ssk-more]", () => load(true));
  onAction("[data-ssk-retry-list]", () => load(false));

  void load(false);
}
