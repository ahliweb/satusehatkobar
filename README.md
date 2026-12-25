🇬🇧 English (source) · 🇮🇩 [Bahasa Indonesia](README.id.md)

[![License](https://img.shields.io/badge/License-MIT-blue)](LICENSE) [![runtime](https://img.shields.io/badge/runtime-Bun-blue?logo=bun&logoColor=white)](https://bun.sh)

# Satu Sehat Kobar

Satu Sehat Kobar (SSK) is an internal work application for a district health office and its health facilities. Staff plan activities, request a duty letter (Surat Tugas), have it approved step by step, and receive an official numbered document. A later slice (E1) lets stakeholders outside the office, from national level down to neighbourhood heads (RW and RT), see the schedules shared with their region through a named account. Another (E2) adds certified electronic signatures and registration in SRIKANDI, the national records application.

It holds **no patient data** and does not replace SRIKANDI.

## Where it stands

| Part | State |
| --- | --- |
| AWCMS foundation: admin, tenants, identity, audit, public site | Runs locally |
| Specification of slices S1 (agenda to issued letter), E1 (regional access) and E2 (electronic signature and SRIKANDI) | Complete draft |
| Connection to BSrE and SRIKANDI | **None.** Only a local simulation |
| API contract with a generated mock | Draft |
| Clickable prototype | Ready for usability tests; none has been held |
| SSK features (module `ssk`) | Slice S1 is in the code and has no recorded installation on a server. Work started under an owner exception ([ADR-SSK-0014](docs/ssk/adr/0014-pengecualian-gerbang-oleh-pemilik.md)); Gate 9 has not passed |
| Staging | Running since 17 December 2026 with one synthetic tenant |
| Production | None |

The live record is [`docs/ssk/status.md`](docs/ssk/status.md).

## Start here

| You are | Read |
| --- | --- |
| A health office employee or decision maker | [`docs/ssk/README.md`](docs/ssk/README.md) (Indonesian) |
| Testing the prototype | Open `design/prototype/index.html` in a browser, then [`docs/ssk/ux.md`](docs/ssk/ux.md) |
| A contributor or an AI agent | [`AGENTS.md`](AGENTS.md), then [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| Looking for a reference on the inherited platform | [`docs/README.md`](docs/README.md) |
| Reporting a vulnerability | [`SECURITY.md`](SECURITY.md) |

## Run it locally

You need Bun 1.4.5 and Docker.

```bash
cp .env.example .env
cp apps/cms/.env.example apps/cms/.env
bun install --frozen-lockfile
bun run db:up
bun run db:migrate:cms
bun test
```

| Command | Purpose |
| --- | --- |
| `bun run ssk:spec` | Check the specification and regenerate its catalog |
| `bun run ssk:spec:check` | The same check, failing when the catalog is stale |
| `bun run ssk:mock` | Serve the API contract's examples on port 4323 |
| `bun run ssk:mock:esign` | Simulate the BSrE signing service on port 4324 |
| `bun run ssk:prototype` | Build the clickable prototype |
| `bun run ssk:prototype:check` | Drive the prototype in a real browser, with axe |
| `bun run ssk:prototype:export` | Write the screenshots and the print sample next to the prototype |
| `bun run check:cms` | The full gate chain of `apps/cms` |
| `bun run ci` | Every local CI leg of this product |

## How it is built

```
apps/cms/          ahliweb/awcms, embedded whole with git subtree: admin, API, database
apps/storefront/   the public site, built with SITE_PROFILE=landing
docs/ssk/          product documents, specification and API contract
design/prototype/  the clickable prototype; not product code
tools/ssk/         specification checker, mock server, prototype builder
packages/, tools/  gates, shared contract and release tooling, inherited
```

The repository was initialised from the [`ahliweb/awcms-one`](https://github.com/ahliweb/awcms-one) template, history included, so that fixes keep flowing in. Modules that SSK does not use, such as commerce, came along. They are not part of this product, and switching them off for its tenant is on the [backlog](docs/ssk/backlog.md). The earlier AWCMS-Micro tree is retired; [`docs/ssk/asal-konsep.md`](docs/ssk/asal-konsep.md) says what was kept of its concept.

## Licence

[MIT](LICENSE).
