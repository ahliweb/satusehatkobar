/**
 * REQ-049 on paper: how many A4 pages a letter takes and what is on them, in a real
 * browser with the real print sheet. The letters are made by the product's own
 * functions from synthetic facts, so no server and no database takes part; the page and
 * the sheet are answered by the test itself. What the rows say is proved by
 * `tests/ssk-document-issue.test.ts`, and that they come from the approved round by
 * `tests/integration/ssk-issuance-db.integration.test.ts`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { STANDARD_BLOCKS } from "../../src/lib/ui/ssk-template-screen";
import {
  buildDocumentSnapshot,
  type SnapshotFacts
} from "../../src/modules/ssk/domain/document-issue";
import {
  PRINT_STYLESHEET_PATH,
  renderDocumentHtml
} from "../../src/modules/ssk/domain/document-print";

const ORIGIN = "http://ssk-print.test";
const SHEET = readFileSync(
  join(import.meta.dirname, "../../public", PRINT_STYLESHEET_PATH),
  "utf8"
);

const member = (no: number): SnapshotFacts["members"][number] => ({
  sortNo: no,
  name: `Pegawai Contoh ${String(no).padStart(2, "0")}`,
  rankGrade: "Penata (III/c)",
  employeeNumber: `9900000000000000${String(no).padStart(2, "0")}`,
  positionTitle: "Pengelola Program Contoh",
  travelClass: "C",
  unitName: "Pustu Contoh",
  institutionName: "Puskesmas Contoh 1",
  budgetCodes: ["CONTOH.5.1.02.04.01.0001"]
});

const places = (count: number): SnapshotFacts["destinations"] =>
  Array.from({ length: count }, (_, index) => ({
    placeText: `Balai Desa Contoh ${index + 1}`,
    arriveOn: "2027-02-10",
    leaveOn: "2027-02-12"
  }));

const ST: SnapshotFacts = {
  documentType: "st",
  number: "CONTOH/001/PKM-1/2027",
  datedOn: "2027-02-03",
  letterheadLines: [
    "Pemerintah Kabupaten Contoh",
    "Dinas Kesehatan Contoh",
    "Puskesmas Contoh 1"
  ],
  place: null,
  unitName: "Puskesmas Contoh 1",
  unitAddress: "Jalan Contoh Nomor 2, Desa Contoh 1, Provinsi Contoh 00000",
  unitContact: "Telepon 000",
  institutionName: "Puskesmas Contoh 1",
  title: "Pembinaan kader posyandu",
  taskText: "Membina kader posyandu di dua desa.",
  basisText: "Rencana kerja puskesmas, contoh 06",
  agenda: null,
  startsOn: "2027-02-10",
  endsOn: "2027-02-12",
  seat: "Puskesmas Contoh 1",
  transportMode: "Kendaraan dinas",
  dutyLetterNumber: null,
  members: [member(1), member(2), member(3), member(4)],
  destinations: places(2),
  signer: {
    name: "Pejabat Contoh 08",
    title: "Plt. Kepala Puskesmas Contoh 1",
    office: "Kepala Puskesmas Contoh 1",
    rank: "Pembina (IV/a)",
    positionRecorded: true,
    employeeNumber: "990000000000000108"
  },
  initials: [
    "Kepala tata usaha Puskesmas Contoh 1",
    "Penanggung jawab Pustu Contoh",
    "Verifikator keuangan Puskesmas Contoh 1"
  ]
};

const SPD: SnapshotFacts = {
  ...ST,
  documentType: "spd",
  number: "CONTOH/SPD/001/PKM-1/2027",
  dutyLetterNumber: ST.number,
  members: [member(1)],
  signer: {
    name: "Pejabat Contoh 19",
    title: "Pejabat Pembuat Komitmen",
    office: "Pejabat Pembuat Komitmen",
    rank: null,
    positionRecorded: false,
    employeeNumber: "990000000000000119"
  }
};

/** Opens a letter of the standard structure, as the print operation answers it. */
async function openLetter(page: Page, facts: SnapshotFacts): Promise<void> {
  const html = renderDocumentHtml(
    buildDocumentSnapshot(
      STANDARD_BLOCKS[facts.documentType].map((kind) => ({ kind })),
      facts
    )
  );

  await page.route(`${ORIGIN}/**`, (route) =>
    new URL(route.request().url()).pathname === PRINT_STYLESHEET_PATH
      ? route.fulfill({ contentType: "text/css", body: SHEET })
      : route.fulfill({ contentType: "text/html; charset=utf-8", body: html })
  );
  await page.goto(`${ORIGIN}/print`);
  // The sheet is in force, or the page count below would say nothing about it.
  await expect(page.locator(".letterhead")).toHaveCSS("text-align", "center");
}

/** The pages of the letter as it prints: the size and margins come from the sheet. */
async function pagesOf(page: Page): Promise<number> {
  const pdf = await page.pdf({ preferCSSPageSize: true });

  return (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
}

/** The words of the page in reading order, one line per text. */
async function wordsOf(page: Page): Promise<string> {
  return page.locator("body").evaluate((body) => body.textContent ?? "");
}

function expectInOrder(text: string, parts: readonly string[]): void {
  let from = 0;

  for (const part of parts) {
    const at = text.indexOf(part, from);

    expect(at, `"${part}" after position ${from}`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

test.describe("REQ-049 Bentuk cetak", () => {
  test("TST-049-5 an ST with four executors is one A4 page: Dasar, Kepada, Untuk", async ({
    page
  }) => {
    await openLetter(page, ST);

    expect(await pagesOf(page)).toBe(1);
    expectInOrder(await wordsOf(page), [
      "SURAT TUGAS",
      "NOMOR CONTOH/001/PKM-1/2027",
      "Dasar",
      "MEMERINTAHKAN:",
      "Kepada",
      "Pegawai Contoh 01",
      "Pegawai Contoh 04",
      "Untuk",
      "Paraf hierarki",
      "Plt. Kepala Puskesmas Contoh 1,"
    ]);
  });

  for (const count of [1, 2, 4, 5]) {
    test(`TST-049-2 an SPD to ${count} place(s) is two A4 pages, the form on the first`, async ({
      page
    }) => {
      await openLetter(page, { ...SPD, destinations: places(count) });

      expect(await pagesOf(page)).toBe(2);
      // The back starts a sheet of its own, after the initials and the signature.
      await expect(page.locator(".legs, .back-sheet")).toHaveCSS(
        "break-before",
        "page"
      );
      await expect(page.locator(".form .no")).toHaveText([
        ...Array.from({ length: 10 }, (_, index) => String(index + 1))
      ]);
      expectInOrder(await wordsOf(page), [
        "SURAT PERJALANAN DINAS (SPD)",
        "Paraf hierarki",
        "Dikeluarkan di",
        `Balai Desa Contoh ${count}`,
        "VII. Catatan lain-lain",
        "VIII. PERHATIAN"
      ]);
    });
  }

  test("TST-049-4 the back of an SPD has parts I to VIII in order", async ({
    page
  }) => {
    await openLetter(page, { ...SPD, destinations: places(4) });

    await expect(page.locator(".legs strong")).toHaveText([
      "I.",
      "II.",
      "III.",
      "IV.",
      "V.",
      "VI."
    ]);
    await expect(page.locator(".legs ~ .remarks p")).toHaveText([
      "VII. Catatan lain-lain",
      /^VIII\. PERHATIAN: PPK /
    ]);
  });

  test("a value nobody recorded leaves the page count as it is", async ({
    page
  }) => {
    await openLetter(page, {
      ...SPD,
      seat: null,
      transportMode: null,
      dutyLetterNumber: null,
      members: [
        {
          ...member(1),
          rankGrade: null,
          travelClass: null,
          institutionName: null,
          budgetCodes: []
        }
      ],
      initials: []
    });

    expect(await pagesOf(page)).toBe(2);
  });

  for (const [name, facts] of [
    ["ST", ST],
    ["SPD", SPD]
  ] as const) {
    test(`a long text on an ${name} takes more pages and is cut nowhere`, async ({
      page
    }) => {
      const unbroken = "https://contoh.test/".padEnd(200, "x");

      // The width between the margins of an A4 sheet: 21 cm less 3 cm and 2 cm.
      await page.setViewportSize({ width: 605, height: 900 });
      await page.emulateMedia({ media: "print" });
      await openLetter(page, {
        ...facts,
        title: unbroken,
        taskText: `Membina kader. ${"Uraian tugas contoh. ".repeat(150)}`,
        transportMode: unbroken.slice(0, 80),
        seat: unbroken.slice(0, 160),
        destinations: places(4).map((place) => ({
          ...place,
          placeText: unbroken
        })),
        members: facts.members.map((entry) => ({
          ...entry,
          positionTitle: unbroken
        }))
      });

      expect(await pagesOf(page)).toBeGreaterThan(name === "ST" ? 1 : 2);
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            .filter(
              (node) =>
                node.getBoundingClientRect().right >
                  document.documentElement.clientWidth + 1 ||
                node.scrollWidth > node.clientWidth + 1
            )
            .map((node) => `${node.tagName}.${node.className}`)
        )
      ).toEqual([]);
    });

    test(`axe finds no serious or critical violation on an ${name}`, async ({
      page
    }) => {
      await openLetter(page, facts);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      expect(
        results.violations.filter(
          (violation) =>
            violation.impact === "serious" || violation.impact === "critical"
        )
      ).toEqual([]);
    });
  }
});
