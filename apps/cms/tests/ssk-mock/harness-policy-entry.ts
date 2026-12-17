/**
 * Browser entry of the harness page of UI-11 (approval flow): mounts the screen on
 * the same-origin API. `?without=configure,publish` mounts it as a caller who does
 * not hold those capabilities, and `?today=2027-02-01` pins the day the screen
 * judges "in force" by.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import {
  askSskPolicyStepUpCode,
  mountSskApprovalPolicies
} from "../../src/lib/ui/ssk-approval-screen";
import type { SskVersionedText } from "../../src/lib/ui/ssk-versioned-text";

const root = document.getElementById("ssk-approval-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const today = params.get("today");

  mountSskApprovalPolicies(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskVersionedText,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    now: today ? () => new Date(`${today}T05:00:00Z`) : undefined,
    api: createSskApi({ askStepUpCode: askSskPolicyStepUpCode })
  });
}
