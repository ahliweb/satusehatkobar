/**
 * Browser entry of the harness page of UI-08 for one duty order: `?id=` names the
 * order, `?without=publish,update,revoke` mounts the screen as a caller who does
 * not hold those capabilities, and `?poll=` sets how long (in milliseconds) a
 * pending file waits before the screen looks again.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import {
  askSskDocumentStepUpCode,
  mountSskDocumentIssue
} from "../../src/lib/ui/ssk-document-issue-screen";
import type { SskDocumentText } from "../../src/lib/ui/ssk-document-text";

const root = document.getElementById("ssk-doc-issue-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const poll = Number(params.get("poll") ?? "");

  mountSskDocumentIssue(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDocumentText,
    orderId: params.get("id") ?? "",
    listHref: "/documents",
    orderHref: `/duty-order?id=${encodeURIComponent(params.get("id") ?? "")}`,
    printHref: (id) => `/document-print?id=${encodeURIComponent(id)}`,
    templatesHref: "/templates",
    unitsHref: "/",
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    pollMs: Number.isFinite(poll) && poll > 0 ? poll : undefined,
    api: createSskApi({ askStepUpCode: askSskDocumentStepUpCode })
  });
}
