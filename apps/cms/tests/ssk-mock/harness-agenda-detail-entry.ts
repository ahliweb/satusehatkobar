/**
 * Browser entry of the harness page of UI-03 (agenda detail): `?id=` names the
 * agenda and `?without=update,approve,cancel,createDutyOrder` mounts the screen as a caller who
 * does not hold those permissions.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskAgendaDetail } from "../../src/lib/ui/ssk-agenda-detail-screen";
import type { SskAgendaText } from "../../src/lib/ui/ssk-agenda-text";

const root = document.getElementById("ssk-agenda-detail-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);

  mountSskAgendaDetail(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskAgendaText,
    agendaId: params.get("id") ?? "",
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    listHref: "/agendas",
    createDutyOrderHref: (id) =>
      `/duty-orders/new?agendaId=${encodeURIComponent(id)}`,
    api: createSskApi()
  });
}
