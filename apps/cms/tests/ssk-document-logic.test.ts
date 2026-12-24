/**
 * The pure rules of the document screens (issue S1/18): what a signed file must be
 * before the screen sends it, which letters take a file or a revocation, how a size
 * is written, and what a valid calendar day is. The browser side of each TST
 * scenario is in `tests/ssk-mock/ssk-document.e2e.ts`.
 */
import { describe, expect, test } from "bun:test";

import type { SskDocument } from "../src/lib/ui/ssk-api-client";
import {
  MAX_SIGNED_FILE_BYTES,
  canRevoke,
  canUpload,
  checkSignedFile,
  countByType,
  formatBytes,
  hasPendingFile,
  orderIsBehind,
  isCalendarDay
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
  revokeReason: null,
  ...over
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

  test("counts letters by kind and finds a file still waiting for its check", () => {
    const file = (scanStatus: "pending" | "clean") => ({
      id: "00000000-0000-4000-8000-000000000751",
      fileSha256: "b".repeat(64),
      byteSize: 10,
      scanStatus,
      uploadedAt: "2027-02-04T04:00:00Z"
    });
    const all = [
      doc(),
      doc({ documentType: "spd" }),
      doc({ documentType: "spd", signedFile: file("clean") })
    ];

    expect(countByType(all)).toEqual({ st: 1, spd: 2 });
    expect(hasPendingFile(all)).toBe(false);
    expect(hasPendingFile([...all, doc({ signedFile: file("pending") })])).toBe(
      true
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
    expect(formatBytes(2_097_152)).toBe("2.0 MB");
  });

  test("accepts only a real calendar day", () => {
    expect(isCalendarDay("2027-02-03")).toBe(true);
    expect(isCalendarDay("2027-02-30")).toBe(false);
    expect(isCalendarDay("03-02-2027")).toBe(false);
    expect(isCalendarDay("")).toBe(false);
  });
});
