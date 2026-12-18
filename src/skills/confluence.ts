import { loadJiraConfig, buildAtlassianAuthHeaders } from "../config.js";
import { adfToText, type AdfNode } from "../adf.js";
import { requestJson } from "../http.js";
import { useDefaultSite } from "../projects.js";

/**
 * Fetches the raw JSON of a Confluence Cloud page (REST API v2).
 * The same Atlassian site and the same token as for Jira — so it's the same config,
 * just a different path (/wiki/...) instead of (/rest/api/...).
 * body-format=atlas_doc_format — so the page content comes back in ADF format,
 * just like Jira, and adfToText() can be reused. The site is JIRA_BASE_URL, else the default
 * project's site.
 */
export async function fetchConfluencePageRaw(pageId: string): Promise<unknown> {
  useDefaultSite();
  const config = loadJiraConfig();
  const url = `${config.baseUrl}/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`;

  return requestJson<unknown>(
    url,
    { headers: { ...buildAtlassianAuthHeaders(config), Accept: "application/json" } },
    { label: `Confluence API (page ${pageId})` },
  );
}

interface ConfluenceSearchResultRaw {
  totalSize: number;
  results: Array<{
    content: {
      id: string;
      type: string;
      title: string;
      space?: { key: string; name: string };
    };
    excerpt: string;
    url: string;
    lastModified: string;
    friendlyLastModified: string;
  }>;
}

export interface ConfluenceSearchResult {
  id: string;
  title: string;
  excerpt: string;
  url: string;
  /** Last edit date — the main trust signal: the space is rarely updated and holds a lot of stale content. */
  lastModified: string;
  friendlyLastModified: string;
  spaceKey: string | null;
  spaceName: string | null;
}

export interface ConfluenceSearchResponse {
  /** Total number of matching pages — a large number means the query is too broad. */
  totalSize: number;
  results: ConfluenceSearchResult[];
}

/**
 * Searches Confluence by keywords (CQL). Uses API v1
 * (/wiki/rest/api/search), because v2 doesn't yet have full-text search.
 * The excerpt in the response is a ready-made short snippet with the match highlighted,
 * handy for judging a result's relevance before opening the full page.
 */
export async function searchConfluence(
  query: string,
  spaceKey?: string,
  limit = 10,
): Promise<ConfluenceSearchResponse> {
  useDefaultSite();
  const config = loadJiraConfig();
  const escapedQuery = query.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const cql = spaceKey
    ? `text ~ "${escapedQuery}" and space = "${spaceKey}" and type = page`
    : `text ~ "${escapedQuery}" and type = page`;
  const url =
    `${config.baseUrl}/wiki/rest/api/search?cql=${encodeURIComponent(cql)}` +
    `&limit=${limit}&expand=content.space`;

  const raw = await requestJson<ConfluenceSearchResultRaw>(
    url,
    { headers: { ...buildAtlassianAuthHeaders(config), Accept: "application/json" } },
    { label: "Confluence API (search)" },
  );

  return {
    totalSize: raw.totalSize,
    results: raw.results.map((result) => ({
      id: result.content.id,
      title: result.content.title,
      excerpt: result.excerpt,
      url: `${config.baseUrl}${result.url}`,
      lastModified: result.lastModified,
      friendlyLastModified: result.friendlyLastModified,
      spaceKey: result.content.space?.key ?? null,
      spaceName: result.content.space?.name ?? null,
    })),
  };
}

interface ConfluenceApiPage {
  id: string;
  title: string;
  status: string;
  spaceId: string;
  version: { number: number; createdAt: string };
  // value is a string containing ADF JSON text, not a ready object (a Confluence API v2 quirk).
  body: { atlas_doc_format: { value: string } };
}

export interface ConfluencePageSummary {
  id: string;
  title: string;
  status: string;
  spaceId: string;
  version: number;
  /** When the current version was saved — the page's age is the main signal of whether to trust it. */
  lastModified: string;
  content: string;
}

/** Fetches a Confluence page and returns its content as plain text, ready for analysis. */
export async function getConfluencePage(pageId: string): Promise<ConfluencePageSummary> {
  const raw = (await fetchConfluencePageRaw(pageId)) as ConfluenceApiPage;
  const adfDoc = JSON.parse(raw.body.atlas_doc_format.value) as AdfNode;

  return {
    id: raw.id,
    title: raw.title,
    status: raw.status,
    spaceId: raw.spaceId,
    version: raw.version.number,
    lastModified: raw.version.createdAt,
    content: adfToText(adfDoc).trim(),
  };
}
