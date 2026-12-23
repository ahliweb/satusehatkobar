/**
 * REQ-049 and REQ-080 on paper: how many A4 pages a letter takes, what is on them, in
 * which lines (TST-081-11) and where its logos stand, in a real browser with the real
 * print sheet and the content policy of the print operation. The letters are made by the
 * product's own functions from synthetic facts, so no server and no database takes part;
 * the page and the sheet are answered by the test itself. What the rows say is proved by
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
  PRINT_CONTENT_POLICY,
  PRINT_STYLESHEET_PATH,
  renderDocumentHtml,
  type LogoPicture
} from "../../src/modules/ssk/domain/document-print";
import type { SnapshotLogo } from "../../src/modules/ssk/domain/letter-forms";
import { pngImage } from "../support/ssk-logo-image";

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
  logos: [],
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

const REGION_LOGO: SnapshotLogo = {
  side: "left",
  id: "a2510000-0000-4000-8000-000000000001",
  sha256: "a".repeat(64),
  alt: "Logo daerah"
};
const OWN_LOGO: SnapshotLogo = {
  side: "right",
  id: "a2510000-0000-4000-8000-000000000002",
  sha256: "b".repeat(64),
  alt: "Logo Puskesmas Contoh 1"
};
/** One picture is tall and the other wide, so that a stretched one would show. */
const PICTURES = new Map<string, LogoPicture>([
  [
    REGION_LOGO.id,
    { mediaType: "image/png", content: pngImage(60, 120, [20, 90, 160]) }
  ],
  [
    OWN_LOGO.id,
    { mediaType: "image/png", content: pngImage(120, 60, [160, 30, 30]) }
  ]
]);
const MM = 96 / 25.4;
/** The width between the margins of an A4 sheet: 21 cm less 3 cm and 2 cm. */
const PRINTED_WIDTH = 605;

/** Opens a letter of the standard structure, as the print operation answers it. */
async function openLetter(page: Page, facts: SnapshotFacts): Promise<void> {
  const html = renderDocumentHtml(
    buildDocumentSnapshot(
      STANDARD_BLOCKS[facts.documentType].map((kind) => ({ kind })),
      facts
    ),
    { pictures: PICTURES }
  );

  await page.route(`${ORIGIN}/**`, (route) =>
    new URL(route.request().url()).pathname === PRINT_STYLESHEET_PATH
      ? route.fulfill({ contentType: "text/css", body: SHEET })
      : route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: { "content-security-policy": PRINT_CONTENT_POLICY },
          body: html
        })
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

  test("TST-081-11 a basis and a task of several lines keep them on paper", async ({
    page
  }) => {
    const written = "1. Persiapan\n2. Pelaksanaan\n3. Laporan";

    await openLetter(page, { ...ST, basisText: written, taskText: written });
    await page.emulateMedia({ media: "print" });
    // The lines that are seen, not the ones that are in the document.
    const read = await page.locator("body").innerText();

    expect(read.split(written)).toHaveLength(3);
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

      await page.setViewportSize({ width: PRINTED_WIDTH, height: 900 });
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
      await openLetter(page, { ...facts, logos: [REGION_LOGO, OWN_LOGO] });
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

test.describe("REQ-080 Logo pada kop surat", () => {
  for (const [label, logos] of [
    ["the logo of the region", [REGION_LOGO]],
    ["the logo of the institution", [OWN_LOGO]],
    ["both logos", [REGION_LOGO, OWN_LOGO]]
  ] as const) {
    test(`TST-080-1, TST-080-2, TST-080-8 a letter with ${label}: each at its side, at most 22 mm, the names in the middle`, async ({
      page
    }) => {
      await page.setViewportSize({ width: PRINTED_WIDTH, height: 900 });
      await page.emulateMedia({ media: "print" });
      await openLetter(page, {
        ...ST,
        // As long as the name of a government gets, on one line beside both logos.
        letterheadLines: [
          "Pemerintah Kabupaten Contoh Nama Panjang",
          ...ST.letterheadLines.slice(1)
        ],
        logos
      });

      const names = (await page.locator(".letterhead .names").boundingBox())!;
      const line = (await page.locator(".names p").first().boundingBox())!;

      expect(names.x + names.width / 2).toBeCloseTo(PRINTED_WIDTH / 2, 0);
      expect(line.height).toBeLessThan(2 * 12 * (96 / 72));
      await expect(page.getByRole("img")).toHaveCount(logos.length);

      for (const { side, alt } of logos) {
        const logo = page.getByRole("img", { name: alt, exact: true });
        const box = (await logo.boundingBox())!;

        // Loaded and drawn under the policy, not only present.
        expect(
          await logo.evaluate(
            (image) => (image as HTMLImageElement).naturalWidth
          )
        ).toBeGreaterThan(0);
        await expect(logo).toHaveCSS("object-fit", "contain");
        expect(box.width).toBeCloseTo(22 * MM, 0);
        expect(box.height).toBeCloseTo(22 * MM, 0);

        if (side === "left") {
          expect(box.x).toBeCloseTo(0, 0);
          expect(box.x + box.width).toBeLessThan(names.x);
        } else {
          expect(box.x).toBeGreaterThan(names.x + names.width);
          expect(box.x + box.width).toBeCloseTo(PRINTED_WIDTH, 0);
        }
      }

      // The offices under the government stay bold, the address does not.
      await expect(page.locator(".names p")).toHaveCount(5);
      expect(
        await page
          .locator(".names p")
          .evaluateAll((lines) =>
            lines.map((text) => getComputedStyle(text).fontWeight)
          )
      ).toEqual(["400", "700", "700", "400", "400"]);
    });
  }

  test("logos take no page more: an ST with four executors is one page, an SPD two", async ({
    page
  }) => {
    const logos = [REGION_LOGO, OWN_LOGO];

    await openLetter(page, { ...ST, logos });
    expect(await pagesOf(page)).toBe(1);
    await page.unrouteAll();
    await openLetter(page, { ...SPD, destinations: places(4), logos });
    expect(await pagesOf(page)).toBe(2);
  });
});
