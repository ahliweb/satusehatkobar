/**
 * The canonical form and the fingerprint of the content a round freezes
 * (ALG-002: "kunci JSON diurutkan, angka uang berupa string, tanpa spasi, UTF-8
 * NFC").
 *
 * `canonicalJson` writes a value with every object key in code unit order, no
 * whitespace, every string normalised to NFC, and integers as plain digits. A
 * number that is not a safe integer is refused: money is always text, so a binary
 * fraction can never reach a fingerprint. `contentSha256` is the lower-case hex
 * SHA-256 of that text encoded as UTF-8. Fixed test vectors (tests/ssk-duty-order-
 * snapshot.test.ts) keep a second implementation from drifting.
 *
 * Pure: no database and no clock.
 */
import { createHash } from "node:crypto";

export type CanonicalValue =
  | string
  | number
  | boolean
  | null
  | readonly CanonicalValue[]
  | { readonly [key: string]: CanonicalValue | undefined };

function quote(text: string): string {
  return JSON.stringify(text.normalize("NFC"));
}

export function canonicalJson(value: CanonicalValue): string {
  if (value === null) {
    return "null";
  }

  switch (typeof value) {
    case "string":
      return quote(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          "ssk snapshot: only whole numbers are written as numbers; money is text"
        );
      }

      return String(value);
    default:
      break;
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item as CanonicalValue)).join(",")}]`;
  }

  const record = value as {
    readonly [key: string]: CanonicalValue | undefined;
  };
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return `{${keys
    .map(
      (key) => `${quote(key)}:${canonicalJson(record[key] as CanonicalValue)}`
    )
    .join(",")}}`;
}

export function contentSha256(value: CanonicalValue): string {
  return createHash("sha256")
    .update(canonicalJson(value), "utf8")
    .digest("hex");
}

/** An employee number with all but its last four characters hidden (REQ-035). Short values are hidden whole. */
export function maskEmployeeNumber(value: string | null): string | null {
  if (value === null || value.trim() === "") {
    return null;
  }

  const text = value.trim();

  if (text.length <= 8) {
    return "•".repeat(text.length);
  }

  return `${"•".repeat(text.length - 4)}${text.slice(-4)}`;
}

// --- the parts of a round (REQ-034, REQ-035, sql/9015) --------------------------------------

type Json = { readonly [key: string]: CanonicalValue | undefined };

function asRecord(value: CanonicalValue | undefined): Json {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function asList(value: CanonicalValue | undefined): readonly CanonicalValue[] {
  return Array.isArray(value) ? (value as readonly CanonicalValue[]) : [];
}

/** What a round keeps apart: the masked snapshot, and the two parts that are read under their own permission. */
export type RoundParts = {
  /** The snapshot with no full employee number (`members[].nipMasked`) and no cost (`costs` is absent). Readable with the duty order. */
  masked: CanonicalValue;
  /** `[{ sortNo, employeeNumber }]`: read only with `ssk.documents.read`. The stored part adds `budgetCodes`. */
  identities: CanonicalValue;
  /** `{ lines, total }`: read only with a cost permission. */
  costs: CanonicalValue;
};

/**
 * Splits the FULL snapshot into the three stored pieces. `awcms_ssk_split_round_
 * snapshot` of `sql/9015` does the same in the database for the rounds written
 * before the split; `tests/integration/ssk-submission-db.integration.test.ts` holds
 * the two equal.
 */
export function splitSnapshot(full: CanonicalValue): RoundParts {
  const record = asRecord(full);
  const members = asList(record.members).map((member) => asRecord(member));
  const { costs, ...rest } = record;

  return {
    masked: {
      ...rest,
      members: members.map((member) => {
        const { employeeNumber, ...others } = member;

        return {
          ...others,
          nipMasked: maskEmployeeNumber(
            typeof employeeNumber === "string" ? employeeNumber : null
          )
        };
      })
    },
    identities: members.map((member) => ({
      sortNo: member.sortNo ?? null,
      employeeNumber: member.employeeNumber ?? null
    })),
    costs: asRecord(costs ?? { lines: [], total: "0.00" })
  };
}

/**
 * The identities part as a round stores it: each executor with what the journey is
 * charged to, the account codes of the cost lines that are theirs or shared. A line
 * without an account code gives its funding source. The letter office prints them on
 * the travel order (ALG-009 item 10) and cannot read the costs (REQ-034), so they are
 * copied here WITHOUT any amount. A copy adds nothing to the content, so
 * `reconstructRoundSnapshot` leaves it out and the fingerprint stays the same.
 */
export function identitiesWithBudgetCodes(parts: RoundParts): CanonicalValue {
  const lines = asList(asRecord(parts.costs).lines).map((line) =>
    asRecord(line)
  );

  return asList(parts.identities).map((entry) => {
    const identity = asRecord(entry);
    const codes = lines
      .filter(
        (line) =>
          (line.memberSortNo ?? null) === null ||
          line.memberSortNo === identity.sortNo
      )
      .map((line) => line.accountCode ?? line.fundingSource)
      .filter((code) => typeof code === "string");

    return { ...identity, budgetCodes: [...new Set(codes)] };
  });
}

/**
 * Puts the three pieces back into the full snapshot whose SHA-256 the round
 * records. A reader that holds both permissions can check a decision's hash against
 * the stored round; nobody else needs to.
 */
export function reconstructRoundSnapshot(parts: RoundParts): CanonicalValue {
  const masked = asRecord(parts.masked);
  const identities = asList(parts.identities).map((row) => asRecord(row));
  const employeeNumberOf = new Map(
    identities.map((row) => [row.sortNo, row.employeeNumber ?? null])
  );

  return {
    ...masked,
    members: asList(masked.members).map((member) => {
      const { nipMasked: _nipMasked, ...others } = asRecord(member);

      return {
        ...others,
        employeeNumber: employeeNumberOf.get(others.sortNo) ?? null
      };
    }),
    costs: parts.costs
  };
}

export const SNAPSHOT_SECTIONS = [
  "basics",
  "members",
  "destinations",
  "costs"
] as const;

export type SnapshotSection = (typeof SNAPSHOT_SECTIONS)[number];

/**
 * The executors of a round, reduced to what an earlier round stored about them. A
 * round submitted before a release that records one more fact cannot say whether that
 * fact changed, so its absence alone must not mark the executors as changed.
 */
function membersAsRecordedIn(
  earlier: CanonicalValue | undefined,
  members: CanonicalValue | undefined
): CanonicalValue {
  const recorded = new Set(
    asList(earlier).flatMap((member) => Object.keys(asRecord(member)))
  );

  return asList(members).map((member) =>
    Object.fromEntries(
      Object.entries(asRecord(member)).filter(([key]) => recorded.has(key))
    )
  );
}

/**
 * The sections of the content that differ from the previous round (TST-020-2).
 * It compares the masked snapshot and the costs part, which is all the creator of
 * a resubmission may read; the employee number of the same person is not compared
 * (a person is the same by `employmentId`). The first round changes nothing.
 */
export function changedSections(
  previous: { masked: CanonicalValue; costs: CanonicalValue } | null,
  next: { masked: CanonicalValue; costs: CanonicalValue }
): SnapshotSection[] {
  if (!previous) {
    return [];
  }

  const before = asRecord(previous.masked);
  const after = asRecord(next.masked);
  const differs = (
    a: CanonicalValue | undefined,
    b: CanonicalValue | undefined
  ) =>
    canonicalJson((a ?? null) as CanonicalValue) !==
    canonicalJson((b ?? null) as CanonicalValue);
  const changed: SnapshotSection[] = [];

  if (differs(before.order, after.order)) {
    changed.push("basics");
  }

  if (
    differs(before.members, membersAsRecordedIn(before.members, after.members))
  ) {
    changed.push("members");
  }

  if (differs(before.destinations, after.destinations)) {
    changed.push("destinations");
  }

  if (differs(previous.costs, next.costs)) {
    changed.push("costs");
  }

  return changed;
}
