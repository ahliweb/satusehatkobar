/**
 * The pure rules of the signed scan upload (issue S1/20; REQ-027, NFR-07, THR-011,
 * THR-012) and the filesystem adapter of the private store: the type is judged from
 * the content, the ceiling is exact, the key names nobody, and the store never
 * overwrites, never leaves its directory and fails closed when it is not configured.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SskFileStoreError } from "../src/modules/ssk/application/file-store";
import {
  isPdfContentType,
  judgeSignedFile,
  MAX_SIGNED_FILE_BYTES,
  newStorageKey,
  rejectionReasonOf,
  sha256Hex
} from "../src/modules/ssk/domain/signed-file";
import { createFilesystemFileStore } from "../src/modules/ssk/infrastructure/filesystem-file-store";
import { resolveSskFileStore } from "../src/modules/ssk/infrastructure/file-store-resolver";

const enc = new TextEncoder();
// Filled and then written into, not spread: the ceiling test pads with 10 MiB, and
// spreading ten million bytes through an array literal outlasted the 5 s default of
// a test on a busy machine.
const pdf = (padding = 0) => {
  const head = enc.encode("%PDF-1.7\nbody\n");
  const tail = enc.encode("%%EOF\n");
  const bytes = new Uint8Array(head.length + padding + tail.length).fill(0x20);

  bytes.set(head, 0);
  bytes.set(tail, head.length + padding);

  return bytes;
};

describe("rejectionReasonOf (what the uploader is told, TST-027-4)", () => {
  test("what the check itself found is told as something to put right", () => {
    expect(rejectionReasonOf("encrypted")).toBe("encrypted");

    for (const code of [
      "script",
      "launch_action",
      "embedded_file",
      "rich_media",
      "form_submission"
    ]) {
      expect(rejectionReasonOf(code)).toBe("active_content");
    }

    for (const code of [
      "type_empty",
      "type_too_large",
      "type_not_pdf",
      "fingerprint_mismatch"
    ]) {
      expect(rejectionReasonOf(code)).toBe("damaged");
    }
  });

  test("anything else is a finding of the scanner, whose name for it is not told", () => {
    for (const code of [
      "infected",
      "win_test_eicar_hdb_1",
      "constructor",
      null
    ]) {
      expect(rejectionReasonOf(code)).toBe("infected");
    }
  });
});

describe("judgeSignedFile (type from content, exact ceiling)", () => {
  test("a PDF is accepted, version 1.x and 2.x", () => {
    expect(judgeSignedFile(pdf())).toEqual({
      ok: true,
      byteSize: pdf().length
    });
    expect(judgeSignedFile(enc.encode("%PDF-2.0\nx\n%%EOF"))).toMatchObject({
      ok: true
    });
  });

  test("text named like a PDF, a cut PDF, an image and a script are not PDFs", () => {
    for (const bytes of [
      enc.encode("hello, this is scan.pdf"),
      enc.encode("%PDF-1.7\nno end marker here"),
      enc.encode("%PDF-9.9\n%%EOF"),
      enc.encode("%PDF-\n%%EOF"),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      enc.encode("<?php echo 1; ?>%%EOF"),
      // The marker only counts near the end.
      new Uint8Array([
        ...enc.encode("%PDF-1.7\n%%EOF\n"),
        ...new Uint8Array(5000).fill(0x20)
      ])
    ]) {
      expect(judgeSignedFile(bytes)).toEqual({ ok: false, reason: "not_pdf" });
    }
  });

  test("empty is empty; one byte over 10 MiB is too large; exactly 10 MiB is taken", () => {
    expect(judgeSignedFile(new Uint8Array(0))).toEqual({
      ok: false,
      reason: "empty"
    });
    expect(MAX_SIGNED_FILE_BYTES).toBe(10_485_760);

    const base = pdf().length;

    expect(judgeSignedFile(pdf(MAX_SIGNED_FILE_BYTES - base))).toMatchObject({
      ok: true,
      byteSize: MAX_SIGNED_FILE_BYTES
    });
    expect(judgeSignedFile(pdf(MAX_SIGNED_FILE_BYTES - base + 1))).toEqual({
      ok: false,
      reason: "too_large"
    });
  });
});

describe("isPdfContentType, sha256Hex, newStorageKey", () => {
  test("only application/pdf, with or without parameters", () => {
    expect(isPdfContentType("application/pdf")).toBe(true);
    expect(isPdfContentType("Application/PDF; charset=binary")).toBe(true);
    for (const header of [
      null,
      "",
      "text/plain",
      "application/pdfx",
      "application/octet-stream",
      "image/pdf"
    ]) {
      expect(isPdfContentType(header)).toBe(false);
    }
  });

  test("the SHA-256 is lower-case hexadecimal and matches the known vector", async () => {
    expect(await sha256Hex(enc.encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  test("a key is random, lower case and names nobody", () => {
    const tenant = "11111111-1111-4111-8111-111111111111";
    const one = newStorageKey(tenant);

    expect(one).toMatch(/^ssk-files\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(one).not.toBe(newStorageKey(tenant));
    expect(one).not.toContain("..");
  });
});

describe("the filesystem store", () => {
  let dir = "";

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ssk-store-test-"));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("a relative directory is not a store", () => {
    expect(createFilesystemFileStore("relative/dir")).toBeNull();
  });

  test("put, get, remove; the file is private to the service user", async () => {
    const store = createFilesystemFileStore(dir)!;
    const key = newStorageKey("22222222-2222-4222-8222-222222222222");

    await store.put(key, pdf());
    expect(await store.get(key, MAX_SIGNED_FILE_BYTES)).toEqual(pdf());
    expect(statSync(path.join(dir, key)).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(path.join(dir, key))).mode & 0o777).toBe(
      0o700
    );

    await store.remove(key);
    expect(await store.get(key, MAX_SIGNED_FILE_BYTES)).toBeNull();
    // Removing what is gone is success.
    await store.remove(key);
  });

  test("a key that exists is never overwritten", async () => {
    const store = createFilesystemFileStore(dir)!;
    const key = newStorageKey("33333333-3333-4333-8333-333333333333");

    await store.put(key, pdf());
    await expect(store.put(key, pdf(10))).rejects.toMatchObject({
      code: "exists"
    });
    expect(await store.get(key, MAX_SIGNED_FILE_BYTES)).toEqual(pdf());
  });

  test("a key never leaves the directory", async () => {
    const store = createFilesystemFileStore(dir)!;

    for (const key of [
      "../outside",
      "ssk-files/../../outside",
      "/etc/passwd",
      "a\\b",
      "",
      "ssk-files/\u0000x"
    ]) {
      await expect(store.put(key, pdf())).rejects.toBeInstanceOf(
        SskFileStoreError
      );
      await expect(store.get(key, 100)).rejects.toMatchObject({
        code: "invalid_key"
      });
    }
  });

  test("a stored file larger than the ceiling asked for is not read", async () => {
    const store = createFilesystemFileStore(dir)!;
    const key = newStorageKey("44444444-4444-4444-8444-444444444444");

    await store.put(key, pdf(100));
    await expect(store.get(key, 10)).rejects.toMatchObject({
      code: "unavailable"
    });
  });

  test("a missing file is null, but a missing directory is an unreachable store", async () => {
    const key = newStorageKey("66666666-6666-4666-8666-666666666666");

    expect(await createFilesystemFileStore(dir)!.get(key, 100)).toBeNull();
    // A job started without the volume: every file would look deleted, and the scanner
    // rejects a deleted file for good.
    await expect(
      createFilesystemFileStore(path.join(dir, "not-mounted"))!.get(key, 100)
    ).rejects.toMatchObject({ code: "unavailable" });
  });

  test("a directory that cannot be written is unavailable, not a crash", async () => {
    const file = path.join(dir, "a-file-not-a-directory");

    writeFileSync(file, "x");

    const store = createFilesystemFileStore(file)!;

    await expect(
      store.put(newStorageKey("55555555-5555-4555-8555-555555555555"), pdf())
    ).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("resolveSskFileStore fails closed", () => {
  test("unset, blank and relative settings give no store", () => {
    expect(resolveSskFileStore({})).toEqual({
      configured: false,
      reason: "not_configured"
    });
    expect(resolveSskFileStore({ SSK_FILE_STORE_DIR: "  " })).toEqual({
      configured: false,
      reason: "not_configured"
    });
    expect(resolveSskFileStore({ SSK_FILE_STORE_DIR: "var/files" })).toEqual({
      configured: false,
      reason: "invalid_configuration"
    });
  });

  test("an absolute directory gives the filesystem store", () => {
    expect(
      resolveSskFileStore({ SSK_FILE_STORE_DIR: "/var/lib/ssk/files" })
        .configured
    ).toBe(true);
  });
});
