/**
 * What the home screen lists, and in which order (REQ-082, UI-01), made of the three lists
 * it reads. Pure: no browser and no words, so a unit test can read every row.
 */
import type {
  SskAgenda,
  SskAgendaStatus,
  SskApprovalTask,
  SskDutyOrderItem,
  SskDutyOrderStatus
} from "./ssk-api-client";

export type SskWaitingKind =
  "step" | "proposal" | "returnedAgenda" | "returnedOrder" | "approvedOrder";

export type SskWaitingEntry = {
  kind: SskWaitingKind;
  /** Of the step, the agenda or the duty order that the row leads to. */
  id: string;
  title: string;
  /** The tracking code of the duty order; empty for an agenda, which has none. */
  code: string;
  /** The office that decides on a step; empty for the other kinds. */
  role: string;
  /** Since when it waits, an instant. */
  since: string;
  late: boolean;
};

const AGENDA_KINDS: Partial<Record<SskAgendaStatus, SskWaitingKind>> = {
  proposed: "proposal",
  draft: "returnedAgenda"
};
const ORDER_KINDS: Partial<Record<SskDutyOrderStatus, SskWaitingKind>> = {
  returned: "returnedOrder",
  approved: "approvedOrder"
};

/**
 * The rows, the longest waiting first. Which rows wait for the reader is the answer of the
 * server; a row in a state that nobody has to act on is left out here all the same.
 */
export function whatWaits(lists: {
  tasks: readonly SskApprovalTask[];
  agendas: readonly SskAgenda[];
  orders: readonly SskDutyOrderItem[];
}): SskWaitingEntry[] {
  const entries: SskWaitingEntry[] = lists.tasks.map((task) => ({
    kind: "step",
    id: task.id,
    title: task.dutyOrder.title,
    code: task.dutyOrder.trackingCode,
    role: task.roleLabel,
    since: task.openedAt,
    late: task.isLate
  }));

  for (const { id, title, status, statusSince } of lists.agendas) {
    const kind = AGENDA_KINDS[status];

    if (!kind) continue;
    entries.push({
      kind,
      id,
      title,
      code: "",
      role: "",
      since: statusSince,
      late: false
    });
  }
  for (const order of lists.orders) {
    const kind = ORDER_KINDS[order.status];

    if (!kind) continue;
    entries.push({
      kind,
      id: order.id,
      title: order.title,
      code: order.trackingCode,
      role: "",
      // Only a decision returns or approves a duty order, so there is a last one.
      since: order.lastDecisionAt!,
      late: false
    });
  }

  // By the instant: the servers of the lists write its fraction differently.
  return entries.sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
}
