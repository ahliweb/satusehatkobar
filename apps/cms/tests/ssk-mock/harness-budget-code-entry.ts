/**
 * Browser entry of the harness page of screen UI-25: the same module the admin page
 * mounts, against the contract mock. `?manage=0` mounts it for a reader without
 * `ssk.budget_codes.manage`; `?factor=missing` mounts it for an administrator without
 * a second factor, with the page's hidden notice.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskBudgetCodes } from "../../src/lib/ui/ssk-budget-code-screen";
import type { SskBudgetCodeText } from "../../src/lib/ui/ssk-budget-code-text";

const root = document.getElementById("ssk-budget-code-root");

if (root) {
  const query = new URLSearchParams(window.location.search);
  const factorMissing = query.get("factor") === "missing";
  let notice: HTMLElement | null = null;

  if (factorMissing) {
    // What `ssk-budget-codes.astro` renders on the server, reduced to its hook.
    notice = document.createElement("div");
    notice.id = "ssk-budget-second-factor";
    notice.hidden = true;
    notice.textContent = "Faktor kedua belum didaftarkan.";
    root.before(notice);
  }
  mountSskBudgetCodes(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskBudgetCodeText,
    api: createSskApi(),
    manage: query.get("manage") !== "0" && !factorMissing,
    secondFactorNotice: notice
  });
}
