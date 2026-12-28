/**
 * DOM building blocks that the Satu Sehat Kobar screens share: element
 * construction, labelled fields, the error summary above a form, the stacked
 * table, status pills and the dialogs.
 *
 * Every function builds nodes with DOM calls and `textContent`, never
 * `innerHTML`, so data that comes from the API cannot become markup. Nothing
 * here knows the contract or the server: the screens own that.
 *
 * A form is `admin-card admin-form` and a strip of filters `admin-filter-form`, the
 * platform's own classes. What those classes leave open is set here through the style
 * object: the page's content policy refuses a style attribute.
 */
import * as guard from "./admin-form-client";
import {
  promptStepUpCode,
  STEP_UP_CANCELLED,
  STEP_UP_FAILED
} from "./commerce-stepup-client";
import { cleanPastedText } from "../../modules/ssk/domain/text-input";
import type { SskApiFailure } from "./ssk-api-client";

export type { SubmitContext } from "./admin-form-client";

export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | boolean | undefined> & {
  /** Refused by the content policy: use `styled()`. */
  style?: never;
};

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

export function styled<T extends HTMLElement>(
  node: T,
  properties: Record<string, string>
): T {
  for (const [name, value] of Object.entries(properties)) {
    node.style.setProperty(name, value);
  }

  return node;
}

/**
 * A text that may hold several lines, read in the same lines (rule 18 of docs/ssk/ux.md).
 * A word that is wider than the screen, such as a link, is broken.
 */
export function asWritten<T extends HTMLElement>(node: T): T {
  return styled(node, {
    "white-space": "pre-line",
    "overflow-wrap": "anywhere"
  });
}

/** A label and what it says, for a `dl`. */
export function fact(label: string, value: Node | string, id: string): Node[] {
  return [
    styled(el("dt", {}, label), { "font-weight": "600" }),
    asWritten(styled(el("dd", { id }, value), { margin: "0 0 var(--sp-3)" }))
  ];
}

/** The heading of a form or a dialog, spaced by the gap of the form. */
export function formHeading(id: string, text = ""): HTMLElement {
  return styled(el("h3", { id }, text), { margin: "0" });
}

const PASTE_NOTICE = "data-ssk-paste-notice";

function dropPasteNotices(host: HTMLElement): void {
  host.querySelectorAll(`[${PASTE_NOTICE}]`).forEach((node) => node.remove());
}

/**
 * Rule 17 of docs/ssk/ux.md: what nobody can see is cleaned from a pasted text in front of
 * the writer, and the number is named above the slot of the error until the text changes
 * again. An ordinary paste stays the browser's own work. Where a page may not put text
 * in, or has no words for it, the text goes in as it is and the server names the place.
 */
function cleanPastes(input: HTMLElement, error: HTMLElement): void {
  const group = error.parentElement!;

  input.addEventListener("input", () => dropPasteNotices(group));
  input.addEventListener("paste", (event) => {
    const { text, changed } = cleanPastedText(
      event.clipboardData?.getData("text/plain") ?? "",
      input instanceof HTMLTextAreaElement
    );
    const { pasteCleaned } = JSON.parse(
      input.closest<HTMLElement>("[data-ui-text]")?.dataset.uiText ?? "{}"
    ) as { pasteCleaned?: string };

    if (changed === 0 || !pasteCleaned) return;
    // The one way to put text in that keeps undo, the length of the field and its events.
    if (text !== "" && !document.execCommand("insertText", false, text)) return;

    event.preventDefault();
    dropPasteNotices(group);
    const notice = el("span", {
      class: "cell-muted",
      role: "status",
      [PASTE_NOTICE]: ""
    });

    error.before(notice);
    // A screen reader speaks what changes in a status, not what a new one holds.
    setTimeout(() => {
      notice.textContent = pasteCleaned.replace("{n}", String(changed));
    }, 100);
  });
}

export type FieldSpec = { id: string; label: string };
export type FieldErrors = Record<string, string>;

/**
 * One field: the label above the control, and below it the hint, the slot of its error
 * and anything else that belongs to it (rule 11 of docs/ssk/ux.md).
 */
export function field(
  spec: FieldSpec,
  input: HTMLElement,
  hint?: string,
  ...below: Child[]
): HTMLElement {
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

  const group = el(
    "div",
    { class: "admin-field" },
    el("label", { for: spec.id }, spec.label),
    input,
    hint
      ? el("span", { id: `${spec.id}-hint`, class: "cell-muted" }, hint)
      : null,
    error,
    ...below
  );

  if (input.matches("textarea, [type='text'], [type='search']"))
    cleanPastes(input, error);

  return group;
}

export function select(
  spec: FieldSpec,
  options: { value: string; label: string }[],
  hint?: string,
  ...below: Child[]
): HTMLElement {
  return field(
    spec,
    el(
      "select",
      {},
      ...options.map((option) =>
        el("option", { value: option.value }, option.label)
      )
    ),
    hint,
    ...below
  );
}

/** Lets fields share a row while each has 14 rem, and stack when they do not. */
export function sharing(...fields: HTMLElement[]): HTMLElement[] {
  return fields.map((node) =>
    styled(node, { flex: "1 1 14rem", "min-inline-size": "0" })
  );
}

export function fieldRow(...fields: HTMLElement[]): HTMLElement {
  return el("div", { class: "admin-form-row" }, ...sharing(...fields));
}

/** A checkbox or a radio button, with its name to the right of it. */
export function choice(spec: FieldSpec, attrs: Attrs): HTMLElement {
  return styled(
    el(
      "div",
      { class: "admin-checkbox" },
      el("input", { ...attrs, id: spec.id }),
      styled(el("label", { for: spec.id }, spec.label), { color: "inherit" })
    ),
    { display: "flex", "min-block-size": "2rem" }
  );
}

/** A paragraph inside a form, spaced by the gap of the form. */
export function formNote(attrs: Attrs, ...children: Child[]): HTMLElement {
  return styled(el("p", attrs, ...children), { margin: "0" });
}

/** The buttons under a form. Only the one that sends it is `btn-primary` (rule 12). */
export function formActions(...buttons: Child[]): HTMLElement {
  return el("div", { class: "admin-form-actions" }, ...buttons);
}

/** A small button for work inside a form or a row; it never sends the form. */
export function toolButton(label: string, attrs: Attrs): HTMLElement {
  return el(
    "button",
    { type: "button", class: "module-toggle", ...attrs },
    label
  );
}

/** A link drawn as a tool button. The platform styles only the button itself. */
export function toolLink(label: string, attrs: Attrs): HTMLElement {
  return styled(el("a", { class: "module-toggle", ...attrs }, label), {
    display: "inline-flex",
    "align-items": "center",
    "justify-content": "center",
    "text-align": "center",
    "text-decoration": "none"
  });
}

export function toolRow(...tools: Child[]): HTMLElement {
  return el("div", { class: "row-actions" }, ...tools);
}

/** A list that acts as soon as an entry is chosen, so no form stands around it. */
export function chooser(spec: FieldSpec, list: HTMLSelectElement): HTMLElement {
  return styled(field(spec, list), {
    "max-inline-size": "24rem",
    "margin-block-end": "var(--sp-4)"
  });
}

/**
 * Rule 14 of docs/ssk/ux.md: the admin's top bar covers the upper edge of the window, so
 * whatever the page scrolls to stops below it, with room for the label above a field.
 */
function clearTopBar(): void {
  const bar = document.querySelector<HTMLElement>(".admin-topbar");

  document.documentElement.style.setProperty(
    "scroll-padding-block-start",
    `calc(${bar?.offsetHeight ?? 0}px + 3rem)`
  );
}

/** Whether the whole of it is where the page would stop when it scrolls to it. */
export function inView(node: Element): boolean {
  const { top, bottom } = node.getBoundingClientRect();
  const { scrollPaddingBlockStart } = getComputedStyle(
    document.documentElement
  );

  return top >= parseFloat(scrollPaddingBlockStart) && bottom <= innerHeight;
}

/**
 * Rule 15 of docs/ssk/ux.md: after an action the keyboard goes on where the action was.
 * The guard of the platform switches the pressed button off while its request runs, and a
 * browser takes the focus from a control that is switched off, drawn again or gone. So a
 * screen binds its actions through `onAction`, `onSubmit` and `onSubmitAll` of this file.
 */
const reader = {
  /** The control outside a dialog that had the keyboard last, and the id of its heading. */
  control: null as HTMLElement | null,
  heading: "",
  /** The actions that have not ended. */
  running: 0,
  /** Since the last one began: whether the reader has gone on, and the line told. */
  movedOn: false,
  told: null as HTMLElement | null
};

const usable = (node: unknown): node is HTMLElement =>
  node instanceof HTMLElement &&
  node.getClientRects().length > 0 &&
  !node.matches(":disabled");

/** Nobody has the keyboard. A reader who has gone on elsewhere, or to a dialog, keeps it. */
export function keyboardIsFree(): boolean {
  const { activeElement, body } = document;

  return activeElement === body || !usable(activeElement);
}

function remember(node: EventTarget | null): void {
  if (!(node instanceof HTMLElement) || node.closest("dialog")) return;
  const part = node.closest("section[aria-labelledby]");

  reader.control = node;
  reader.heading = part?.getAttribute("aria-labelledby") ?? "";
}

const onFocusIn = ({ target }: FocusEvent): void => remember(target);

/** The keys that scroll the page, or take the keyboard to another control. */
const MOVES = /^(Tab|Home|End|Page|Arrow| )/;
const CONTROLS = "a, button, input, label, select, textarea";

/**
 * Notes that the reader goes on: scrolls, or turns to another control. Not by the scroll
 * event, because a part that is drawn again moves the page as well. What is done in a
 * dialog leaves the page behind it where it is.
 */
const onInput = (event: Event): void => {
  const goesOn =
    event.type === "keydown"
      ? MOVES.test((event as KeyboardEvent).key)
      : event.type !== "mousedown" ||
        (event.target as Element).closest(CONTROLS);

  if (goesOn && !document.querySelector("dialog[open]")) reader.movedOn = true;
};

function focusOn(target: HTMLElement, still = false): void {
  if (target.tabIndex < 0) target.tabIndex = -1;
  // The page stays where its message is, or where the reader has gone on to.
  target.focus({
    preventScroll: still || usable(reader.told) || reader.movedOn
  });
}

/** Takes the keyboard on to `target`, unless the reader has it elsewhere. */
export function goOnTo(target: HTMLElement | null | undefined): void {
  if (target && keyboardIsFree()) focusOn(target);
}

/** The links and buttons about these records or days: a data attribute holds the value. */
const controlsAbout = (
  values: readonly (string | null | undefined)[]
): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>("a, button")].filter(
    (node) =>
      usable(node) &&
      Object.values(node.dataset).some((value) => values.includes(value))
  );

/**
 * Takes the keyboard on to the first control on the page that is about one of `values`,
 * such as the rows that are new. `name` prefers one of the controls of a row.
 */
export function goOnAt(
  values: readonly (string | null | undefined)[],
  name = ""
): void {
  const about = controlsAbout(values);

  goOnTo(about.find((node) => values.includes(node.dataset[name])) ?? about[0]);
}

/**
 * Gives the keyboard back to the same control, also when that was drawn again. If it is
 * gone, then once every action has ended: to another control about the same record, to
 * the heading of the section, or to the message. `still` keeps the page where it is.
 */
export function resume(still = false): void {
  const { control, heading, running, told } = reader;

  if (!control || !keyboardIsFree()) return;
  const name = control
    .getAttributeNames()
    .find((attribute) => attribute.startsWith("data-ssk-"));
  const value = name ? control.getAttribute(name)! : "";
  const same = control.id
    ? document.getElementById(control.id)
    : name && document.querySelector(`[${name}="${CSS.escape(value)}"]`);
  const others = [
    /^[0-9a-f-]{36}$/.test(value) && controlsAbout([value])[0],
    document.getElementById(heading),
    told
  ];
  const target = [same, ...(running > 0 ? [] : others)].find(usable);

  if (target) focusOn(target, still);
}

/** Runs an action of the reader, and gives the keyboard back when it has ended. */
function followed<T>(
  handler: (given: T) => void | Promise<void>,
  pressed: (given: T) => HTMLElement | null
): (given: T) => Promise<void> {
  document.addEventListener("focusin", onFocusIn);
  for (const input of ["wheel", "touchmove", "keydown", "mousedown"])
    document.addEventListener(input, onInput, { passive: true });

  return async (given) => {
    dropPasteNotices(document.body);
    // Not every browser moves the focus to a button that is clicked.
    remember(pressed(given));
    // An earlier action still runs: the reader has gone on from it to this one.
    reader.movedOn = reader.running > 0;
    reader.told = null;
    reader.running += 1;
    try {
      await handler(given);
    } finally {
      // Not before the guard has switched the button on again.
      setTimeout(() => {
        reader.running -= 1;
        resume();
      });
    }
  };
}

export function onAction(
  selector: string,
  handler: (button: HTMLButtonElement) => void | Promise<void>
): void {
  guard.onAction(
    selector,
    followed(handler, (button) => button)
  );
}

type SubmitHandler = (context: guard.SubmitContext) => void | Promise<void>;

/** Enter in a field sends the form too: then the reader goes on in that field. */
const sent = ({ form, submit }: guard.SubmitContext): HTMLElement | null =>
  form.contains(reader.control) ? null : submit;

export function onSubmit(formId: string, handler: SubmitHandler): void {
  guard.onSubmit(formId, followed(handler, sent));
}

export function onSubmitAll(selector: string, handler: SubmitHandler): void {
  guard.onSubmitAll(selector, followed(handler, sent));
}

function onceUncovered(tell: () => void): void {
  const open = document.querySelector("dialog[open]");

  if (open) {
    open.addEventListener("close", () => onceUncovered(tell), { once: true });
  } else tell();
}

/**
 * What a page says about the reader's last action, until the next one clears it. Below an
 * open dialog nobody sees it and a screen reader is not told, so it waits for the dialog
 * to close.
 */
export type PageNotices = {
  /** The line of what was done and the line of what was refused. */
  lines: HTMLElement[];
  /** What was done, where the changed row shows it and the page stays in place. */
  note(...message: Child[]): void;
  /** What was done, brought into view unless the reader has gone on. */
  notify(...message: Child[]): void;
  /** What was refused, brought into view. */
  complain(message: string): void;
  /** What was refused in a check that ended by itself: the page stays in place. */
  warn(message: string): void;
  clear(): void;
};

/** Neither line takes the other away: an answer may come after the next action. */
export function pageNotices(flashId: string, problemId: string): PageNotices {
  const flash = el("p", {
    id: flashId,
    role: "status",
    class: "state-notice"
  });
  const problem = el("p", {
    id: problemId,
    role: "alert",
    class: "state-notice state-notice--error"
  });
  const newest = new Map<HTMLElement, Child[]>();
  const tell = (line: HTMLElement, message: Child[], seen = true): void => {
    newest.set(line, message);
    onceUncovered(() => {
      // It waited, and meanwhile the line got the answer to a later action.
      if (newest.get(line) !== message) return;
      fill(line, ...message);
      line.hidden = false;
      reader.told = line;
      if (seen && (line === problem || !reader.movedOn))
        line.scrollIntoView({ block: "nearest" });
    });
  };
  const clear = (): void => {
    flash.hidden = true;
    problem.hidden = true;
  };

  clear();
  clearTopBar();

  return {
    lines: [flash, problem],
    note: (...message) => tell(flash, message, false),
    notify: (...message) => tell(flash, message),
    complain: (message) => tell(problem, [message]),
    warn: (message) => tell(problem, [message], false),
    clear
  };
}

/** Nothing in `host` answers meanwhile, so the answer finds what was sent. */
export async function standStill<T>(
  host: HTMLElement,
  request: Promise<T>
): Promise<T> {
  host.inert = true;
  try {
    return await request;
  } finally {
    host.inert = false;
  }
}

/** Where the groups of a form are drawn again as they change, one below the other. */
export function groupHost(id: string): HTMLElement {
  return styled(el("div", { id, tabindex: "-1" }), {
    display: "grid",
    gap: "var(--sp-4)"
  });
}

export function summaryBox(id: string): HTMLElement {
  const box = el("div", {
    id,
    class: "admin-create-error",
    role: "alert",
    tabindex: "-1"
  });
  box.hidden = true;
  clearTopBar();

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
    form
      .querySelector(`:is(input, select, textarea)#${spec.id}`)
      ?.setAttribute("aria-invalid", "true");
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
    // The title asks to check what is marked, so it needs something that is.
    items.length ? el("strong", {}, summaryTitle) : null,
    general ? el("p", {}, general) : null,
    items.length ? el("ul", {}, ...items) : null
  );
  box.hidden = false;
  // A reader who has gone on elsewhere sees it too, and keeps the keyboard.
  if (keyboardIsFree() || form.contains(document.activeElement)) box.focus();
  else box.scrollIntoView({ block: "nearest" });
}

/** The fields that a refusal names, each with the server's words about it. */
export function refusedFields(
  failure: SskApiFailure
): { field: string; message: string }[] {
  const fields = failure.details?.fields;

  return Array.isArray(fields)
    ? fields.filter((entry) => entry.field && entry.message)
    : [];
}

/** The server's words about one field, when the refusal names it. */
export function wordsAbout(
  failure: SskApiFailure,
  field: string
): string | undefined {
  return refusedFields(failure).find((entry) => entry.field === field)?.message;
}

/** Server field names to the ids of one form (`steps.2.roleKey` is looked up as `steps`). */
export function serverFieldErrors(
  failure: SskApiFailure,
  byName: Record<string, string>
): FieldErrors {
  const out: FieldErrors = {};

  for (const entry of refusedFields(failure)) {
    const id = byName[entry.field.split(".")[0]!];

    if (id) out[id] ??= entry.message;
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
  const grid = el(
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

  return styled(grid, { "margin-block-end": "var(--sp-4)" });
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
 * A labelled group of fields inside an `.admin-form`, framed so that one group is told
 * from the next. `min-inline-size: 0`, because a fieldset's default minimum width is
 * its content and would push a 360 px page sideways.
 */
export function fieldGroup(
  id: string,
  legend: string,
  ...children: Child[]
): HTMLElement {
  return styled(
    el(
      "fieldset",
      { id },
      styled(el("legend", {}, legend), { "padding-inline": "var(--sp-1)" }),
      ...children
    ),
    {
      "min-inline-size": "0",
      padding: "var(--sp-3)",
      border: "1px solid var(--color-border)",
      "border-radius": "var(--radius-md)"
    }
  );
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
 * enrolling helps. `search` is the label of the search box of the list, for a search
 * that the server refuses (rule 17 of docs/ssk/ux.md).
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
    search?: string;
  }
): void {
  const secondFactor =
    failure.code === "MFA_ENROLMENT_REQUIRED" ? words.secondFactor : undefined;
  const wrongSearch = words.search && wordsAbout(failure, "search");

  fill(
    target,
    el(
      "p",
      { class: "state-notice state-notice--error", role: "alert" },
      failure.code === "ACCESS_DENIED"
        ? words.denied
        : wrongSearch
          ? `${words.search}: ${wrongSearch}`
          : (secondFactor ?? words.loadError)
    ),
    failure.code === "ACCESS_DENIED" || wrongSearch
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
  /** For a screen that sends a row version: the record changed since it was read. */
  stale?: string;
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
    case "STALE_VERSION":
      return words.stale ?? words.generic;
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

/**
 * A native dialog in the frame of the admin's cards instead of the browser's own black
 * one, at most 36 rem wide (rule 12 of docs/ssk/ux.md).
 */
export function dialogBox(
  attrs: Attrs,
  ...children: Child[]
): HTMLDialogElement {
  const dialog = el("dialog", attrs, ...children);

  // The browser gives the keyboard back only to the very node that had it.
  dialog.addEventListener("close", () => resume());

  return styled(dialog, {
    "box-sizing": "border-box",
    width: "min(36rem, calc(100vw - 2rem))",
    padding: "var(--sp-5)",
    border: "1px solid var(--color-border)",
    "border-radius": "var(--radius-md)",
    background: "var(--color-surface)",
    color: "var(--color-text)",
    "box-shadow": "var(--shadow-lg)"
  });
}

export type AskDialog = {
  dialog: HTMLDialogElement;
  open(title: string, confirm: string, message?: string): void;
  close(): void;
  /** Shows a refusal in the summary, and against the field when `fieldText` is given. */
  show(general?: string, fieldText?: string): void;
  /**
   * Rule 13 of docs/ssk/ux.md: shows a refusal of the server in the dialog, or tells it
   * on the page in the words of `onPage` when the dialog is closed or asks about
   * something else by now (`same` is false).
   */
  refuse(
    same: boolean,
    onPage: (reason: string) => string,
    general?: string,
    fieldText?: string
  ): void;
  value(): string;
};

/**
 * A dialog that asks for one thing before an action goes on, such as a reason (rule 5
 * of docs/ssk/ux.md). The caller binds the submit of `<prefix>-form` and the click on
 * the button that carries `cancelAttr`.
 */
export function askDialog(
  prefix: string,
  spec: FieldSpec,
  control: HTMLInputElement | HTMLTextAreaElement,
  words: { hint?: string; cancel: string; errSummary: string },
  cancelAttr: string,
  notices: PageNotices
): AskDialog {
  const title = formHeading(`${prefix}-title`);
  const message = formNote({ id: `${prefix}-message` });
  const summary = summaryBox(`${prefix}-summary`);
  const confirm = el("button", {
    type: "submit",
    id: `${prefix}-submit`,
    class: "btn-primary"
  });
  const form = el(
    "form",
    {
      id: `${prefix}-form`,
      class: "admin-form",
      novalidate: true,
      "aria-labelledby": `${prefix}-title`
    },
    title,
    message,
    summary,
    field(spec, control, words.hint),
    formActions(
      el(
        "button",
        { type: "button", class: "btn-secondary", [cancelAttr]: "" },
        words.cancel
      ),
      confirm
    )
  );
  const dialog = dialogBox(
    {
      id: `${prefix}-dialog`,
      "aria-labelledby": `${prefix}-title`,
      "aria-describedby": `${prefix}-message`
    },
    form
  );
  const show = (general?: string, fieldText?: string): void =>
    showErrors(
      summary,
      form,
      [spec],
      fieldText ? { [spec.id]: fieldText } : {},
      words.errSummary,
      general
    );

  return {
    dialog,
    open(heading, confirmLabel, text = "") {
      notices.clear();
      title.textContent = heading;
      message.textContent = text;
      message.hidden = text === "";
      confirm.textContent = confirmLabel;
      control.value = "";
      show();
      dialog.showModal();
      control.focus();
    },
    close: () => dialog.close(),
    show,
    refuse(same, onPage, general, fieldText) {
      const reason = general ?? fieldText ?? "";

      if (same && dialog.open) show(general, fieldText);
      else notices.complain(onPage(reason));
    },
    value: () => control.value.trim()
  };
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
  return dialogBox(
    {
      id,
      role: "alertdialog",
      "aria-labelledby": `${id}-title`,
      "aria-describedby": `${id}-message`
    },
    el(
      "div",
      { class: "admin-form" },
      formHeading(`${id}-title`, words.title),
      formNote({ id: `${id}-message` }, words.message),
      el(
        "div",
        { class: "admin-field" },
        el("label", { for: `${id}-code` }, words.code),
        el("input", {
          id: `${id}-code`,
          name: "code",
          type: "text",
          inputmode: "numeric",
          autocomplete: "one-time-code",
          spellcheck: "false",
          maxlength: "20"
        })
      ),
      formActions(
        el(
          "button",
          { type: "button", class: "btn-secondary", "data-stepup-cancel": "" },
          words.cancel
        ),
        el(
          "button",
          {
            type: "button",
            id: `${id}-confirm`,
            class: "btn-primary",
            "data-stepup-confirm": ""
          },
          words.confirm
        )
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
