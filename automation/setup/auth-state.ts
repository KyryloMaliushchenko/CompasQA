import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Saved browser sessions live in the repo's existing gitignored auth directory — they hold a
 * live session token and must never be committed.
 */
const AUTH_DIR = fileURLToPath(new URL("../../playwright/.auth/", import.meta.url));

/**
 * One session file per environment.
 *
 * A session minted by one environment is usually accepted only there, so replaying one
 * environment's session against another does not fail loudly — the app simply serves the sign-in screen, and a check that
 * only looks for a rendered page reads that as a successful run. Keying the file by host is what
 * makes switching APP_BASE_URL safe: an environment the suite has not logged into yet has no
 * file, so the setup project logs in instead of reusing someone else's session.
 */
export function authStateFile(baseUrl: string): string {
  let host: string;
  try {
    host = new URL(baseUrl).host;
  } catch {
    // An unparseable base URL still needs a stable, collision-free file name rather than a crash
    // here — the run will fail later with a message about the URL itself, which is the useful one.
    host = `invalid-${createHash("sha256").update(baseUrl).digest("hex").slice(0, 12)}`;
  }
  return path.join(AUTH_DIR, `${host.replace(/[^a-zA-Z0-9.-]/g, "_")}.json`);
}
