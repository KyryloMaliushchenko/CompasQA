import { compassPaths, type CompassPaths } from "../home.js";

/**
 * Where this user's QA Compass data is: the .env, the project profiles, the saved analyses and the
 * bug drafts (src/home.ts). Read-only, no network, no credentials needed.
 *
 *   qa-compass paths            — all of them, as JSON
 *   qa-compass paths analyses   — one of them, as a bare path (a skill writes its report there)
 */

const USAGE = `Usage:
  qa-compass paths [home|env|projects|analyses|bugDrafts|checks|consoleKey|consoleOpen]`;

function main() {
  const paths = compassPaths();
  const [which] = process.argv.slice(2);
  if (which === undefined) {
    console.log(JSON.stringify(paths, null, 2));
    return;
  }
  if (!(which in paths)) {
    console.error(`Unknown folder: ${which}\n${USAGE}`);
    process.exit(1);
  }
  console.log(paths[which as keyof CompassPaths]);
}

main();
