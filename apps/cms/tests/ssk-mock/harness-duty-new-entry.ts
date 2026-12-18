/** Browser entry of the harness page of the form that starts a duty order draft. */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskDutyOrderNew } from "../../src/lib/ui/ssk-duty-order-new-screen";
import type { SskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";

const root = document.getElementById("ssk-duty-root");

if (root) {
  const params = new URLSearchParams(location.search);

  mountSskDutyOrderNew(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDutyOrderText,
    agendaId: params.get("agendaId"),
    detailHref: (id) => `/duty-order?id=${encodeURIComponent(id)}`,
    listHref: "/duty-orders",
    api: createSskApi()
  });
}
