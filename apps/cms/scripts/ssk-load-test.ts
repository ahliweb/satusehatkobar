/**
 * Entry point of `bun run ssk:load` (Satu Sehat Kobar, issue S1/23): the load test
 * of NFR-01 against a build on this machine. The implementation, the stages and
 * the loopback guard are in `tests/load/ssk-load.ts`; the numbers and the host they
 * were taken on are in `docs/ssk/hasil-uji-beban.md`. Deliberately not a
 * `*.test.ts` and not part of `bun run check`.
 */
import { main } from "../tests/load/ssk-load";

process.exit(await main());
