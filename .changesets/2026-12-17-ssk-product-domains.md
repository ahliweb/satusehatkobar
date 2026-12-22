---
bump: patch
type: docs
impact: internal
---

# Use the product domains in the SSK prototype, contract and documents

By the owner's instruction of 17 December 2026, production is `ssk.dinkes.top` and staging is `ssk-staging.dinkes.top`. The guest book QR codes of the prototype now encode `https://ssk.dinkes.top/tamu/<token>` (with example tokens), the OpenAPI contract lists both servers and uses the production address in its examples, and `system-design.md`, `buku-tamu.md` and `status.md` record the addresses and the variables set at installation (`APP_URL`, `AWCMS_BASE_URL`, `TURNSTILE_EXPECTED_HOSTNAME`). `AGENTS.md` still requires `.test` domains in example data, except these two product addresses. Both names have had a DNS record since that day, and only staging is installed. No product code changes.
