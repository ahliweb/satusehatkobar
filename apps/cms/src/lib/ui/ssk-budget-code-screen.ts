/**
 * Screen UI-25 "Sumber dana dan rekening" (REQ-079): the one list of funding
 * sources and account codes that the cost lines of every institution choose from.
 *
 * What it shows is what `sskBudgetCodeList` answers, in that order, inactive
 * entries included. A control exists only when the account holds
 * `ssk.budget_codes.manage` AND the answer says `canManage`: the administrator of
 * another institution holds the permission too, but does not fill this list
 * (TST-079-2). Hiding a control protects nothing; the API and the database refuse.
 *
 * An entry is never deleted and its kind and code never change, because the code is
 * copied onto cost lines and letters. After a save the list is read again, so it
 * stays in the server's order.
 */
import { onAction, onSubmit } from "./admin-form-client";
import type {
  SskApi,
  SskApiFailure,
  SskBudgetCode,
  SskBudgetCodeKind,
  SskBudgetCodeList
} from "./ssk-api-client";
import type { SskBudgetCodeText } from "./ssk-budget-code-text";
import {
  choice,
  dialogBox,
  el,
  emptyState,
  failureText,
  field,
  fieldGroup,
  fill,
  formActions,
  formHeading,
  formNote,
  listProblem,
  pill,
  select,
  serverFieldErrors,
  showErrors,
  summaryBox,
  table,
  type FieldErrors,
  type FieldSpec
} from "./ssk-ui-kit";

export type SskBudgetCodeOptions = {
  text: SskBudgetCodeText;
  api: SskApi;
  /** The account holds `ssk.budget_codes.manage`; the list says whether it reaches the dinas. */
  manage: boolean;
  /** The page's hidden second factor notice, shown only to who may fill the list. */
  secondFactorNotice?: HTMLElement | null;
};

const ACCOUNT_CODE_MAX = 40;

export function mountSskBudgetCodes(
  root: HTMLElement,
  options: SskBudgetCodeOptions
): void {
  const { text, api } = options;
  const say = (
    key: keyof SskBudgetCodeText,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  const state = {
    list: null as SskBudgetCodeList | null,
    generation: 0,
    /** A new object per opening, so a late answer knows whether its form is still open. */
    adding: null as object | null,
    editing: null as SskBudgetCode | null
  };
  const canFill = (): boolean =>
    options.manage && state.list?.canManage === true;

  // ---- the lists -----------------------------------------------------------------

  const flash = el("p", {
    id: "ssk-budget-flash",
    role: "status",
    class: "state-notice"
  });
  flash.hidden = true;
  const problem = el("p", {
    id: "ssk-budget-problem",
    role: "alert",
    class: "state-notice state-notice--error"
  });
  problem.hidden = true;
  const intro = el("div", { id: "ssk-budget-intro" });
  const lists = el("div", { id: "ssk-budget-lists" });
  const addButton = el(
    "button",
    {
      type: "button",
      class: "btn-primary",
      id: "ssk-budget-add",
      "data-ssk-budget-add": ""
    },
    say("add")
  );
  addButton.style.setProperty("margin-block-end", "var(--sp-4)");

  function tell(node: HTMLElement, words: string): void {
    node.textContent = words;
    node.hidden = false;
  }

  function clearNotices(): void {
    flash.hidden = true;
    problem.hidden = true;
  }

  function entryRow(entry: SskBudgetCode): Node[] {
    const active = entry.status === "active";
    const cells: Node[] = [
      el("span", { class: "cell-code" }, entry.code),
      el("span", {}, entry.name),
      pill(
        active ? say("statusActive") : say("statusInactive"),
        active ? "success" : "neutral",
        active ? "\u2713" : "\u2013"
      )
    ];

    if (canFill()) {
      cells.push(
        el(
          "div",
          { class: "row-actions" },
          el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-budget-edit": entry.id,
              "aria-label": `${say("change")}: ${entry.code}`
            },
            say("change")
          )
        )
      );
    }

    return cells;
  }

  function kindList(
    id: string,
    kind: SskBudgetCodeKind,
    caption: string,
    empty: string
  ): HTMLElement {
    const entries = state.list!.items.filter((entry) => entry.kind === kind);
    const headers = [say("colCode"), say("colName"), say("colStatus")];

    if (canFill()) headers.push(say("colActions"));

    return el(
      "section",
      { id, class: "admin-section", "aria-label": caption },
      entries.length === 0
        ? emptyState(empty)
        : table(`${id}-table`, caption, headers, entries.map(entryRow))
    );
  }

  function render(): void {
    const fills = canFill();
    const why = (id: string, words: string): void =>
      fill(intro, el("p", { id, class: "state-notice" }, words));

    if (fills) {
      if (!intro.contains(addButton)) fill(intro, addButton);
    } else if (!state.list!.canManage) {
      why("ssk-budget-filled-by", say("filledBy"));
    } else if (options.secondFactorNotice) {
      fill(intro);
      options.secondFactorNotice.hidden = false;
    } else why("ssk-budget-no-grant", say("noGrant"));
    fill(
      lists,
      kindList(
        "ssk-budget-funding",
        "funding_source",
        say("fundingSource"),
        fills ? say("emptyFundingFill") : say("emptyFunding")
      ),
      kindList(
        "ssk-budget-account",
        "account_code",
        say("accountCode"),
        fills ? say("emptyAccountFill") : say("emptyAccount")
      )
    );
  }

  /** Reads the list. `quiet` keeps what is on the page until the answer is there. */
  async function load(quiet = false): Promise<void> {
    const generation = ++state.generation;

    if (!quiet) {
      fill(intro);
      fill(
        lists,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    }

    const result = await api.listBudgetCodes();

    if (generation !== state.generation) return;
    if (!result.ok) {
      fill(intro);
      listProblem(lists, result, "data-ssk-budget-retry", {
        denied: say("denied"),
        loadError: say("loadError"),
        retry: say("retry")
      });

      return;
    }
    state.list = result.data;
    render();
  }

  // ---- the forms -----------------------------------------------------------------

  const failureWords = {
    accessDenied: say("errAccessDenied"),
    secondFactor: say("errSecondFactor"),
    stepUp: say("errGeneric"),
    stepUpCancelled: say("errGeneric"),
    stepUpNotActive: say("errGeneric"),
    stepUpLocked: say("errGeneric"),
    stepUpFailed: say("errGeneric"),
    rate: say("errRate"),
    notFound: say("errNotFound"),
    // The only state a new entry can collide with: its kind is full.
    stateConflict: say("errFull"),
    idempotency: say("errIdempotency"),
    selfDecision: say("errGeneric"),
    stale: say("errStale"),
    generic: say("errGeneric")
  };

  const codeSpec = { id: "ssk-budget-code", label: say("colCode") };
  const nameSpec = { id: "ssk-budget-name", label: say("colName") };
  const editNameSpec = { id: "ssk-budgetedit-name", label: say("colName") };
  const statusSpec = {
    id: "ssk-budgetedit-status",
    label: say("colStatus")
  };
  const editSpecs = [editNameSpec, statusSpec];

  function kindChoice(
    id: string,
    value: SskBudgetCodeKind,
    label: string
  ): HTMLElement {
    return choice(
      { id, label },
      {
        type: "radio",
        name: "kind",
        value,
        checked: value === "funding_source"
      }
    );
  }

  /** One dialog with its form: a title, the summary, the fields, Batal and the submit. */
  function formDialog(
    prefix: string,
    title: string,
    submit: string,
    ...fields: HTMLElement[]
  ) {
    const summary = summaryBox(`${prefix}-summary`);
    const form = el(
      "form",
      {
        id: `${prefix}-form`,
        class: "admin-form",
        novalidate: true,
        "aria-labelledby": `${prefix}-title`
      },
      formHeading(`${prefix}-title`, title),
      summary,
      ...fields,
      formActions(
        el(
          "button",
          {
            type: "button",
            class: "btn-secondary",
            "data-ssk-budget-cancel": ""
          },
          say("cancel")
        ),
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
      show(specs: FieldSpec[], errors: FieldErrors, general?: string): void {
        showErrors(summary, form, specs, errors, say("errSummary"), general);
      }
    };
  }

  const add = formDialog(
    "ssk-budget-add",
    say("add"),
    say("save"),
    fieldGroup(
      "ssk-budget-kind",
      say("fieldKind"),
      kindChoice(
        "ssk-budget-kind-funding",
        "funding_source",
        say("fundingSource")
      ),
      kindChoice("ssk-budget-kind-account", "account_code", say("accountCode"))
    ),
    field(
      codeSpec,
      el("input", { type: "text", autocomplete: "off", maxlength: "80" }),
      say("hintCode")
    ),
    field(
      nameSpec,
      el("input", { type: "text", autocomplete: "off", maxlength: "160" })
    )
  );
  const editCode = el("strong", { id: "ssk-budget-edit-code" });
  const edit = formDialog(
    "ssk-budget-edit",
    say("changeTitle"),
    say("save"),
    formNote({}, `${say("colCode")}: `, editCode),
    field(
      editNameSpec,
      el("input", { type: "text", autocomplete: "off", maxlength: "160" })
    ),
    select(statusSpec, [
      { value: "active", label: say("statusActive") },
      { value: "inactive", label: say("statusInactive") }
    ])
  );
  const control = (form: HTMLElement, id: string): HTMLInputElement =>
    form.querySelector<HTMLInputElement>(`#${id}`)!;

  function openAdd(): void {
    clearNotices();
    state.adding = {};
    (add.form as HTMLFormElement).reset();
    add.show([codeSpec, nameSpec], {});
    add.dialog.showModal();
    control(add.form, "ssk-budget-kind-funding").focus();
  }

  function fillEdit(entry: SskBudgetCode): void {
    // A copy, so each opening is told from the one before, also for the same entry.
    state.editing = { ...entry };
    editCode.textContent = entry.code;
    control(edit.form, editNameSpec.id).value = entry.name;
    control(edit.form, statusSpec.id).value = entry.status;
  }

  function openEdit(entry: SskBudgetCode): void {
    clearNotices();
    fillEdit(entry);
    edit.show(editSpecs, {});
    edit.dialog.showModal();
    control(edit.form, editNameSpec.id).focus();
  }

  /** Says a refusal in the open form, or above the lists once no form covers them. */
  function refused(
    view: typeof add,
    stillOpen: boolean,
    specs: FieldSpec[],
    errors: FieldErrors,
    code: string,
    failure: SskApiFailure,
    words = failureWords
  ): void {
    const [first] = Object.values(errors);
    const reason = first ?? failureText(failure, words);
    const tellRefusal = (): void =>
      tell(problem, say("notSaved", { code, reason }));

    if (stillOpen) view.show(specs, errors, first ? undefined : reason);
    else if (view.dialog.open) {
      view.dialog.addEventListener("close", tellRefusal, { once: true });
    } else tellRefusal();
  }

  async function create(data: FormData): Promise<void> {
    const opening = state.adding;
    const value = (name: string): string => String(data.get(name) ?? "").trim();
    const kind = value("kind") as SskBudgetCodeKind;
    const code = value("code");
    const name = value("name");
    const errors: FieldErrors = {};

    if (!code) errors[codeSpec.id] = say("errCode");
    else if (kind === "account_code" && code.length > ACCOUNT_CODE_MAX) {
      errors[codeSpec.id] = say("errAccountLength");
    }
    if (!name) errors[nameSpec.id] = say("errName");
    if (Object.keys(errors).length > 0) {
      add.show([codeSpec, nameSpec], errors);

      return;
    }

    const result = await api.createBudgetCode({ kind, code, name });
    const stillOpen = add.dialog.open && state.adding === opening;

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, {
        code: codeSpec.id,
        name: nameSpec.id
      });

      if (result.code === "DUPLICATE_CODE") {
        fieldErrors[codeSpec.id] = say("errDuplicate");
      }
      refused(add, stillOpen, [codeSpec, nameSpec], fieldErrors, code, result);

      return;
    }
    if (stillOpen) add.dialog.close();
    tell(flash, say("saved", { code: result.data.code }));
    await load(true);
  }

  async function update(data: FormData): Promise<void> {
    const entry = state.editing;

    if (!entry) return;

    const name = String(data.get("name") ?? "").trim();

    if (!name) {
      edit.show(editSpecs, { [editNameSpec.id]: say("errName") });

      return;
    }

    const result = await api.updateBudgetCode(entry.id, {
      name,
      status: data.get("status") === "inactive" ? "inactive" : "active",
      rowVersion: entry.rowVersion
    });

    // Somebody else changed it: the page and the form go on with the entry as it is now.
    if (!result.ok && result.code === "STALE_VERSION") await load(true);
    const stillOpen = edit.dialog.open && state.editing === entry;

    if (!result.ok) {
      const errors = serverFieldErrors(result, { name: editNameSpec.id });
      const current = state.list?.items.find(
        (other) =>
          other.id === entry.id && other.rowVersion !== entry.rowVersion
      );

      if (result.code === "DUPLICATE_CODE") {
        errors[statusSpec.id] = say("errActiveTwin");
      }
      if (stillOpen && current) fillEdit(current);
      refused(edit, stillOpen, editSpecs, errors, entry.code, result, {
        ...failureWords,
        stateConflict: say("errGeneric"),
        stale: say(current ? "errReloaded" : "errStale")
      });

      return;
    }
    if (stillOpen) edit.dialog.close();
    tell(flash, say("saved", { code: result.data.code }));
    await load(true);
    if (stillOpen) {
      root
        .querySelector<HTMLElement>(
          `[data-ssk-budget-edit="${CSS.escape(entry.id)}"]`
        )
        ?.focus();
    }
  }

  // ---- the page ------------------------------------------------------------------

  fill(root, flash, problem, intro, lists, add.dialog, edit.dialog);

  onSubmit("ssk-budget-add-form", ({ data }) => create(data));
  onSubmit("ssk-budget-edit-form", ({ data }) => update(data));
  onAction("[data-ssk-budget-add]", () => openAdd());
  onAction("[data-ssk-budget-edit]", (button) => {
    const entry = state.list?.items.find(
      (other) => other.id === button.dataset.sskBudgetEdit
    );

    if (entry) openEdit(entry);
  });
  onAction("[data-ssk-budget-cancel]", (button) => {
    button.closest("dialog")?.close();
  });
  onAction("[data-ssk-budget-retry]", () => load());

  void load();
}
