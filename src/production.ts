import { loadCompassEnv } from "./home.js";

/**
 * Which hosts are production is the team's to say, never this tool's to guess. `PRODUCTION_HOSTS`
 * in .env lists them, comma-separated (`app.example.com, api.example.com`); a host matches with
 * any port and in any letter case.
 *
 * A command that would write to an environment refuses to run while the list is missing — not
 * knowing which host is production is not the same as knowing that this one is not.
 */

// The refusal must not depend on whether some other import happened to load .env first.
loadCompassEnv();

/** The listed production hosts, or null when .env names none. */
export function productionHosts(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const hosts = (env["PRODUCTION_HOSTS"] ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0);
  return hosts.length > 0 ? hosts : null;
}

export const PRODUCTION_HOSTS_MISSING =
  "PRODUCTION_HOSTS is not set in .env — list the production hosts there (comma-separated), " +
  "so that a run can refuse them. Until then nothing that writes to an environment starts.";

/** Whether a URL's host is one of the listed production hosts. Not a URL is not production. */
export function isProductionHost(url: string, hosts: readonly string[]): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hosts.includes(hostname);
}
