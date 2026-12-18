/**
 * Browser entry of the harness page of UI-08 (the list of duty orders waiting for
 * their letters and the number book): the same screen the admin page mounts,
 * against the contract mock.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskDocumentList } from "../../src/lib/ui/ssk-document-list-screen";
import type { SskDocumentText } from "../../src/lib/ui/ssk-document-text";

const root = document.getElementById("ssk-doc-list-root");

if (root) {
  mountSskDocumentList(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskDocumentText,
    orderHref: (id) => `/document-order?id=${encodeURIComponent(id)}`,
    printHref: (id) => `/document-print?id=${encodeURIComponent(id)}`,
    api: createSskApi()
  });
}
