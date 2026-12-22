/**
 * Screen UI-11 "Alur persetujuan" of Satu Sehat Kobar: the versions of the
 * approval flow of each organization level (REQ-032, ALG-003).
 *
 * ## One screen, two backends (development flow steps 11.1 and 11.3)
 *
 * The screen reads and writes only through `ssk-api-client.ts`, which speaks the
 * contract, so it works the same against the repository-root mock
 * (`tools/ssk/mock.ts`) and the real routes. It renders into one root element so
 * a test can mount it on a bare page and drive it in a real browser.
 *
 * ## What the screen shows, and what it does not decide
 *
 * - **Versions, never edits.** A published version cannot be changed, so a row
 *   has no edit control. The one change the screen offers is "draft a new
 *   version from this one", which copies the steps into the form and saves them
 *   as a NEW draft (TST-032-2). Letters already submitted keep the version they
 *   were submitted with; the screen says so where a date is chosen (TST-032-1).
 * - **Who publishes.** The drafter cannot publish (SOD-05). The contract tells
 *   the screen which drafts are the reader's own (`draftedByMe`), and the button
 *   of such a draft is disabled with the reason beside it; the server refuses it
 *   again with `SELF_DECISION`.
 * - **Step-up.** Publishing is an `x-step-up` operation. On `STEP_UP_REQUIRED` the
 *   client asks for the authenticator code in a native dialog, verifies it at
 *   the platform endpoint and sends the same request again (`ssk-api-client.ts`);
 *   this file renders the dialog.
 * - **The last step.** The last step is the final approver and always applies
 *   (THR-007): the form builds it as a fixed block and numbers the steps itself.
 * - **Values awaiting the owner.** The offices, units and conditions of a step
 *   are chosen by the administrator and are data. Nothing here pre-fills a flow
 *   (OD-02) or a waiting time (OD-07); an empty waiting time means "the default".
 *
 * Text nodes are built with DOM calls, never `innerHTML`, so data from the API
 * cannot become markup.
 */
import { onAction, onSubmit, type SubmitContext } from "./admin-form-client";
import {
  SSK_ORG_LEVELS,
  SSK_POLICY_CONDITIONS,
  SSK_POLICY_MAX_STEPS,
  SSK_POLICY_STEP_ROLES,
  SSK_POLICY_UNIT_SOURCES,
  type SskApi,
  type SskOrgLevel,
  type SskPolicy,
  type SskPolicyStep,
  type SskPolicyStepCondition,
  type SskPolicyStepUnitSource,
  type SskRoleKey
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
  wibToday,
  type FailureWords,
  type FieldErrors,
  versionState,
  type FieldSpec,
  type VersionState
} from "./ssk-ui-kit";
import type {
  SskVersionedText,
  SskVersionedTextKey
} from "./ssk-versioned-text";

/** What the caller may do, decided by the page with the platform's permission checks. */
export type SskPolicyCapabilities = {
  /** `ssk.approval_policies.configure`: drafting a version. */
  configure: boolean;
  /** `ssk.approval_policies.publish`: publishing a draft. */
  publish: boolean;
};

export type SskPolicyScreenOptions = {
  text: SskVersionedText;
  api: SskApi;
  capabilities?: Partial<SskPolicyCapabilities>;
  /** Injectable clock, so a test can pin "today". */
  now?: () => Date;
};

/** The id of the step-up dialog this screen renders. */
export const SSK_POLICY_STEP_UP_DIALOG_ID = "ssk-policy-stepup-dialog";

/** Hands the authenticator code prompt to `createSskApi({ askStepUpCode })`. */
export const askSskPolicyStepUpCode = askStepUpCodeIn(
  SSK_POLICY_STEP_UP_DIALOG_ID
);

export type PolicyVersionState = VersionState;

/** Where a version stands on a day (see `versionState`): the group is the organization level. */
export function policyVersionState(
  policy: SskPolicy,
  all: readonly SskPolicy[],
  today: string
): PolicyVersionState {
  return versionState(
    policy,
    all.filter((entry) => entry.orgLevel === policy.orgLevel),
    today
  );
}

/** Levels in the order of the organization chart, then the newest version first. */
export function orderPolicies(policies: readonly SskPolicy[]): SskPolicy[] {
  const level = (entry: SskPolicy): number =>
    SSK_ORG_LEVELS.indexOf(entry.orgLevel);

  return [...policies].sort(
    (a, b) => level(a) - level(b) || b.version - a.version
  );
}

/**
 * The steps of a version as a form starts them: the ones before the last, and
 * the last one alone. A version without steps has no last step to copy.
 */
export function splitSteps(steps: readonly SskPolicyStep[]): {
  regular: SskPolicyStep[];
  last: SskPolicyStep | null;
} {
  const ordered = [...steps].sort((a, b) => a.stepNo - b.stepNo);
  const last = ordered.pop() ?? null;

  return { regular: ordered, last };
}

/**
 * The body steps of the form: numbered from 1, with the final approver last,
 * flagged final, and without a condition. The server checks the same rule
 * (`FINAL_STEP_INVALID`).
 */
export function buildPolicySteps(
  regular: readonly Omit<SskPolicyStep, "stepNo" | "isFinal">[],
  last: Pick<SskPolicyStep, "roleKey" | "unitSource" | "maxWaitWorkDays">
): SskPolicyStep[] {
  return [
    ...regular.map((step, index) => ({
      ...step,
      stepNo: index + 1,
      isFinal: false
    })),
    {
      stepNo: regular.length + 1,
      roleKey: last.roleKey,
      unitSource: last.unitSource,
      condition: "always" as const,
      isFinal: true,
      maxWaitWorkDays: last.maxWaitWorkDays
    }
  ];
}

const LEVEL_KEY: Record<SskOrgLevel, SskVersionedTextKey> = {
  dinas: "levelDinas",
  puskesmas: "levelPuskesmas",
  rumah_sakit: "levelRumahSakit",
  uptd: "levelUptd"
};
const ROLE_KEY: Record<SskRoleKey, SskVersionedTextKey> = {
  unit_head: "roleUnitHead",
  secretary: "roleSecretary",
  admin_head: "roleAdminHead",
  finance_verifier: "roleFinanceVerifier",
  final_approver: "roleFinalApprover",
  commitment_officer: "roleFinalApprover"
};
const UNIT_KEY: Record<SskPolicyStepUnitSource, SskVersionedTextKey> = {
  own_unit: "unitOwn",
  parent_unit: "unitParent",
  institution: "unitInstitution"
};
const CONDITION_KEY: Record<SskPolicyStepCondition, SskVersionedTextKey> = {
  always: "condAlways",
  has_cost: "condHasCost",
  from_subunit: "condFromSubunit"
};
const STATE_KEY: Record<PolicyVersionState, SskVersionedTextKey> = {
  draft: "statusDraft",
  retired: "statusRetired",
  inForce: "versionInForce",
  scheduled: "versionScheduled",
  replaced: "versionReplaced"
};
const STATE_TONE: Record<PolicyVersionState, string> = {
  draft: "neutral",
  retired: "neutral",
  inForce: "success",
  scheduled: "warning",
  replaced: "neutral"
};
const STATE_GLYPH: Record<PolicyVersionState, string> = {
  draft: "\u270E",
  retired: "\u2715",
  inForce: "\u2713",
  scheduled: "\u2026",
  replaced: "\u2013"
};

type DraftStep = {
  roleKey: SskRoleKey;
  unitSource: SskPolicyStepUnitSource;
  condition: SskPolicyStepCondition;
  /** Text of the number input; empty means "the default". */
  wait: string;
};

const BLANK_STEP: DraftStep = {
  roleKey: "unit_head",
  unitSource: "own_unit",
  condition: "always",
  wait: ""
};

const BLANK_LAST: DraftStep = {
  roleKey: "final_approver",
  unitSource: "institution",
  condition: "always",
  wait: ""
};

export function mountSskApprovalPolicies(
  root: HTMLElement,
  options: SskPolicyScreenOptions
): void {
  const { text, api } = options;
  const caps: SskPolicyCapabilities = {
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
    policies: [] as SskPolicy[],
    cursor: null as string | null,
    regular: [] as DraftStep[],
    last: { ...BLANK_LAST } as DraftStep,
    publishing: null as SskPolicy | null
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
  const roleLabel = (role: string): string =>
    role in ROLE_KEY ? say(ROLE_KEY[role as SskRoleKey]) : role;

  // ---- the versions ------------------------------------------------------

  const versionsBody = el("div", { id: "ssk-policies-body" });
  const versionsMore = el("div", { id: "ssk-policies-more" });

  function stepList(policy: SskPolicy): HTMLElement {
    return el(
      "ol",
      { class: "ssk-steps", id: `ssk-policy-steps-${policy.id}` },
      ...[...policy.steps]
        .sort((a, b) => a.stepNo - b.stepNo)
        .map((step) => {
          const parts = [
            say("stepLine", {
              no: String(step.stepNo),
              role: roleLabel(step.roleKey),
              unit: say(UNIT_KEY[step.unitSource]),
              condition: say(CONDITION_KEY[step.condition])
            })
          ];
          if (step.isFinal) parts.push(say("stepFinal"));
          if (step.maxWaitWorkDays)
            parts.push(say("stepWait", { days: String(step.maxWaitWorkDays) }));

          return el("li", {}, parts.join("; "));
        })
    );
  }

  function renderPolicies(): void {
    if (state.policies.length === 0) {
      fill(versionsBody, emptyState(say("polEmpty")));
    } else {
      const day = today();
      fill(
        versionsBody,
        table(
          "ssk-policies-table",
          say("polCaption"),
          [
            say("colLevel"),
            say("colVersion"),
            say("colStatus"),
            say("colEffectiveFrom"),
            say("colSteps"),
            say("colActions")
          ],
          orderPolicies(state.policies).map((policy) => {
            const version = policyVersionState(policy, state.policies, day);
            const label = `${say(LEVEL_KEY[policy.orgLevel])}, ${policy.version}`;
            const actions = el("div", { class: "row-actions" });

            if (policy.status === "draft" && caps.publish) {
              if (policy.draftedByMe) {
                actions.append(
                  el(
                    "button",
                    {
                      type: "button",
                      class: "module-toggle",
                      disabled: true,
                      "data-ssk-publish-policy": policy.id,
                      "aria-describedby": `ssk-self-${policy.id}`
                    },
                    say("publish")
                  ),
                  el(
                    "span",
                    { id: `ssk-self-${policy.id}`, class: "cell-muted" },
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
                      "data-ssk-publish-policy": policy.id,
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
                    "data-ssk-draft-from-policy": policy.id,
                    "aria-label": `${say("draftFrom")}: ${label}`
                  },
                  say("draftFrom")
                )
              );
            }

            return [
              document.createTextNode(say(LEVEL_KEY[policy.orgLevel])),
              document.createTextNode(String(policy.version)),
              pill(
                say(STATE_KEY[version]),
                STATE_TONE[version],
                STATE_GLYPH[version]
              ),
              document.createTextNode(
                policy.effectiveFrom
                  ? formatCalendarDay(policy.effectiveFrom)
                  : say("notYetEffective")
              ),
              stepList(policy),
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
              "data-ssk-more-policies": ""
            },
            say("loadMore")
          )
        : null
    );
  }

  async function loadPolicies(more = false): Promise<void> {
    if (!more)
      fill(
        versionsBody,
        el("p", { class: "cell-muted", role: "status" }, say("loading"))
      );
    const result = await api.listApprovalPolicies({
      limit: "50",
      cursor: more ? (state.cursor ?? undefined) : undefined
    });

    if (!result.ok) {
      listProblem(
        versionsBody,
        result,
        "data-ssk-retry-policies",
        problemWords
      );

      return;
    }

    state.policies = more
      ? [...state.policies, ...result.data.items]
      : result.data.items;
    state.cursor = result.data.nextCursor;
    renderPolicies();
  }

  // ---- the draft form ------------------------------------------------------

  const levelSpec: FieldSpec = {
    id: "ssk-policy-orgLevel",
    label: say("colLevel")
  };
  const stepsSpec: FieldSpec = {
    id: "ssk-policy-steps",
    label: say("colSteps")
  };

  const stepsHost = el("div", { id: "ssk-policy-steps", tabindex: "-1" });
  const stepsError = el("span", {
    id: "ssk-policy-steps-error",
    class: "admin-create-error"
  });
  stepsError.hidden = true;
  const policySummary = summaryBox("ssk-policy-summary");
  const policyForm = el(
    "form",
    {
      id: "ssk-policy-form",
      class: "admin-create-form",
      novalidate: true,
      "aria-labelledby": "ssk-policy-legend"
    },
    el(
      "p",
      { class: "form-legend", id: "ssk-policy-legend" },
      say("polFormLegend")
    ),
    el("p", { class: "cell-muted" }, say("polFormHint")),
    policySummary,
    ...select(
      levelSpec,
      SSK_ORG_LEVELS.map((level) => ({
        value: level,
        label: say(LEVEL_KEY[level])
      }))
    ),
    stepsHost,
    stepsError,
    el(
      "button",
      {
        type: "button",
        id: "ssk-policy-add-step",
        class: "module-toggle",
        "data-ssk-add-step": ""
      },
      say("addStep")
    ),
    el("button", { type: "submit", id: "ssk-policy-submit" }, say("savePolicy"))
  );

  const stepId = (index: number, name: string): string =>
    `ssk-policy-step-${index}-${name}`;
  const lastId = (name: string): string => `ssk-policy-last-${name}`;

  function stepFields(
    prefix: (name: string) => string,
    values: DraftStep,
    options_: { final: boolean }
  ): Node[] {
    const roleOptions = SSK_POLICY_STEP_ROLES.map((role) => ({
      value: role,
      label: say(ROLE_KEY[role])
    }));
    const nodes: Node[] = [];
    const push = (children: (Node | string | null | undefined | false)[]) => {
      for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        nodes.push(
          typeof child === "string" ? document.createTextNode(child) : child
        );
      }
    };

    push(
      select(
        { id: prefix("roleKey"), label: say("fieldStepRole") },
        roleOptions
      )
    );
    push(
      select(
        { id: prefix("unitSource"), label: say("fieldStepUnit") },
        SSK_POLICY_UNIT_SOURCES.map((source) => ({
          value: source,
          label: say(UNIT_KEY[source])
        }))
      )
    );
    if (!options_.final) {
      push(
        select(
          { id: prefix("condition"), label: say("fieldStepCondition") },
          SSK_POLICY_CONDITIONS.map((condition) => ({
            value: condition,
            label: say(CONDITION_KEY[condition])
          }))
        )
      );
    }
    push(
      field(
        { id: prefix("wait"), label: say("fieldStepWait") },
        el("input", {
          type: "number",
          inputmode: "numeric",
          min: "1",
          step: "1"
        }),
        say("hintStepWait")
      )
    );

    const set = (name: string, value: string): void => {
      const control = nodes
        .map((node) =>
          node instanceof HTMLElement
            ? node.matches(`#${prefix(name)}`)
              ? node
              : null
            : null
        )
        .find(Boolean) as HTMLInputElement | undefined;
      if (control) control.value = value;
    };
    set("roleKey", values.roleKey);
    set("unitSource", values.unitSource);
    set("condition", values.condition);
    set("wait", values.wait);

    return nodes;
  }

  function renderSteps(): void {
    const groups: HTMLElement[] = state.regular.map((values, index) =>
      fieldGroup(
        `ssk-policy-step-${index}`,
        say("stepLegend", { no: String(index + 1) }),
        ...stepFields((name) => stepId(index, name), values, { final: false }),
        el(
          "button",
          {
            type: "button",
            class: "module-toggle",
            "data-ssk-remove-step": String(index)
          },
          say("removeStep", { no: String(index + 1) })
        )
      )
    );

    groups.push(
      fieldGroup(
        "ssk-policy-last",
        `${say("stepLegend", { no: String(state.regular.length + 1) })} (${say("finalLegend")})`,
        el("p", { class: "cell-muted" }, say("finalHint")),
        ...stepFields(lastId, state.last, { final: true })
      )
    );
    fill(stepsHost, ...groups);
    // A fresh button, not the same one with `disabled` set: the single-flight
    // guard that ran the click handler re-enables the button it disabled once the
    // handler returns, which would undo this at the limit.
    const add = policyForm.querySelector(
      "#ssk-policy-add-step"
    ) as HTMLButtonElement;
    const next = add.cloneNode(true) as HTMLButtonElement;
    next.disabled = state.regular.length + 1 >= SSK_POLICY_MAX_STEPS;
    add.replaceWith(next);
  }

  /** Copies what the person typed back into the state before the steps are redrawn. */
  function syncSteps(): void {
    const read = (id: string): string =>
      (stepsHost.querySelector<HTMLInputElement>(`#${id}`)?.value ?? "").trim();

    state.regular = state.regular.map((step, index) => ({
      roleKey: (read(stepId(index, "roleKey")) || step.roleKey) as SskRoleKey,
      unitSource: (read(stepId(index, "unitSource")) ||
        step.unitSource) as SskPolicyStepUnitSource,
      condition: (read(stepId(index, "condition")) ||
        step.condition) as SskPolicyStepCondition,
      wait: read(stepId(index, "wait"))
    }));
    state.last = {
      ...state.last,
      roleKey: (read(lastId("roleKey")) || state.last.roleKey) as SskRoleKey,
      unitSource: (read(lastId("unitSource")) ||
        state.last.unitSource) as SskPolicyStepUnitSource,
      wait: read(lastId("wait"))
    };
  }

  function setDraftFrom(policy: SskPolicy | null): void {
    const input = policyForm.querySelector<HTMLSelectElement>(
      "#ssk-policy-orgLevel"
    )!;

    if (policy) {
      const { regular, last } = splitSteps(policy.steps);
      input.value = policy.orgLevel;
      state.regular = regular.map((step) => ({
        roleKey: step.roleKey,
        unitSource: step.unitSource,
        condition: step.condition,
        wait: step.maxWaitWorkDays ? String(step.maxWaitWorkDays) : ""
      }));
      state.last = last
        ? {
            roleKey: last.roleKey,
            unitSource: last.unitSource,
            condition: "always",
            wait: last.maxWaitWorkDays ? String(last.maxWaitWorkDays) : ""
          }
        : { ...BLANK_LAST };
    } else {
      input.value = SSK_ORG_LEVELS[0]!;
      state.regular = [];
      state.last = { ...BLANK_LAST };
    }
    renderSteps();
    clearErrors();
  }

  /** The specs of every field that can carry an error right now. */
  function policySpecs(): FieldSpec[] {
    const specs: FieldSpec[] = [levelSpec];

    state.regular.forEach((_, index) =>
      specs.push({
        id: stepId(index, "wait"),
        label: `${say("stepLegend", { no: String(index + 1) })}: ${say("fieldStepWait")}`
      })
    );
    specs.push({
      id: lastId("wait"),
      label: `${say("finalLegend")}: ${say("fieldStepWait")}`
    });
    specs.push(stepsSpec);

    return specs;
  }

  function showPolicyErrors(errors: FieldErrors, general?: string): void {
    showErrors(
      policySummary,
      policyForm,
      policySpecs(),
      errors,
      say("errSummary"),
      general
    );
  }

  function clearErrors(): void {
    showPolicyErrors({});
  }

  function parseWait(value: string): number | null | "invalid" {
    if (value === "") return null;
    if (!/^\d+$/.test(value)) return "invalid";
    const days = Number(value);

    return days >= 1 && days <= 365 ? days : "invalid";
  }

  async function submitPolicy({ data }: SubmitContext): Promise<void> {
    syncSteps();
    const errors: FieldErrors = {};
    const waits: (number | null)[] = [];

    state.regular.forEach((step, index) => {
      const days = parseWait(step.wait);
      if (days === "invalid") {
        errors[stepId(index, "wait")] = say("errWait");
        waits.push(null);
      } else waits.push(days);
    });
    const lastDays = parseWait(state.last.wait);
    if (lastDays === "invalid") errors[lastId("wait")] = say("errWait");

    if (state.regular.length + 1 > SSK_POLICY_MAX_STEPS) {
      errors[stepsSpec.id] = say("errTooManySteps", {
        max: String(SSK_POLICY_MAX_STEPS)
      });
    }

    if (Object.keys(errors).length > 0) {
      showPolicyErrors(errors);

      return;
    }

    const orgLevel = String(data.get("orgLevel") ?? "") as SskOrgLevel;
    const result = await api.createApprovalPolicy({
      orgLevel,
      steps: buildPolicySteps(
        state.regular.map((step, index) => ({
          roleKey: step.roleKey,
          unitSource: step.unitSource,
          condition: step.condition,
          maxWaitWorkDays: waits[index] ?? null
        })),
        {
          roleKey: state.last.roleKey,
          unitSource: state.last.unitSource,
          maxWaitWorkDays: lastDays === "invalid" ? null : lastDays
        }
      )
    });

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, {
        orgLevel: levelSpec.id,
        steps: stepsSpec.id
      });
      let general: string | undefined;

      if (Object.keys(fieldErrors).length === 0) {
        general = failureText(result, words);
      }
      showPolicyErrors(fieldErrors, general);

      return;
    }

    setDraftFrom(null);
    notify(say("savedPolicy"));
    await loadPolicies();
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
    const policy = state.publishing;
    if (!policy) return;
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

    const result = await api.publishApprovalPolicy(policy.id, day);

    if (!result.ok) {
      const fieldErrors = serverFieldErrors(result, {
        effectiveFrom: dateSpec.id
      });
      let general: string | undefined;

      if (Object.keys(fieldErrors).length === 0) {
        general =
          result.code === "FINAL_STEP_INVALID"
            ? say("errFinalStep")
            : result.code === "STATE_CONFLICT"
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
    await loadPolicies();
  }

  // ---- assemble ----------------------------------------------------------------

  fill(
    root,
    flash,
    el("p", { class: "cell-muted", id: "ssk-policies-intro" }, say("polIntro")),
    section(
      "ssk-policies",
      say("polHeading"),
      versionsBody,
      versionsMore,
      caps.configure ? policyForm : null
    ),
    caps.publish ? publishDialog : null,
    stepUpDialog(SSK_POLICY_STEP_UP_DIALOG_ID, {
      title: say("stepUpTitle"),
      message: say("stepUpMessage"),
      code: say("stepUpCode"),
      confirm: say("stepUpConfirm"),
      cancel: say("cancel")
    })
  );
  setDraftFrom(null);

  onSubmit("ssk-policy-form", submitPolicy);
  onSubmit("ssk-publish-form", submitPublish);

  onAction("[data-ssk-add-step]", () => {
    syncSteps();
    if (state.regular.length + 1 >= SSK_POLICY_MAX_STEPS) return;
    state.regular = [...state.regular, { ...BLANK_STEP }];
    renderSteps();
    const added = stepsHost.querySelector<HTMLElement>(
      `#${stepId(state.regular.length - 1, "roleKey")}`
    );
    added?.focus();
  });
  onAction("[data-ssk-remove-step]", (button) => {
    syncSteps();
    const index = Number(button.dataset.sskRemoveStep);
    state.regular = state.regular.filter((_, at) => at !== index);
    renderSteps();
    (policyForm.querySelector("#ssk-policy-add-step") as HTMLElement).focus();
  });
  onAction("[data-ssk-draft-from-policy]", (button) => {
    const policy = state.policies.find(
      (entry) => entry.id === button.dataset.sskDraftFromPolicy
    );
    if (!policy) return;
    setDraftFrom(policy);
    policyForm.scrollIntoView({ block: "start" });
    policyForm.querySelector<HTMLElement>("#ssk-policy-orgLevel")?.focus();
  });
  onAction("[data-ssk-publish-policy]", (button) => {
    const policy = state.policies.find(
      (entry) => entry.id === button.dataset.sskPublishPolicy
    );
    if (!policy) return;
    state.publishing = policy;
    publishTitle.textContent = say("publishVersion", {
      version: `${policy.version} (${say(LEVEL_KEY[policy.orgLevel])})`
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
  onAction("[data-ssk-more-policies]", () => loadPolicies(true));
  onAction("[data-ssk-retry-policies]", () => loadPolicies());

  void loadPolicies();
}
