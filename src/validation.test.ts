import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRequiredText,
  checkRequiredTextList,
  containsToken,
  draftMarkers,
  harSensitiveHeaders,
  isBlankOrPlaceholder,
  unansweredQuestions,
} from "./validation.js";

test("placeholders count as missing", () => {
  for (const value of ["", "   ", "…", "...", "TBD", "todo", "N/A", "n/a", "-", "?", "<what you saw>", "[fill in]", "xxx"]) {
    assert.equal(isBlankOrPlaceholder(value), true, JSON.stringify(value));
  }
});

test("real content is accepted, even when it contains placeholder-like parts", () => {
  for (const value of ["Spinner shown for 5+ minutes", "AC7 — [PROPOSED] Error state", "N/A results are hidden", "Returns <empty list>"]) {
    assert.equal(isBlankOrPlaceholder(value), false, JSON.stringify(value));
  }
});

test("non-text values are missing", () => {
  assert.equal(isBlankOrPlaceholder(undefined), true);
  assert.equal(isBlankOrPlaceholder(42), true);
  assert.match(checkRequiredText("steps", ["a"]) ?? "", /must be a text value/);
});

test("a list needs at least one item, and no blank item", () => {
  assert.match(checkRequiredTextList("steps", []) ?? "", /empty/);
  assert.match(checkRequiredTextList("steps", ["Open", ""]) ?? "", /steps\[2\]/);
  assert.equal(checkRequiredTextList("steps", ["Open", "Click"]), null);
});

test("a HAR with session headers is caught; a sanitized one is not", () => {
  const har = (headers: { name: string; value: string }[]) => ({ log: { entries: [{ request: { headers }, response: { headers: [] } }] } });
  assert.deepEqual(harSensitiveHeaders(har([{ name: "Authorization", value: "Bearer x" }, { name: "Cookie", value: "a=1" }])), ["authorization", "cookie"]);
  assert.deepEqual(harSensitiveHeaders(har([{ name: "Authorization", value: "" }, { name: "Accept", value: "*/*" }])), []);
});

test("bearer tokens and JWTs are recognised in plain text", () => {
  assert.equal(containsToken("Authorization: Bearer abcdefghijklmnopqrstuvwxyz123"), true);
  assert.equal(containsToken("token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig"), true);
  assert.equal(containsToken("Bearer auth is required for this endpoint"), false);
});

test("an unanswered [NEEDED: …] counts as missing, wherever it sits in the value", () => {
  assert.match(checkRequiredText("expected", "[NEEDED: where is this written?]") ?? "", /still asks: where is this written\?/);
  assert.match(checkRequiredText("steps", "Open template [NEEDED: which id?]") ?? "", /still asks: which id\?/);
  assert.match(checkRequiredTextList("steps", ["Open it", "Press Save [NEEDED: which save?]"]) ?? "", /steps\[2\] still asks: which save\?/);
});

test("an assumption or an unverified note is information, not a hole", () => {
  assert.equal(checkRequiredText("environment", "review, Chrome 131 [ASSUMED: from .env]"), null);
  assert.equal(checkRequiredTextList("isolation", ["another browser [UNVERIFIED]"]), null);
});

test("markers are read case-insensitively and with or without a note", () => {
  assert.deepEqual(draftMarkers("a [needed: an id] b [UNVERIFIED] c"), [
    { kind: "NEEDED", note: "an id" },
    { kind: "UNVERIFIED", note: "" },
  ]);
  assert.deepEqual(unansweredQuestions("[NEEDED]"), ["unspecified"]);
  assert.deepEqual(unansweredQuestions("nothing to answer here"), []);
});
