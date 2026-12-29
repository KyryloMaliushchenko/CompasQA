import { findSitePrefix, normalizeSiteUrl } from "./config.js";
import type { ImportedFrom, TestManagementKind } from "./testManagement/types.js";

/**
 * What a new user still has to set up, and what a failed connection check means in words they can
 * act on. Pure: `setup:status` and `setup:check` gather the facts, this decides what they say.
 *
 * "Ready" means the two things every part of QA Compass needs: a Jira Cloud site it can sign in to,
 * and one project profile. Everything else — QMetry, Xray, Figma, production hosts — belongs to a feature
 * and is offered, not required, because a team without QMetry must not be told it is half set up.
 */

export type CheckedService = "jira" | "qmetry" | "xray" | "figma";

export interface ProfileSummary {
  key: string;
  name: string;
  site: string;
  /** The tool the profile keeps test cases in: "qmetry", "xray", "csv" (read from exports), or "none". */
  testManagement: TestManagementKind;
  /** The reads an experimental tool holds back until `tool:check` passes them here; empty when none. */
  awaitingCheck?: string[];
  /** For "csv": when its exports were imported on this computer, or null when they have not been. */
  imported?: ImportedFrom | null;
}

export interface SetupFacts {
  env: Record<string, string | undefined>;
  home: string;
  envFile: string;
  envFileExists: boolean;
  profiles: ProfileSummary[];
  /** Profile files that do not load, with the first reason. */
  brokenProfiles: { file: string; problem: string }[];
}

export interface SetupStatus {
  ready: boolean;
  home: string;
  envFile: string;
  envFileExists: boolean;
  jira: { baseUrl: string | null; email: string | null; tokenSet: boolean; accountIdSet: boolean; complete: boolean };
  qmetry: { baseUrl: string | null; keySet: boolean };
  /** Whether both halves of an Xray API key are set; the region is a project's, in its profile. */
  xray: { keySet: boolean };
  figma: { tokenSet: boolean };
  productionHosts: string[];
  defaultProject: string | null;
  projects: (ProfileSummary & { siteHasCredentials: boolean })[];
  brokenProfiles: { file: string; problem: string }[];
}

const filled = (value: string | undefined): string | null => (value?.trim() ? value.trim() : null);

export function setupStatus(facts: SetupFacts): SetupStatus {
  const { env } = facts;
  const jira = {
    baseUrl: filled(env["JIRA_BASE_URL"]),
    email: filled(env["JIRA_EMAIL"]),
    tokenSet: Boolean(filled(env["JIRA_API_TOKEN"])),
    accountIdSet: Boolean(filled(env["JIRA_ACCOUNT_ID"])),
    complete: false,
  };
  jira.complete = Boolean(jira.baseUrl && jira.email && jira.tokenSet && jira.accountIdSet);
  const projects = facts.profiles.map((profile) => ({
    ...profile,
    siteHasCredentials: findSitePrefix(env, profile.site) !== null,
  }));
  const named = filled(env["JIRA_PROJECT_KEY"]);
  const defaultProject = named ?? (projects.length === 1 ? projects[0]!.key : null);
  return {
    ready: jira.complete && projects.some((project) => project.siteHasCredentials),
    home: facts.home,
    envFile: facts.envFile,
    envFileExists: facts.envFileExists,
    jira,
    qmetry: { baseUrl: filled(env["QMETRY_BASE_URL"]), keySet: Boolean(filled(env["QMETRY_API_KEY"])) },
    xray: { keySet: Boolean(filled(env["XRAY_CLIENT_ID"]) && filled(env["XRAY_CLIENT_SECRET"])) },
    figma: { tokenSet: Boolean(filled(env["FIGMA_API_TOKEN"])) },
    productionHosts: (env["PRODUCTION_HOSTS"] ?? "")
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean),
    defaultProject,
    projects,
    brokenProfiles: facts.brokenProfiles,
  };
}

/**
 * A site URL as setup accepts it: https, no path, no trailing slash. A pasted link into the site
 * (a board, an issue) is cut down to its origin — asking people to trim a URL is how the wrong one
 * gets typed. Null when it is not a web address at all.
 */
export function siteFromLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !url.hostname.includes(".")) return null;
  return normalizeSiteUrl(url.origin);
}

/**
 * The token a Jira check may send to `site`: the one pasted, else the saved one — but the saved
 * one only to the site it was saved with. The page names the site, and a typo or a look-alike
 * address would otherwise receive a token that is already on this machine and that, being an
 * Atlassian account's, works on every site the account can open. Null when one must be pasted.
 */
export function jiraTokenFor(site: string, pasted: string, saved: { site?: string | undefined; token?: string | undefined }): string | null {
  if (pasted.trim()) return pasted.trim();
  const savedSite = saved.site ? siteFromLink(saved.site) : null;
  return savedSite === site && saved.token?.trim() ? saved.token.trim() : null;
}

/** The QMetry Cloud regions, by the name a person picks. */
export const QMETRY_REGIONS = {
  us: "https://qtmcloud.qmetry.com",
  au: "https://syd-qtmcloud.qmetry.com",
} as const;

/**
 * What a failed check means, for a person who has just pasted a token. The HTTP status says almost
 * everything; the services' own texts are kept only where they carry the reason (an admin's block).
 */
export function explainCheckFailure(service: CheckedService, status: number | null, message: string): string {
  const first = message.split("\n")[0] ?? message;
  if (status === null) {
    if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(message)) return `${hostOf(service)} could not be found — check the address.`;
    if (/timed out/i.test(message)) return `${hostOf(service)} did not answer in time. Check the address and your connection.`;
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(message)) {
      return "The connection's certificate was not trusted — usually a company proxy that inspects traffic. Point NODE_EXTRA_CA_CERTS at its certificate.";
    }
    if (/ECONNREFUSED|ECONNRESET/.test(message)) return `The connection to ${hostOf(service)} was refused or cut. A VPN or a proxy may be in the way.`;
    return first;
  }
  if (service === "jira") {
    if (status === 401) return "Jira did not accept this email and API token. The token is the one from id.atlassian.com, not your password.";
    if (status === 403 && /admin blocked/i.test(message)) {
      return "This site's admin blocks API tokens from your organisation's accounts. Use an account of the site's own organisation.";
    }
    if (status === 403) return "Jira knows this account but refuses it access. Ask the site's admin for access to Jira.";
    if (status === 404) return "No Jira answered at this address. It should be your site's address, such as https://your-team.atlassian.net.";
  }
  if (service === "qmetry") {
    if (status === 401 || status === 403) {
      return "QMetry did not accept this API key here. Check the key (QMetry → Configuration → Open API) and the region.";
    }
    if (status === 404 && /not enabled/i.test(message)) return "QMetry is not enabled for this Jira project.";
    if (status === 404) return "QMetry has no such project in this region. Check the region.";
  }
  if (service === "xray") {
    if (status === 401 || status === 403) {
      return "Xray did not accept this API key in this region. The key is a client id and secret (XRAY_CLIENT_ID, XRAY_CLIENT_SECRET) from Jira → Apps → Xray → API Keys.";
    }
    if (status === 400) return `Xray refused the question QA Compass asked: ${first}`;
  }
  if (service === "figma" && (status === 401 || status === 403)) {
    return "Figma did not accept this token. It needs the \"File content: Read\" scope.";
  }
  if (status === 429) return `${hostOf(service)} is limiting requests right now. Try again in a minute.`;
  if (status >= 500) return `${hostOf(service)} answered with an error of its own (${status}). Try again later.`;
  return first;
}

function hostOf(service: CheckedService): string {
  return { jira: "Jira", qmetry: "QMetry", xray: "Xray", figma: "Figma" }[service];
}
