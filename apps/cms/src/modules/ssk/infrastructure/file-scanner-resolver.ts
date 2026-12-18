/**
 * Which `SskFileScanner` this process uses (S1/21). There is no product adapter yet:
 * choosing one is the owner's decision (OD-26, ADR-SSK-0008 is still proposed), and the
 * adapter for it will be chosen here, from configuration the owner sets. Until then the
 * answer is the adapter that fails closed.
 */
import type { ScanVerdict, SskFileScanner } from "../application/file-scanner";

/**
 * The adapter for "no scanner is configured". It never says `clean`: every file it is
 * asked about stays pending, held in quarantine, and the job reports how many.
 */
export const unconfiguredFileScanner: SskFileScanner = {
  name: "unconfigured",
  async scan(): Promise<ScanVerdict> {
    return { verdict: "unavailable", reason: "no_scanner_configured" };
  }
};

export function resolveSskFileScanner(): SskFileScanner {
  return unconfiguredFileScanner;
}
