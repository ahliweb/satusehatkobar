/** Browser entry of the harness page: mounts the screen on the same-origin API. */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskMasterData } from "../../src/lib/ui/ssk-master-data-screen";
import type { SskUiText } from "../../src/lib/ui/ssk-master-data-text";

const root = document.getElementById("ssk-master-data-root");

if (root) {
  mountSskMasterData(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskUiText,
    api: createSskApi()
  });
}
