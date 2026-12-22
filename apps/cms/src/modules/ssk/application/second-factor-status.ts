/**
 * Whether OD-11 is what hides a control from the signed-in account: its roles
 * grant a permission that needs an enrolled second factor
 * (`SSK_MFA_ENROLMENT_PERMISSION_KEYS`), and the account has no factor.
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
 * so a tenant `deny` policy or a disabled module is not reflected here.
 *
 * ## A screen asks about its own controls
 *
 * A screen passes the permissions of the controls it hides. An official who
 * opens the unit screen holds none of that screen's flagged permissions, so the
 * answer there is "no" although the same account has no factor: enrolling would
 * reveal nothing on that screen, and the notice must not promise otherwise.
 */
import { getMfaStatus } from "../../identity-access/application/mfa";
import { SSK_MFA_ENROLMENT_PERMISSION_KEYS } from "../domain/ssk-permissions";

export type SecondFactorAccount = {
  tenantId: string;
  identityId: string;
  /** The permission keys the account's roles grant, as `module.activity.action`. */
  permissions: ReadonlySet<string>;
};

/**
 * True when the roles grant a permission that may be used only by an account
 * with an enrolled second factor. `among` narrows the question to some
 * permissions (a screen's own controls); without it, every such permission counts.
 */
export function holdsSecondFactorPermission(
  permissions: ReadonlySet<string>,
  among: Iterable<string> = SSK_MFA_ENROLMENT_PERMISSION_KEYS
): boolean {
  for (const key of among) {
    if (SSK_MFA_ENROLMENT_PERMISSION_KEYS.has(key) && permissions.has(key)) {
      return true;
    }
  }

  return false;
}

/**
 * True when the account's roles grant one of `permissionKeys` that needs an
 * enrolled second factor, and the account has none. Reads the factor only when
 * the first half is true, so an employee or an operator costs no query.
 */
export async function lacksRequiredSecondFactor(
  tx: Bun.SQL,
  account: SecondFactorAccount,
  permissionKeys: readonly string[]
): Promise<boolean> {
  if (!holdsSecondFactorPermission(account.permissions, permissionKeys)) {
    return false;
  }

  const status = await getMfaStatus(tx, account.tenantId, account.identityId);

  return !status.enabled;
}
