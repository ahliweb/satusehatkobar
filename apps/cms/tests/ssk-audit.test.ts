/**
 * The SSK audit attribute allowlist (REQ-036, TST-036-2): a row is built from
 * identifiers and codes only, so a name or an employee number cannot be passed by
 * accident.
 */
import { describe, expect, test } from "bun:test";

import {
  assertSafeAuditAttributes,
  SSK_AUDIT_ATTRIBUTE_KEYS
} from "../src/modules/ssk/domain/ssk-audit";

describe("assertSafeAuditAttributes", () => {
  test("codes, small counts and known keys pass", () => {
    expect(
      assertSafeAuditAttributes({
        operationId: "sskDutyOrderGet",
        permissionKey: "ssk.duty_orders.read",
        reason: "not_in_scope",
        round: 2,
        count: 14
      })
    ).toEqual({
      operationId: "sskDutyOrderGet",
      permissionKey: "ssk.duty_orders.read",
      reason: "not_in_scope",
      round: 2,
      count: 14
    });
  });

  test("a person's name is refused", () => {
    expect(() =>
      assertSafeAuditAttributes({ reason: "Pegawai Contoh 01" })
    ).toThrow(/not a code/);
  });

  test("an employee number or any long number is refused", () => {
    expect(() => assertSafeAuditAttributes({ count: 99000001 })).toThrow(
      /small count/
    );
    expect(() => assertSafeAuditAttributes({ reason: "99000001" })).toThrow(
      /not a code/
    );
  });

  test("an unknown key is refused, and the error never carries the value", () => {
    let message = "";

    try {
      assertSafeAuditAttributes({ memberName: "Pegawai Contoh 01" } as never);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain("memberName");
    expect(message).not.toContain("Pegawai");
  });

  test("the allowlist has no key that could hold a person", () => {
    for (const key of SSK_AUDIT_ATTRIBUTE_KEYS) {
      expect(key).not.toMatch(/name|nip|employee|title|text|phone|email/i);
    }
  });
});
