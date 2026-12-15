# Monorepo map

What is root-owned, what is a synchronised subtree, and what is still planned — the one fact code alone cannot tell a reader, because a directory that does not exist yet leaves no trace to grep for.

| Path | What it is | Owned by |
| --- | --- | --- |
| `apps/cms/` | `ahliweb/awcms` v10.3.0, embedded whole via `git subtree`, full history preserved — carries the one `commerce` module (catalog, marketing, orders — [ADR-0008](../../docs/adr/0008-one-commerce-module-carries-the-whole-store-not-three.md)) | upstream (`ahliweb/awcms`) — sync only, never hand-edited locally |
| `apps/storefront/` | The public Astro storefront — full catalog + news parity, cart, checkout, order tracking, wishlist; `output: "static"` throughout, cart/checkout call `apps/cms`'s anonymous API from the browser ([ADR-0007](../../docs/adr/0007-cart-and-checkout-stay-static-the-browser-calls-anonymous-commerce-endpoints.md)) | this repo |
| `packages/config/` | Shared `tsconfig` preset | this repo |
| `packages/gerbang/` | This workspace's audit gates, as a package | this repo |
| `packages/kontrak/` | The type-only DTO contract `apps/storefront` imports from `apps/cms`, plus its import-direction gate | this repo |
| `tools/`, `tests/`, `.changesets/` | Cross-workspace scripts, root gate tests, release notes | this repo |
| `knowledge/` | This directory — the federated Graphify + Obsidian workflow | this repo |
| `.claude/skills/` | `awcms-one-storefront`, `awcms-one-commerce` — how-to guides for adding a storefront page or a commerce table/endpoint through the module | this repo |
| `compose.yaml`, `docker/postgres-init/` | A disposable local/CI PostgreSQL ([issue #25](https://github.com/ahliweb/awcms-one/issues/25)) — never production | this repo |

## Why `apps/cms` embeds `awcms` whole, not as a dependency

The commerce module this platform needs depends on `awcms` shared infrastructure with no standalone package — `withTenant`, `authorizeInTransaction`, `appendDomainEvent`, `recordAuditEvent`, the module contract, the SQL migration runner. Depending on it as a package would mean re-exporting all of that; embedding it via `git subtree` keeps upstream's full commit history inside this repo instead, so fixes flow in both directions.

## Why this repo exists at all

It is the product repository of Satu Sehat Kobar, started from the `awcms-one` template. The product's reasons are in [`docs/ssk/blueprint.md`](../../docs/ssk/blueprint.md), what was kept of the earlier design in [`docs/ssk/asal-konsep.md`](../../docs/ssk/asal-konsep.md), and what exists today in [`docs/ssk/status.md`](../../docs/ssk/status.md). The commerce module and the store and news build profiles came with the template and are not part of the product.
