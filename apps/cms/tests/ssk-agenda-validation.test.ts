/**
 * Request validation of the agenda operations (REQ-001 to REQ-004). Pure: no
 * database. Synthetic data only.
 */
import { describe, expect, test } from "bun:test";

import {
  validateAgendaListQuery,
  validateAgendaWrite,
  validateReasonRequired,
  validateVersionOnly
} from "../src/modules/ssk/domain/agenda-validation";

const UNIT = "00000000-0000-4000-8000-000000000101";

const valid = (over: Record<string, unknown> = {}) => ({
  unitId: UNIT,
  title: "Supervisi imunisasi Contoh",
  description: "Pendampingan pencatatan.",
  startsAt: "2027-02-08T01:00:00Z",
  endsAt: "2027-02-08T09:00:00+07:00",
  locationText: "Puskesmas Contoh 1",
  regionCode: null,
  ...over
});

const fields = (result: ReturnType<typeof validateAgendaWrite>) =>
  result.valid ? [] : result.errors.map((error) => error.field);

describe("agenda body (AgendaWrite)", () => {
  test("a good body is accepted and instants are normalised to UTC", () => {
    const result = validateAgendaWrite(
      valid({ endsAt: "2027-02-08T16:00:00+07:00" }),
      "create"
    );

    expect(result.valid).toBe(true);

    if (result.valid) {
      expect(result.value.endsAt).toBe("2027-02-08T09:00:00.000Z");
      expect(result.value.description).toBe("Pendampingan pencatatan.");
      expect(result.value.regionCode).toBeNull();
    }
  });

  test("TST-001-2: an end before or equal to the start marks the end field only", () => {
    expect(
      fields(
        validateAgendaWrite(
          valid({
            startsAt: "2027-02-08T09:00:00Z",
            endsAt: "2027-02-08T01:00:00Z"
          }),
          "create"
        )
      )
    ).toEqual(["endsAt"]);
    expect(
      fields(
        validateAgendaWrite(
          valid({
            startsAt: "2027-02-08T09:00:00Z",
            endsAt: "2027-02-08T09:00:00Z"
          }),
          "create"
        )
      )
    ).toEqual(["endsAt"]);
  });

  test("lengths: a title of 3 to 200, a place of 2 to 200, a description of at most 2000", () => {
    expect(
      fields(validateAgendaWrite(valid({ title: "ab" }), "create"))
    ).toEqual(["title"]);
    expect(
      fields(validateAgendaWrite(valid({ title: "a".repeat(201) }), "create"))
    ).toEqual(["title"]);
    expect(
      fields(validateAgendaWrite(valid({ locationText: "x" }), "create"))
    ).toEqual(["locationText"]);
    expect(
      fields(
        validateAgendaWrite(valid({ description: "d".repeat(2001) }), "create")
      )
    ).toEqual(["description"]);
    expect(
      validateAgendaWrite(valid({ title: "abc", locationText: "xy" }), "create")
        .valid
    ).toBe(true);
  });

  test("an empty description is stored as null; a region code is digits and dots only", () => {
    const empty = validateAgendaWrite(valid({ description: "   " }), "create");

    expect(empty.valid && empty.value.description).toBeNull();
    expect(
      fields(validateAgendaWrite(valid({ regionCode: "<script>" }), "create"))
    ).toEqual(["regionCode"]);
    expect(
      validateAgendaWrite(valid({ regionCode: "61.01.01.2001" }), "create")
        .valid
    ).toBe(true);
  });

  test("an instant needs an explicit offset; a local time is refused", () => {
    expect(
      fields(
        validateAgendaWrite(
          valid({ startsAt: "2027-02-08T01:00:00" }),
          "create"
        )
      )
    ).toEqual(["startsAt"]);
    expect(
      fields(validateAgendaWrite(valid({ startsAt: undefined }), "create"))
    ).toEqual(["startsAt"]);
  });

  test("an unknown field and a bad unit id are refused; an update needs the row version", () => {
    expect(
      fields(validateAgendaWrite(valid({ status: "confirmed" }), "create"))
    ).toEqual(["status"]);
    expect(
      fields(validateAgendaWrite(valid({ unitId: "x" }), "create"))
    ).toEqual(["unitId"]);
    expect(fields(validateAgendaWrite(valid(), "update"))).toEqual([
      "rowVersion"
    ]);
    expect(validateAgendaWrite(valid({ rowVersion: 3 }), "update").valid).toBe(
      true
    );
    expect(
      fields(validateAgendaWrite(valid({ rowVersion: 0 }), "update"))
    ).toEqual(["rowVersion"]);
    expect(fields(validateAgendaWrite([], "create"))).toEqual(["body"]);
  });
});

describe("the two small bodies", () => {
  test("VersionOnly takes a row version and nothing else", () => {
    expect(validateVersionOnly({ rowVersion: 2 }).valid).toBe(true);
    expect(validateVersionOnly({}).valid).toBe(false);
    expect(validateVersionOnly({ rowVersion: 2, extra: 1 }).valid).toBe(false);
    expect(validateVersionOnly({ rowVersion: 1.5 }).valid).toBe(false);
  });

  test("ReasonRequired takes a trimmed reason of 10 to 1000 characters", () => {
    const ok = validateReasonRequired({
      rowVersion: 1,
      reason: "  Kegiatan ditunda.  "
    });

    expect(ok.valid && ok.value.reason).toBe("Kegiatan ditunda.");
    expect(
      validateReasonRequired({ rowVersion: 1, reason: "singkat" }).valid
    ).toBe(false);
    expect(
      validateReasonRequired({ rowVersion: 1, reason: "x".repeat(1001) }).valid
    ).toBe(false);
    expect(validateReasonRequired({ reason: "Kegiatan ditunda." }).valid).toBe(
      false
    );
  });
});

describe("the list query", () => {
  const query = (qs: string) =>
    validateAgendaListQuery(new URL(`https://x.test/?${qs}`));

  test("no filter is valid and all null", () => {
    expect(query("")).toEqual({
      valid: true,
      value: { status: null, from: null, to: null, awaitingMe: false }
    });
  });

  test("REQ-082: only what waits for the caller is asked for with true, and nothing else than true or false is taken", () => {
    const awaiting = (text: string) => {
      const result = query(`awaitingMe=${text}`);

      return result.valid
        ? result.value.awaitingMe
        : result.errors.map((error) => error.field);
    };

    expect(awaiting("true")).toBe(true);
    expect(awaiting("false")).toBe(false);

    for (const text of ["ya", "TRUE", "1", "true%20"]) {
      expect(awaiting(text)).toEqual(["awaitingMe"]);
    }
  });

  test("a status and a period are accepted; a bad status, a bad day, or a reversed period are refused", () => {
    expect(query("status=confirmed&from=2027-02-01&to=2027-02-28").valid).toBe(
      true
    );
    expect(query("status=nope").valid).toBe(false);
    expect(query("from=2027-02-30").valid).toBe(false);
    expect(query("from=2027-03-01&to=2027-02-01").valid).toBe(false);
  });
});
