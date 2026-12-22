/**
 * Screen UI-12 "Templat naskah" of Satu Sehat Kobar: the versions of the letter
 * templates of the duty letter (ST) and the travel order (SPD) (REQ-029).
 *
 * It follows the same rules as the approval flow screen (`ssk-approval-screen.ts`):
 * it speaks only the contract through `ssk-api-client.ts`, shows versions and
 * never an edit of a published one, offers "draft a new version from this one"
 * as the only change, explains why the drafter cannot publish (SOD-06), and
 * publishes behind a step-up dialog. Letters already issued keep the version
 * they were issued with.
 *
 * ## A template is a list of blocks, not markup (THR-013)
 *
 * The form edits a list of structured blocks: a heading or paragraph with plain
 * text, a field that names a value from the closed list of placeholders, and
 * fixed sections (letterhead, the form of the letter, executors, destinations,
 * back sheet, initials, signature). There is no HTML box. The text field refuses
 * angle brackets here and the server refuses them again; values placed into the
 * letter later are escaped when it is rendered. An empty letter can be filled with
 * the standard structure of its type (REQ-049); the administrator still saves it.
 *
 * ## Values awaiting the owner
 *
 * The title of the official who issues a travel order (OD-04) and the regulation
 * a template follows are typed by the administrator and stored as data. Nothing
 * here proposes either.
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction, onSubmit, type SubmitContext } from "./admin-form-client";
import {
  SSK_DOCUMENT_TYPES,
  SSK_TEMPLATE_BLOCK_KINDS,
  SSK_TEMPLATE_PLACEHOLDERS,
  type SskApi,
  type SskDocumentType,
  type SskTemplate,
  type SskTemplateBlock,
  type SskTemplateBlockKind,
  type SskTemplatePlaceholder
} from "./ssk-api-client";
import {
  askStepUpCodeIn,
  el,
  emptyState,
  failureText,
  field,
  fieldGroup,
  fill,
  formatCalendarDay,
  listProblem,
  pill,
  section,
  select,
  serverFieldErrors,
  showErrors,
  stepUpDialog,
  summaryBox,
  table,
  versionState,
  wibToday,
  type FailureWords,
  type FieldErrors,
  type FieldSpec,
  type VersionState
} from "./ssk-ui-kit";
import type {
  SskVersionedText,
  SskVersionedTextKey
} from "./ssk-versioned-text";

/** What the caller may do, decided by the page with the platform's permission checks. */
export type SskTemplateCapabilities = {
  /** `ssk.document_templates.configure`: drafting a version. */
  configure: boolean;
  /** `ssk.document_templates.publish`: publishing a draft. */
  publish: boolean;
};

export type SskTemplateScreenOptions = {
  text: SskVersionedText;
  api: SskApi;
  capabilities?: Partial<SskTemplateCapabilities>;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
};

/** The id of the step-up dialog this screen renders. */
export const SSK_TEMPLATE_STEP_UP_DIALOG_ID = "ssk-template-stepup-dialog";

/** Hands the authenticator code prompt to `createSskApi({ askStepUpCode })`. */
export const askSskTemplateStepUpCode = askStepUpCodeIn(
  SSK_TEMPLATE_STEP_UP_DIALOG_ID
);

export type TemplateVersionState = VersionState;

/** Where a version stands on a day (see `versionState`): the group is the letter type. */
export function templateVersionState(
  template: SskTemplate,
  all: readonly SskTemplate[],
  today: string
): TemplateVersionState {
  return versionState(
    template,
    all.filter((entry) => entry.documentType === template.documentType),
    today
  );
}

/** The duty letter first, then the travel order, the newest version first. */
export function orderTemplates(
  templates: readonly SskTemplate[]
): SskTemplate[] {
  const type = (entry: SskTemplate): number =>
    SSK_DOCUMENT_TYPES.indexOf(entry.documentType);

  return [...templates].sort(
    (a, b) => type(a) - type(b) || b.version - a.version
  );
}

/** What a block form holds: the kind and the two optional values. */
export type DraftBlock = {
  kind: SskTemplateBlockKind;
  text: string;
  placeholder: SskTemplatePlaceholder | "";
};

const ANGLE = /[<>]/;

/**
 * The structure of Lampiran I for each letter (REQ-049; `docs/ssk/naskah-cetak.md`
 * section 3). Every block of it is a fixed section, so the kinds say it all.
 */
export const STANDARD_BLOCKS: Record<
  SskDocumentType,
  readonly SskTemplateBlockKind[]
> = {
  st: ["letterhead", "duty_form", "initials", "signature"],
  spd: ["letterhead", "travel_form", "initials", "signature", "itinerary"]
};

/** The letter a fixed form belongs to; every other block fits both. */
const FORM_OF: Partial<Record<SskTemplateBlockKind, SskDocumentType>> = {
  duty_form: "st",
  travel_form: "spd"
};

export type BlockProblem = {
  index: number;
  field: "kind" | "text" | "placeholder";
};

/**
 * The first problem of a list of blocks, per block, as the form shows it, or an
 * empty object when the list can be sent. The server applies the same rules
 * (`VALIDATION_ERROR` with `blocks.N.kind`, `.text` or `.placeholder`).
 */
export function checkBlocks(
  blocks: readonly DraftBlock[],
  documentType: SskDocumentType
): BlockProblem[] {
  const problems: BlockProblem[] = [];

  blocks.forEach((block, index) => {
    const text = block.text.trim();

    if ((FORM_OF[block.kind] ?? documentType) !== documentType) {
      problems.push({ index, field: "kind" });
    }
    if (
      (block.kind === "heading" || block.kind === "text") &&
      (text.length === 0 || text.length > 2000 || ANGLE.test(text))
    ) {
      problems.push({ index, field: "text" });
    }
    if (block.kind === "field" && block.placeholder === "") {
      problems.push({ index, field: "placeholder" });
    }
  });

  return problems;
}

/** The body blocks of the form: only the values that belong to each kind are sent. */
export function buildTemplateBlocks(
  blocks: readonly DraftBlock[]
): SskTemplateBlock[] {
  return blocks.map((block): SskTemplateBlock => {
    if (block.kind === "heading" || block.kind === "text") {
      return { kind: block.kind, text: block.text.trim() };
    }
    if (block.kind === "field" && block.placeholder !== "") {
      return { kind: "field", placeholder: block.placeholder };
    }

    return { kind: block.kind };
  });
}

const TYPE_KEY: Record<SskDocumentType, SskVersionedTextKey> = {
  st: "docSt",
  spd: "docSpd"
};
const KIND_KEY: Record<SskTemplateBlockKind, SskVersionedTextKey> = {
  letterhead: "blockLetterhead",
  heading: "blockHeading",
  text: "blockText",
  field: "blockField",
  duty_form: "blockDutyForm",
  travel_form: "blockTravelForm",
  members: "blockMembers",
  destinations: "blockDestinations",
  itinerary: "blockItinerary",
  initials: "blockInitials",
  signature: "blockSignature"
};
const PROBLEM_KEY: Record<BlockProblem["field"], SskVersionedTextKey> = {
  kind: "errBlockOtherLetter",
  text: "errBlockText",
  placeholder: "errBlockPlaceholder"
};
const PLACEHOLDER_KEY: Record<SskTemplatePlaceholder, SskVersionedTextKey> = {
  "document.number": "phDocumentNumber",
  "document.date": "phDocumentDate",
  "document.place": "phDocumentPlace",
  "unit.name": "phUnitName",
  "unit.address": "phUnitAddress",
  "duty_order.basis": "phBasis",
  "duty_order.purpose": "phPurpose",
  "duty_order.location": "phLocation",
  "duty_order.starts_on": "phStartsOn",
  "duty_order.ends_on": "phEndsOn",
  "signer.name": "phSignerName",
  "signer.title": "phSignerTitle",
  "signer.rank": "phSignerRank",
  "signer.employee_number": "phSignerNumber"
};
const STATE_KEY: Record<TemplateVersionState, SskVersionedTextKey> = {
  draft: "statusDraft",
  retired: "statusRetired",
  inForce: "versionInForce",
  scheduled: "versionScheduled",
  replaced: "versionReplaced"
};
const STATE_TONE: Record<TemplateVersionState, string> = {
  draft: "neutral",
  retired: "neutral",
  inForce: "success",
  scheduled: "warning",
  replaced: "neutral"
};
const STATE_GLYPH: Record<TemplateVersionState, string> = {
  draft: "\u270E",
  retired: "\u2715",
  inForce: "\u2713",
  scheduled: "\u2026",
  replaced: "\u2013"
};

/** The most blocks a template takes (`TemplateWrite.blocks.maxItems`). */
const MAX_BLOCKS = 60;

export function mountSskTemplates(
  root: HTMLElement,
  options: SskTemplateScreenOptions
): void {
  const { text, api } = options;
  const caps: SskTemplateCapabilities = {
    configure: true,
    publish: true,
    ...options.capabilities
  };
  const now = options.now ?? (() => new Date());
  const say = (
    key: SskVersionedTextKey,
    values: Record<string, string> = {}
  ): string =>
    text[key].replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");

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
    selfDecision: say("errSelfDecision"),
    generic: say("errGeneric")
  };
  const problemWords = {
    denied: say("denied"),
    loadError: say("loadError"),
    retry: say("retry")
  };

  const state = {
    templates: [] as SskTemplate[],
    cursor: null as string | null,
    blocks: [] as DraftBlock[],
    publishing: null as SskTemplate | null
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

  const today = (): string => wibToday(now());

  // ---- the versions ------------------------------------------------------

  const versionsBody = el("div", { id: "ssk-templates-body" });
  const versionsMore = el("div", { id: "ssk-templates-more" });

  function blockLine(block: SskTemplateBlock): string {
    const kind = say(KIND_KEY[block.kind]);

    if (block.kind === "field" && block.placeholder) {
      return `${kind}: ${say(PLACEHOLDER_KEY[block.placeholder])}`;
    }

    return block.text ? `${kind}: ${block.text}` : kind;
  }

  function renderTemplates(): void {
    if (state.templates.length === 0) {
      fill(versionsBody, emptyState(say("tplEmpty")));
    } else {
      const day = today();
      fill(
        versionsBody,
        table(
          "ssk-templates-table",
          say("tplCaption"),
          [
            say("colType"),
            say("colVersion"),
            say("colStatus"),
            say("colEffectiveFrom"),
            say("colLegalBasis"),
            say("colSigner"),
            say("colBlocks"),
            say("colActions")
          ],
          orderTemplates(state.templates).map((template) => {
            const version = templateVersionState(
              template,
              state.templates,
              day
            );
            const label = `${say(TYPE_KEY[template.documentType])}, ${template.version}`;
            const actions = el("div", { class: "row-actions" });

            if (template.status === "draft" && caps.publish) {
              if (template.draftedByMe) {
                actions.append(
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      disabled: true,
                      "data-ssk-publish-template": template.id,
                      "aria-describedby": `ssk-self-${template.id}`
                    },
                    say("publish")
                  ),
                  el(
                    "span",
                    { id: `ssk-self-${template.id}`, class: "cell-muted" },
                    say("selfDraftNote")
                  )
                );
              } else {
                actions.append(
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      "data-ssk-publish-template": template.id,
                      "aria-label": `${say("publish")}: ${label}`
                    },
                    say("publish")
                  )
                );
              }
            }
            if (caps.configure) {
              actions.append(
                el(
                  "button",
                  {
                    type: "button",
                    class: "module-toggle",
                    "data-ssk-draft-from-template": template.id,
                    "aria-label": `${say("draftFrom")}: ${label}`
                  },
                  say("draftFrom")
                )
              );
            }

            return [
              document.createTextNode(say(TYPE_KEY[template.documentType])),
              document.createTextNode(String(template.version)),
              pill(
                say(STATE_KEY[version]),
                STATE_TONE[version],
                STATE_GLYPH[version]
              ),
              document.createTextNode(
                template.effectiveFrom
                  ? formatCalendarDay(template.effectiveFrom)
                  : say("notYetEffective")
              ),
              document.createTextNode(template.legalBasis),
              document.createTextNode(
                template.signerTitle ?? say("noSignerTitle")
              ),
              el(
                "ol",
                {
                  class: "ssk-blocks",
                  id: `ssk-template-blocks-${template.id}`
                },
                ...template.blocks.map((block) =>
                  el("li", {}, blockLine(block))
                )
              ),
              actions
            ];
          })
        )
      );
    }

    fill(
      versionsMore,
      state.cursor
        ? el(
            "button",
            {
              type: "button",
              class: "module-toggle",
              "data-ssk-more-templates": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function loadTemplates(more = false): Promise<void> {
    if (!more)
      fill(
        versionsBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    const result = await api.listTemplates({
      limit: "50",
      cursor: more ? (state.cursor ?? undefined) : undefined
    });

    if (!result.ok) {
      listProblem(
        versionsBody,
        result,
        "data-ssk-retry-templates",
        problemWords
      );

      return;
    }

    state.templates = more
      ? [...state.templates, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    renderTemplates();
  }

  // ---- the draft form ------------------------------------------------------

  const typeSpec: FieldSpec = {
    id: "ssk-template-documentType",
    label: say("fieldDocType")
  };
  const basisSpec: FieldSpec = {
    id: "ssk-template-legalBasis",
    label: say("fieldLegalBasis")
  };
  const signerSpec: FieldSpec = {
    id: "ssk-template-signerTitle",
    label: say("fieldSignerTitle")
  };
  const blocksSpec: FieldSpec = {
    id: "ssk-template-blocks",
    label: say("blocksLegend")
  };

  const blocksHost = el("div", { id: "ssk-template-blocks", tabindex: "-1" });
  const blocksError = el("span", {
    id: "ssk-template-blocks-error",
    class: "admin-create-error"
  });
  blocksError.hidden = true;
  const templateSummary = summaryBox("ssk-template-summary");
  const templateForm = el(
    "form",
    {
      id: "ssk-template-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-template-legend"
    },
    el(
      "p",
      { class: "form-legend", id: "ssk-template-legend" },
      say("tplFormLegend")
    ),
    el("p", { class: "cell-muted" }, say("tplFormHint")),
    templateSummary,
    ...select(
      typeSpec,
      SSK_DOCUMENT_TYPES.map((type) => ({
        value: type,
        label: say(TYPE_KEY[type])
      }))
    ),
    ...field(
      basisSpec,
      el("input", { type: "text", autocomplete: "off", maxlength: "160" }),
      say("hintLegalBasis")
    ),
    ...field(
      signerSpec,
      el("input", { type: "text", autocomplete: "off", maxlength: "80" }),
      say("hintSignerTitle")
    ),
    el(
      "p",
      { class: "form-legend", id: "ssk-template-blocks-legend" },
      say("blocksLegend")
    ),
    blocksHost,
    blocksError,
    el(
      "button",
      {
        type: "button",
        id: "ssk-template-standard",
        class: "module-toggle",
        "data-ssk-standard-blocks": ""
      },
      say("standardBlocks")
    ),
    el(
      "button",
      {
        type: "button",
        id: "ssk-template-add-block",
        class: "module-toggle",
        "data-ssk-add-block": ""
      },
      say("addBlock")
    ),
    el(
      "button",
      { type: "submit", id: "ssk-template-submit" },
      say("saveTemplate")
    )
  );

  const blockId = (index: number, name: string): string =>
    `ssk-template-block-${index}-${name}`;

  function blockGroup(values: DraftBlock, index: number): HTMLElement {
    const number = String(index + 1);
    const kindSelect = select(
      { id: blockId(index, "kind"), label: say("fieldBlockKind") },
      SSK_TEMPLATE_BLOCK_KINDS.map((kind) => ({
        value: kind,
        label: say(KIND_KEY[kind])
      }))
    );
    const textField = field(
      { id: blockId(index, "text"), label: say("fieldBlockText") },
      el("input", { type: "text", autocomplete: "off", maxlength: "2000" }),
      say("hintBlockText")
    );
    const placeholderField = select(
      {
        id: blockId(index, "placeholder"),
        label: say("fieldBlockPlaceholder")
      },
      [
        { value: "", label: "" },
        ...SSK_TEMPLATE_PLACEHOLDERS.map((placeholder) => ({
          value: placeholder,
          label: say(PLACEHOLDER_KEY[placeholder])
        }))
      ]
    );
    const group = fieldGroup(
      `ssk-template-block-${index}`,
      say("blockLegend", { no: number }),
      ...kindSelect,
      ...textField,
      ...placeholderField,
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-move-block": `${index}:-1`,
          disabled: index === 0
        },
        say("moveBlockUp", { no: number })
      ),
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-move-block": `${index}:1`,
          disabled: index === state.blocks.length - 1
        },
        say("moveBlockDown", { no: number })
      ),
      el(
        "button",
        {
          type: "button",
          class: "module-toggle",
          "data-ssk-remove-block": String(index)
        },
        say("removeBlock", { no: number })
      )
    );

    const control = (name: string): HTMLInputElement =>
      group.querySelector<HTMLInputElement>(`#${blockId(index, name)}`)!;
    // The text and the value pickers belong to one kind each: only the one the
    // kind needs is shown, and the others are cleared so they are not sent.
    const sync = (): void => {
      const kind = control("kind").value as SskTemplateBlockKind;
      const showText = kind === "heading" || kind === "text";
      const showPlaceholder = kind === "field";

      for (const [name, shown] of [
        ["text", showText],
        ["placeholder", showPlaceholder]
      ] as const) {
        for (const node of group.querySelectorAll<HTMLElement>(
          `[for="${blockId(index, name)}"], #${blockId(index, name)}, #${blockId(index, name)}-hint, #${blockId(index, name)}-error`
        )) {
          node.hidden = !shown || node.id.endsWith("-error");
        }
      }
    };

    control("kind").value = values.kind;
    control("text").value = values.text;
    control("placeholder").value = values.placeholder;
    control("kind").addEventListener("change", sync);
    sync();

    return group;
  }

  function renderBlocks(): void {
    fill(blocksHost, ...state.blocks.map(blockGroup));
    // A fresh button, not the same one with `disabled` set: the single-flight
    // guard that ran the click handler re-enables the button it disabled once the
    // handler returns, which would undo this at the limit.
    const add = templateForm.querySelector(
      "#ssk-template-add-block"
    ) as HTMLButtonElement;
    const next = add.cloneNode(true) as HTMLButtonElement;
    next.disabled = state.blocks.length >= MAX_BLOCKS;
    add.replaceWith(next);
    // Offered for an empty letter only, so it never replaces what was composed.
    templateForm.querySelector<HTMLElement>("#ssk-template-standard")!.hidden =
      state.blocks.length > 0;
  }

  /** Copies what the person typed back into the state before the blocks are redrawn. */
  function syncBlocks(): void {
    const read = (index: number, name: string): string =>
      blocksHost.querySelector<HTMLInputElement>(`#${blockId(index, name)}`)
        ?.value ?? "";

    state.blocks = state.blocks.map((block, index) => ({
      kind: (read(index, "kind") || block.kind) as SskTemplateBlockKind,
      text: read(index, "text"),
      placeholder: read(index, "placeholder") as SskTemplatePlaceholder | ""
    }));
  }

  function control(id: string): HTMLInputElement {
    return templateForm.querySelector<HTMLInputElement>(`#${id}`)!;
  }

  function setDraftFrom(template: SskTemplate | null): void {
    if (template) {
      control(typeSpec.id).value = template.documentType;
      control(basisSpec.id).value = template.legalBasis;
      control(signerSpec.id).value = template.signerTitle ?? "";
      state.blocks = template.blocks.map((block) => ({
        kind: block.kind,
        text: block.text ?? "",
        placeholder: block.placeholder ?? ""
      }));
    } else {
      control(typeSpec.id).value = SSK_DOCUMENT_TYPES[0]!;
      control(basisSpec.id).value = "";
      control(signerSpec.id).value = "";
      state.blocks = [];
    }
    renderBlocks();
    showTemplateErrors({});
  }

  function templateSpecs(): FieldSpec[] {
    const specs: FieldSpec[] = [typeSpec, basisSpec, signerSpec];

    state.blocks.forEach((_, index) => {
      specs.push(
        {
          id: blockId(index, "kind"),
          label: `${say("blockLegend", { no: String(index + 1) })}: ${say("fieldBlockKind")}`
        },
        {
          id: blockId(index, "text"),
          label: `${say("blockLegend", { no: String(index + 1) })}: ${say("fieldBlockText")}`
        },
        {
          id: blockId(index, "placeholder"),
          label: `${say("blockLegend", { no: String(index + 1) })}: ${say("fieldBlockPlaceholder")}`
        }
      );
    });
    specs.push(blocksSpec);

    return specs;
  }

  function showTemplateErrors(errors: FieldErrors, general?: string): void {
    showErrors(
      templateSummary,
      templateForm,
      templateSpecs(),
      errors,
      say("errSummary"),
      general
    );
  }

  /** `blocks.2.text` of the server to the id of that field, others to the whole list. */
  function blockErrors(failure: {
    details: Record<string, unknown> | null;
  }): FieldErrors {
    const out: FieldErrors = {};
    const fields = failure.details?.fields;

    if (Array.isArray(fields)) {
      for (const entry of fields as { field?: string; message?: string }[]) {
        const match = /^blocks\.(\d+)\.(kind|text|placeholder)$/.exec(
          entry.field ?? ""
        );
        const id = match
          ? blockId(Number(match[1]), match[2]!)
          : (entry.field ?? "") === "blocks"
            ? blocksSpec.id
            : null;
        if (id && entry.message) out[id] = out[id] ?? entry.message;
      }
    }

    return out;
  }

  async function submitTemplate({ data }: SubmitContext): Promise<void> {
    syncBlocks();
    const errors: FieldErrors = {};
    const documentType = String(
      data.get("documentType") ?? ""
    ) as SskDocumentType;
    const legalBasis = String(data.get("legalBasis") ?? "").trim();
    const signerTitle = String(data.get("signerTitle") ?? "").trim();

    if (legalBasis.length < 3 || legalBasis.length > 160)
      errors[basisSpec.id] = say("errLegalBasis");
    if (signerTitle.length > 80) errors[signerSpec.id] = say("errSignerLength");
    else if (signerTitle !== "" && documentType !== "spd")
      errors[signerSpec.id] = say("errSignerSpdOnly");
    if (state.blocks.length === 0)
      errors[blocksSpec.id] = say("errBlocksRequired");

    for (const problem of checkBlocks(state.blocks, documentType)) {
      errors[blockId(problem.index, problem.field)] = say(
        PROBLEM_KEY[problem.field]
      );
    }

    if (Object.keys(errors).length > 0) {
      showTemplateErrors(errors);

      return;
    }

    const result = await api.createTemplate({
      documentType,
      legalBasis,
      signerTitle: signerTitle === "" ? null : signerTitle,
      blocks: buildTemplateBlocks(state.blocks)
    });

    if (!result.ok) {
      const fieldErrors = {
        ...serverFieldErrors(result, {
          documentType: typeSpec.id,
          legalBasis: basisSpec.id,
          signerTitle: signerSpec.id
        }),
        ...blockErrors(result)
      };
      let general: string | undefined;

      if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result, words);
      }
      showTemplateErrors(fieldErrors, general);

      return;
    }

    setDraftFrom(null);
    notify(say("savedTemplate"));
    await loadTemplates();
  }

  // ---- publishing ----------------------------------------------------------

  const dateSpec: FieldSpec = {
    id: "ssk-publish-effectiveFrom",
    label: say("fieldEffectiveFrom")
  };
  const publishTitle = el("h3", { id: "ssk-publish-title" });
  const publishSummary = summaryBox("ssk-publish-summary");
  const publishForm = el(
    "form",
    {
      id: "ssk-publish-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-publish-title"
    },
    publishTitle,
    el("p", { id: "ssk-publish-message" }, say("publishMessage")),
    publishSummary,
    ...field(dateSpec, el("input", { type: "date" }), say("hintEffectiveFrom")),
    el(
      "button",
      {
        type: "button",
        class: "module-toggle",
        "data-ssk-cancel-publish": ""
      },
      say("cancel")
    ),
    el("button", { type: "submit", id: "ssk-publish-submit" }, say("publish"))
  );
  const publishDialog = el(
    "dialog",
    {
      id: "ssk-publish-dialog",
      role: "dialog",
      "aria-labelledby": "ssk-publish-title",
      "aria-describedby": "ssk-publish-message"
    },
    publishForm
  );

  async function submitPublish({ data }: SubmitContext): Promise<void> {
    const template = state.publishing;
    if (!template) return;
    const day = String(data.get("effectiveFrom") ?? "").trim();
    const specs = [dateSpec];

    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today()) {
      showErrors(
        publishSummary,
        publishForm,
        specs,
        { [dateSpec.id]: say("errEffectiveFrom") },
        say("errSummary")
      );

      return;
    }

    const result = await api.publishTemplate(template.id, day);

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, {
        effectiveFrom: dateSpec.id
      });
      let general: string | undefined;

      if (Object.keys(fieldErrors).length === 0) {
        general =
          result.code === "STATE_CONFLICT"
            ? say("errPublishState")
            : failureText(result, words);
      }
      showErrors(
        publishSummary,
        publishForm,
        specs,
        fieldErrors,
        say("errSummary"),
        general
      );

      return;
    }

    publishDialog.close();
    state.publishing = null;
    notify(say("publishedDone"));
    await loadTemplates();
  }

  // ---- assemble ----------------------------------------------------------------

  fill(
    root,
    flash,
    el(
      "p",
      { class: "cell-muted", id: "ssk-templates-intro" },
      say("tplIntro")
    ),
    section(
      "ssk-templates",
      say("tplHeading"),
      versionsBody,
      versionsMore,
      caps.configure ? templateForm : null
    ),
    caps.publish ? publishDialog : null,
    stepUpDialog(SSK_TEMPLATE_STEP_UP_DIALOG_ID, {
      title: say("stepUpTitle"),
      message: say("stepUpMessage"),
      code: say("stepUpCode"),
      confirm: say("stepUpConfirm"),
      cancel: say("cancel")
    })
  );
  setDraftFrom(null);

  onSubmit("ssk-template-form", submitTemplate);
  onSubmit("ssk-publish-form", submitPublish);

  onAction("[data-ssk-standard-blocks]", () => {
    const type = control(typeSpec.id).value as SskDocumentType;

    state.blocks = STANDARD_BLOCKS[type].map((kind) => ({
      kind,
      text: "",
      placeholder: ""
    }));
    renderBlocks();
    blocksHost.querySelector<HTMLElement>(`#${blockId(0, "kind")}`)?.focus();
  });
  onAction("[data-ssk-add-block]", () => {
    syncBlocks();
    if (state.blocks.length >= MAX_BLOCKS) return;
    state.blocks = [
      ...state.blocks,
      { kind: "text", text: "", placeholder: "" }
    ];
    renderBlocks();
    blocksHost
      .querySelector<HTMLElement>(
        `#${blockId(state.blocks.length - 1, "kind")}`
      )
      ?.focus();
  });
  onAction("[data-ssk-remove-block]", (button) => {
    syncBlocks();
    const index = Number(button.dataset.sskRemoveBlock);
    state.blocks = state.blocks.filter((_, at) => at !== index);
    renderBlocks();
    (
      templateForm.querySelector("#ssk-template-add-block") as HTMLElement
    ).focus();
  });
  onAction("[data-ssk-move-block]", (button) => {
    syncBlocks();
    const [indexText, stepText] = (button.dataset.sskMoveBlock ?? "").split(
      ":"
    );
    const index = Number(indexText);
    const target = index + Number(stepText);
    if (target < 0 || target >= state.blocks.length) return;
    const next = [...state.blocks];
    [next[index], next[target]] = [next[target]!, next[index]!];
    state.blocks = next;
    renderBlocks();
    // Keep the focus on the same block, at its new place.
    blocksHost
      .querySelector<HTMLElement>(`#${blockId(target, "kind")}`)
      ?.focus();
  });
  onAction("[data-ssk-draft-from-template]", (button) => {
    const template = state.templates.find(
      (entry) => entry.id === button.dataset.sskDraftFromTemplate
    );
    if (!template) return;
    setDraftFrom(template);
    templateForm.scrollIntoView({ block: "start" });
    control(typeSpec.id).focus();
  });
  onAction("[data-ssk-publish-template]", (button) => {
    const template = state.templates.find(
      (entry) => entry.id === button.dataset.sskPublishTemplate
    );
    if (!template) return;
    state.publishing = template;
    publishTitle.textContent = say("publishVersion", {
      version: `${template.version} (${say(TYPE_KEY[template.documentType])})`
    });
    const date = publishForm.querySelector<HTMLInputElement>(
      "#ssk-publish-effectiveFrom"
    )!;
    date.value = "";
    date.min = today();
    showErrors(publishSummary, publishForm, [dateSpec], {}, say("errSummary"));
    publishDialog.showModal();
    date.focus();
  });
  onAction("[data-ssk-cancel-publish]", () => {
    publishDialog.close();
    state.publishing = null;
  });
  onAction("[data-ssk-more-templates]", () => loadTemplates(true));
  onAction("[data-ssk-retry-templates]", () => loadTemplates());

  void loadTemplates();
}
