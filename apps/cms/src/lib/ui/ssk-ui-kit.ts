/**
 * DOM building blocks that the Satu Sehat Kobar screens of the versioned
 * configuration (UI-11 approval flow, UI-12 letter templates) share: element
 * construction, labelled fields, the error summary above a form, the stacked
 * table, status pills and the publish and step-up dialogs.
 *
 * Every function builds nodes with DOM calls and `textContent`, never
 * `innerHTML`, so data that comes from the API cannot become markup. Nothing
 * here knows the contract or the server: the screens own that.
 *
 * The master data screen (`ssk-master-data-screen.ts`, UI-10) has its own copies
 * of the same helpers from before this module existed. It is left as it is so
 * that a change to it stays a change to UI-10; a later cleanup can point it here.
 */
import {
  promptStepUpCode,
  STEP_UP_CANCELLED,
  STEP_UP_FAILED
} from "./commerce-stepup-client";
import type { SskApiFailure } from "./ssk-api-client";

export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | boolean | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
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

export function fill(target: HTMLElement, ...children: Child[]): void {
  target.replaceChildren(
    ...children.filter(
      (child): child is Node | string =>
        child !== null && child !== undefined && child !== false
    )
  );
}

export type FieldSpec = { id: string; label: string };
export type FieldErrors = Record<string, string>;

/** A label, the control, an optional hint and the inline error slot of one field. */
export function field(
  spec: FieldSpec,
  input: HTMLElement,
  hint?: string
): Child[] {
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

export function select(
  spec: FieldSpec,
  options: { value: string; label: string }[],
  hint?: string
): Child[] {
  return field(
    spec,
    el(
      "select",
      {},
      ...options.map((option) =>
        el("option", { value: option.value }, option.label)
      )
    ),
    hint
  );
}

export function summaryBox(id: string): HTMLElement {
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
export function showErrors(
  box: HTMLElement,
  form: HTMLElement,
  specs: FieldSpec[],
  errors: FieldErrors,
  summaryTitle: string,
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
    const link = el("a", { href: `#${spec.id}` }, `${spec.label}: ${message}`);

    // The summary sits on the solid danger fill of `.admin-create-error`; the
    // default link colour has a contrast of 1.07 on it. Take the box's own
    // foreground colour and underline the link so it still reads as one.
    link.style.setProperty("color", "inherit");
    link.style.setProperty("text-decoration", "underline");
    const item = el("li", {}, link);

    // One link per line. The space keeps two of them at least 24 px apart, so each is
    // a target of its own (WCAG 2.2, success criterion 2.5.8).
    item.style.setProperty("padding-block", "var(--sp-1)");
    items.push(item);
  }

  if (items.length === 0 && !general) {
    box.hidden = true;
    box.replaceChildren();

    return;
  }

  fill(
    box,
    el("strong", {}, summaryTitle),
    general ? el("p", {}, general) : null,
    items.length ? el("ul", {}, ...items) : null
  );
  box.hidden = false;
  box.focus();
}

/** Server field names to the ids of one form (`steps.2.roleKey` is looked up as `steps`). */
export function serverFieldErrors(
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

/**
 * The title of a table. On a narrow screen the platform's style sheet turns the table
 * into cards and leaves the title in a table box of its own, which shrinks to one word
 * per line; the minimum width keeps it as wide as the cards (REQ-037).
 */
export function tableCaption(id: string, text: string): HTMLElement {
  const caption = el("caption", { id }, text);

  caption.style.setProperty("min-width", "min(80vw, 20rem)");

  return caption;
}

export function table(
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
        el("tr", {}, ...headers.map((name) => el("th", { scope: "col" }, name)))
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
              // A cell of buttons stacks label-over-control on a narrow screen.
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
          // The stacked card of admin.css is `width: 100%` with a margin on both
          // sides, which is 12 px wider than its container at 360 px.
          row.style.setProperty("margin-inline", "0");

          return row;
        })
      )
    )
  );
}

export function emptyState(message: string): HTMLElement {
  return el(
    "div",
    { class: "empty-state" },
    el("span", { class: "empty-state-icon", "aria-hidden": "true" }, "\u2302"),
    el("span", { class: "empty-state-title" }, message)
  );
}

/** Status is always text plus a glyph, never colour alone (rule 2 of docs/ssk/ux.md). */
export function pill(label: string, tone: string, glyph: string): HTMLElement {
  return el(
    "span",
    { class: "admin-status-pill", "data-tone": tone },
    el("span", { "aria-hidden": "true" }, glyph),
    " ",
    label
  );
}

/**
 * A labelled group of fields inside an `.admin-create-form` (a flex container).
 * The stylesheet has no fieldset rule, so the layout is set here: full width of
 * the row, its own wrapping row of fields, and `min-inline-size: 0`, because a
 * fieldset's default minimum width is its content and would push a 360 px page
 * sideways.
 */
export function fieldGroup(
  id: string,
  legend: string,
  ...children: Child[]
): HTMLElement {
  const group = el("fieldset", { id }, el("legend", {}, legend), ...children);

  group.style.setProperty("display", "flex");
  group.style.setProperty("flex-wrap", "wrap");
  group.style.setProperty("align-items", "flex-end");
  group.style.setProperty("gap", "var(--sp-3)");
  group.style.setProperty("flex", "1 1 100%");
  group.style.setProperty("min-inline-size", "0");
  group.style.setProperty("margin", "0");
  group.style.setProperty("padding", "var(--sp-3)");
  group.style.setProperty("border", "1px solid var(--color-border)");
  group.style.setProperty("border-radius", "var(--radius-md)");

  return group;
}

export function section(
  id: string,
  heading: string,
  ...children: Child[]
): HTMLElement {
  return el(
    "section",
    { id, class: "admin-section", "aria-labelledby": `${id}-heading` },
    el("h2", { id: `${id}-heading`, class: "admin-section-title" }, heading),
    ...children
  );
}

/**
 * The words of a list that could not be read, with a retry button when a retry can
 * help. `secondFactor` is for a list behind a permission that needs an enrolled
 * second factor (OD-11): "try again later" would be wrong there, because only
 * enrolling helps.
 */
export function listProblem(
  target: HTMLElement,
  failure: SskApiFailure,
  retryAttr: string,
  words: {
    denied: string;
    loadError: string;
    retry: string;
    secondFactor?: string;
  }
): void {
  const secondFactor =
    failure.code === "MFA_ENROLMENT_REQUIRED" ? words.secondFactor : undefined;

  fill(
    target,
    el(
      "p",
      { class: "state-notice state-notice--error", role: "alert" },
      failure.code === "ACCESS_DENIED"
        ? words.denied
        : (secondFactor ?? words.loadError)
    ),
    failure.code === "ACCESS_DENIED"
      ? null
      : el(
          "button",
          { type: "button", class: "module-toggle", [retryAttr]: "" },
          words.retry
        )
  );
}

/** What the screens say about a refusal that is not tied to a field. */
export type FailureWords = {
  accessDenied: string;
  /** The account has no enrolled second factor (OD-11): enrolling helps, retrying does not. */
  secondFactor: string;
  stepUp: string;
  stepUpCancelled: string;
  stepUpNotActive: string;
  stepUpLocked: string;
  stepUpFailed: string;
  rate: string;
  notFound: string;
  stateConflict: string;
  idempotency: string;
  selfDecision: string;
  generic: string;
};

export function failureText(
  failure: SskApiFailure,
  words: FailureWords
): string {
  switch (failure.code) {
    case "ACCESS_DENIED":
      return words.accessDenied;
    case "MFA_ENROLMENT_REQUIRED":
      return words.secondFactor;
    case "STEP_UP_REQUIRED":
      return words.stepUp;
    case STEP_UP_CANCELLED:
      return words.stepUpCancelled;
    case STEP_UP_FAILED:
      switch (failure.details?.reason) {
        case "MFA_NOT_ACTIVE":
          return words.stepUpNotActive;
        case "MFA_LOCKED":
          return words.stepUpLocked;
        default:
          return words.stepUpFailed;
      }
    case "SELF_DECISION":
      return words.selfDecision;
    case "RATE_LIMITED":
      return words.rate;
    case "NOT_FOUND":
      return words.notFound;
    case "STATE_CONFLICT":
      return words.stateConflict;
    case "IDEMPOTENCY_CONFLICT":
      return words.idempotency;
    default:
      return words.generic;
  }
}

/** Hands the authenticator code prompt of one dialog to `createSskApi({ askStepUpCode })`. */
export function askStepUpCodeIn(
  dialogId: string
): () => Promise<string | null> {
  return () => promptStepUpCode(dialogId);
}

/** The native dialog that `promptStepUpCode` fills in (the helper the other admin screens use). */
export function stepUpDialog(
  id: string,
  words: {
    title: string;
    message: string;
    code: string;
    confirm: string;
    cancel: string;
  }
): HTMLElement {
  return el(
    "dialog",
    {
      id,
      role: "alertdialog",
      "aria-labelledby": `${id}-title`,
      "aria-describedby": `${id}-message`
    },
    el(
      "div",
      { class: "admin-create-form" },
      el("h3", { id: `${id}-title` }, words.title),
      el("p", { id: `${id}-message` }, words.message),
      el("label", { for: `${id}-code` }, words.code),
      el("input", {
        id: `${id}-code`,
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
        words.cancel
      ),
      el(
        "button",
        { type: "button", id: `${id}-confirm`, "data-stepup-confirm": "" },
        words.confirm
      )
    )
  );
}

/** `2027-04-01` for a calendar day in Asia/Jakarta, the tenant's zone (WIB). */
export function wibToday(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}

const DAY = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric"
});

/** A calendar day (`2027-04-01`) with the month written out (rule 8 of docs/ssk/ux.md). */
export function formatCalendarDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`));
}

export type VersionState =
  "draft" | "retired" | "inForce" | "scheduled" | "replaced";

type Versioned = {
  id: string;
  status: "draft" | "published" | "retired";
  effectiveFrom: string | null;
  version: number;
};

/**
 * Where a version stands on a day. Of the published versions of one group (an
 * organization level, a letter type) whose date has come, the one with the latest
 * date (the highest version on a tie) is in force and the others are replaced;
 * a published version whose date has not come is scheduled. This is the rule the
 * server applies when a letter picks its flow or template.
 */
export function versionState<T extends Versioned>(
  entry: T,
  group: readonly T[],
  today: string
): VersionState {
  if (entry.status === "draft") return "draft";
  if (entry.status === "retired") return "retired";
  if (!entry.effectiveFrom || entry.effectiveFrom > today) return "scheduled";

  const rank = (candidate: T): string =>
    `${candidate.effectiveFrom}#${String(candidate.version).padStart(8, "0")}`;
  const current = group
    .filter(
      (candidate) =>
        candidate.status === "published" &&
        candidate.effectiveFrom !== null &&
        candidate.effectiveFrom <= today
    )
    .sort((a, b) => (rank(a) < rank(b) ? 1 : -1))[0];

  return current?.id === entry.id ? "inForce" : "replaced";
}
