/**
 * Whether OD-11 is what stops the signed-in account: it holds a permission that
 * needs an enrolled second factor (`SSK_MFA_ENROLMENT_PERMISSION_KEYS`) and has
 * no factor.
 *
 * ## Why a screen has to ask
 *
 * The platform refuses such a permission at the chokepoint with
 * `403 MFA_ENROLMENT_REQUIRED`. A screen learns that code only for its ENTRY
 * permission (`loadAdminScreen` returns it with the denial). For an affordance,
 * `can()` answers a bare `false`, so a button an official may use after enrolling
 * is hidden exactly like a button they may never use. This read is what lets a
 * screen say which of the two it is.
 *
 * ## What it is not
 *
 * Not an authorization. It grants and hides nothing: the chokepoint decides, on
 * every request, from the same flag in the module descriptor. It reads the role
 * grants of the session (`SsrContext.permissions`) and the account's own factor,
 * so a tenant `deny` policy or a disabled module is not reflected here; the
 * notice built on it speaks about the account, not about one action.
 */
import { getMfaStatus } from "../../identity-access/application/mfa";
import { SSK_MFA_ENROLMENT_PERMISSION_KEYS } from "../domain/ssk-permissions";

export type SecondFactorAccount = {
  tenantId: string;
  identityId: string;
  /** The permission keys the account's roles grant, as `module.activity.action`. */
  permissions: ReadonlySet<string>;
};

/** True when one of the keys may be used only by an account with an enrolled second factor. */
export function holdsSecondFactorPermission(
  permissions: ReadonlySet<string>
): boolean {
  for (const key of SSK_MFA_ENROLMENT_PERMISSION_KEYS) {
    if (permissions.has(key)) return true;
  }

  return false;
}

/**
 * True when the account holds such a permission and has no enrolled factor.
 * Reads the factor only when the first half is true, so an employee or an
 * operator costs no query.
 */
export async function lacksRequiredSecondFactor(
  tx: Bun.SQL,
  account: SecondFactorAccount
): Promise<boolean> {
  if (!holdsSecondFactorPermission(account.permissions)) return false;

  const status = await getMfaStatus(tx, account.tenantId, account.identityId);

  return !status.enabled;
}
