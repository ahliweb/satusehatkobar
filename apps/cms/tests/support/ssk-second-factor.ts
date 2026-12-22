/**
 * Test data for the second factor of a Satu Sehat Kobar account (OD-11).
 *
 * A permission that only `pejabat` or `admin_lembaga` hold is refused at the
 * platform chokepoint for an account without an enrolled second factor
 * (`requiresMfaEnrolment` in the module descriptor, `403 MFA_ENROLMENT_REQUIRED`).
 * A fixture that seeds such an account straight into the tables, without the
 * enrolment screen, therefore seeds the factor too: the identity is linked to its
 * principal, as every real identity writer does, and that principal gets one
 * active TOTP row.
 *
 * The enrolment check reads only whether an active row exists, never the secret,
 * so the row holds a placeholder that can verify no code. Step-up stays simulated
 * on the session row by each fixture's own `stepUp`.
 */
import { linkIdentityToPrincipal } from "../../src/modules/identity-access/application/principal-store";
import { SSK_MFA_ENROLMENT_PERMISSION_KEYS } from "../../src/modules/ssk/domain/ssk-permissions";

/** True when one of the keys may be used only by an account with an enrolled second factor. */
export function needsSecondFactor(permissionKeys: readonly string[]): boolean {
  return permissionKeys.some((key) =>
    SSK_MFA_ENROLMENT_PERMISSION_KEYS.has(key)
  );
}

/** Links the identity to its principal and gives that principal one active factor. Safe to repeat. */
export async function enrolSecondFactor(
  sql: Bun.SQL,
  identityId: string,
  loginIdentifier: string
): Promise<void> {
  const principalId = await linkIdentityToPrincipal(
    sql,
    identityId,
    loginIdentifier
  );

  await sql`
    INSERT INTO awcms_principal_mfa_factors
      (principal_id, factor_type, secret_ciphertext, status, last_used_step, activated_at)
    SELECT ${principalId}, 'totp', 'ciphertext-not-read', 'active', -1, now()
    WHERE NOT EXISTS (
      SELECT 1 FROM awcms_principal_mfa_factors
      WHERE principal_id = ${principalId} AND status <> 'disabled'
    )
  `;
}

/**
 * Leaves the account without a factor, the way an administrator's reset does
 * (the row is kept and marked disabled). Returns how many rows were disabled.
 */
export async function disableSecondFactor(
  sql: Bun.SQL,
  tenantId: string,
  tenantUserId: string
): Promise<number> {
  const rows = (await sql`
    UPDATE awcms_principal_mfa_factors AS factor
    SET status = 'disabled', disabled_at = now(), updated_at = now()
    FROM awcms_tenant_users AS member
    JOIN awcms_identities AS identity ON identity.id = member.identity_id
    WHERE member.tenant_id = ${tenantId} AND member.id = ${tenantUserId}
      AND factor.principal_id = identity.principal_id
      AND factor.status IN ('active', 'pending')
    RETURNING factor.id
  `) as { id: string }[];

  return rows.length;
}
