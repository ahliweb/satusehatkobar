/**
 * Issuing a document, with no database in it (REQ-023, REQ-025, REQ-026, REQ-049,
 * REQ-050; ALG-004; contract `IssueWrite`): the request, the number text, the date
 * as a letter writes it, and the snapshot built from the template blocks and the
 * facts. Plus the print form's changes of S1/19: the stylesheet link, the table head,
 * the back sheet, the bold line and the revoked mark.
 */
import { describe, expect, test } from "bun:test";

import {
  DEFAULT_NUMBER_PATTERNS,
  DOCUMENT_TITLES,
  MAX_INITIALS,
  buildDocumentSnapshot,
  formatDocumentNumber,
  formatLongDate,
  validateIssueWrite,
  type SnapshotFacts
} from "../src/modules/ssk/domain/document-issue";
import {
  PRINT_STYLESHEET_PATH,
  renderDocumentHtml
} from "../src/modules/ssk/domain/document-print";

const facts: SnapshotFacts = {
  documentType: "st",
  number: "CONTOH/001/DNS/2027",
  datedOn: "2027-02-03",
  letterheadLines: [
    "Pemerintah Kabupaten Contoh",
    "Dinas Kesehatan",
    "Puskesmas Contoh"
  ],
  place: null,
  unitName: "Puskesmas Contoh",
  unitAddress: "Jalan Contoh 1",
  unitContact: "Telepon 000",
  taskText: "Melakukan supervisi.",
  basisText: "Surat Contoh nomor CONTOH/001.",
  startsOn: "2027-02-10",
  endsOn: "2027-02-12",
  seat: null,
  members: [
    {
      sortNo: 1,
      name: "Pegawai Contoh 01",
      rankGrade: "Penata (III/c)",
      employeeNumber: "••••••••••••••0001",
      positionTitle: "Pengelola Program Contoh",
      travelClass: "C"
    },
    {
      sortNo: 2,
      name: "Pegawai Contoh 02",
      rankGrade: null,
      employeeNumber: null,
      positionTitle: "Pengelola Program Contoh",
      travelClass: null
    }
  ],
  destinations: [
    {
      placeText: "Puskesmas Contoh 1",
      arriveOn: "2027-02-10",
      leaveOn: "2027-02-11"
    },
    {
      placeText: "Puskesmas Contoh 2",
      arriveOn: "2027-02-11",
      leaveOn: "2027-02-12"
    }
  ],
  signer: {
    name: "Pejabat Contoh 01",
    title: "Kepala Dinas Kesehatan",
    rank: "Pembina (IV/a)",
    employeeNumber: "990000000000000099"
  },
  initials: ["Sekretaris", "Kepala Bidang", "Kepala Seksi", "Staf", "Lebih"]
};

type Block = {
  kind: string;
  text?: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
  strong?: number;
};

function blocksOf(snapshot: unknown): Block[] {
  return (snapshot as { blocks: Block[] }).blocks;
}

describe("the request of sskDocumentIssue", () => {
  test("a day and a version are accepted, nothing else", () => {
    expect(
      validateIssueWrite({ datedOn: "2027-02-03", rowVersion: 4 })
    ).toEqual({
      valid: true,
      value: { datedOn: "2027-02-03", rowVersion: 4 }
    });
  });

  test("every defect is named by its field", () => {
    const fields = (raw: unknown) => {
      const result = validateIssueWrite(raw);

      return result.valid ? [] : result.errors.map((error) => error.field);
    };

    expect(fields(null)).toEqual(["body"]);
    expect(fields([])).toEqual(["body"]);
    expect(fields({})).toEqual(["datedOn", "rowVersion"]);
    expect(fields({ datedOn: "2027-02-30", rowVersion: 1 })).toEqual([
      "datedOn"
    ]);
    expect(fields({ datedOn: "03-02-2027", rowVersion: 1 })).toEqual([
      "datedOn"
    ]);
    expect(fields({ datedOn: "2027-02-03", rowVersion: 0 })).toEqual([
      "rowVersion"
    ]);
    expect(fields({ datedOn: "2027-02-03", rowVersion: 1.5 })).toEqual([
      "rowVersion"
    ]);
    expect(fields({ datedOn: "2027-02-03", rowVersion: "1" })).toEqual([
      "rowVersion"
    ]);
    expect(
      fields({
        datedOn: "2027-02-03",
        rowVersion: 1,
        number: "X",
        status: "issued"
      })
    ).toEqual(["number", "status"]);
  });
});

describe("the number text (OD-03 is open: samples only)", () => {
  test("the sample patterns start with CONTOH and the travel order carries its kind", () => {
    expect(DEFAULT_NUMBER_PATTERNS.st.startsWith("CONTOH/")).toBe(true);
    expect(DEFAULT_NUMBER_PATTERNS.spd.startsWith("CONTOH/")).toBe(true);
    expect(DEFAULT_NUMBER_PATTERNS.spd).toContain("SPD");
  });

  test("the counter is zero padded to three digits and grows past them", () => {
    const parts = { unit: "DNS", year: 2027 };

    expect(
      formatDocumentNumber(DEFAULT_NUMBER_PATTERNS.st, { seq: 7, ...parts })
    ).toBe("CONTOH/007/DNS/2027");
    expect(
      formatDocumentNumber(DEFAULT_NUMBER_PATTERNS.spd, { seq: 1234, ...parts })
    ).toBe("CONTOH/SPD/1234/DNS/2027");
  });

  test("the ST and the SPD of one unit, year and counter never write the same text", () => {
    const parts = { seq: 1, unit: "DNS", year: 2027 };

    expect(formatDocumentNumber(DEFAULT_NUMBER_PATTERNS.st, parts)).not.toBe(
      formatDocumentNumber(DEFAULT_NUMBER_PATTERNS.spd, parts)
    );
  });
});

describe("dates as a letter writes them", () => {
  test("a day is written in Indonesian, a non-day is returned as it is", () => {
    expect(formatLongDate("2027-02-03")).toBe("3 Februari 2027");
    expect(formatLongDate("2027-12-31")).toBe("31 Desember 2027");
    expect(formatLongDate("not a day")).toBe("not a day");
  });
});

describe("the snapshot (REQ-025, REQ-026, REQ-049)", () => {
  const st = [
    { kind: "letterhead" },
    { kind: "heading" },
    { kind: "field", placeholder: "document.number" },
    { kind: "field", placeholder: "document.place" },
    { kind: "text", text: "Dengan ini menugaskan:" },
    { kind: "members" },
    { kind: "destinations" },
    { kind: "initials" },
    { kind: "signature" }
  ];

  test("the letterhead names every office, the institution in bold, then the address and contact", () => {
    const snapshot = buildDocumentSnapshot(st, facts) as Record<
      string,
      unknown
    >;
    const letterhead = blocksOf(snapshot)[0]!;

    expect(snapshot).toMatchObject({
      v: 1,
      documentType: "st",
      title: DOCUMENT_TITLES.st,
      number: facts.number
    });
    expect(letterhead.lines).toEqual([
      "Pemerintah Kabupaten Contoh",
      "Dinas Kesehatan",
      "Puskesmas Contoh",
      "Jalan Contoh 1",
      "Telepon 000"
    ]);
    expect(letterhead.strong).toBe(2);
  });

  test("an empty value is left out rather than printed as an empty line", () => {
    const blocks = blocksOf(buildDocumentSnapshot(st, facts));

    // document.place has no data source yet: no empty block.
    expect(blocks.map((block) => block.kind)).toEqual([
      "letterhead",
      "heading",
      "text",
      "text",
      "members",
      "destinations",
      "initials",
      "signature"
    ]);
    expect(blocks[2]!.text).toBe(facts.number);
    expect(
      blocksOf(
        buildDocumentSnapshot([{ kind: "letterhead" }], {
          ...facts,
          letterheadLines: [],
          unitAddress: null,
          unitContact: null
        })
      )
    ).toEqual([]);
  });

  test("the members of an ST are numbered, with the rank and number of the employee", () => {
    const members = blocksOf(buildDocumentSnapshot(st, facts)).find(
      (block) => block.kind === "members"
    )!;

    expect(members.head).toEqual([
      "No",
      "Nama",
      "Pangkat/Golongan",
      "NIP",
      "Jabatan"
    ]);
    expect(members.rows![0]).toEqual([
      "1",
      "Pegawai Contoh 01",
      "Penata (III/c)",
      "••••••••••••••0001",
      "Pengelola Program Contoh"
    ]);
    expect(members.rows![1]![2]).toBe("");
  });

  test("an SPD names one person with the cost class, no rank for the signer, and a back sheet that closes at the seat", () => {
    const spd = buildDocumentSnapshot(
      [
        { kind: "members" },
        { kind: "field", placeholder: "signer.rank" },
        { kind: "signature" },
        { kind: "itinerary" }
      ],
      { ...facts, documentType: "spd", members: [facts.members[0]!] }
    );
    const blocks = blocksOf(spd);

    expect(blocks[0]!.head).toEqual([
      "Nama",
      "Pangkat/Golongan",
      "NIP",
      "Jabatan",
      "Tingkat biaya"
    ]);
    expect(blocks[0]!.rows![0]![4]).toBe("C");
    // The SPD form does not print the rank of the signer (ALG-009 item 4).
    expect(blocks.map((block) => block.kind)).toEqual([
      "members",
      "signature",
      "itinerary"
    ]);
    expect(blocks[1]!.lines).not.toContain("Pembina (IV/a)");

    const sheet = blocks[2]!;

    expect(sheet.head).toEqual([
      "No",
      "Tempat",
      "Tiba (tanggal, nama, NIP)",
      "Berangkat (tanggal, nama, NIP)"
    ]);
    expect(sheet.rows!.map((row) => row[1])).toEqual([
      "Puskesmas Contoh",
      "Puskesmas Contoh 1",
      "Puskesmas Contoh 2",
      "Puskesmas Contoh"
    ]);
    // The officials at each place write the dates and names by hand.
    expect(sheet.rows!.every((row) => row[2] === "" && row[3] === "")).toBe(
      true
    );
  });

  test("no more than three initials are printed, and none when there is nobody below the signer", () => {
    const initials = (value: readonly string[]) =>
      blocksOf(
        buildDocumentSnapshot([{ kind: "initials" }], {
          ...facts,
          initials: value
        })
      );

    expect(MAX_INITIALS).toBe(3);
    expect(initials(facts.initials)[0]!.lines).toEqual([
      "Paraf:",
      "Sekretaris",
      "Kepala Bidang",
      "Kepala Seksi"
    ]);
    expect(initials([])).toEqual([]);
  });

  test("the signature carries the place and date, the title, the name and the employee number", () => {
    const signature = (place: string | null) =>
      blocksOf(
        buildDocumentSnapshot([{ kind: "signature" }], { ...facts, place })
      )[0]!.lines;

    expect(signature(null)).toEqual([
      "3 Februari 2027",
      "Kepala Dinas Kesehatan",
      "",
      "",
      "Pejabat Contoh 01",
      "Pembina (IV/a)",
      "NIP 990000000000000099"
    ]);
    expect(signature("Contoh Kota")![0]).toBe("Contoh Kota, 3 Februari 2027");
  });

  test("the same facts always give the same snapshot, and an unknown block or placeholder gives nothing", () => {
    expect(JSON.stringify(buildDocumentSnapshot(st, facts))).toBe(
      JSON.stringify(buildDocumentSnapshot(st, facts))
    );
    expect(
      blocksOf(
        buildDocumentSnapshot(
          [{ kind: "mystery" }, { kind: "field", placeholder: "nothing.here" }],
          facts
        )
      )
    ).toEqual([]);
  });
});

describe("the print form of an issued document", () => {
  test("a stylesheet is linked, never inlined, and no script is carried", () => {
    const html = renderDocumentHtml({
      v: 1,
      title: "ST",
      number: "CONTOH/001",
      blocks: []
    });

    expect(PRINT_STYLESHEET_PATH).toBe("/css/ssk-print.css");
    expect(html).toContain(
      `<link rel="stylesheet" href="${PRINT_STYLESHEET_PATH}">`
    );
    expect(html).not.toContain("<style");
    expect(html).not.toContain("<script");
  });

  test("a table head is drawn, the back sheet is marked, and the bold line is bold", () => {
    const html = renderDocumentHtml({
      v: 1,
      title: "SPD",
      number: "CONTOH/SPD/001",
      blocks: [
        {
          kind: "letterhead",
          lines: ["Dinas <Contoh>", "Puskesmas Contoh"],
          strong: 1
        },
        {
          kind: "members",
          head: ["Nama", "NIP"],
          rows: [["Pegawai Contoh 01", "990001"]]
        },
        {
          kind: "itinerary",
          head: ["No", "Tempat"],
          rows: [["1", "Puskesmas Contoh"]]
        }
      ]
    });

    expect(html).toContain("<p>Dinas &lt;Contoh&gt;</p>");
    expect(html).toContain("<p><strong>Puskesmas Contoh</strong></p>");
    expect(html).toContain("<thead><tr><th>Nama</th><th>NIP</th></tr></thead>");
    expect(html).toContain('<table class="back-sheet">');
    expect(html.match(/class="back-sheet"/g)).toHaveLength(1);
  });

  test("a bold index that is not a line, or not an integer, bolds nothing", () => {
    const html = renderDocumentHtml({
      v: 1,
      blocks: [
        { kind: "letterhead", lines: ["A", "B"], strong: 5 },
        { kind: "letterhead", lines: ["C"], strong: 0.5 }
      ]
    });

    expect(html).not.toContain("<strong>");
  });

  test("a revoked document says DICABUT in a banner and in its class; an issued one does not", () => {
    const snapshot = { v: 1, title: "ST", number: "CONTOH/001", blocks: [] };
    const revoked = renderDocumentHtml(snapshot, { revoked: true });

    expect(revoked).toContain("DICABUT");
    expect(revoked).toContain('class="revoked"');
    expect(renderDocumentHtml(snapshot)).not.toContain("DICABUT");
    expect(renderDocumentHtml(snapshot, { revoked: false })).not.toContain(
      "DICABUT"
    );
  });
});
