import type { NextFunction, Request, Response } from "express";

/**
 * What the browser may do with what this server sends. The console's own page runs only its own
 * scripts and talks only to this server; a saved report is shown as a document with **no** script
 * at all, in a sandbox that gives it an origin of its own.
 *
 * Reports matter most: they are rendered from ticket text, which anyone who can edit a ticket
 * writes, and they are served from the console's own origin — so a script that slipped through the
 * renderer could post to every write route as if it were the page (`fromThisPage` checks the
 * Origin, which would be right). The renderer escapes everything; the sandbox is there for the day
 * it misses something.
 */
export const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // React sets style attributes; an inline style cannot run anything.
  "style-src 'self' 'unsafe-inline'",
  // The tab's icon is drawn as a data: URL (web/src/tabStatus.ts).
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const REPORT_POLICY = [
  "sandbox",
  "default-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export const REPORTS_PATH = "/api/reports";

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  // As Express routes it: case ignored, repeated slashes folded — /API/Reports/x.html is a report too.
  const path = req.path.replace(/\/{2,}/g, "/").toLowerCase();
  const report = path === REPORTS_PATH || path.startsWith(`${REPORTS_PATH}/`);
  res.set("Content-Security-Policy", report ? REPORT_POLICY : PAGE_POLICY);
  res.set("X-Content-Type-Options", "nosniff");
  // A story's key and the console's address stay here when a link to Jira or GitHub is followed.
  res.set("Referrer-Policy", "no-referrer");
  next();
}
