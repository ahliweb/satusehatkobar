/**
 * Screen UI-09 "Pratinjau cetak" of Satu Sehat Kobar: the facts of one issued
 * letter, what to do at the printer, and the way into the print form (REQ-026,
 * REQ-028, REQ-049).
 *
 * The form itself is the server's page (`sskDocumentPrint`): it is drawn from the
 * frozen snapshot of the letter, so what is printed is what was reviewed and
 * numbered, whatever has changed since (REQ-025). It carries the full employee
 * number (REQ-035), every opening is audited, and the platform sends it with a
 * policy that does not allow it inside another page. So this screen opens it in its
 * own tab and never draws it, parses it or copies a word of it.
 *
 * A revoked letter prints too, marked REVOKED by the server, and the screen says
 * so before the tab opens (TST-028-1). The paper rules come from the form's own
 * reference, `docs/ssk/naskah-cetak.md`: A4, dark blue ink for signature and
 * initials, a purple stamp, and the SPD on paper, front and back (TST-049-2).
 *
 * Text nodes are built with DOM calls, never `innerHTML`.
 */
import { onAction } from "./admin-form-client";
import type { SskApi, SskDocument } from "./ssk-api-client";
import {
  sayDocument,
  type SayDocument,
  type SskDocumentText
} from "./ssk-document-text";
import {
  el,
  fill,
  formActions,
  formatCalendarDay,
  listProblem,
  pill,
  section
} from "./ssk-ui-kit";

export type SskDocumentPrintOptions = {
  text: SskDocumentText;
  api: SskApi;
  documentId: string;
  /** Where the letters of the duty order of this document open (UI-08). */
  orderHref: (dutyOrderId: string) => string;
  /** Where the print preview of another document opens. */
  printHref: (documentId: string) => string;
};

export function mountSskDocumentPrint(
  root: HTMLElement,
  options: SskDocumentPrintOptions
): void {
  const { text, api, documentId } = options;
  const say: SayDocument = sayDocument(text);

  function fact(label: string, value: Node | string, id: string): Node[] {
    const dt = el("dt", {}, label);
    const dd = el("dd", { id }, value);

    dd.style.setProperty("margin", "0 0 var(--sp-3)");
    dt.style.setProperty("font-weight", "600");

    return [dt, dd];
  }

  function kindWord(document: SskDocument): string {
    return document.documentType === "st" ? say("typeSt") : say("typeSpd");
  }

  function checklist(document: SskDocument): HTMLElement {
    return el(
      "ul",
      { id: "ssk-print-checklist" },
      el("li", {}, say("printCheckPaper")),
      el("li", {}, say("printCheckInk")),
      document.documentType === "st"
        ? el("li", { "data-ssk-print-note": "st" }, say("printCheckSt"))
        : el("li", { "data-ssk-print-note": "spd" }, say("printCheckSpd")),
      document.documentType === "spd"
        ? el("li", {}, say("printCheckPaperOnly"))
        : null
    );
  }

  function openPrintForm(): void {
    // Not `noopener`: the tab must stay reachable, so that it can be printed once
    // it has loaded. It is the same origin, and the form holds no script.
    const tab = window.open(api.documentPrintUrl(documentId), "_blank");

    if (tab) {
      tab.onload = () => tab.print();
    }
  }

  async function start(): Promise<void> {
    fill(
      root,
      el("p", { class: "cell-muted", role: "status" }, say("loading"))
    );
    const result = await api.getDocument(documentId);

    if (!result.ok) {
      const target = el("div", { id: "ssk-print-problem" });

      listProblem(target, result, "data-ssk-retry-print", {
        denied: text.printDenied,
        loadError:
          result.code === "NOT_FOUND"
            ? say("printMissing")
            : text.printLoadFailed,
        retry: say("retry")
      });
      fill(root, target);

      return;
    }
    const document = result.data;
    const siblings = await api.listDocuments(document.dutyOrderId);
    const others = siblings.ok
      ? siblings.data.documents.filter((entry) => entry.id !== document.id)
      : [];

    fill(
      root,
      el(
        "p",
        {},
        el(
          "a",
          {
            id: "ssk-print-back",
            href: options.orderHref(document.dutyOrderId)
          },
          say("backToList")
        )
      ),
      document.status === "revoked"
        ? el(
            "p",
            {
              id: "ssk-print-revoked",
              class: "state-notice state-notice--error",
              role: "alert"
            },
            say("printRevokedNote")
          )
        : null,
      section(
        "ssk-print-facts",
        say("printFacts"),
        el(
          "dl",
          {},
          ...fact(say("colNumber"), document.number, "ssk-print-number"),
          ...fact(say("colType"), kindWord(document), "ssk-print-kind"),
          ...fact(
            say("colDate"),
            formatCalendarDay(document.datedOn),
            "ssk-print-date"
          ),
          ...fact(
            say("colTemplate"),
            say("templateVersion", { n: String(document.templateVersion) }),
            "ssk-print-template"
          ),
          ...fact(
            say("colStatus"),
            document.status === "revoked"
              ? pill(say("statusRevoked"), "danger", "\u2715")
              : document.status === "signed"
                ? pill(say("statusSigned"), "success", "\u2713")
                : pill(say("statusIssued"), "warning", "\u2026"),
            "ssk-print-status"
          )
        )
      ),
      section(
        "ssk-print-howto",
        say("printChecklistHeading"),
        checklist(document),
        formActions(
          el(
            "a",
            {
              id: "ssk-print-open",
              class: "btn-secondary",
              href: api.documentPrintUrl(documentId),
              target: "_blank",
              rel: "noopener"
            },
            say("printOpen")
          ),
          el(
            "button",
            {
              type: "button",
              id: "ssk-print-now",
              class: "btn-primary",
              "data-ssk-print-now": ""
            },
            say("printNow")
          )
        ),
        el("p", { class: "cell-muted" }, say("printOpensTab"))
      ),
      others.length > 0
        ? section(
            "ssk-print-others",
            say("printSiblingsHeading"),
            el(
              "ul",
              {},
              ...others.map((entry) =>
                el(
                  "li",
                  {},
                  el(
                    "a",
                    {
                      href: options.printHref(entry.id),
                      "data-ssk-sibling": entry.id
                    },
                    `${entry.number} - ${kindWord(entry)}`
                  )
                )
              )
            )
          )
        : null
    );
  }

  onAction("[data-ssk-print-now]", () => openPrintForm());
  onAction("[data-ssk-retry-print]", () => start());

  void start();
}
