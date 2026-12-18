import { searchConfluence } from "../skills/confluence.js";

function monthsSince(isoDate: string): number {
  const days = (Date.now() - new Date(isoDate).getTime()) / (1000 * 60 * 60 * 24);
  return Math.floor(days / 30);
}

/** Confluence marks matches with its own @@@hl@@@...@@@endhl@@@ tags — they only clutter the console. */
function cleanExcerpt(excerpt: string): string {
  return excerpt
    .replace(/@@@endhl@@@/g, "")
    .replace(/@@@hl@@@/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function main() {
  const query = process.argv[2];
  const spaceKey = process.argv[3];

  if (!query) {
    console.error('Usage: qa-compass confluence:search "discount rules" [SPACE_KEY]');
    process.exit(1);
  }

  const { totalSize, results } = await searchConfluence(query, spaceKey);

  console.log(`"${query}" — matches: ${totalSize}, shown: ${results.length}`);
  if (totalSize > 50) {
    console.log("(way too many matches — the query is too broad, narrow the wording)");
  }
  console.log();

  results.forEach((result, index) => {
    const age = monthsSince(result.lastModified);
    const space = result.spaceName ? `${result.spaceName} (${result.spaceKey})` : "—";
    console.log(`[${index + 1}] ${result.title}`);
    console.log(`    space: ${space} | updated: ${result.friendlyLastModified} (${age} mo. ago)`);
    console.log(`    pageId: ${result.id}`);
    console.log(`    ${result.url}`);
    console.log(`    ${cleanExcerpt(result.excerpt).slice(0, 300)}`);
    console.log();
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
