import { fetchConfluencePageRaw } from "../skills/confluence.js";

async function main() {
  const pageId = process.argv[2];

  if (!pageId) {
    console.error("Usage: qa-compass confluence:fetch 123456789");
    process.exit(1);
  }

  const page = await fetchConfluencePageRaw(pageId);
  console.log(JSON.stringify(page, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
