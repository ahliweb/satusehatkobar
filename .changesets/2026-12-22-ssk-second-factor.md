---
bump: minor
type: content
impact: public
---

# Officials and institution administrators need an enrolled second factor

The owner decided on 2026-12-17 that a second factor is mandatory for officials and institution administrators (OD-11), and on 2026-12-22 how to enforce it: flag the permissions that only those two roles hold. Until now nothing enforced it, so an official could approve a duty order with a password alone.

- An account without an enrolled factor is refused on those permissions with `403 MFA_ENROLMENT_REQUIRED`: the approval queue and decisions, units, office holders, approval flows, templates, agenda confirmation and document revocation. It can still sign in and use what an employee may use. Operators and employees are not asked for a factor.
- Before releasing this, ask every official and institution administrator to enrol an authenticator under My account, and keep `AUTH_MFA_ENABLED=true` with its key on the server (`docs/ssk/penerapan.md`, step 3). `bun run security:readiness` reports how many holders have not enrolled.
- The approval queue says what is missing and links to My account instead of saying "not allowed"; six more screens say that controls are hidden for that reason, to an account that would get those controls by enrolling. When the factor is lost while a screen is open, the refused action or list says so and points to My account.
- The specification carries the rule as REQ-077 with a flag on twenty permissions, and `bun run ssk:spec:check` fails when the flag or an operation's declared refusal drifts from it. Eleven of the twenty have routes today.
- Test fixtures give a seeded account that holds such a permission an enrolled factor.
