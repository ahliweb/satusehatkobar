/**
 * The port through which SSK asks whether an uploaded file is safe to serve (S1/21;
 * REQ-027, THR-011, ADR-SSK-0008).
 *
 * The product behind it is chosen by configuration (`file-scanner-resolver.ts`). The
 * contract the application relies on is small and fails closed:
 *
 *   - `clean`       the product examined the bytes and found nothing. The only verdict
 *                   that lets a file be served.
 *   - `infected`    the product found something. The file is rejected for good.
 *   - `unavailable` the product could not say (not configured, not reachable, timed
 *                   out, answered with something the adapter does not understand). The
 *                   file stays `pending`: held, never served, asked again on the next
 *                   run. A scanner that cannot answer never reads as clean.
 *
 * `scannerDown` tells the two kinds of `unavailable` apart. Set, no other file of this
 * run would get a verdict either, and the run stops early. Not set, only this file could
 * not be judged, and the run goes on: a file nobody can judge never holds up the rest.
 *
 * An adapter must map every failure to `unavailable`, and must never throw a verdict
 * of `clean` out of an error path. `reason` is a short code, never the content, a
 * file name or a signature text longer than a code.
 */
export type ScanVerdict =
  | { verdict: "clean" }
  | { verdict: "infected"; reason: string }
  | { verdict: "unavailable"; reason: string; scannerDown?: boolean };

export interface SskFileScanner {
  /** A short code of the adapter, written to the log, never to the content. */
  readonly name: string;
  scan(bytes: Uint8Array): Promise<ScanVerdict>;
}
