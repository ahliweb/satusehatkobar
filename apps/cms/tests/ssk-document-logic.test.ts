/**
 * The pure rules of the document screens (issue S1/18): what a signed file must be
 * before the screen sends it, which letters take a file or a revocation, how a size
 * is written, and what a valid calendar day is. The browser side of each TST
 * scenario is in `tests/ssk-mock/ssk-document.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import type { SskDocument, SskSignedFile } from "../src/lib/ui/ssk-api-client";
import { SSK_METRIC_LIMITS } from "../src/modules/ssk/domain/ssk-metrics";
import {
  LOOK_EVERY_MS,
  LOOKS,
  MAX_SIGNED_FILE_BYTES,
  canRevoke,
  canUpload,
  checkSignedFile,
  countByType,
  formatBytes,
  isCalendarDay,
  judgedFiles,
  orderIsBehind,
  waitingFiles
} from "../src/lib/ui/ssk-document-logic";

const doc = (over: Partial<SskDocument> = {}): SskDocument => ({
  id: "00000000-0000-4000-8000-000000000701",
  dutyOrderId: "00000000-0000-4000-8000-000000000501",
  documentType: "st",
  memberId: null,
  number: "CONTOH/014/BID-A/2027",
  datedOn: "2027-02-03",
  templateVersion: 1,
  status: "issued",
  contentSha256: "a".repeat(64),
  signedFile: null,
  replacement: null,
  revokeReason: null,
  ...over
});

const file = (
  id: string,
  scanStatus: SskSignedFile["scanStatus"]
): SskSignedFile => ({
  id,
  fileSha256: "b".repeat(64),
  byteSize: 10,
  scanStatus,
  rejectionReason: scanStatus === "rejected" ? "damaged" : null,
  uploadedAt: "2027-02-04T04:00:00Z"
});

describe("checkSignedFile", () => {
  test("accepts a file that starts with the PDF signature", async () => {
    const file = new Blob(["%PDF-1.7\nbody"], { type: "application/pdf" });

    expect(await checkSignedFile(file)).toBeNull();
  });

  test("judges the content, not the name or the declared type (TST-027-2)", async () => {
    const renamed = new File(["MZ not a pdf"], "scan.pdf", {
      type: "application/pdf"
    });

    expect(await checkSignedFile(renamed)).toBe("not_pdf");
  });

  test("refuses an empty file and a file over 10 MB", async () => {
    expect(await checkSignedFile(new Blob([]))).toBe("empty");
    expect(MAX_SIGNED_FILE_BYTES).toBe(10_485_760);
    expect(
      await checkSignedFile(
        new Blob([new Uint8Array(MAX_SIGNED_FILE_BYTES + 1)])
      )
    ).toBe("too_large");
  });

  test("accepts a file of exactly 10 MB that is a PDF", async () => {
    const bytes = new Uint8Array(MAX_SIGNED_FILE_BYTES);

    bytes.set(new TextEncoder().encode("%PDF-"));
    expect(await checkSignedFile(new Blob([bytes]))).toBeNull();
  });
});

describe("what a letter takes", () => {
  test("only an ST that is not revoked can be revoked", () => {
    expect(canRevoke(doc())).toBe(true);
    expect(canRevoke(doc({ status: "signed" }))).toBe(true);
    expect(canRevoke(doc({ status: "revoked" }))).toBe(false);
    expect(canRevoke(doc({ documentType: "spd" }))).toBe(false);
  });

  test("a revoked letter takes no file, any other can take or replace one", () => {
    expect(canUpload(doc())).toBe(true);
    expect(canUpload(doc({ status: "signed" }))).toBe(true);
    expect(canUpload(doc({ status: "revoked" }))).toBe(false);
  });

  test("counts letters by kind", () => {
    const spd = doc({ documentType: "spd" });

    expect(countByType([doc(), spd, spd])).toEqual({ st: 1, spd: 2 });
  });
});

describe("waiting for the check of a file (TST-027-4 to TST-027-6)", () => {
  const letters = [
    doc(),
    doc({ signedFile: file("a", "pending") }),
    doc({
      status: "signed",
      signedFile: file("b", "clean"),
      replacement: file("c", "pending")
    }),
    doc({ status: "revoked", signedFile: file("d", "pending") })
  ];

  test("a file and a replacement wait, the file of a revoked letter does not", () => {
    expect(waitingFiles(letters).map(({ id }) => id)).toEqual(["a", "c"]);
  });

  test("a result is a file that was waited for and is judged, on a letter that still counts", () => {
    const [none, rejected, replaced, revoked] = [
      doc(),
      doc({ signedFile: file("a", "rejected") }),
      doc({ status: "signed", signedFile: file("c", "clean") }),
      doc({ status: "revoked", signedFile: file("d", "clean") })
    ];
    const all = [none!, rejected!, replaced!, revoked!];

    expect(judgedFiles(all, new Set(["a", "c", "d"]))).toEqual([
      { document: rejected!, file: rejected!.signedFile! },
      { document: replaced!, file: replaced!.signedFile! }
    ]);
    // Read for the first time already judged: old news.
    expect(judgedFiles(all, new Set())).toEqual([]);
    expect(judgedFiles(letters, new Set(["a", "b", "c", "d"]))).toEqual([
      { document: letters[2]!, file: letters[2]!.signedFile! }
    ]);
  });

  test("a rejected replacement is a result too", () => {
    const letter = doc({
      status: "signed",
      signedFile: file("b", "clean"),
      replacement: file("c", "rejected")
    });

    expect(judgedFiles([letter], new Set(["c"]))).toEqual([
      { document: letter, file: letter.replacement! }
    ]);
  });

  test("the page waits as long as the monitoring does before it calls a scan late", () => {
    expect(LOOK_EVERY_MS * LOOKS).toBe(
      SSK_METRIC_LIMITS.pendingScanSeconds * 1000
    );
  });
});

describe("orderIsBehind", () => {
  const travelOrder = doc({ documentType: "spd", status: "signed" });

  test("an order that was read before its ST was signed or revoked is behind", () => {
    const signed = [doc({ status: "signed" }), travelOrder];
    const revoked = [doc({ status: "revoked" }), travelOrder];

    expect(orderIsBehind({ status: "issued" }, signed)).toBe(true);
    expect(orderIsBehind({ status: "signed" }, revoked)).toBe(true);
  });

  test("a signed travel order, or no letter yet, says nothing about the order", () => {
    expect(orderIsBehind({ status: "issued" }, [doc(), travelOrder])).toBe(
      false
    );
    expect(orderIsBehind({ status: "approved" }, [])).toBe(false);
  });
});

describe("formatBytes and isCalendarDay", () => {
  test("writes a size the way a person reads it", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(340 * 1024)).toBe("340 KB");
    expect(formatBytes(2_097_152)).toBe("2 MB");
    expect(formatBytes(2_411_725)).toBe("2,3 MB");
    expect(formatBytes(10_485_760)).toBe("10 MB");
  });

  test("accepts only a real calendar day", () => {
    expect(isCalendarDay("2027-02-03")).toBe(true);
    expect(isCalendarDay("2027-02-30")).toBe(false);
    expect(isCalendarDay("03-02-2027")).toBe(false);
    expect(isCalendarDay("")).toBe(false);
  });
});
