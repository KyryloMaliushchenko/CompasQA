/**
 * `tool:check`: what QA Compass can really do with a project's test management tool, found by
 * doing it — reading a story's cases and runs with the person's own key, on their own site.
 *
 * It exists because nobody can keep an account with every tool. An adapter built from a tool's
 * documentation ships as "experimental"; it reads only, and each read is switched on for a project
 * once a check here has done it with real data. Everybody who has the tool can prove the adapter,
 * nobody's key leaves their computer, and a tool that answers differently from its documentation
 * turns a feature off instead of showing wrong numbers.
 *
 * The check can also describe the *shape* of what the tool answered — field names and types, no
 * values — for a person to read and, if they choose, attach to an issue. That is how an adapter
 * nobody here can run gets fixed.
 *
 * Pure: the command reads the tool and writes the files.
 */
import {
  NotCheckedError,
  NotSupportedError,
  type CapabilityName,
  type TestManagementAdapter,
  type TestManagementInfo,
  type TestManagementKind,
} from "./types.js";

export type CheckOutcome = "passed" | "failed" | "skipped";

export interface CapabilityCheck {
  capability: CapabilityName;
  outcome: CheckOutcome;
  /** What was done and what came back, for the person who ran it. May name their story. */
  detail: string;
}

/** The last check of one project, kept on this computer (`<home>/checks/<KEY>.json`). */
export interface ToolCheck {
  version: 1;
  project: string;
  tool: TestManagementKind;
  checkedAt: string;
  /** The story the reads were tried on; null when no story with test cases was found. */
  story: string | null;
  capabilities: CapabilityCheck[];
}

/** What a check can prove by reading. A write cannot be proven without writing. */
export const READ_CAPABILITIES: readonly CapabilityName[] = ["readCases", "readRuns"];

/**
 * The tool as this computer may use it. A verified tool is used as declared. An experimental one
 * reads only, and only what the project's last check passed; the rest waits in `awaitingCheck`.
 * A check made while the project used another tool proves nothing about this one.
 */
export function infoAfterCheck(info: TestManagementInfo, check: ToolCheck | null): TestManagementInfo {
  if (info.maturity !== "experimental") return info;
  const passed = new Set(
    check?.tool === info.kind
      ? check.capabilities.filter((entry) => entry.outcome === "passed").map((entry) => entry.capability)
      : [],
  );
  const can = { ...info.can };
  const awaitingCheck: CapabilityName[] = [];
  for (const name of Object.keys(can) as CapabilityName[]) {
    if (!can[name]) continue;
    if (!READ_CAPABILITIES.includes(name)) {
      can[name] = false;
    } else if (!passed.has(name)) {
      can[name] = false;
      awaitingCheck.push(name);
    }
  }
  return { ...info, can, awaitingCheck };
}

/**
 * The adapter as this computer may use it: its info after the check, and a read the check has not
 * passed refused — with the command that would pass it, when a check is what it waits for.
 */
export function gatedAdapter(adapter: TestManagementAdapter, check: ToolCheck | null, projectKey: string): TestManagementAdapter {
  const info = infoAfterCheck(adapter.info, check);
  if (info === adapter.info) return adapter;
  const refuse = (capability: CapabilityName, what: string) =>
    Promise.reject(
      info.awaitingCheck?.includes(capability) ? new NotCheckedError(info, projectKey) : new NotSupportedError(info, what),
    );
  return {
    info,
    storyCases: (storyKey, options) => (info.can.readCases ? adapter.storyCases(storyKey, options) : refuse("readCases", "linked test case")),
    storyRuns: (storyKey) => (info.can.readRuns ? adapter.storyRuns(storyKey) : refuse("readRuns", "test run")),
  };
}

/** A stored check, or null when the file is not one — an old or hand-edited file is not trusted. */
export function parseToolCheck(value: unknown): ToolCheck | null {
  if (typeof value !== "object" || value === null) return null;
  const check = value as Partial<ToolCheck>;
  if (check.version !== 1 || typeof check.project !== "string" || typeof check.tool !== "string") return null;
  if (typeof check.checkedAt !== "string" || Number.isNaN(Date.parse(check.checkedAt))) return null;
  if (check.story !== null && typeof check.story !== "string") return null;
  if (!Array.isArray(check.capabilities)) return null;
  const outcomes = new Set<string>(["passed", "failed", "skipped"]);
  const valid = check.capabilities.every(
    (entry) =>
      typeof entry === "object" &&
      entry !== null &&
      typeof entry.capability === "string" &&
      outcomes.has(entry.outcome) &&
      typeof entry.detail === "string",
  );
  return valid ? (check as ToolCheck) : null;
}

// ---- The shape of an answer, without a single value of it ----

/** A JSON value's structure: "string", "number", "boolean", "null", [element], {field: shape}. */
export type Shape = string | Shape[] | { [field: string]: Shape };

const ONE_OF = "<one of>";
const MAX_DEPTH = 8;
const MAX_ELEMENTS = 25;

/**
 * Keeps a field name that reads like one, and hides one that is data: some APIs key a map by an
 * id, a status name or an email. Digits are hidden too — `customfield_10020` and `qcf_123` are
 * ids of one site — so a site's ids never leave it.
 */
export function safeFieldName(name: string): string {
  if (name.length > 40 || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) return "<key>";
  return name.replace(/\d+/g, "<n>");
}

export function shapeOf(value: unknown, depth = 0): Shape {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    return [mergeShapes(value.slice(0, MAX_ELEMENTS).map((element) => shapeOf(element, depth + 1)))];
  }
  if (typeof value === "object") {
    if (depth >= MAX_DEPTH) return "object";
    const fields = new Map<string, Shape[]>();
    for (const [name, inner] of Object.entries(value)) {
      const field = safeFieldName(name);
      fields.set(field, [...(fields.get(field) ?? []), shapeOf(inner, depth + 1)]);
    }
    const shape: Record<string, Shape> = {};
    for (const [field, shapes] of [...fields].sort(([a], [b]) => a.localeCompare(b))) shape[field] = mergeShapes(shapes);
    return shape;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return typeof value;
  return "unknown";
}

const isObjectShape = (shape: Shape): shape is { [field: string]: Shape } =>
  typeof shape === "object" && !Array.isArray(shape) && !(ONE_OF in shape);

/** One shape for several: objects merge field by field, arrays by element, the rest become "one of". */
export function mergeShapes(shapes: Shape[]): Shape {
  const flat = shapes.flatMap((shape) =>
    typeof shape === "object" && !Array.isArray(shape) && ONE_OF in shape ? (shape[ONE_OF] as Shape[]) : [shape],
  );
  const distinct = [...new Map(flat.map((shape) => [JSON.stringify(shape), shape])).values()];
  if (distinct.length === 1) return distinct[0]!;

  const objects = distinct.filter(isObjectShape);
  const arrays = distinct.filter((shape): shape is Shape[] => Array.isArray(shape));
  const others = distinct.filter((shape) => typeof shape === "string");
  const parts: Shape[] = [...others.sort()];
  if (arrays.length) {
    const elements = arrays.flat();
    parts.push(elements.length ? [mergeShapes(elements)] : []);
  }
  if (objects.length) {
    const fields = new Map<string, Shape[]>();
    for (const object of objects) for (const [field, inner] of Object.entries(object)) fields.set(field, [...(fields.get(field) ?? []), inner]);
    const merged: Record<string, Shape> = {};
    for (const [field, inner] of [...fields].sort(([a], [b]) => a.localeCompare(b))) merged[field] = mergeShapes(inner);
    parts.push(merged);
  }
  return parts.length === 1 ? parts[0]! : { [ONE_OF]: parts };
}

/**
 * A request's path with nothing of the site in it: no host, no query (a JQL query names issues),
 * and every segment that is not a word of the API — ids, keys, version numbers of a case — as {id}.
 */
export function safePath(url: string): string {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0] ?? "";
  }
  return path
    .split("/")
    .map((segment) => (segment === "" || /^[a-z][A-Za-z-]*$/.test(segment) || /^v\d+$/.test(segment) ? segment : "{id}"))
    .join("/");
}

export interface ShapeEntry {
  method: string;
  path: string;
  shape: Shape;
}

/** Answers to the same request merged into one entry, so a report is a list of endpoints. */
export function collectShapes(entries: ShapeEntry[]): ShapeEntry[] {
  const byRequest = new Map<string, ShapeEntry[]>();
  for (const entry of entries) {
    const id = `${entry.method} ${entry.path}`;
    byRequest.set(id, [...(byRequest.get(id) ?? []), entry]);
  }
  return [...byRequest.values()]
    .map((same) => ({ method: same[0]!.method, path: same[0]!.path, shape: mergeShapes(same.map((entry) => entry.shape)) }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
