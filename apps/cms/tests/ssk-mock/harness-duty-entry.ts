/**
 * Browser entry of the harness page of UI-05 and UI-06 (the duty order wizard and
 * detail): `?id=` names the duty order and `?without=update,costsRead,...` mounts
 * the screen as a caller who does not hold those capabilities.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskDutyOrder } from "../../src/lib/ui/ssk-duty-order-screen";
import type { SskDutyOrderText } from "../../src/lib/ui/ssk-duty-order-text";

const root = document.getElementById("ssk-duty-root");

if (root) {
  const params = new URLSearchParams(location.search);
  const without = (params.get("without") ?? "").split(",").filter(Boolean);

  mountSskDutyOrder(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDutyOrderText,
    orderId: params.get("id") ?? "",
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    listHref: "/duty-orders",
    documentsHref: (id) => `/document-order?id=${encodeURIComponent(id)}`,
    api: createSskApi()
  });
}
