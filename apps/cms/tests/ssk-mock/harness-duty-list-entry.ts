/** Browser entry of the harness page of UI-04 (duty order list). */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskDutyOrderList } from "../../src/lib/ui/ssk-duty-order-list-screen";
import type { SskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";

const root = document.getElementById("ssk-duty-list-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);

  mountSskDutyOrderList(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDutyOrderText,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    detailHref: (id) => `/duty-order?id=${encodeURIComponent(id)}`,
    newHref: "/duty-order-new",
    api: createSskApi()
  });
}
