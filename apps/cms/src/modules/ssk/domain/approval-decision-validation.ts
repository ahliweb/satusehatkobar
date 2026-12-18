/**
 * Request validation for the decision of an official (REQ-019; contract
 * `docs/ssk/kontrak/openapi.yaml`, schema `DecisionWrite`).
 *
 * Pure: no database, no clock. The schema is `additionalProperties: false`, so an
 * unknown field is refused. A return or a rejection must say why, 10 to 1000
 * characters (TST-019-1); an approval may carry a note of the same length. The
 * `contentSha256` is the hash of the content the official was shown; the server
 * compares it with the round it decides.
 */
import {
  MASTER_DATA_MESSAGES,
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  type FieldError,
  type Validated
} from "./master-data-validation";

export const DECISIONS = ["approve", "return", "reject"] as const;
export type Decision = (typeof DECISIONS)[number];

export const DECISION_MESSAGES = {
  decision: "Pilih menyetujui, mengembalikan, atau menolak.",
  contentSha256: "Sidik jari isi harus 64 karakter heksadesimal.",
  reason: MASTER_DATA_MESSAGES.reason
} as const;

export type DecisionWriteInput = {
  decision: Decision;
  reason: string | null;
  contentSha256: string;
};

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateDecisionWrite(
  raw: unknown
): Validated<DecisionWriteInput> {
  if (!isRecord(raw)) {
    return {
      valid: false,
      errors: [{ field: "body", message: MASTER_DATA_MESSAGES.bodyObject }]
    };
  }

  const errors: FieldError[] = Object.keys(raw)
    .filter((key) => !["decision", "reason", "contentSha256"].includes(key))
    .map((key) => ({ field: key, message: MASTER_DATA_MESSAGES.unknownField }));
  const decision = raw.decision;
  const knownDecision =
    typeof decision === "string" &&
    (DECISIONS as readonly string[]).includes(decision);

  if (!knownDecision) {
    errors.push({ field: "decision", message: DECISION_MESSAGES.decision });
  }

  const reasonGiven = raw.reason !== undefined && raw.reason !== null;
  const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";
  const reasonValid =
    reason.length >= REASON_MIN_LENGTH && reason.length <= REASON_MAX_LENGTH;
  const needsReason = decision === "return" || decision === "reject";

  if ((needsReason || reasonGiven) && !reasonValid) {
    errors.push({ field: "reason", message: DECISION_MESSAGES.reason });
  }

  if (
    typeof raw.contentSha256 !== "string" ||
    !SHA256_PATTERN.test(raw.contentSha256)
  ) {
    errors.push({
      field: "contentSha256",
      message: DECISION_MESSAGES.contentSha256
    });
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    value: {
      decision: decision as Decision,
      reason: reasonGiven ? reason : null,
      contentSha256: raw.contentSha256 as string
    }
  };
}
