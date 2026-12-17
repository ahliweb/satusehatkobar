/**
 * The pure rules of the duty order draft (S1/12): the content fingerprint of a
 * round (ALG-002), the cost arithmetic (ALG-006, REQ-009), the validation of every
 * write, the print form and the masking of the employee number (REQ-035).
 *
 * No database: these are the rules the routes and the guards both rest on.
 */
import { describe, expect, test } from "bun:test";

import {
  escapeHtml,
  renderDocumentHtml
} from "../src/modules/ssk/domain/document-print";
import {
  canonicalJson,
  contentSha256,
  maskEmployeeNumber
} from "../src/modules/ssk/domain/duty-order-snapshot";
import {
  centsOf,
  destinationRangeErrors,
  lineAmountCents,
  moneyText,
  submissionGaps,
  validateConflictCheck,
  validateCostsWrite,
  validateDutyOrderCreate,
  validateDutyOrderUpdate,
  validateStaffQuery
} from "../src/modules/ssk/domain/duty-order-validation";

const UUID_A = "00000000-0000-4000-8000-000000000a01";
const UUID_B = "00000000-0000-4000-8000-000000000a02";

const line = (over: Record<string, unknown> = {}) => ({
  component: "daily_allowance",
  fundingSource: "Sumber Contoh",
  quantity: "3.00",
  unitLabel: "hari",
  unitPrice: "100000.00",
  ...over
});

function costs(raw: unknown) {
  const result = validateCostsWrite(raw);

  if (!result.valid) {
    throw new Error(JSON.stringify(result.errors));
  }

  return result.value;
}

function fieldsOf(raw: unknown): string[] {
  const result = validateCostsWrite(raw);

  return result.valid ? [] : result.errors.map((error) => error.field);
}

describe("canonical JSON and the content fingerprint (ALG-002)", () => {
  test("keys are sorted, nothing is spaced, text is NFC", () => {
    expect(
      canonicalJson({ b: 1, a: [true, null, "x"], c: { z: 0, y: "e\u0301" } })
    ).toBe('{"a":[true,null,"x"],"b":1,"c":{"y":"\u00e9","z":0}}');
  });

  test("the same content gives the same hash whatever the key order", () => {
    const one = contentSha256({ title: "Contoh", total: "550000.00", n: 2 });
    const two = contentSha256({ n: 2, total: "550000.00", title: "Contoh" });

    expect(one).toBe(two);
    expect(one).toMatch(/^[0-9a-f]{64}$/);
  });

  test("fixed vectors keep a second implementation honest", () => {
    // SHA-256 of the UTF-8 text `{"a":1}` and of `{}`.
    expect(contentSha256({ a: 1 })).toBe(
      "015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862"
    );
    expect(contentSha256({})).toBe(
      "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"
    );
  });

  test("a changed amount changes the hash", () => {
    expect(contentSha256({ total: "550000.00" })).not.toBe(
      contentSha256({ total: "550000.01" })
    );
  });

  test("a number that is not a safe integer is refused: money is text", () => {
    expect(() => canonicalJson({ amount: 0.1 })).toThrow();
    expect(() => canonicalJson({ amount: 1e21 })).toThrow();
  });
});

describe("cost arithmetic (ALG-006, REQ-009)", () => {
  test("TST-009-1: 3 days x 100000.00 and 1 time x 250000.00 total 550000.00", () => {
    const parsed = costs({
      rowVersion: 1,
      departFrom: "Kantor Contoh",
      transportMode: "Mobil dinas",
      lines: [line(), line({ quantity: "1.00", unitPrice: "250000.00" })]
    });

    expect(moneyText(parsed.totalCents)).toBe("550000.00");
    expect(parsed.lines.map((entry) => moneyText(entry.amountCents))).toEqual([
      "300000.00",
      "250000.00"
    ]);
  });

  test("TST-009-2: an amount, an id and a total sent by the client are ignored", () => {
    const parsed = costs({
      rowVersion: 1,
      total: "1.00",
      departFrom: "Kantor Contoh",
      transportMode: "Mobil dinas",
      lines: [line({ amount: "1.00", id: UUID_A })]
    });

    expect(moneyText(parsed.totalCents)).toBe("300000.00");
  });

  test("rounds half up to the cent: 0.33 x 100.01 is 33.00", () => {
    // 0.33 * 100.01 = 33.0033 -> 33.00; 0.50 * 0.05 = 0.025 -> 0.03
    expect(moneyText(lineAmountCents("0.33", "100.01"))).toBe("33.00");
    expect(moneyText(lineAmountCents("0.50", "0.05"))).toBe("0.03");
    expect(moneyText(lineAmountCents("0.50", "0.03"))).toBe("0.02");
  });

  test("whole cents have no floating point drift", () => {
    expect(centsOf("999999999999.99")).toBe(99_999_999_999_999n);
    expect(moneyText(centsOf("0.07") * 3n)).toBe("0.21");
  });

  test("an amount or a total over twelve digits is refused", () => {
    expect(
      fieldsOf({
        rowVersion: 1,
        departFrom: "A",
        transportMode: "B",
        lines: [line({ quantity: "999999.00", unitPrice: "999999999999.00" })]
      })
    ).toContain("lines.0.unitPrice");
  });

  test("money is text: a number is refused on its own field", () => {
    expect(
      fieldsOf({
        rowVersion: 1,
        departFrom: "A",
        transportMode: "B",
        lines: [line({ quantity: 3, unitPrice: 100000 })]
      })
    ).toEqual(
      expect.arrayContaining(["lines.0.quantity", "lines.0.unitPrice"])
    );
  });

  test("a cost needs the departure place and the means of transport (TST-051-1)", () => {
    expect(fieldsOf({ rowVersion: 1, lines: [line()] })).toEqual(
      expect.arrayContaining(["departFrom", "transportMode"])
    );
    expect(fieldsOf({ rowVersion: 1, lines: [] })).toEqual([]);
  });

  test("a line of another kind of component is refused on that line", () => {
    expect(
      fieldsOf({
        rowVersion: 1,
        departFrom: "A",
        transportMode: "B",
        lines: [line(), line({ component: "souvenir" })]
      })
    ).toContain("lines.1.component");
  });

  test("more than 300 lines are refused", () => {
    expect(
      fieldsOf({
        rowVersion: 1,
        departFrom: "A",
        transportMode: "B",
        lines: Array.from({ length: 301 }, () => line())
      })
    ).toContain("lines");
  });
});

describe("validation of the draft writes", () => {
  test("create needs a title when there is no agenda (REQ-006)", () => {
    expect(validateDutyOrderCreate({ unitId: UUID_A }).valid).toBe(false);
    expect(
      validateDutyOrderCreate({ unitId: UUID_A, agendaId: UUID_B }).valid
    ).toBe(true);
    expect(
      validateDutyOrderCreate({ unitId: UUID_A, title: "Supervisi Contoh" })
        .valid
    ).toBe(true);
    expect(
      validateDutyOrderCreate({ unitId: "bukan-uuid", title: "Supervisi" })
        .valid
    ).toBe(false);
  });

  test("update needs the row version and at least one field", () => {
    expect(validateDutyOrderUpdate({ title: "Contoh" }).valid).toBe(false);
    expect(validateDutyOrderUpdate({ rowVersion: 1 }).valid).toBe(false);
    expect(
      validateDutyOrderUpdate({ rowVersion: 1, title: "Judul Contoh" }).valid
    ).toBe(true);
  });

  test("update names the row and the field of a bad destination", () => {
    const result = validateDutyOrderUpdate({
      rowVersion: 1,
      destinations: [
        {
          placeText: "Desa Contoh",
          arriveOn: "2027-02-12",
          leaveOn: "2027-02-13"
        },
        { placeText: "D", arriveOn: "2027-02-14", leaveOn: "2027-02-13" }
      ]
    });

    expect(result.valid).toBe(false);
    expect(
      result.valid ? [] : result.errors.map((error) => error.field)
    ).toEqual(
      expect.arrayContaining([
        "destinations.1.placeText",
        "destinations.1.leaveOn"
      ])
    );
  });

  test("an executor named twice, or two leaders, are refused", () => {
    expect(
      validateDutyOrderUpdate({
        rowVersion: 1,
        members: [
          { employmentId: UUID_A, isLead: true },
          { employmentId: UUID_A, isLead: false }
        ]
      }).valid
    ).toBe(false);
    expect(
      validateDutyOrderUpdate({
        rowVersion: 1,
        members: [
          { employmentId: UUID_A, isLead: true },
          { employmentId: UUID_B, isLead: true }
        ]
      }).valid
    ).toBe(false);
  });

  test("TST-008-2: a destination outside the dates of the order is marked by row", () => {
    const errors = destinationRangeErrors(
      [
        {
          placeText: "A",
          regionCode: null,
          arriveOn: "2027-02-12",
          leaveOn: "2027-02-13"
        },
        {
          placeText: "B",
          regionCode: null,
          arriveOn: "2027-02-15",
          leaveOn: "2027-02-15"
        }
      ],
      "2027-02-12",
      "2027-02-14"
    );

    expect(errors.map((error) => error.field)).toEqual(
      expect.arrayContaining(["destinations.1.arriveOn"])
    );
    expect(
      errors.some((error) => error.field.startsWith("destinations.0."))
    ).toBe(false);
  });

  test("the conflict check takes one to one hundred executors and a period", () => {
    expect(
      validateConflictCheck({
        employmentIds: [UUID_A],
        startsOn: "2027-02-12",
        endsOn: "2027-02-14",
        hasCost: true
      }).valid
    ).toBe(true);
    expect(
      validateConflictCheck({
        employmentIds: [],
        startsOn: "2027-02-12",
        endsOn: "2027-02-14",
        hasCost: true
      }).valid
    ).toBe(false);
    expect(
      validateConflictCheck({
        employmentIds: [UUID_A],
        startsOn: "2027-02-14",
        endsOn: "2027-02-12",
        hasCost: false
      }).valid
    ).toBe(false);
  });

  test("the staff query: two letters at least, a page of 10, 25 or 50", () => {
    const query = (text: string) =>
      validateStaffQuery(new URL(`http://x.test/s?${text}`));

    expect(query("search=a").valid).toBe(false);
    expect(query("search=ab").valid).toBe(true);
    expect(query("limit=7").valid).toBe(false);
    expect(query("limit=50").valid).toBe(true);
    expect(query("").valid).toBe(true);
  });
});

describe("what a submission lacks (REQ-006, REQ-051)", () => {
  const complete = {
    agendaId: null,
    title: "Judul Contoh",
    taskText: "Uraian tugas contoh",
    basisText: "Surat Contoh",
    members: 1,
    destinations: 1,
    hasCost: false,
    departFrom: null,
    transportMode: null
  };

  test("a complete draft lacks nothing; with no cost the departure is not asked (TST-051-2)", () => {
    expect(submissionGaps(complete)).toEqual([]);
  });

  test("TST-006-2: no basis and no agenda marks the basis field", () => {
    expect(
      submissionGaps({ ...complete, basisText: "  " }).map((gap) => gap.field)
    ).toEqual(["basisText"]);
    expect(
      submissionGaps({ ...complete, basisText: null, agendaId: UUID_A })
    ).toEqual([]);
  });

  test("TST-051-1: a cost with no departure place is refused on that field", () => {
    expect(
      submissionGaps({ ...complete, hasCost: true }).map((gap) => gap.field)
    ).toEqual(["departFrom", "transportMode"]);
  });

  test("no executor and no destination are each named", () => {
    expect(
      submissionGaps({ ...complete, members: 0, destinations: 0 }).map(
        (gap) => gap.field
      )
    ).toEqual(["members", "destinations"]);
  });
});

describe("masking and print (REQ-035)", () => {
  test("TST-035-1: only the last four digits of the employee number show", () => {
    expect(maskEmployeeNumber("990000000000000001")).toBe("••••••••••••••0001");
    expect(maskEmployeeNumber("9901")).toBe("••••");
    expect(maskEmployeeNumber(null)).toBeNull();
  });

  test("the print form escapes every text and carries no script", () => {
    const html = renderDocumentHtml({
      v: 1,
      title: "ST <b>Contoh</b>",
      number: "CONTOH/001",
      blocks: [
        { kind: "heading", text: "SURAT TUGAS" },
        { kind: "text", lines: ["Nama: <script>alert(1)</script>"] },
        {
          kind: "members",
          rows: [["1", "Pegawai Contoh 01", "990000000000000001"]]
        },
        { kind: "unknown", text: "ignored" },
        { kind: "text", lines: [42] }
      ]
    });

    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script");
    expect(html).toContain("990000000000000001");
    expect(html).toContain(
      "<title>ST &lt;b&gt;Contoh&lt;/b&gt; CONTOH/001</title>"
    );
    expect(html).not.toContain("ignored");
  });

  test("a snapshot that is not the expected shape prints a titled empty page", () => {
    expect(renderDocumentHtml("x")).toContain("<title>Dokumen</title>");
    expect(renderDocumentHtml(null)).toContain("<body></body>");
    expect(escapeHtml(`a&b"c'd`)).toBe("a&amp;b&quot;c&#39;d");
  });
});
