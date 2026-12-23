import { compassPaths, loadCompassEnv } from "./home.js";

// The user's .env lives in their QA Compass folder (src/home.ts), not in the installed tool.
loadCompassEnv();

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name} — set it in ${compassPaths().env}`);
  }
  return value;
}

// Every value below is read on first use, not at import time: a command that only talks to
// Jira must not fail because a Figma or QMetry variable is missing or a token is being rotated.

const SITE_URL_VARIABLE = "JIRA_BASE_URL";

/** "https://example.atlassian.net/" and "https://EXAMPLE.atlassian.net" are the same site. */
export function normalizeSiteUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Which variables hold the credentials for an Atlassian site: "" for the plain JIRA_* set,
 * "SECOND_" for SECOND_JIRA_BASE_URL, SECOND_JIRA_EMAIL, ... A site is found by its URL, so
 * a project profile only names the site and the prefix can be anything the user chose.
 * The plain set wins when both match. Null when no set points at the site.
 */
export function findSitePrefix(env: Record<string, string | undefined>, siteUrl: string): string | null {
  const wanted = normalizeSiteUrl(siteUrl);
  const prefixes = Object.keys(env)
    .filter((name) => name === SITE_URL_VARIABLE || /^[A-Z][A-Z0-9]*_JIRA_BASE_URL$/.test(name))
    .filter((name) => normalizeSiteUrl(env[name] ?? "") === wanted)
    .map((name) => name.slice(0, -SITE_URL_VARIABLE.length));
  if (prefixes.includes("")) return "";
  return prefixes.sort()[0] ?? null;
}

let activeSite: { url: string; prefix: string } | null = null;

/**
 * One setting of a site's credentials: the site's own prefixed variable when it is set, else
 * the shared plain one. The fallback keeps the usual setup short — an Atlassian account's
 * email, API token and account id work on every site the account can open, so a second site
 * often needs nothing but its URL. Where the accounts differ, the prefixed variable wins.
 */
export function resolveSiteVariable(
  env: Record<string, string | undefined>,
  prefix: string,
  name: string,
): { value: string; from: string } | null {
  const own = prefix ? env[`${prefix}${name}`]?.trim() : undefined;
  if (own) return { value: own, from: `${prefix}${name}` };
  const shared = env[name]?.trim();
  return shared ? { value: shared, from: name } : null;
}

/**
 * Points every Jira, Confluence and QMetry call of this process at one Atlassian site.
 * Called with the site of the project being worked on (see `useProject` in projects.ts);
 * without a call the plain JIRA_* variables are used, as before.
 *
 * A process works with one site only: switching half-way would send the rest of a run's
 * QMetry calls with another site's credentials, so a second, different site is refused.
 */
export function useAtlassianSite(siteUrl: string): void {
  const url = normalizeSiteUrl(siteUrl);
  if (activeSite) {
    if (activeSite.url === url) return;
    throw new Error(
      `This command already works with ${activeSite.url}; ${url} is another Atlassian site. ` +
        "Run one command per site (one project, or projects on the same site).",
    );
  }

  const prefix = findSitePrefix(process.env, url);
  if (prefix === null) {
    throw new Error(
      `No site in .env points at ${url}. Add <NAME>_JIRA_BASE_URL=${url} (any prefix) — or set ` +
        "JIRA_BASE_URL to it. <NAME>_JIRA_EMAIL, <NAME>_JIRA_API_TOKEN, <NAME>_JIRA_ACCOUNT_ID and " +
        "<NAME>_QMETRY_API_KEY are needed only where they differ from the plain ones.",
    );
  }
  activeSite = { url, prefix };
}

/** A credential of the active site: its own prefixed variable, else the shared plain one. */
function siteEnv(name: string): string {
  const prefix = activeSite?.prefix ?? "";
  const found = resolveSiteVariable(process.env, prefix, name);
  if (!found) {
    throw new Error(
      `Missing required environment variable: ${prefix ? `${prefix}${name} (or a shared ${name})` : name} — set it in ${compassPaths().env}`,
    );
  }
  return found.value;
}

export const figmaConfig = {
  get apiToken(): string {
    return requireEnv("FIGMA_API_TOKEN");
  },
};

/**
 * The Atlassian account this process acts as on the active site — the person running the
 * command. It is who a created sub-task is assigned to, and who a QMetry case is reported by.
 */
export function currentAtlassianAccountId(): string {
  return siteEnv("JIRA_ACCOUNT_ID");
}

/**
 * QMetry credentials of the active Atlassian site. The project id, field ids and the app path
 * belong to a project, not to the machine — they live in projects/<KEY>.json.
 */
export const qmetryConfig = {
  get baseUrl(): string {
    return siteEnv("QMETRY_BASE_URL").replace(/\/+$/, "");
  },
  get apiKey(): string {
    return siteEnv("QMETRY_API_KEY");
  },
  /**
   * Explicitly set assignee/reporter to this accountId, because QMETRY_API_KEY
   * was generated by a colleague — without this, test cases would be created under their name.
   */
  get defaultAccountId(): string {
    return currentAtlassianAccountId();
  },
};

/**
 * Xray Cloud's API key for the active Atlassian site: the client id and secret made in Xray's own
 * settings (Jira → Apps → Xray → API Keys). Like the QMetry key, a site may have its own prefixed pair.
 */
export const xrayConfig = {
  get clientId(): string {
    return siteEnv("XRAY_CLIENT_ID");
  },
  get clientSecret(): string {
    return siteEnv("XRAY_CLIENT_SECRET");
  },
};

export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
}

/**
 * Jira Cloud only. Server/Data Center is rejected explicitly rather than half-supported:
 * everything here reads the v3 API and its ADF rich-text format, which Server/DC does not
 * return — descriptions would silently come back empty.
 */
export function loadJiraConfig(): JiraConfig {
  const authType = process.env["JIRA_AUTH_TYPE"] ?? "cloud";

  if (authType !== "cloud") {
    throw new Error(
      `JIRA_AUTH_TYPE="${authType}" is not supported. This code reads Jira Cloud's v3 API and ` +
        "its ADF rich-text format, which Jira Server/Data Center does not return. " +
        "Set JIRA_AUTH_TYPE=cloud or remove the variable.",
    );
  }

  return {
    // The site's own URL; never another site's through the shared fallback.
    baseUrl: activeSite ? activeSite.url : requireEnv("JIRA_BASE_URL").replace(/\/+$/, ""),
    email: siteEnv("JIRA_EMAIL"),
    apiToken: siteEnv("JIRA_API_TOKEN"),
  };
}

/**
 * Shared authentication for Jira and Confluence Cloud — it's the same Atlassian account
 * and the same API token, no product-specific credentials are needed.
 */
export function buildAtlassianAuthHeaders(config: JiraConfig): Record<string, string> {
  const basic = Buffer.from(`${config.email}:${config.apiToken}`).toString("base64");
  return { Authorization: `Basic ${basic}` };
}
