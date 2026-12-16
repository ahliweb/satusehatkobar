---
bump: patch
type: fix
impact: internal
---

# Point the SSK stack DSNs at the stack's own database container

The first staging install found that `cms`, which also joins the shared Traefik network, resolved the bare host `postgres` to another service's database there, so every database-backed route answered 404. The example env files now name `<project>-postgres` (`ssk-staging-postgres`, `ssk-prod-postgres`), and `tests/ssk-deploy-compose.test.mjs` pins that. `docs/ssk/penerapan.md` records the other lessons of that install: the init-script permissions under `umask 077`, `docker compose run` reading a script's stdin, and bootstrapping the tenant behind an unreachable host before the public route exists. `docs/ssk/status.md` records that staging is running.
