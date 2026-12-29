import type { RetestEntry, StoryRunCycle } from "../storyRuns.js";
import type { ResultOutcome } from "./results.js";

/**
 * A project's test management tool, as the rest of QA Compass sees it: what it is called, what QA
 * Compass can do with it, and the operations behind those abilities. A command or a page asks what
 * the tool *can* do — never which tool it is — so a team on another tool, or on none, gets the
 * parts that work for it and a plain "not here" for the rest, not a QMetry error.
 *
 * The adapters live beside this file, one per tool; `index.ts` picks the project's one.
 */

export type TestManagementKind = "qmetry" | "xray" | "csv" | "none";

/** What QA Compass can do with a tool. A capability that is false is not offered at all. */
export interface TestManagementCapabilities {
  /** The test cases linked to a story — its coverage. */
  readCases: boolean;
  /** Creating test cases from a saved analysis. */
  createCases: boolean;
  /** The cycles (runs, executions) that hold a story's cases, with their results and bugs. */
  readRuns: boolean;
  /** Building a cycle out of chosen test cases. */
  createCycles: boolean;
  /** One cycle's full results read and reported on the story, with the run report attached. */
  reportRuns: boolean;
  /** The automation flow — proposed, approved, automated — kept in a field of the test case. */
  automationFlow: boolean;
}

export type CapabilityName = keyof TestManagementCapabilities;

export interface TestManagementInfo {
  kind: TestManagementKind;
  /** The tool as people name it, for sentences: "the test cases in QMetry". */
  label: string;
  /**
   * "verified": built and tried against the tool by QA Compass's maintainers — what it declares is
   * offered. "experimental": built from the tool's documentation, by people who could not try it.
   * It only reads, and each read is offered only after `tool:check` has done it with real data on
   * this computer (src/testManagement/check.ts).
   */
  maturity: "verified" | "experimental";
  can: TestManagementCapabilities;
  /** What an experimental tool declares and holds back until `tool:check` passes it here. */
  awaitingCheck?: CapabilityName[];
  /**
   * A tool read from CSV exports: when they were read on this computer, from which files, and
   * whether runs were among them — the moment every answer describes. Null when nothing has been
   * imported here yet.
   */
  imported?: ImportedFrom | null;
}

export interface ImportedFrom {
  /** When the files were read, as an ISO time. */
  at: string;
  /** Their names, the cases export first. */
  files: string[];
  runs: boolean;
}

/** One test case linked to a story, in any tool. */
export interface StoryCase {
  key: string;
  summary: string;
  status: string | null;
  priority: string | null;
  /** Where the case is filed, as a path; null where the tool has no folders or the case is in none. */
  folder: string | null;
  url: string | null;
}

/** A bug linked to an execution of one of the story's cases, with Jira's view of whether it is done. */
export interface StoryRunBug {
  key: string;
  summary: string;
  status: string | null;
  statusCategory: string | null;
  cycles: string[];
  testCaseKeys: string[];
}

/** Where a story's cases ran: every cycle holding any of them, with the story's own results there. */
export interface StoryRunsReport {
  testCases: number;
  cycles: (Omit<StoryRunCycle, "id"> & { url: string | null })[];
  neverRun: string[];
  casesExecuted: number;
  bugs: StoryRunBug[];
  retest: RetestEntry[];
  /**
   * What each result name in this report means: pass, fail, blocked, not-run or other. The names
   * are the tool's own and differ per tool, so a reader judges and colours by these, never by a name.
   */
  outcomes: Record<string, ResultOutcome>;
}

export interface TestManagementAdapter {
  readonly info: TestManagementInfo;
  /**
   * The cases linked to the story. `folders: false` skips the folder paths where they cost a read of
   * their own — a list of stories needs only the statuses.
   */
  storyCases(storyKey: string, options?: { folders?: boolean }): Promise<StoryCase[]>;
  storyRuns(storyKey: string): Promise<StoryRunsReport>;
}

/** Asked of a tool for something its capabilities say it cannot do. */
export class NotSupportedError extends Error {
  constructor(info: TestManagementInfo, what: string) {
    super(
      info.kind === "none"
        ? `This project keeps its test cases in no test management tool, so there is no ${what} to read.`
        : `${what} is not something QA Compass can do with ${info.label} yet.`,
    );
    this.name = "NotSupportedError";
  }
}

/** Asked of an experimental tool for something no `tool:check` has passed on this computer yet. */
export class NotCheckedError extends NotSupportedError {
  constructor(info: TestManagementInfo, projectKey: string) {
    super(info, "this");
    this.message =
      `${info.label} support in QA Compass is experimental: it reads from your site once a check has read real data there. ` +
      `Run: qa-compass tool:check ${projectKey}`;
    this.name = "NotCheckedError";
  }
}
