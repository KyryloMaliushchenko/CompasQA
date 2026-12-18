import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { KEY_COOKIE } from "../../../src/consoleKey.ts";
import { accessControl, cookieValue, safeNext } from "./access.ts";

const KEY = "k".repeat(43);

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(accessControl(KEY));
  app.use((req, res) => {
    res.json({ reached: req.path });
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

const withKey = { headers: { Cookie: `other=1; ${KEY_COOKIE}=${KEY}` } };

test("the API answers only a browser holding the key, however the path is spelled", async () => {
  await withServer(async (base) => {
    for (const path of ["/api/issue/PROJ-1", "/API/issue/PROJ-1", "//api//issue/PROJ-1", "/api", "/api/reports/PROJ-1.html"]) {
      assert.equal((await fetch(base + path)).status, 401, path);
    }
    const wrong = await fetch(`${base}/api/issue/PROJ-1`, { headers: { Cookie: `${KEY_COOKIE}=${"x".repeat(43)}` } });
    assert.equal(wrong.status, 401);
    const locked = (await (await fetch(`${base}/api/onboarding`)).json()) as { locked?: boolean };
    assert.equal(locked.locked, true);
    assert.equal((await fetch(`${base}/api/issue/PROJ-1`, withKey)).status, 200);
  });
});

test("what holds no data is open: the page's files, the health check, a report's stylesheets", async () => {
  await withServer(async (base) => {
    for (const path of ["/", "/assets/index.js", "/api/health", "/api/reports/report.css", "/api/reports/index.css"]) {
      assert.equal((await fetch(base + path)).status, 200, path);
    }
  });
});

test("the session route sets the key as an HttpOnly Lax cookie and sends the browser on to a local path", async () => {
  await withServer(async (base) => {
    const viaLink = await fetch(`${base}/api/session?key=${KEY}&next=/?q=PROJ-1`, { redirect: "manual" });
    assert.equal(viaLink.status, 303);
    assert.equal(viaLink.headers.get("location"), "/?q=PROJ-1");
    const cookie = viaLink.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp(`^${KEY_COOKIE}=${KEY};`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const viaForm = await fetch(`${base}/api/session`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `key=${KEY}&next=//evil.example/`,
      redirect: "manual",
    });
    assert.equal(viaForm.status, 303);
    assert.equal(viaForm.headers.get("location"), "/");

    const wrong = await fetch(`${base}/api/session?key=nope`, { redirect: "manual" });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.headers.get("set-cookie"), null);
  });
});

test("next is a path of this server, never another host", () => {
  assert.equal(safeNext("/?q=PROJ-1"), "/?q=PROJ-1");
  assert.equal(safeNext("//evil.example"), "/");
  assert.equal(safeNext("/\\evil.example"), "/");
  assert.equal(safeNext("https://evil.example"), "/");
  assert.equal(safeNext(undefined), "/");
  assert.equal(cookieValue("a=1; qa_compass_key=abc ; b=2", "qa_compass_key"), "abc");
  assert.equal(cookieValue(undefined, "qa_compass_key"), null);
});
