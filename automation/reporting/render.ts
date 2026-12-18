import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RunDelta, RunRecord, TestRecord } from "./types.js";

// The same stylesheet the ticket analyses use, inlined so an archived run stays readable on its
// own. A report that needs a neighbouring file is a report that breaks the moment it is moved.
const REPORT_CSS = fileURLToPath(new URL("../../src/report/report.css", import.meta.url));

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = (text: string): string => text.replace(/[&<>"]/g, (char) => ENTITIES[char] ?? char);

export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`;
}

/** "1 skips" in a report is the kind of sloppiness that makes a reader trust the numbers less. */
export function plural(count: number, forms: [string, string]): string {
  return Math.abs(count) === 1 ? forms[0] : forms[1];
}

export const TESTS: [string, string] = ["test", "tests"];
export const FLAKY: [string, string] = ["flaky", "flaky"];
export const SKIPS: [string, string] = ["skipped", "skipped"];

const BADGE: Record<TestRecord["status"], string> = {
  passed: "pos",
  failed: "neg",
  flaky: "reg",
  skipped: "bound",
};

const LABEL: Record<TestRecord["status"], string> = {
  passed: "passed",
  failed: "failed",
  flaky: "flaky",
  skipped: "skipped",
};

function deltaSection(delta: RunDelta): string {
  if (!delta.previous) {
    return `<div class="callout info">This is the first saved run — there is nothing to compare it with yet.</div>`;
  }

  const rows: string[] = [];
  const line = (mark: string, test: TestRecord, note: string): string =>
    `<li><span class="mono">${mark}</span> <strong>${escape(test.suite)}</strong> · ${escape(test.title)} <span class="chip">${note}</span></li>`;

  for (const test of delta.newFailures) rows.push(line("✗", test, "failed for the first time"));
  for (const test of delta.newlyFlaky) rows.push(line("~", test, "became flaky"));
  for (const test of delta.fixed) rows.push(line("✓", test, "fixed"));
  for (const test of delta.added) rows.push(line("+", test, "new test"));

  if (rows.length === 0) {
    return `<div class="callout ok">Nothing changed since run ${escape(delta.previous)}.</div>`;
  }
  return `<p>Since run <span class="mono">${escape(delta.previous)}</span>:</p><ul>${rows.join("")}</ul>`;
}

function failuresSection(run: RunRecord): string {
  const failures = run.tests.filter((test) => test.status === "failed" || test.status === "flaky");
  if (failures.length === 0) return `<div class="callout ok">No failures.</div>`;

  const environment = failures.filter((test) => test.cause === "environment").length;
  const triage = failures.filter((test) => test.cause === "triage").length;

  const note =
    `<div class="callout warn"><strong>${triage}</strong> failures need a person to triage them, ` +
    `<strong>${environment}</strong> were caused by the environment.<br>` +
    `Only a lost connection to the environment can be told apart automatically. "The application broke" and ` +
    `"the selector went stale" look the same in an error, so only a person who knows what changed can tell them apart.</div>`;

  const blocks = failures.map((test) => {
    const attachments = test.attachments.length
      ? `<p class="mono" style="font-size:0.78rem">${test.attachments.map(escape).join("<br>")}</p>`
      : "";
    return (
      `<div class="contradiction"><p><span class="badge ${BADGE[test.status]}">${LABEL[test.status]}</span> ` +
      `<strong>${escape(test.suite)}</strong> · ${escape(test.title)}</p>` +
      `<pre class="mono" style="white-space:pre-wrap;font-size:0.8rem;margin:6px 0 0">${escape(test.error ?? "")}</pre>${attachments}</div>`
    );
  });

  return note + blocks.join("");
}

function skippedSection(run: RunRecord): string {
  const skipped = run.tests.filter((test) => test.status === "skipped");
  if (skipped.length === 0) return "";
  // Stated prominently on purpose: "24 of 24 green" hides the fact that two checks never ran.
  const items = skipped
    .map(
      (test) =>
        `<li><strong>${escape(test.suite)}</strong> · ${escape(test.title)} — ${escape(test.skipReason ?? "no reason given")}</li>`,
    )
    .join("");
  return `<h2>Not checked</h2><div class="callout warn">These checks did not run. A green total does not cover them.</div><ul>${items}</ul>`;
}

function tableSection(run: RunRecord): string {
  const rows = run.tests
    .map(
      (test) =>
        `<tr><td><span class="badge ${BADGE[test.status]}">${LABEL[test.status]}</span></td>` +
        `<td>${escape(test.suite)}</td><td>${escape(test.title)}</td>` +
        `<td class="mono">${formatDuration(test.durationMs)}</td></tr>`,
    )
    .join("");
  return `<div class="table-scroll"><table><thead><tr><th></th><th>Suite</th><th>Test</th><th>Time</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function renderRunReport(run: RunRecord, delta: RunDelta): string {
  const css = readFileSync(REPORT_CSS, "utf8");
  const { counts } = run;

  const chips = [
    `<span class="chip accent">${escape(run.baseUrl)}</span>`,
    `<span class="chip">${escape(run.startedAt)}</span>`,
    `<span class="chip">${formatDuration(run.durationMs)}</span>`,
    `<span class="chip mono">${escape(run.commit)}</span>`,
    run.filtered === true ? `<span class="chip strong">partial run</span>` : "",
    counts.failed > 0 ? `<span class="chip strong">${counts.failed} failed</span>` : "",
    counts.flaky > 0 ? `<span class="chip">${counts.flaky} ${plural(counts.flaky, FLAKY)}</span>` : "",
    counts.skipped > 0 ? `<span class="chip">${counts.skipped} ${plural(counts.skipped, SKIPS)}</span>` : "",
  ]
    .filter(Boolean)
    .join("");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Run ${escape(run.startedAt)}</title>
<style>${css}</style></head>
<body><div class="wrap">
<header class="top">
  <span class="key">UI regression</span>
  <h1>${counts.passed} of ${counts.total} passed</h1>
  <div class="meta-row">${chips}</div>
</header>
<h2>What changed</h2>
${deltaSection(delta)}
<h2>Failures</h2>
${failuresSection(run)}
${skippedSection(run)}
<h2>All tests</h2>
${tableSection(run)}
</div></body></html>`;
}
