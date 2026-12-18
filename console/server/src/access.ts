import { timingSafeEqual } from "node:crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { KEY_COOKIE, SESSION_PATH } from "../../../src/consoleKey.ts";

/**
 * Who may use the API: a browser that holds the console's key (src/consoleKey.ts), as a cookie.
 * 127.0.0.1 is reachable by every account on the machine, and the API acts with this user's
 * tokens, so without it another user's `curl` — on a shared Linux host, a Windows terminal server —
 * could read Jira and write to it as them. The Host and Origin checks stop other *sites*; this
 * stops other *people*.
 *
 * Everything under /api needs the key, matched however the path is spelled (Express routes are
 * case-insensitive). Outside it are only the page's own files — public code, no data — and, inside
 * it, three things that hold none either: the route that hands the key over, the health check
 * (which says only that the server is up), and the two stylesheets a saved report links to. A
 * report is shown in a sandbox, so it fetches them as a different origin, without the cookie.
 *
 * The cookie is `SameSite=Lax`: a link from Jira that opens a report still carries it, while
 * another site's image or script requests to this port do not — they are answered 401 before any
 * agent command runs.
 */

const LOCKED =
  "This browser has not been given QA Compass's key. Open it with: qa-compass console " +
  "(or qa-compass console --link, for another browser).";
const PUBLIC_API = new Set(["/api/health", "/api/reports/report.css", "/api/reports/index.css"]);
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** The path as Express routes it: repeated slashes folded, case ignored. */
function routedPath(req: Request): string {
  return req.path.replace(/\/{2,}/g, "/").toLowerCase();
}

export function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

function sameKey(given: string, key: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function hasKey(req: Request, key: string): boolean {
  const given = cookieValue(req.get("Cookie"), KEY_COOKIE);
  return given !== null && sameKey(given, key);
}

/** Where the session route may send the browser on: a path of this server, never another host. */
export function safeNext(next: unknown): string {
  return typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
}

const readForm = express.urlencoded({ extended: false, limit: "1kb" });

/**
 * Hands the key to the browser: from `qa-compass console`'s open page (a form POST, so the key
 * stays out of the browser's history) or from the link `--link` prints (a GET). Either way the key
 * itself is the proof — the page that posts it is a local file with no origin to check.
 */
function openSession(req: Request, res: Response, key: string): void {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).type("text/plain").send("GET or POST only.");
    return;
  }
  readForm(req, res, () => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const given = req.method === "POST" ? body["key"] : req.query["key"];
    res.set("Cache-Control", "no-store");
    if (typeof given !== "string" || !sameKey(given, key)) {
      res.status(403).type("text/plain").send(`This link does not open QA Compass any more. ${LOCKED}`);
      return;
    }
    res.cookie(KEY_COOKIE, key, { httpOnly: true, sameSite: "lax", path: "/", maxAge: YEAR_MS });
    res.redirect(303, safeNext(req.method === "POST" ? body["next"] : req.query["next"]));
  });
}

export function accessControl(key: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const path = routedPath(req);
    if (path === SESSION_PATH) return openSession(req, res, key);
    if (path !== "/api" && !path.startsWith("/api/")) return next();
    if (PUBLIC_API.has(path) || hasKey(req, key)) return next();
    if (path.startsWith("/api/reports/")) {
      res.status(401).type("text/plain").send(LOCKED);
      return;
    }
    res.status(401).json({ error: LOCKED, locked: true });
  };
}
