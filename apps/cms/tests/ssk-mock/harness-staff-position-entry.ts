/**
 * Browser entry of the harness page of the rank and position section of UI-10: the
 * same section the admin page mounts, against the contract mock.
 */
import { createSskApi } from "../../src/lib/ui/ssk-api-client";
import { mountSskStaffPositions } from "../../src/lib/ui/ssk-staff-position-section";
import type { SskStaffPositionText } from "../../src/lib/ui/ssk-staff-position-text";

const root = document.getElementById("ssk-staff-position-root");

if (root) {
  mountSskStaffPositions(root, {
    text: JSON.parse(root.dataset.uiText ?? "{}") as SskStaffPositionText,
    api: createSskApi()
  });
}
