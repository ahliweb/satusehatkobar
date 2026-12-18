/**
 * Screen UI-08 "Penerbitan dokumen", the entry: the duty orders that wait for their
 * letters or already have them, and the number book (REQ-023, REQ-024, REQ-026).
 *
 * The screen reads only through `ssk-api-client.ts`, so it works the same against
 * the contract mock and the real routes. It shows what `sskDutyOrderList` and
 * `sskNumberLedger` return and never counts, sorts, numbers or filters by itself:
 * which orders the reader sees is the server's (and the database's), and the next
 * number is taken by the server when the letters are issued (ALG-004). The number
 * book shows a revoked number as void with its reason, because a number is never
 * taken back (TST-024-2).
 *
 * Four states, as every list (rule 3 of docs/ssk/ux.md): loading, empty, no
 * result and failed. Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction, onSubmit } from "./admin-form-client";
import type {
  SskApi,
  SskDutyOrderItem,
  SskDutyOrderStatus,
  SskNumberEntry
} from "./ssk-api-client";
import {
  sayDocument,
  type SayDocument,
  type SskDocumentText,
  type SskDocumentTextKey
} from "./ssk-document-text";
import {
  el,
  emptyState,
  field,
  fill,
  listProblem,
  pill,
  select,
  table
} from "./ssk-ui-kit";
import { formatPeriod } from "./ssk-duty-order-display";

/** The statuses a duty order can be listed under on this screen (ALG-002, after approval). */
const LETTER_STATUSES = ["approved", "issued", "signed", "revoked"] as const;

const STATUS_KEY: Record<(typeof LETTER_STATUSES)[number], SskDocumentTextKey> =
  {
    approved: "statusApproved",
    issued: "statusIssued",
    signed: "statusSigned",
    revoked: "statusRevoked"
  };
const STATUS_TONE: Record<(typeof LETTER_STATUSES)[number], string> = {
  approved: "warning",
  issued: "success",
  signed: "success",
  revoked: "danger"
};
const STATUS_GLYPH: Record<(typeof LETTER_STATUSES)[number], string> = {
  approved: "\u2026",
  issued: "\u2713",
  signed: "\u2713",
  revoked: "\u2715"
};

export type SskDocumentListOptions = {
  text: SskDocumentText;
  api: SskApi;
  /** Where the letters of one duty order open; the page passes `/admin/ssk-duty-orders/{id}/documents`. */
  orderHref: (dutyOrderId: string) => string;
  /** Where the print preview of one document opens. */
  printHref: (documentId: string) => string;
  /** Injectable clock, so a test can pin the year. */
  now?: () => Date;
};

function isLetterStatus(
  value: SskDutyOrderStatus | string
): value is (typeof LETTER_STATUSES)[number] {
  return (LETTER_STATUSES as readonly string[]).includes(value);
}

export function mountSskDocumentList(
  root: HTMLElement,
  options: SskDocumentListOptions
): void {
  const { text, api } = options;
  const say: SayDocument = sayDocument(text);
  const clock = options.now ?? (() => new Date());
  const state = {
    status: "approved" as (typeof LETTER_STATUSES)[number],
    orders: [] as SskDutyOrderItem[],
    ordersCursor: null as string | null,
    ordersGeneration: 0,
    year: String(clock().getUTCFullYear()),
    kind: "",
    search: "",
    entries: [] as SskNumberEntry[],
    entriesCursor: null as string | null,
    entriesGeneration: 0
  };

  const ordersBody = el("div", { id: "ssk-doc-orders-body" });
  const ordersMore = el("div", { id: "ssk-doc-orders-more" });
  const ledgerBody = el("div", { id: "ssk-doc-ledger-body" });
  const ledgerMore = el("div", { id: "ssk-doc-ledger-more" });

  // ---- the orders ----------------------------------------------------------------

  const statusSpec = { id: "ssk-doc-status", label: say("filterStatus") };
  const statusSelect = el(
    "select",
    {},
    ...LETTER_STATUSES.map((status) =>
      el("option", { value: status }, say(STATUS_KEY[status]))
    )
  );
  // The select applies by itself, so there is no submit control and no form.
  const statusFilter = el(
    "div",
    { id: "ssk-doc-status-filter", class: "admin-create-form" },
    ...field(statusSpec, statusSelect)
  );

  function orderRow(order: SskDutyOrderItem): Node[] {
    const status = isLetterStatus(order.status) ? order.status : null;

    return [
      el("span", { class: "ssk-code" }, order.trackingCode),
      el("a", { href: options.orderHref(order.id) }, order.title),
      el("span", {}, order.unitName),
      el("span", {}, formatPeriod(order.startsOn, order.endsOn)),
      el("span", {}, order.hasCost ? say("costYes") : say("costNo")),
      status
        ? pill(
            say(STATUS_KEY[status]),
            STATUS_TONE[status],
            STATUS_GLYPH[status]
          )
        : el("span", {}, order.status),
      el(
        "a",
        {
          class: "module-toggle",
          href: options.orderHref(order.id),
          "data-ssk-open-order": order.id
        },
        say("openOrder")
      )
    ];
  }

  function renderOrders(): void {
    if (state.orders.length === 0) {
      fill(ordersBody, emptyState(say("ordersEmpty")));
      fill(ordersMore);

      return;
    }
    fill(
      ordersBody,
      table(
        "ssk-doc-orders-table",
        say("ordersCaption"),
        [
          say("colCode"),
          say("colTitle"),
          say("colUnit"),
          say("colPeriod"),
          say("colCost"),
          say("colStatus"),
          say("colActions")
        ],
        state.orders.map(orderRow)
      )
    );
    fill(
      ordersMore,
      state.ordersCursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-orders": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function loadOrders(append: boolean): Promise<void> {
    const generation = ++state.ordersGeneration;

    if (!append) {
      fill(
        ordersBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(ordersMore);
    }
    const result = await api.listDutyOrders({
      status: state.status,
      cursor: append ? (state.ordersCursor ?? "") : ""
    });

    if (generation !== state.ordersGeneration) return;
    if (!result.ok) {
      listProblem(ordersBody, result, "data-ssk-retry-orders", {
        denied: text.listDenied,
        loadError: text.listLoadFailed,
        retry: say("retry")
      });

      return;
    }
    state.orders = append
      ? [...state.orders, ...result.data.items]
      : result.data.items;
    state.ordersCursor = result.data.nextCursor;
    renderOrders();
  }

  // ---- the number book -------------------------------------------------------------

  const yearSpec = { id: "ssk-doc-year", label: say("ledgerYear") };
  const kindSpec = { id: "ssk-doc-kind", label: say("ledgerKind") };
  const searchSpec = { id: "ssk-doc-search", label: say("ledgerSearch") };
  const ledgerForm = el(
    "form",
    {
      id: "ssk-doc-ledger-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-doc-ledger-heading"
    },
    ...field(
      yearSpec,
      el("input", {
        type: "text",
        inputmode: "numeric",
        maxlength: "4",
        value: state.year
      })
    ),
    ...select(kindSpec, [
      { value: "", label: say("ledgerAll") },
      { value: "st", label: say("typeSt") },
      { value: "spd", label: say("typeSpd") }
    ]),
    ...field(searchSpec, el("input", { type: "search", maxlength: "100" })),
    el(
      "button",
      { type: "submit", id: "ssk-doc-ledger-apply" },
      say("ledgerApply")
    )
  );

  function entryRow(entry: SskNumberEntry): Node[] {
    const voided = entry.status === "void";

    return [
      el("span", { class: "ssk-code" }, entry.formatted),
      el(
        "span",
        {},
        entry.documentType === "st" ? say("typeSt") : say("typeSpd")
      ),
      el("span", {}, String(entry.year)),
      voided
        ? pill(say("ledgerVoid"), "danger", "\u2715")
        : pill(say("ledgerIssued"), "success", "\u2713"),
      el(
        "span",
        { "data-ssk-void-reason": voided ? "" : undefined },
        entry.voidReason ?? "-"
      ),
      el(
        "a",
        { class: "module-toggle", href: options.printHref(entry.documentId) },
        say("printSiblingOpen")
      )
    ];
  }

  function renderLedger(): void {
    if (state.entries.length === 0) {
      fill(ledgerBody, emptyState(say("ledgerEmpty")));
      fill(ledgerMore);

      return;
    }
    fill(
      ledgerBody,
      table(
        "ssk-doc-ledger-table",
        say("ledgerCaption"),
        [
          say("colNumber"),
          say("colType"),
          say("colYear"),
          say("colStatus"),
          say("colReason"),
          say("colActions")
        ],
        state.entries.map(entryRow)
      )
    );
    fill(
      ledgerMore,
      state.entriesCursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-entries": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function loadLedger(append: boolean): Promise<void> {
    const generation = ++state.entriesGeneration;

    if (!append) {
      fill(
        ledgerBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
      fill(ledgerMore);
    }
    const result = await api.listNumberLedger({
      year: state.year,
      documentType: state.kind,
      search: state.search,
      cursor: append ? (state.entriesCursor ?? "") : ""
    });

    if (generation !== state.entriesGeneration) return;
    if (!result.ok) {
      listProblem(ledgerBody, result, "data-ssk-retry-ledger", {
        denied: text.listDenied,
        loadError: text.listLoadFailed,
        retry: say("retry")
      });

      return;
    }
    state.entries = append
      ? [...state.entries, ...result.data.items]
      : result.data.items;
    state.entriesCursor = result.data.nextCursor;
    renderLedger();
  }

  // ---- the page --------------------------------------------------------------------

  fill(
    root,
    el("p", { class: "cell-muted", id: "ssk-doc-intro" }, say("ordersIntro")),
    el(
      "section",
      {
        id: "ssk-doc-orders",
        class: "admin-section",
        "aria-labelledby": "ssk-doc-orders-heading"
      },
      el(
        "h2",
        { id: "ssk-doc-orders-heading", class: "admin-section-title" },
        say("ordersHeading")
      ),
      statusFilter,
      ordersBody,
      ordersMore
    ),
    el(
      "section",
      {
        id: "ssk-doc-ledger",
        class: "admin-section",
        "aria-labelledby": "ssk-doc-ledger-heading"
      },
      el(
        "h2",
        { id: "ssk-doc-ledger-heading", class: "admin-section-title" },
        say("ledgerHeading")
      ),
      el("p", { class: "cell-muted" }, say("ledgerIntro")),
      ledgerForm,
      ledgerBody,
      ledgerMore
    )
  );

  onSubmit("ssk-doc-ledger-form", async ({ data }) => {
    const year = String(data.get("year") ?? "").trim();

    const yearError = ledgerForm.querySelector<HTMLElement>(
      "#ssk-doc-year-error"
    );
    const yearInput = ledgerForm.querySelector("#ssk-doc-year");

    if (year !== "" && !/^\d{4}$/.test(year)) {
      if (yearError) {
        yearError.textContent = say("errYear");
        yearError.hidden = false;
      }
      yearInput?.setAttribute("aria-invalid", "true");

      return;
    }
    if (yearError) yearError.hidden = true;
    yearInput?.removeAttribute("aria-invalid");
    state.year = year;
    state.kind = String(data.get("kind") ?? "");
    state.search = String(data.get("search") ?? "").trim();
    await loadLedger(false);
  });
  onAction("[data-ssk-more-orders]", () => loadOrders(true));
  onAction("[data-ssk-more-entries]", () => loadLedger(true));
  onAction("[data-ssk-retry-orders]", () => loadOrders(false));
  onAction("[data-ssk-retry-ledger]", () => loadLedger(false));

  statusSelect.addEventListener("change", () => {
    const value = (statusSelect as HTMLSelectElement).value;

    if (isLetterStatus(value)) {
      state.status = value;
      void loadOrders(false);
    }
  });

  void loadOrders(false);
  void loadLedger(false);
}
