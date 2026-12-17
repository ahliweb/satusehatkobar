/**
 * Browser entry of the harness page of UI-02 (agenda list and calendar): mounts the
 * screen on the same-origin API. `?without=create` mounts it as a caller who may not
 * plan an agenda, and `?today=2027-02-10` pins the day the calendar and the default
 * month are judged by. An agenda opens at `/agenda?id=...` of the same harness.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskAgendaList } from "../../src/lib/ui/ssk-agenda-screen";
import type { SskAgendaText } from "../../src/lib/ui/ssk-agenda-text";

const root = document.getElementById("ssk-agenda-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);
  const today = params.get("today");

  mountSskAgendaList(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskAgendaText,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    detailHref: (id) => `/agenda?id=${encodeURIComponent(id)}`,
    now: today ? () => new Date(`${today}T05:00:00Z`) : undefined,
    api: createSskApi()
  });
}
