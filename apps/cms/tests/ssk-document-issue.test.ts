/**
 * Issuing a document, with no database in it (REQ-023, REQ-025, REQ-026, REQ-049,
 * REQ-050; ALG-004; contract `IssueWrite`): the request, the number text, the date
 * as a letter writes it, and the snapshot built from the template blocks and the
 * facts, the fixed forms of Lampiran I included (ALG-009). Plus the print form: the
 * stylesheet link, the tables, the back sheet, the bold line and the revoked mark.
 */
import { describe, expect, test } from "bun:test";

import {
  DEFAULT_NUMBER_PATTERNS,
  DOCUMENT_TITLES,
  MAX_INITIALS,
  buildDocumentSnapshot,
  formatDocumentNumber,
  validateIssueWrite,
  type SnapshotFacts
} from "../src/modules/ssk/domain/document-issue";
import {
  PRINT_CONTENT_POLICY,
  PRINT_STYLESHEET_PATH,
  logosNamedBy,
  renderDocumentHtml
} from "../src/modules/ssk/domain/document-print";
import {
  BACK_SHEET_DESTINATIONS,
  BLANK,
  dayCount,
  formatDayRange,
  formatLongDate
} from "../src/modules/ssk/domain/letter-forms";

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
  logos: [],
  institutionName: "Puskesmas Contoh",
  title: "Supervisi program contoh",
  taskText: "Melakukan supervisi.",
  basisText: "Surat Contoh nomor CONTOH/001.",
  agenda: null,
  startsOn: "2027-02-10",
  endsOn: "2027-02-12",
  seat: null,
  transportMode: null,
  dutyLetterNumber: null,
  members: [
    {
      sortNo: 1,
      name: "Pegawai Contoh 01",
      rankGrade: "Penata (III/c)",
      employeeNumber: "••••••••••••••0001",
      positionTitle: "Pengelola Program Contoh",
      travelClass: "C",
      unitName: "Puskesmas Contoh",
      institutionName: "Puskesmas Contoh",
      budgetCodes: []
    },
    {
      sortNo: 2,
      name: "Pegawai Contoh 02",
      rankGrade: null,
      employeeNumber: null,
      positionTitle: "Pengelola Program Contoh",
      travelClass: null,
      unitName: "Puskesmas Contoh",
      institutionName: "Puskesmas Contoh",
      budgetCodes: []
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
    office: "Kepala Dinas Kesehatan",
    rank: "Pembina (IV/a)",
    positionRecorded: true,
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

/** The logos that a letter of a health centre names: the region's and its own. */
const REGION_LOGO = {
  side: "left",
  id: "a2510000-0000-4000-8000-000000000001",
  sha256: "a".repeat(64),
  alt: "Logo daerah"
} as const;
const OWN_LOGO = {
  side: "right",
  id: "a2510000-0000-4000-8000-000000000002",
  sha256: "b".repeat(64),
  alt: "Logo Puskesmas <Contoh>"
} as const;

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

  test("two days are written once where they share a month, and counted with both ends", () => {
    expect(formatDayRange("2027-02-10", "2027-02-10")).toBe("10 Februari 2027");
    expect(formatDayRange("2027-02-10", "2027-02-12")).toBe(
      "10 sampai 12 Februari 2027"
    );
    expect(formatDayRange("2027-12-30", "2028-01-02")).toBe(
      "30 Desember 2027 sampai 2 Januari 2028"
    );
    expect(dayCount("2027-02-10", "2027-02-10")).toBe(1);
    expect(dayCount("2027-02-10", "2027-02-12")).toBe(3);
    // 2028 is a leap year.
    expect(dayCount("2028-02-28", "2028-03-01")).toBe(3);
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

  test("REQ-080: the letterhead names its logos, and is what it was when there is none", () => {
    const letterhead = (logos: SnapshotFacts["logos"]) =>
      blocksOf(
        buildDocumentSnapshot([{ kind: "letterhead" }], { ...facts, logos })
      );
    const before = {
      kind: "letterhead",
      lines: [
        "Pemerintah Kabupaten Contoh",
        "Dinas Kesehatan",
        "Puskesmas Contoh",
        "Jalan Contoh 1",
        "Telepon 000"
      ],
      strong: 2
    };

    expect(letterhead([])).toStrictEqual([before]);
    expect(letterhead([REGION_LOGO, OWN_LOGO])).toStrictEqual([
      { ...before, logos: [REGION_LOGO, OWN_LOGO] }
    ] as unknown as Block[]);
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

  test("an SPD names one person with the cost class and prints no rank for the signer", () => {
    const spd = buildDocumentSnapshot(
      [
        { kind: "members" },
        { kind: "field", placeholder: "signer.rank" },
        { kind: "signature" }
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
    expect(blocks.map((block) => block.kind)).toEqual(["members", "signature"]);
    expect(blocks[1]!.lines).not.toContain("Pembina (IV/a)");
  });

  test("an itinerary on a duty letter is one table that closes at the seat", () => {
    const blocks = blocksOf(
      buildDocumentSnapshot([{ kind: "itinerary" }], facts)
    );
    const sheet = blocks[0]!;

    expect(blocks).toHaveLength(1);
    expect(sheet.kind).toBe("itinerary");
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
      "Paraf hierarki",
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

    // The place has no source yet: dots, to be filled in by hand.
    expect(signature(null)).toEqual([
      "...................., 3 Februari 2027",
      "Kepala Dinas Kesehatan,",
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

describe("the body of a duty letter (REQ-049, ALG-009 item 8)", () => {
  const body = (over: Partial<SnapshotFacts> = {}): Block[] =>
    blocksOf(
      buildDocumentSnapshot([{ kind: "duty_form" }], { ...facts, ...over })
    );
  const clause = (blocks: Block[], label: string): string[] =>
    blocks.find((block) => block.text === label)!.lines!;

  test("the number, Dasar, MEMERINTAHKAN, Kepada and Untuk, in that order", () => {
    expect(body()).toEqual([
      {
        kind: "title",
        text: "SURAT TUGAS",
        lines: ["NOMOR CONTOH/001/DNS/2027"]
      },
      {
        kind: "clause",
        text: "Dasar",
        lines: ["Surat Contoh nomor CONTOH/001."]
      },
      { kind: "command", text: "MEMERINTAHKAN:" },
      {
        kind: "people",
        text: "Kepada",
        head: ["Nama", "Pangkat/gol", "NIP", "Jabatan"],
        rows: [
          [
            "Pegawai Contoh 01",
            "Penata (III/c)",
            "••••••••••••••0001",
            "Pengelola Program Contoh"
          ],
          // No position is recorded: the rank is unknown, so it is not a dash.
          ["Pegawai Contoh 02", BLANK, "-", "Pengelola Program Contoh"]
        ]
      },
      {
        kind: "clause",
        text: "Untuk",
        lines: [
          "Supervisi program contoh. Melakukan supervisi.",
          "Tempat: Puskesmas Contoh 1; Puskesmas Contoh 2.",
          "Waktu: 10 sampai 12 Februari 2027 (3 hari)."
        ]
      }
    ]);
  });

  test("a recorded position without a rank prints a dash", () => {
    const people = body({
      members: [{ ...facts.members[0]!, rankGrade: null }]
    }).find((block) => block.kind === "people")!;

    expect(people.rows![0]![1]).toBe("-");
  });

  test("without a written basis the agenda is the basis, and without an agenda the line stays open", () => {
    expect(
      clause(
        body({
          basisText: null,
          agenda: {
            title: "Lokakarya mini contoh",
            startsOn: "2027-02-10",
            endsOn: "2027-02-11"
          }
        }),
        "Dasar"
      )
    ).toEqual(["Agenda Lokakarya mini contoh, 10 sampai 11 Februari 2027"]);
    expect(clause(body({ basisText: null }), "Dasar")).toEqual([BLANK]);
  });

  test("a task that repeats the title, a place visited twice and a single day are each written once", () => {
    const untuk = clause(
      body({
        taskText: facts.title,
        endsOn: facts.startsOn,
        destinations: [facts.destinations[0]!, facts.destinations[0]!]
      }),
      "Untuk"
    );

    expect(untuk).toEqual([
      "Supervisi program contoh.",
      "Tempat: Puskesmas Contoh 1.",
      "Waktu: 10 Februari 2027 (1 hari)."
    ]);
  });
});

describe("the travel order (REQ-049, ALG-009 items 6, 9, 10 and 11)", () => {
  const travel: SnapshotFacts = {
    ...facts,
    documentType: "spd",
    number: "CONTOH/SPD/001/DNS/2027",
    seat: "Kantor Contoh",
    transportMode: "Mobil dinas",
    dutyLetterNumber: "CONTOH/001/DNS/2027",
    members: [
      {
        ...facts.members[0]!,
        unitName: "Pustu Contoh",
        budgetCodes: ["CONTOH.5.1.02.04", "CONTOH.5.1.02.05"]
      }
    ],
    signer: {
      name: "Pejabat Contoh 02",
      title: "Plh. Pejabat Pembuat Komitmen",
      office: "Pejabat Pembuat Komitmen",
      rank: null,
      positionRecorded: true,
      employeeNumber: "990000000000000088"
    }
  };
  const front = (over: Partial<SnapshotFacts> = {}): Block[] =>
    blocksOf(
      buildDocumentSnapshot([{ kind: "travel_form" }], { ...travel, ...over })
    );
  const back = (over: Partial<SnapshotFacts> = {}): Block[] =>
    blocksOf(
      buildDocumentSnapshot([{ kind: "itinerary" }], { ...travel, ...over })
    );
  const stops = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      placeText: `Balai Desa Contoh ${index + 1}`,
      arriveOn: "2027-02-10",
      leaveOn: "2027-02-10"
    }));

  test("the front has the three codes, the title and the ten numbered rows", () => {
    const [codes, title, form, note] = front();

    expect(codes!.rows).toEqual([
      ["Lembar ke", BLANK],
      ["Kode No.", BLANK],
      ["Nomor", "CONTOH/SPD/001/DNS/2027"]
    ]);
    expect(title).toEqual({
      kind: "heading",
      text: "SURAT PERJALANAN DINAS (SPD)"
    });
    expect(form!.rows).toEqual([
      // The office that is replaced, without "Plh.", and the person who signs.
      ["1", "Pejabat Pembuat Komitmen", "Pejabat Contoh 02"],
      [
        "2",
        "Nama/NIP pegawai yang melaksanakan perjalanan dinas",
        "Pegawai Contoh 01\nNIP ••••••••••••••0001"
      ],
      ["3", "a. Pangkat dan golongan", "a. Penata (III/c)"],
      [
        "",
        "b. Jabatan/instansi",
        "b. Pengelola Program Contoh, Puskesmas Contoh"
      ],
      ["", "c. Tingkat biaya perjalanan dinas", "c. C"],
      ["4", "Maksud perjalanan dinas", "Supervisi program contoh"],
      ["5", "Alat angkut yang dipergunakan", "Mobil dinas"],
      ["6", "a. Tempat berangkat", "a. Kantor Contoh"],
      ["", "b. Tempat tujuan", "b. Puskesmas Contoh 1; Puskesmas Contoh 2"],
      ["7", "a. Lamanya perjalanan dinas", "a. 3 hari"],
      ["", "b. Tanggal berangkat", "b. 10 Februari 2027"],
      [
        "",
        "c. Tanggal harus kembali/tiba di tempat baru *)",
        "c. 12 Februari 2027"
      ],
      ["8", "Pengikut: nama", "Tanggal lahir", "Keterangan"],
      ["", "1.", "", ""],
      ["9", "Pembebanan anggaran", ""],
      ["", "a. Instansi", "a. Puskesmas Contoh"],
      ["", "b. Akun", "b. CONTOH.5.1.02.04, CONTOH.5.1.02.05"],
      ["10", "Keterangan lain-lain", "Surat Tugas Nomor CONTOH/001/DNS/2027"]
    ]);
    expect(note!.text).toBe("*) coret yang tidak perlu");
  });

  test("a value nobody recorded is dots to fill in, never a guess", () => {
    const rows = front({
      seat: null,
      transportMode: null,
      dutyLetterNumber: null,
      members: [
        {
          ...travel.members[0]!,
          rankGrade: null,
          travelClass: null,
          institutionName: null,
          budgetCodes: []
        }
      ]
    })[2]!.rows!;
    const value = (label: string): string =>
      rows.find((row) => row[1] === label)![2]!;

    expect(value("a. Pangkat dan golongan")).toBe(`a. ${BLANK}`);
    expect(value("c. Tingkat biaya perjalanan dinas")).toBe(`c. ${BLANK}`);
    expect(value("Alat angkut yang dipergunakan")).toBe(BLANK);
    expect(value("a. Tempat berangkat")).toBe(`a. ${BLANK}`);
    expect(value("b. Akun")).toBe(`b. ${BLANK}`);
    expect(value("Keterangan lain-lain")).toBe(`Surat Tugas Nomor ${BLANK}`);
    // A round submitted before the institution was kept names the unit.
    expect(value("b. Jabatan/instansi")).toBe(
      "b. Pengelola Program Contoh, Pustu Contoh"
    );
  });

  test("an SPD without an executor has no form", () => {
    expect(front({ members: [] })).toEqual([]);
  });

  test("the back has parts I to VI in order, from the seat and back to it, then VII, VIII and the issuer", () => {
    const [legs, remarks, signature, ...rest] = back();
    const boxes = legs!.rows!;

    expect(rest).toEqual([]);
    expect(legs!.kind).toBe("legs");
    // Six parts, arrival left and departure right; part I only departs.
    expect(boxes).toHaveLength(12);
    expect(boxes[0]).toEqual([]);
    expect(boxes[1]).toEqual([
      "I.",
      "Berangkat dari (tempat kedudukan)",
      "Kantor Contoh",
      "Ke",
      "Puskesmas Contoh 1",
      "Pada tanggal",
      BLANK,
      "Kepala",
      BLANK
    ]);

    const arrival = (part: number) => boxes[2 * part - 2]!;
    const departure = (part: number) => boxes[2 * part - 1]!;

    expect([2, 3, 4, 5, 6].map((part) => arrival(part)[0])).toEqual([
      "II.",
      "III.",
      "IV.",
      "V.",
      "VI."
    ]);
    expect([2, 3, 4, 5, 6].map((part) => arrival(part)[2])).toEqual([
      "Puskesmas Contoh 1",
      "Puskesmas Contoh 2",
      "Kantor Contoh",
      BLANK,
      BLANK
    ]);
    // [departs from, to]
    expect(
      [2, 3, 4, 5, 6].map((part) => [departure(part)[2], departure(part)[4]])
    ).toEqual([
      ["Puskesmas Contoh 1", "Puskesmas Contoh 2"],
      ["Puskesmas Contoh 2", "Kantor Contoh"],
      [BLANK, BLANK],
      [BLANK, BLANK],
      [BLANK, BLANK]
    ]);

    expect(remarks!.lines![0]).toBe("VII. Catatan lain-lain");
    expect(remarks!.lines![1]).toStartWith(
      "VIII. PERHATIAN: PPK yang menerbitkan SPD, "
    );
    // The place and the date are on the front; the title keeps its "Plh.".
    expect(signature!.lines).toEqual([
      "Plh. Pejabat Pembuat Komitmen,",
      "",
      "",
      "Pejabat Contoh 02",
      "NIP 990000000000000088"
    ]);
  });

  test("four destinations fill the six parts; a fifth makes it a table that loses no place", () => {
    const four = back({ destinations: stops(BACK_SHEET_DESTINATIONS) })[0]!;

    expect(four.kind).toBe("legs");
    expect(four.rows![10]![2]).toBe("Kantor Contoh");
    expect(JSON.stringify(four.rows)).toContain("Balai Desa Contoh 4");

    const five = back({ destinations: stops(BACK_SHEET_DESTINATIONS + 1) });

    expect(five.map((block) => block.kind)).toEqual([
      "itinerary",
      "remarks",
      "signature"
    ]);
    expect(five[0]!.rows!.map((row) => row[1])).toEqual([
      "Kantor Contoh",
      ...stops(5).map((stop) => stop.placeText),
      "Kantor Contoh"
    ]);
  });

  test("another issuer is named in part VIII and in row 1 (OD-04)", () => {
    const signer = {
      ...travel.signer,
      title: "Kuasa Pengguna Anggaran",
      office: "Kuasa Pengguna Anggaran"
    };

    expect(back({ signer })[1]!.lines![1]).toStartWith(
      "VIII. PERHATIAN: Kuasa Pengguna Anggaran yang menerbitkan SPD, "
    );
    expect(front({ signer })[2]!.rows![0]![1]).toBe("Kuasa Pengguna Anggaran");
  });
});

describe("the closing of a letter (ALG-009 items 4 and 11)", () => {
  const closing = (over: Partial<SnapshotFacts>): string[] =>
    blocksOf(
      buildDocumentSnapshot([{ kind: "signature" }], { ...facts, ...over })
    )[0]!.lines!;

  test("the rank of a duty letter's signer: written, open when no position is recorded, absent when there is none", () => {
    const signer = { ...facts.signer, rank: null };

    expect(closing({})).toContain("Pembina (IV/a)");
    expect(
      closing({ signer: { ...signer, positionRecorded: false } }).slice(-3)
    ).toEqual(["Pejabat Contoh 01", BLANK, "NIP 990000000000000099"]);
    expect(closing({ signer }).slice(-2)).toEqual([
      "Pejabat Contoh 01",
      "NIP 990000000000000099"
    ]);
  });

  test("a travel order writes where and when on two lines", () => {
    expect(closing({ documentType: "spd" }).slice(0, 3)).toEqual([
      `Dikeluarkan di ${BLANK}`,
      "Tanggal 3 Februari 2027",
      "Kepala Dinas Kesehatan,"
    ]);
  });
});

describe("a template published before the fixed forms (REQ-029, REQ-049)", () => {
  const print = (over: Partial<SnapshotFacts>): Block[] =>
    blocksOf(
      buildDocumentSnapshot(
        [
          { kind: "letterhead" },
          { kind: "heading" },
          { kind: "members" },
          { kind: "initials" },
          { kind: "signature" },
          { kind: "itinerary" }
        ],
        { ...facts, ...over }
      )
    );

  test("a new letter has no numbered form, and each of its blocks has its present shape", () => {
    const duty = print({});
    const travel = print({ documentType: "spd" });

    expect(duty.map((block) => block.kind)).toEqual([
      "letterhead",
      "heading",
      "members",
      "initials",
      "signature",
      "itinerary"
    ]);
    expect(travel.map((block) => block.kind)).toEqual([
      "letterhead",
      "heading",
      "members",
      "initials",
      "signature",
      "legs",
      "remarks",
      "signature"
    ]);
    expect(travel[3]!.lines![0]).toBe("Paraf hierarki");
    expect(travel[4]!.lines!.slice(0, 2)).toEqual([
      `Dikeluarkan di ${BLANK}`,
      "Tanggal 3 Februari 2027"
    ]);
  });
});

describe("the print form of an issued document", () => {
  test("the ten rows are one table: a number spans its rows and each label is a row head", () => {
    const html = renderDocumentHtml({
      v: 1,
      blocks: [
        {
          kind: "form",
          rows: [
            ["7", "a. Lamanya perjalanan dinas", "a. 3 hari"],
            ["", "b. Tanggal berangkat", "b. 10 Februari 2027"],
            ["8", "Pengikut: nama", "Tanggal lahir", "Keterangan"],
            ["", "1.", "", ""]
          ]
        }
      ]
    });

    expect(html).toContain('<td class="no" rowspan="2">7</td>');
    expect(html).toContain(
      '<th scope="row">a. Lamanya perjalanan dinas</th><td colspan="2">a. 3 hari</td>'
    );
    expect(html).toContain(
      '<th scope="row">Pengikut: nama</th><td>Tanggal lahir</td><td>Keterangan</td>'
    );
    // A column header here would be announced with every row below it.
    expect(html).not.toContain('scope="col"');
    expect(html).toContain(
      '<tr><th scope="row">1.</th><td></td><td></td></tr>'
    );
  });

  test("every word of the fixed forms is escaped", () => {
    const evil = "<img src=x onerror=alert(1)>";
    const html = renderDocumentHtml({
      v: 1,
      title: evil,
      blocks: [
        { kind: "letterhead", lines: [evil, evil], strong: 0 },
        { kind: "title", text: evil, lines: [evil] },
        { kind: "clause", text: evil, lines: [evil] },
        { kind: "clause", text: evil, lines: [evil, evil] },
        { kind: "command", text: evil },
        { kind: "people", text: evil, head: [evil], rows: [[evil]] },
        { kind: "codes", rows: [[evil, evil]] },
        {
          kind: "form",
          rows: [
            [evil, evil, evil],
            [evil, evil, evil, evil]
          ]
        },
        { kind: "note", text: evil },
        { kind: "legs", rows: [[evil, evil, evil]], lines: [evil] },
        { kind: "remarks", lines: [evil] },
        { kind: "initials", lines: [evil, evil] },
        { kind: "signature", lines: [evil] }
      ]
    });

    expect(html).not.toContain("<img");
    // One per word above: the title twice, then each block's own.
    expect(html.match(/&lt;img src=x onerror=alert\(1\)&gt;/g)).toHaveLength(
      1 + 2 + 2 + 2 + 3 + 1 + 3 + 2 + 7 + 1 + 4 + 1 + 2 + 1
    );
  });

  test("a fixed form with a malformed content prints nothing of it and does not fail", () => {
    const html = renderDocumentHtml({
      v: 1,
      blocks: [
        "clause",
        ...["clause", "people", "codes", "form", "legs", "remarks"].map(
          (kind) => ({ kind, lines: [1], rows: [["x", 2]] })
        )
      ]
    });

    expect(html).not.toContain(">x<");
    expect(html).toEndWith("</body></html>");
  });

  test("initials and the signature that follows them share the foot; apart they do not", () => {
    const initials = {
      kind: "initials",
      lines: ["Paraf hierarki", "Sekretaris"]
    };
    const signature = { kind: "signature", lines: ["Kepala Contoh,"] };
    const text = { kind: "text", text: "Isi." };
    const html = (blocks: unknown[]) => renderDocumentHtml({ v: 1, blocks });

    expect(html([initials, signature])).toContain(
      '<div class="foot"><table class="initials"><caption>Paraf hierarki</caption><tbody><tr><th scope="row">Sekretaris</th><td></td></tr></tbody></table><section class="signature"><p>Kepala Contoh,</p></section></div>'
    );
    expect(html([signature, initials])).not.toContain('class="foot"');
    expect(html([initials, text, signature])).not.toContain('class="foot"');
  });

  test("REQ-025: a letter issued before the fixed forms prints the same words in the same order", () => {
    const words = (html: string): string[] =>
      html
        .replace(/^.*<body[^>]*>/s, "")
        .split(/<[^>]*>/)
        .filter((part) => part !== "");

    expect(
      words(
        renderDocumentHtml({
          v: 1,
          documentType: "spd",
          title: "SURAT PERJALANAN DINAS",
          number: "CONTOH/SPD/001/DNS/2026",
          blocks: [
            {
              kind: "letterhead",
              lines: ["Pemerintah Kabupaten Contoh", "Dinas", "Jalan Contoh 1"],
              strong: 1
            },
            { kind: "heading", text: "SURAT PERJALANAN DINAS" },
            { kind: "text", text: "CONTOH/SPD/001/DNS/2026" },
            {
              kind: "members",
              head: ["Nama", "NIP"],
              rows: [["Pegawai Contoh 01", "990001"]]
            },
            { kind: "initials", lines: ["Paraf:", "Sekretaris"] },
            {
              kind: "signature",
              lines: [
                "3 Februari 2026",
                "Kepala Dinas",
                "",
                "",
                "Pejabat Contoh"
              ]
            },
            {
              kind: "itinerary",
              head: ["No", "Tempat"],
              rows: [["1", "Puskesmas Contoh"]]
            }
          ]
        })
      )
    ).toEqual([
      "Pemerintah Kabupaten Contoh",
      "Dinas",
      "Jalan Contoh 1",
      "SURAT PERJALANAN DINAS",
      "CONTOH/SPD/001/DNS/2026",
      "Nama",
      "NIP",
      "Pegawai Contoh 01",
      "990001",
      "Paraf:",
      "Sekretaris",
      "3 Februari 2026",
      "Kepala Dinas",
      "Pejabat Contoh",
      "No",
      "Tempat",
      "1",
      "Puskesmas Contoh"
    ]);
  });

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

describe("the logos of a printed letterhead (REQ-080, ALG-009 item 13)", () => {
  const letter = (logos?: unknown) => ({
    v: 1,
    title: "ST",
    blocks: [
      {
        kind: "letterhead",
        lines: ["Dinas Kesehatan", "Puskesmas Contoh", "Jalan Contoh 1"],
        strong: 1,
        ...(logos === undefined ? {} : { logos })
      }
    ]
  });
  const pictures = new Map([
    [
      REGION_LOGO.id as string,
      {
        mediaType: "image/png" as const,
        content: Uint8Array.of(0x89, 0x50, 0x4e, 0x47)
      }
    ],
    [
      OWN_LOGO.id as string,
      {
        mediaType: "image/jpeg" as const,
        content: Uint8Array.of(0xff, 0xd8, 0xff)
      }
    ]
  ]);
  const print = (logos?: unknown, over = pictures) =>
    renderDocumentHtml(letter(logos), { pictures: over });
  const left =
    '<img class="left" alt="Logo daerah" src="data:image/png;base64,iVBORw==">';
  const right =
    '<img class="right" alt="Logo Puskesmas &lt;Contoh&gt;" src="data:image/jpeg;base64,/9j/">';
  const names =
    '<p>Dinas Kesehatan</p><p><strong>Puskesmas Contoh</strong></p><div class="contact"><p>Jalan Contoh 1</p></div>';
  const withLogos = (before: string, after: string) =>
    `<header class="letterhead logos">${before}<div class="names">${names}</div>${after}</header>`;

  test("the region is drawn at the left and the institution at the right, each with its alternative text, whatever their order", () => {
    expect(print([REGION_LOGO, OWN_LOGO])).toContain(withLogos(left, right));
    expect(print([OWN_LOGO, REGION_LOGO])).toContain(withLogos(left, right));
  });

  test("a letterhead with one logo keeps the names between the two sides", () => {
    expect(print([REGION_LOGO])).toContain(withLogos(left, ""));
    expect(print([OWN_LOGO])).toContain(withLogos("", right));
  });

  test("TST-080-7: without a logo the page is the same as before there were any", () => {
    const before = renderDocumentHtml(letter());

    expect(before).toContain(`<header class="letterhead">${names}</header>`);
    expect(print([])).toBe(before);
  });

  test("a logo whose picture cannot be read is named by its text, and no other picture takes its place", () => {
    const onlyOwn = new Map([...pictures].filter(([id]) => id === OWN_LOGO.id));

    expect(print([REGION_LOGO, OWN_LOGO], onlyOwn)).toContain(
      withLogos('<img class="left" alt="Logo daerah">', right)
    );
    expect(renderDocumentHtml(letter([REGION_LOGO]))).toContain(
      withLogos('<img class="left" alt="Logo daerah">', "")
    );
  });

  test("a malformed logo is skipped, neither drawn nor asked for", () => {
    const malformed = [
      "x",
      null,
      { ...REGION_LOGO, side: "top" },
      { ...REGION_LOGO, id: "x" },
      { ...REGION_LOGO, sha256: 1 },
      { ...REGION_LOGO, alt: null }
    ];
    const plain = renderDocumentHtml(letter());

    for (const logos of ["x", {}, malformed]) {
      expect(print(logos)).toBe(plain);
      expect(logosNamedBy(letter(logos))).toEqual([]);
    }

    expect(print([...malformed, OWN_LOGO])).toContain(withLogos("", right));
  });

  test("a letter asks for the pictures it names, by id and fingerprint", () => {
    expect(logosNamedBy(letter([REGION_LOGO, OWN_LOGO]))).toEqual([
      { id: REGION_LOGO.id, sha256: REGION_LOGO.sha256 },
      { id: OWN_LOGO.id, sha256: OWN_LOGO.sha256 }
    ]);

    for (const snapshot of [letter(), null, "x", { blocks: "x" }]) {
      expect(logosNamedBy(snapshot)).toEqual([]);
    }

    // Only a letterhead carries logos.
    expect(
      logosNamedBy({ blocks: [{ kind: "text", logos: [REGION_LOGO] }] })
    ).toEqual([]);
  });

  test("the page may show pictures that it carries itself, and load none", () => {
    expect(PRINT_CONTENT_POLICY.split("; ")).toEqual([
      "default-src 'none'",
      "style-src 'self'",
      "img-src data:",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'"
    ]);
  });
});
