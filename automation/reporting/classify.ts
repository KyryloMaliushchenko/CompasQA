import type { FailureCause } from "./types.js";

/**
 * A connection-level failure means the environment went away mid-run, not that the application
 * broke. Shared test environments do this: TLS on 443 can reset while port 80 still
 * redirects, and it surfaces in the middle of an otherwise green suite.
 */
const ENVIRONMENT_PATTERNS = [
  /net::ERR_/i,
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EAI_AGAIN/i,
  /socket hang up/i,
  /getaddrinfo/i,
  /502 Bad Gateway/i,
  /503 Service Unavailable/i,
  /504 Gateway Time-?out/i,
  // The login setup's own words for a host that answered /login with an error status.
  /The environment did not serve the app:/,
];

/**
 * Exactly two verdicts can be reached from an error on its own, and a third would be invented.
 *
 * A connection-level error is the environment. Everything else — including the most common
 * failure of all, "waiting for locator" — reads identically whether the element is missing
 * because the application regressed or because the selector rotted. That call needs a human
 * who knows what changed, so the report asks for one instead of guessing and being confidently
 * wrong half the time.
 */
export function classifyFailure(error: string): FailureCause {
  return ENVIRONMENT_PATTERNS.some((pattern) => pattern.test(error)) ? "environment" : "triage";
}
