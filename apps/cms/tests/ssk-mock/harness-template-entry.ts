/**
 * Browser entry of the harness page of UI-12 (letter templates): mounts the screen on
 * the same-origin API. `?without=configure,publish` mounts it as a caller who does
 * not hold those capabilities, and `?today=2027-02-01` pins the day the screen
 * judges "in force" by.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import {
  askSskTemplateStepUpCode,
  mountSskTemplates
} from "../../src/lib/ui/ssk-template-screen";
import type { SskVersionedText } from "../../src/lib/ui/ssk-versioned-text";

const root = document.getElementById("ssk-template-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const today = params.get("today");

  mountSskTemplates(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskVersionedText,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    now: today ? () => new Date(`${today}T05:00:00Z`) : undefined,
    api: createSskApi({ askStepUpCode: askSskTemplateStepUpCode })
  });
}
