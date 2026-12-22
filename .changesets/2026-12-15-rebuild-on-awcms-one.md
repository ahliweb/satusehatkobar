---
bump: minor
type: structure
impact: public
---

# Rebuild Satu Sehat Kobar on the awcms-one template

The earlier AWCMS-Micro tree is retired and the product starts again from its concept, because issuing numbered letters needs row locks, database-enforced scoping and scheduled workers that the old base did not have.

- The AWCMS foundation runs on PostgreSQL 18 with the `landing` public site.
- Slice S1, from agenda to issued letter, is specified in `docs/ssk/`: requirements, threats, data, access, algorithms and an OpenAPI contract with a generated mock.
- The organisation below the health office (community health centres and their village units, the primary-class hospital, the pharmacy unit and the laboratory) is data that the checker validates, with an approval chain per level.
- Slice E1, non-public access for stakeholders from national level down to RW and RT, is specified. It reads a separate summary, never the internal agenda.
- The printed duty letter and travel letter follow the regency's 2025 regulation on official correspondence, with the travel letter signed by its own officer.
- Slice E2, electronic signing through BSrE and registration in SRIKANDI, is specified with contracts and a local simulation. No real service is connected, and the travel letter stays on paper.
- The template's plans, research and design drops for its store, booking and CRM products are removed. Links to them now point at the template's base commit.
- `bun run ssk:spec:check` proves that the specification agrees with itself.
- A clickable prototype is ready for usability tests.
- The rebuild itself holds no SSK feature code. Slice S1 followed under the owner's exception to Gate 9 (ADR-SSK-0014).
