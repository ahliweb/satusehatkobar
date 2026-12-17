/** Browser entry of the harness page: mounts the screen on the same-origin API. */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import {
  askSskStepUpCode,
  mountSskMasterData
} from "../../src/lib/ui/ssk-master-data-screen";
import type { SskUiText } from "../../src/lib/ui/ssk-master-data-text";

const root = document.getElementById("ssk-master-data-root");

if (root) {
  // `?without=manageUnits,revokeHolders` mounts the screen as a caller who does
  // not hold those capabilities.
  const without = (new URLSearchParams(location.search).get("without") ?? "")
    .split(",")
    .filter(Boolean);

  mountSskMasterData(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskUiText,
    capabilities: Object.fromEntries(without.map((name) => [name, false])),
    api: createSskApi({ askStepUpCode: askSskStepUpCode })
  });
}
