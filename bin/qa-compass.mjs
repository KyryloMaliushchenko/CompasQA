#!/usr/bin/env node
// The `qa-compass` command. QA Compass is TypeScript run through tsx, so the loader is registered
// in this process first; src/cli.ts then runs the command in the same process.
//
// The loader is given QA Compass's own tsconfig: run from a project of the user's, tsx would
// otherwise pick up that project's tsconfig.json from the working directory.
import { fileURLToPath } from "node:url";
import { register } from "tsx/esm/api";

register({ tsconfig: fileURLToPath(new URL("../tsconfig.json", import.meta.url)) });
const { main } = await import("../src/cli.ts");
await main(process.argv.slice(2));
