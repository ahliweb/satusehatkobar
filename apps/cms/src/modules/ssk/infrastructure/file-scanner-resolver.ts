/**
 * Which `SskFileScanner` this process uses (S1/21; OD-26, ADR-SSK-0008): the ClamAV
 * daemon named by `SSK_CLAMD_HOST`, or an adapter that holds every file. Nothing here
 * falls back to "clean", and a half-finished configuration holds the files too.
 */
import type { SskFileScanner } from "../application/file-scanner";
import {
  createClamdFileScanner,
  type ClamdSettings
} from "./clamd-file-scanner";

/** The port in the sample configuration of clamd, and the one the official image opens. */
const DEFAULT_CLAMD_PORT = "3310";
const MAX_SIGNATURE_AGE_LIMIT_DAYS = 365;

/** An adapter that never says `clean`: every file it is asked about stays in quarantine. */
function holdingScanner(reason: string): SskFileScanner {
  return {
    name: "unconfigured",
    async scan() {
      return { verdict: "unavailable", reason, scannerDown: true };
    }
  };
}

export const unconfiguredFileScanner = holdingScanner("no_scanner_configured");

/** A whole number from 1 to `max`, or `null`. */
function wholeNumber(value: string | undefined, max: number): number | null {
  const text = value?.trim() ?? "";
  const number = /^\d{1,5}$/.test(text) ? Number(text) : 0;

  return number >= 1 && number <= max ? number : null;
}

/**
 * The daemon the environment names: `null` without a host, or the reason code of what is
 * wrong. `SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS` has no default: how old signatures may be is
 * the owner's decision, and without it no file turns clean.
 */
export function readClamdSettings(
  env: NodeJS.ProcessEnv
): ClamdSettings | { problem: string } | null {
  const host = env.SSK_CLAMD_HOST?.trim();

  if (!host) {
    return null;
  }

  const port = wholeNumber(env.SSK_CLAMD_PORT || DEFAULT_CLAMD_PORT, 65535);

  if (port === null) {
    return { problem: "scanner_port_invalid" };
  }

  const maxSignatureAgeDays = wholeNumber(
    env.SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS,
    MAX_SIGNATURE_AGE_LIMIT_DAYS
  );

  return maxSignatureAgeDays === null
    ? { problem: "signature_age_limit_missing" }
    : { host, port, maxSignatureAgeDays };
}

export function resolveSskFileScanner(
  env: NodeJS.ProcessEnv = process.env
): SskFileScanner {
  const settings = readClamdSettings(env);

  if (!settings) {
    return unconfiguredFileScanner;
  }

  return "problem" in settings
    ? holdingScanner(settings.problem)
    : createClamdFileScanner(settings);
}
