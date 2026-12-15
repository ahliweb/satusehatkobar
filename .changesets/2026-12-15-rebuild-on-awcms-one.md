---
bump: minor
type: structure
impact: public
---

# Rebuild Satu Sehat Kobar on the awcms-one template

The earlier AWCMS-Micro tree is retired and the product starts again from its concept, because issuing numbered letters needs row locks, database-enforced scoping and scheduled workers that the old base did not have.

- The AWCMS foundation runs on PostgreSQL 18 with the `landing` public site.
- Slice S1, from agenda to issued letter, is specified in `docs/ssk/`: requirements, threats, data, access, algorithms and an OpenAPI contract with a generated mock.
- `bun run ssk:spec:check` proves that the specification agrees with itself.
- A clickable prototype is ready for usability tests.
- No SSK feature code exists. It waits for Gate 9.
