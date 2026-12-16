---
bump: patch
type: structure
impact: internal
---

# Add the SSK compose override for a Traefik-fronted Docker host

Adds `ops/ssk/traefik.override.yaml`, a small override on top of `compose.production.yaml` that publishes `cms` through an existing Traefik proxy and gives containers, volumes, images and the project a per-environment name so a staging and a production stack can share one host. Adds per-environment example env files (placeholders only), `tests/ssk-deploy-compose.test.mjs`, and the runbook `docs/ssk/penerapan.md`. `compose.production.yaml` is unchanged. Nothing is deployed by this change.
