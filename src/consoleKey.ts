import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * The console's access key. The console listens on 127.0.0.1, which every account on the machine
 * can reach — on a shared Linux host or a Windows terminal server another user's `curl` would
 * otherwise read Jira and write to it with this user's tokens. So the server answers its API only
 * to a browser that holds this key, as a cookie it sets once from a link.
 *
 * The key lives in the user's QA Compass folder, readable by them alone, and stays the same across
 * restarts so an open tab keeps working. It never goes on a command line — other accounts can read
 * those — which is why `qa-compass console` opens a file that holds the link rather than the link
 * itself (the way Jupyter hands over its token).
 */

export const KEY_COOKIE = "qa_compass_key";
export const SESSION_PATH = "/api/session";

/** 256 random bits, URL-safe. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function isConsoleKey(value: string): boolean {
  return KEY_SHAPE.test(value);
}

/** Owner-only on macOS and Linux; on Windows the file inherits the user profile's own ACL. */
function restrict(file: string, platform: NodeJS.Platform): void {
  if (platform !== "win32") fs.chmodSync(file, 0o600);
}

/**
 * The key in `file`, created there if it is missing or not a key. Created with `wx`, so two
 * processes starting at once agree on one key instead of each writing its own.
 */
export function readOrCreateConsoleKey(file: string, platform: NodeJS.Platform = process.platform): string {
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (isConsoleKey(existing)) {
      restrict(file, platform);
      return existing;
    }
    fs.rmSync(file, { force: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const key = crypto.randomBytes(32).toString("base64url");
  try {
    fs.writeFileSync(file, `${key}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return readOrCreateConsoleKey(file, platform);
    throw error;
  }
  restrict(file, platform);
  return key;
}

/** The link that gives a browser the key: the server sets its cookie and sends it on to the page. */
export function sessionLink(pageUrl: string, key: string): string {
  return `${pageUrl.replace(/\/+$/, "")}${SESSION_PATH}?key=${encodeURIComponent(key)}`;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * The file `qa-compass console` opens: it posts the key to the session route at once. A form, not
 * a link, so the key is in neither the browser's history nor a synced copy of it; a local file has
 * no Content-Security-Policy, so its one line of script runs, and the button is there if it does not.
 */
export function openPageHtml(pageUrl: string, key: string): string {
  const action = escapeAttribute(`${pageUrl.replace(/\/+$/, "")}${SESSION_PATH}`);
  return (
    "<!doctype html>\n" +
    '<meta charset="utf-8">\n' +
    '<meta name="referrer" content="no-referrer">\n' +
    "<title>Opening QA Compass…</title>\n" +
    `<form method="post" action="${action}">\n` +
    `<input type="hidden" name="key" value="${escapeAttribute(key)}">\n` +
    '<p>Opening QA Compass… <button type="submit">Open it</button></p>\n' +
    "</form>\n" +
    "<script>document.forms[0].submit()</script>\n"
  );
}

/** Writes the page `openPageHtml` describes to `file`, readable by the user alone, and returns its path. */
export function writeOpenPage(file: string, pageUrl: string, key: string, platform: NodeJS.Platform = process.platform): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.rmSync(file, { force: true });
  fs.writeFileSync(file, openPageHtml(pageUrl, key), { encoding: "utf8", mode: 0o600, flag: "wx" });
  restrict(file, platform);
  return file;
}
