/**
 * Browser entry of the harness page of the letterhead logo section of UI-10: the
 * same section the admin page mounts, against the contract mock.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskLogos } from "../../src/lib/ui/ssk-logo-section";
import type { SskLogoText } from "../../src/lib/ui/ssk-logo-text";

const root = document.getElementById("ssk-logo-root");

if (root) {
  mountSskLogos(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskLogoText,
    api: createSskApi()
  });
}
