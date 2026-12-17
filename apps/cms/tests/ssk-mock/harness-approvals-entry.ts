/**
 * Browser entry of the harness page of UI-07 (the approvals queue and review):
 * `?task=` names the step under review, and `?without=costsRead,reject` mounts the
 * screen as a caller who does not hold those capabilities.
 */
import { mountSskApprovals } from "../../src/lib/ui/ssk-approval-queue-screen";
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import type { SskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";

const root = document.getElementById("ssk-approval-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const task = params.get("task");

  mountSskApprovals(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDutyOrderText,
    taskId: task && task !== "" ? task : null,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    reviewHref: (taskId) => `/approvals?task=${encodeURIComponent(taskId)}`,
    queueHref: "/approvals",
    api: createSskApi()
  });
}
