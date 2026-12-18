/**
 * Browser entry of the harness page of UI-09 (the print preview): `?id=` names the
 * document.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskDocumentPrint } from "../../src/lib/ui/ssk-document-print-screen";
import type { SskDocumentText } from "../../src/lib/ui/ssk-document-text";

const root = document.getElementById("ssk-print-root");

if (root) {
  const params = new URLSearchParams(location.search);

  mountSskDocumentPrint(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDocumentText,
    documentId: params.get("id") ?? "",
    orderHref: (id) => `/document-order?id=${encodeURIComponent(id)}`,
    printHref: (id) => `/document-print?id=${encodeURIComponent(id)}`,
    api: createSskApi()
  });
}
