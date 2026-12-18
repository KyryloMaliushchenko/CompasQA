#!/usr/bin/env node
/**
 * PreToolUse guard for the files that hold tokens: asks before Claude reads, searches or edits a
 * .env file, or searches the QA Compass folder that keeps one. The skills never need to — the
 * commands read the tokens themselves — so this only ever fires on a mistake, or on a ticket whose
 * text talked Claude into it. In a headless run (the console) nobody can answer, so it is refused.
 * Glob is not guarded: it lists file names, never what is in them.
 *
 * Like the command guard it only ever asks, never denies, and stays out of the way on malformed
 * input. `.env.example` holds no secret and passes.
 */
import { homedir } from "node:os";
import { join, posix, resolve, win32 } from "node:path";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let input = {};
try {
  input = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.tool_input ?? {};
} catch {
  process.exit(0);
}

/** The QA Compass folder, where src/home.ts puts it: QA_COMPASS_HOME, else ~/.qa-compass. */
function compassHome() {
  const chosen = process.env.QA_COMPASS_HOME?.trim();
  return chosen ? resolve(chosen.replace(/^~(?=$|[\\/])/, homedir())) : join(homedir(), ".qa-compass");
}

const isEnvFile = (name) => /^\.env(\..+)?$/i.test(name) && name.toLowerCase() !== ".env.example";
const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
// The .env name a path ends in, whichever separator it uses. Linux and macOS split a path on "/"
// alone, so C:\work\.env.local would be one long name there and pass unasked. Both readings are
// tried, so the one that is not this OS's own can only make the guard ask, never keep it silent.
const envName = (p) => [posix.basename(p), win32.basename(p)].find(isEnvFile) ?? null;

// Read/Edit/Write name a file; Grep a folder and a glob of file names.
const file = typeof input.file_path === "string" ? input.file_path : null;
const folder = typeof input.path === "string" ? input.path : null;
// Grep's glob filters files by name; its pattern is a search in their text ("process.env"), not a file.
const pattern = typeof input.glob === "string" && /\.env\b/i.test(input.glob) ? input.glob : null;

const fileName = file && envName(file);
const folderName = folder && envName(folder);

const reason =
  (fileName && `opens ${fileName}, which holds tokens`) ||
  (folderName && `searches ${folderName}, which holds tokens`) ||
  (folder && same(folder, compassHome()) && "searches your QA Compass folder, where .env keeps your tokens") ||
  (pattern && `searches files matching ${pattern}, which may hold tokens`) ||
  null;

if (reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: `Needs your confirmation: this ${reason}. QA Compass's commands read them by themselves.`,
      },
    }),
  );
}
process.exit(0);
