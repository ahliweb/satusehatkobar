/**
 * The pure parts of the scan of uploaded signed scans (issue S1/21; REQ-027, THR-011,
 * ADR-SSK-0008): the structural pre-check of a PDF, the decision `examine` takes for
 * one file, and the adapter that fails closed when no scanner product is configured.
 */
import { describe, expect, test } from "bun:test";

import { examine } from "../src/modules/ssk/application/file-scan";
import type { SskFileScanner } from "../src/modules/ssk/application/file-scanner";
import {
  dictionariesOf,
  inspectPdf,
  type PdfRefusal
} from "../src/modules/ssk/domain/pdf-inspection";
import { sha256Hex } from "../src/modules/ssk/domain/signed-file";
import {
  resolveSskFileScanner,
  unconfiguredFileScanner
} from "../src/modules/ssk/infrastructure/file-scanner-resolver";

const enc = new TextEncoder();
const pdfWith = (body: string) =>
  enc.encode(`%PDF-1.7\n${body}\ntrailer\n%%EOF\n`);
const PLAIN = pdfWith("1 0 obj\n<< /Type /Catalog >>\nendobj");

const answering = (answer: Awaited<ReturnType<SskFileScanner["scan"]>>) => {
  const calls: number[] = [];
  const scanner: SskFileScanner = {
    name: "test",
    async scan(bytes) {
      calls.push(bytes.length);

      return answer;
    }
  };

  return { scanner, calls };
};

describe("inspectPdf (structural pre-check)", () => {
  test("a plain PDF passes", () => {
    expect(inspectPdf(PLAIN)).toEqual({ ok: true });
  });

  test("each active feature refuses the file, with a code", () => {
    const cases: [string, PdfRefusal][] = [
      ["<< /S /JavaScript /JS (app.alert(1)) >>", "script"],
      ["<< /AA << /O << /JS 5 0 R >> >> >>", "script"],
      ["<< /S /Launch /F (cmd.exe) >>", "launch_action"],
      ["<< /Names << /EmbeddedFiles 4 0 R >> >>", "embedded_file"],
      ["<< /Subtype /RichMedia >>", "rich_media"],
      ["<< /S /SubmitForm /F (http://x.test) >>", "form_submission"],
      ["<< /Filter /Standard /Encrypt 9 0 R >>", "encrypted"]
    ];

    for (const [body, reason] of cases) {
      expect(inspectPdf(pdfWith(body))).toEqual({ ok: false, reason });
    }
  });

  test("a name written with hex escapes is still read", () => {
    expect(inspectPdf(pdfWith("<< /S /J#61vaScript >>"))).toEqual({
      ok: false,
      reason: "script"
    });
  });

  test("a longer name that only starts like a keyword does not refuse", () => {
    expect(inspectPdf(pdfWith("<< /JSON 1 /LaunchDate 2 >>"))).toEqual({
      ok: true
    });
  });

  test("the bodies of streams are not read as dictionaries", () => {
    const withStream = pdfWith(
      "2 0 obj\n<< /Length 30 >>\nstream\n/JavaScript /Launch /Encrypt\nendstream\nendobj"
    );

    expect(inspectPdf(withStream)).toEqual({ ok: true });
    expect(dictionariesOf(withStream)).not.toContain("/JavaScript");
  });

  test("a dictionary after a stream is still read", () => {
    const body =
      "2 0 obj\n<< /Length 4 >>\nstream\nabcd\nendstream\nendobj\n3 0 obj\n<< /S /Launch >>\nendobj";

    expect(inspectPdf(pdfWith(body))).toEqual({
      ok: false,
      reason: "launch_action"
    });
  });

  test("an unterminated stream hides nothing before it and reads nothing after it as a dictionary", () => {
    const body = "<< /S /Launch >>\n2 0 obj\n<< >>\nstream\n/JavaScript";

    expect(inspectPdf(pdfWith(body))).toEqual({
      ok: false,
      reason: "launch_action"
    });
  });
});

describe("unconfiguredFileScanner (fails closed)", () => {
  test("it never says clean, and it is what is resolved without a configuration", async () => {
    expect(await unconfiguredFileScanner.scan(new Uint8Array())).toEqual({
      verdict: "unavailable",
      reason: "no_scanner_configured",
      scannerDown: true
    });
    expect(resolveSskFileScanner({})).toBe(unconfiguredFileScanner);
  });
});

describe("examine (the decision for one file)", () => {
  test("a clean answer on a sound file is clean", async () => {
    const { scanner, calls } = answering({ verdict: "clean" });

    expect(await examine(PLAIN, await sha256Hex(PLAIN), scanner)).toEqual({
      result: "clean",
      reason: null
    });
    expect(calls).toEqual([PLAIN.length]);
  });

  test("a missing object holds the file, a changed one rejects it, and the scanner is not asked", async () => {
    const { scanner, calls } = answering({ verdict: "clean" });

    expect(await examine(null, "a".repeat(64), scanner)).toEqual({
      result: "held",
      reason: "object_missing",
      scannerDown: false
    });
    expect(await examine(PLAIN, "a".repeat(64), scanner)).toEqual({
      result: "rejected",
      reason: "fingerprint_mismatch"
    });
    expect(calls).toEqual([]);
  });

  test("a file that is not a PDF is rejected before the scanner", async () => {
    const text = enc.encode("just text, named .pdf");
    const { scanner, calls } = answering({ verdict: "clean" });

    expect(await examine(text, await sha256Hex(text), scanner)).toEqual({
      result: "rejected",
      reason: "type_not_pdf"
    });
    expect(calls).toEqual([]);
  });

  test("a script is rejected by the pre-check even when the scanner would say clean", async () => {
    const bad = pdfWith("<< /S /JavaScript /JS (x) >>");
    const { scanner, calls } = answering({ verdict: "clean" });

    expect(await examine(bad, await sha256Hex(bad), scanner)).toEqual({
      result: "rejected",
      reason: "script"
    });
    expect(calls).toEqual([]);
  });

  test("an infected answer rejects, with a code only", async () => {
    const { scanner } = answering({
      verdict: "infected",
      reason: "sig_found"
    });
    const odd = answering({
      verdict: "infected",
      reason: "Win.Trojan.Example-123 /path/to/file"
    });

    expect(await examine(PLAIN, await sha256Hex(PLAIN), scanner)).toEqual({
      result: "rejected",
      reason: "sig_found"
    });
    expect(await examine(PLAIN, await sha256Hex(PLAIN), odd.scanner)).toEqual({
      result: "rejected",
      reason: "infected"
    });
  });

  test("an unavailable scanner, a thrown error and the unconfigured adapter hold the file", async () => {
    const sha = await sha256Hex(PLAIN);
    const thrower: SskFileScanner = {
      name: "throws",
      async scan() {
        throw new Error("socket closed");
      }
    };

    expect(
      await examine(
        PLAIN,
        sha,
        answering({ verdict: "unavailable", reason: "timeout" }).scanner
      )
    ).toEqual({ result: "held", reason: "timeout", scannerDown: false });
    expect(await examine(PLAIN, sha, thrower)).toEqual({
      result: "held",
      reason: "scanner_error",
      scannerDown: false
    });
    expect(await examine(PLAIN, sha, unconfiguredFileScanner)).toEqual({
      result: "held",
      reason: "no_scanner_configured",
      scannerDown: true
    });
  });
});
