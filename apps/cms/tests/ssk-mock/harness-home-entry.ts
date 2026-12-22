/**
 * Browser entry of the harness page of UI-01 (the home screen):
 * `?without=tasks` mounts the screen as a caller who decides on nothing, and
 * `?without=tasks&with=secondFactorMissing` as an official whose tasks are
 * withheld for want of a second factor (OD-11).
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import type { SskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";
import { mountSskHome } from "../../src/lib/ui/ssk-home-screen";

const root = document.getElementById("ssk-home-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const having = (params.get("with") ?? "").split(",").filter(Boolean);

  mountSskHome(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDutyOrderText,
    capabilities: Object.fromEntries([
      ...without.map((name) => [name, false]),
      ...having.map((name) => [name, true])
    ]),
    reviewHref: (taskId) => `/approvals?task=${encodeURIComponent(taskId)}`,
    queueHref: "/approvals",
    api: createSskApi()
  });
}
