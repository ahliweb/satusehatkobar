/**
 * The units a form offers for a new agenda or duty order (REQ-001, REQ-006, ALG-007
 * step 8). The server says which they are, and the forms show them as they come: a unit
 * that the reader only reads, or that was closed, would be refused when the form is sent.
 */
import type { SskApi, SskUnit } from "./ssk-api-client";

/** Units come 50 at a time, and a form needs all of them to choose from. */
const PAGES_MAX = 4;

/** The units for which the reader may create one, or `null` when they could not be loaded. */
export async function unitsToChooseFrom(
  api: Pick<SskApi, "listUnits">,
  mayCreate: "agenda" | "duty_order"
): Promise<SskUnit[] | null> {
  const units: SskUnit[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < PAGES_MAX; page += 1) {
    const result = await api.listUnits({ limit: "50", mayCreate, cursor });

    if (!result.ok) return null;
    units.push(...result.data.items);
    if (!result.data.nextCursor) break;
    cursor = result.data.nextCursor;
  }

  return units;
}

/** What the control starts on: the only unit there is, and among several none. */
export function firstChoice(units: readonly Pick<SskUnit, "id">[]): string {
  return units.length === 1 ? units[0]!.id : "";
}
