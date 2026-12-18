import fs from "node:fs/promises";
import { figmaConfig } from "../config.js";
import { request, requestJson } from "../http.js";

export interface FigmaFrameRef {
  fileKey: string;
  nodeId: string;
}

/**
 * Parses a Figma frame link (the kind pasted into tickets) into a fileKey and nodeId.
 *
 * - In the URL the nodeId is written with a dash ("1203-4567"), while the Figma API expects
 *   a colon ("1203:4567") — otherwise the API simply won't find the node. Older links carry
 *   the colon percent-encoded ("1203%3A4567").
 * - /design/, /file/, /proto/ (prototype) and /board/ (FigJam) links all point at a file.
 * - On a branch link (/design/<fileKey>/branch/<branchKey>/…) the node lives in the branch,
 *   so the branch key is the file to render.
 */
export function parseFigmaUrl(url: string): FigmaFrameRef {
  const fileKeyMatch = url.match(/figma\.com\/(?:design|file|proto|board)\/([a-zA-Z0-9]+)(?:\/branch\/([a-zA-Z0-9]+))?/);
  const nodeIdMatch = url.match(/[?&]node-id=([0-9]+(?:-|:|%3A)[0-9]+)/i);

  if (!fileKeyMatch || !nodeIdMatch) {
    throw new Error(
      `Could not parse the Figma frame link: ${url}. Expected a URL with /design/<fileKey>/... and ?node-id=<id>.`,
    );
  }

  return {
    fileKey: fileKeyMatch[2] ?? fileKeyMatch[1]!,
    nodeId: decodeURIComponent(nodeIdMatch[1]!).replace("-", ":"),
  };
}

/**
 * Renders the given frame to PNG and saves it locally — so the design can be
 * "looked at" (vision), like an ordinary screenshot.
 */
export async function fetchFigmaFrameImage(
  ref: FigmaFrameRef,
  outPath: string,
): Promise<string> {
  const renderResult = await requestJson<{ err: string | null; images: Record<string, string | null> }>(
    `https://api.figma.com/v1/images/${ref.fileKey}?ids=${encodeURIComponent(ref.nodeId)}&format=png`,
    { headers: { "X-Figma-Token": figmaConfig.apiToken } },
    // Rendering a large frame can take a while on Figma's side.
    { label: "Figma API (render)", timeoutMs: 120_000 },
  );

  if (renderResult.err) {
    throw new Error(`Figma API render error: ${renderResult.err}`);
  }

  const imageUrl = renderResult.images[ref.nodeId];
  if (!imageUrl) {
    throw new Error(
      `Figma did not return an image for nodeId "${ref.nodeId}" — the node may be wrong, or the file may not be accessible.`,
    );
  }

  const imageResponse = await request(imageUrl, {}, { label: "Figma image download", timeoutMs: 120_000 });
  const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());
  await fs.writeFile(outPath, imageBuffer);

  return outPath;
}

/** Who the Figma token belongs to — how setup proves the token works, at the cost of one request. */
export async function getFigmaMe(): Promise<{ handle: string }> {
  return requestJson<{ handle: string }>(
    "https://api.figma.com/v1/me",
    { headers: { "X-Figma-Token": figmaConfig.apiToken } },
    { label: "Figma API (me)" },
  );
}
