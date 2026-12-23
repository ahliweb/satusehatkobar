/**
 * The fixed forms of a letter (REQ-049, ALG-009): the body of the duty letter (ST),
 * the front of the travel order (SPD) and its back sheet, as Lampiran I of the
 * regent's regulation 7/2025 lays them out (`docs/ssk/naskah-cetak.md`).
 *
 * Each function turns the facts of a letter into finished blocks: every word that is
 * printed, the labels included, is in the block and so in the frozen snapshot. The
 * renderer (`document-print.ts`) knows only where a block goes on the page.
 *
 * A value that has no source is printed as dots to be filled in by hand. It is never
 * guessed and never left out, because the form shows a place for it.
 *
 * Pure: no database, no clock.
 */
import type { SnapshotFacts, SnapshotMemberFacts } from "./document-issue";

/** A logo on a letterhead (ALG-009 item 13): which one it was, never the picture itself. */
export type SnapshotLogo = {
  side: "left" | "right";
  id: string;
  sha256: string;
  alt: string;
};

export type SnapshotBlock = {
  kind: string;
  text?: string;
  lines?: string[];
  head?: string[];
  rows?: string[][];
  strong?: number;
  logos?: SnapshotLogo[];
};

/** The place of a value that is filled in by hand. */
export const BLANK = "....................";

/** The official who issues a travel order when its template names no other (OD-04). */
export const DEFAULT_TRAVEL_ORDER_ISSUER = "Pejabat Pembuat Komitmen";

/** The destinations that parts I to VI of the back sheet hold. */
export const BACK_SHEET_DESTINATIONS = 4;

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember"
] as const;

/** `2027-02-03` as `3 Februari 2027`; anything that is not a day is returned as it is. */
export function formatLongDate(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);

  if (!match) {
    return day;
  }

  return `${Number(match[3])} ${MONTHS_ID[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

/** Two days as a letter writes them: `10 sampai 12 Februari 2027`, or the one day. */
export function formatDayRange(from: string, to: string): string {
  if (from === to) {
    return formatLongDate(from);
  }

  return from.slice(0, 7) === to.slice(0, 7)
    ? `${Number(from.slice(8))} sampai ${formatLongDate(to)}`
    : `${formatLongDate(from)} sampai ${formatLongDate(to)}`;
}

/** The days of an assignment, the first and the last included. */
export function dayCount(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/** The places of the assignment in the order of the journey, each named once. */
export function placesOf(facts: SnapshotFacts): string {
  return [...new Set(facts.destinations.map((d) => d.placeText))].join("; ");
}

/** A sentence closed with a full stop, unless its writer closed it. */
function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * The rank of an executor. The cost class is required on a recorded position, so its
 * absence means that no position is recorded and the rank is unknown; a recorded
 * position without a rank belongs to a person who has none.
 */
function rankOf(member: SnapshotMemberFacts): string {
  return member.rankGrade ?? (member.travelClass === null ? BLANK : "-");
}

// --- the duty letter ---------------------------------------------------------------------

/** What the letter is based on: the text of its creator, else the agenda behind it. */
function basisOf(facts: SnapshotFacts): string {
  if (facts.basisText) {
    return facts.basisText;
  }

  return facts.agenda
    ? `Agenda ${facts.agenda.title}, ${formatDayRange(facts.agenda.startsOn, facts.agenda.endsOn)}`
    : BLANK;
}

export function dutyFormBlocks(facts: SnapshotFacts): SnapshotBlock[] {
  const purpose =
    facts.title === facts.taskText
      ? facts.title
      : `${sentence(facts.title)} ${facts.taskText}`;

  return [
    { kind: "title", text: "SURAT TUGAS", lines: [`NOMOR ${facts.number}`] },
    { kind: "clause", text: "Dasar", lines: [basisOf(facts)] },
    { kind: "command", text: "MEMERINTAHKAN:" },
    {
      kind: "people",
      text: "Kepada",
      head: ["Nama", "Pangkat/gol", "NIP", "Jabatan"],
      rows: facts.members.map((member) => [
        member.name,
        rankOf(member),
        member.employeeNumber ?? "-",
        member.positionTitle
      ])
    },
    {
      kind: "clause",
      text: "Untuk",
      lines: [
        sentence(purpose),
        sentence(`Tempat: ${placesOf(facts)}`),
        `Waktu: ${formatDayRange(facts.startsOn, facts.endsOn)} (${dayCount(facts.startsOn, facts.endsOn)} hari).`
      ]
    }
  ];
}

// --- the travel order, front -----------------------------------------------------------------

/**
 * The ten rows of the form. A row starts with its number; a row with an empty number
 * belongs to the item above it. The row of the companions has a column more. It is
 * printed empty: the birth dates of a family are not in this product (`dpia.md`).
 */
export function travelFormBlocks(facts: SnapshotFacts): SnapshotBlock[] {
  const member = facts.members[0];

  if (!member) {
    return [];
  }

  const position = [
    member.positionTitle,
    member.institutionName ?? member.unitName
  ]
    .filter((part) => part !== "" && part !== "-")
    .join(", ");
  const rows: string[][] = [
    ["1", facts.signer.office, facts.signer.name],
    [
      "2",
      "Nama/NIP pegawai yang melaksanakan perjalanan dinas",
      `${member.name}\nNIP ${member.employeeNumber ?? "-"}`
    ],
    ["3", "a. Pangkat dan golongan", `a. ${rankOf(member)}`],
    ["", "b. Jabatan/instansi", `b. ${position || "-"}`],
    [
      "",
      "c. Tingkat biaya perjalanan dinas",
      `c. ${member.travelClass ?? BLANK}`
    ],
    ["4", "Maksud perjalanan dinas", facts.title],
    ["5", "Alat angkut yang dipergunakan", facts.transportMode ?? BLANK],
    ["6", "a. Tempat berangkat", `a. ${facts.seat ?? BLANK}`],
    ["", "b. Tempat tujuan", `b. ${placesOf(facts)}`],
    [
      "7",
      "a. Lamanya perjalanan dinas",
      `a. ${dayCount(facts.startsOn, facts.endsOn)} hari`
    ],
    ["", "b. Tanggal berangkat", `b. ${formatLongDate(facts.startsOn)}`],
    [
      "",
      "c. Tanggal harus kembali/tiba di tempat baru *)",
      `c. ${formatLongDate(facts.endsOn)}`
    ],
    ["8", "Pengikut: nama", "Tanggal lahir", "Keterangan"],
    ["", "1.", "", ""],
    ["9", "Pembebanan anggaran", ""],
    ["", "a. Instansi", `a. ${facts.institutionName}`],
    ["", "b. Akun", `b. ${member.budgetCodes.join(", ") || BLANK}`],
    [
      "10",
      "Keterangan lain-lain",
      `Surat Tugas Nomor ${facts.dutyLetterNumber ?? BLANK}`
    ]
  ];

  return [
    {
      kind: "codes",
      rows: [
        ["Lembar ke", BLANK],
        ["Kode No.", BLANK],
        ["Nomor", facts.number]
      ]
    },
    { kind: "heading", text: "SURAT PERJALANAN DINAS (SPD)" },
    { kind: "form", rows },
    { kind: "note", text: "*) coret yang tidak perlu" }
  ];
}

// --- the travel order, back ------------------------------------------------------------------

const PARTS = ["I", "II", "III", "IV", "V", "VI"] as const;

/** The journey: the seat, every destination in turn, and the seat again. */
function stopsOf(facts: SnapshotFacts): { seat: string; places: string[] } {
  return {
    seat: facts.seat ?? facts.unitName,
    places: facts.destinations.map((destination) => destination.placeText)
  };
}

/**
 * The boxes of parts I to VI, the arrival left and the departure right. A box is its
 * number and then pairs of label and value. The places are printed; the day, the
 * office and the name are written by the official who certifies them.
 */
function legBoxes(seat: string, places: readonly string[]): string[][] {
  const stops = [seat, ...places];

  return PARTS.flatMap((part, index) => {
    const here = stops[index];
    const arrival =
      index === 0
        ? []
        : [
            `${part}.`,
            "Tiba di",
            // After the last destination the journey ends where it began.
            here ?? (index === stops.length ? seat : BLANK),
            "Pada tanggal",
            BLANK,
            "Kepala",
            BLANK
          ];
    const departure = [
      index === 0 ? `${part}.` : "",
      index === 0 ? "Berangkat dari (tempat kedudukan)" : "Berangkat dari",
      here ?? BLANK,
      "Ke",
      here ? (stops[index + 1] ?? seat) : BLANK,
      "Pada tanggal",
      BLANK,
      "Kepala",
      BLANK
    ];

    return [arrival, departure];
  });
}

/** Every stop of a journey as a table: what parts I to VI cannot hold. */
export function itineraryTable(facts: SnapshotFacts): SnapshotBlock {
  const { seat, places } = stopsOf(facts);

  return {
    kind: "itinerary",
    head: [
      "No",
      "Tempat",
      "Tiba (tanggal, nama, NIP)",
      "Berangkat (tanggal, nama, NIP)"
    ],
    rows: [seat, ...places, seat].map((stop, index) => [
      String(index + 1),
      stop,
      "",
      ""
    ])
  };
}

export function backSheetBlocks(facts: SnapshotFacts): SnapshotBlock[] {
  const { seat, places } = stopsOf(facts);
  const issuer =
    facts.signer.office === DEFAULT_TRAVEL_ORDER_ISSUER
      ? "PPK"
      : facts.signer.office;

  return [
    places.length > BACK_SHEET_DESTINATIONS
      ? itineraryTable(facts)
      : {
          kind: "legs",
          rows: legBoxes(seat, places),
          lines: ["(..............................)", "NIP"]
        },
    {
      kind: "remarks",
      lines: [
        "VII. Catatan lain-lain",
        `VIII. PERHATIAN: ${issuer} yang menerbitkan SPD, pegawai yang melakukan perjalanan dinas, para pejabat yang mengesahkan tanggal berangkat/tiba, serta bendahara pengeluaran bertanggung jawab berdasarkan peraturan-peraturan keuangan negara apabila negara menderita rugi akibat kesalahan, kelalaian, dan kealpaannya.`
      ]
    },
    { kind: "signature", lines: signatureLines(facts) }
  ];
}

// --- the signature ------------------------------------------------------------------------------

/**
 * The title, the room for the signature and the stamp, the name and the number. A
 * travel order prints no rank (ALG-009 item 4). The rank of an official whose position
 * is not recorded is filled in by hand.
 */
function signatureLines(facts: SnapshotFacts): string[] {
  const { signer } = facts;
  const lines = [`${signer.title},`, "", "", signer.name];

  if (facts.documentType === "st") {
    const rank = signer.rank ?? (signer.positionRecorded ? null : BLANK);

    if (rank) {
      lines.push(rank);
    }
  }

  if (signer.employeeNumber) {
    lines.push(`NIP ${signer.employeeNumber}`);
  }

  return lines;
}

/** The signature under the letter, with where and when it was issued. */
export function closingLines(facts: SnapshotFacts): string[] {
  const place = facts.place ?? BLANK;
  const day = formatLongDate(facts.datedOn);

  return facts.documentType === "spd"
    ? [`Dikeluarkan di ${place}`, `Tanggal ${day}`, ...signatureLines(facts)]
    : [`${place}, ${day}`, ...signatureLines(facts)];
}
