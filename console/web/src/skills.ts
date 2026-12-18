/**
 * The agent's skills this page hands over rather than runs.
 *
 * A skill is not a button. These ones hold a conversation: they take free text, or they show a
 * draft and wait for the tester to approve the wording before anything is written. Run headless
 * there is nobody to answer them, so the page offers the command with the story key already in
 * it instead of pretending it can do the work.
 *
 * A skill that is really "pick some rows and run a script" does not belong here — it belongs in a
 * picker, the way the suggested test cases, the open questions, the test cycle and the run report
 * do. And a skill that is not about one story (`/regression-scope`) does not belong on a story
 * card at all.
 */
/**
 * The same cap the server puts on a skill's input, and the same reason: a command is one line.
 * A list of keys pasted out of Jira arrives one per line, and turning those newlines into spaces
 * is both what the viewer meant and what stops one pasted command becoming several.
 */
export const MAX_ARGUMENT = 300

export function cleanArgument(value: string): string {
  return value.replace(/\s+/g, ' ').slice(0, MAX_ARGUMENT)
}

export interface SkillCommand {
  /** The id in GET /api/skills when the page can also run this one headless; absent when it cannot. */
  runnableId?: string
  /** The argument is the story key where the stage has one, otherwise what `input` collected. */
  command: (argument: string) => string
  /** Why it is worth running, in one line — a bare list of commands tells a tester nothing. */
  what: string
  /**
   * Why this one can only be handed over, for a skill with no `runnableId`. "There is no button"
   * is the first thing a tester notices and the last thing a general paragraph answers; the
   * reason belongs on the row, because it is also what they will have to deal with once they do
   * paste it — a login to complete, a scenario to agree.
   */
  handOff?: string
  /**
   * What to ask for, when the command needs something the page cannot know and no runnable
   * version of the skill already declares it. Which tickets a release holds is a decision about the
   * release, not a fact on this page — so it is asked, and the copied command carries it.
   */
  input?: { label: string; placeholder: string }
}

export const ANALYSIS_SKILLS: SkillCommand[] = [
  {
    command: (key) => `/ac-draft ${key}`,
    runnableId: "ac-draft",
    what: 'drafts the missing acceptance criteria in the team\'s Given/When/Then shape, and appends them once you approve the wording',
  },
  {
    command: (key) => `/confluence-search ${key}`,
    runnableId: "confluence-search",
    what: 'searches Confluence for background on the ticket, with each page\'s age — the space is largely stale',
  },
]

export const RUN_SKILLS: SkillCommand[] = [
  {
    // It takes what went wrong, not a key: only the tester who saw the failure can describe it.
    command: () => '/bug-report ',
    runnableId: "bug-report",
    what: 'turns what you saw into a complete, reproducible bug report, and files it once you approve it',
  },
]

export const EPIC_SKILLS: SkillCommand[] = [
  {
    command: (key) => `/jira-analyze-epic ${key}`,
    runnableId: "analyze-epic",
    what: 'reviews the sibling stories together — each one\'s open questions, plus the contradictions between them',
  },
]

/**
 * The skills that are not about one story at all — they are about the release. They are never on
 * a story card: there is no ticket context in them, and putting them there would say there is.
 */
export const RELEASE_SKILLS: SkillCommand[] = [
  {
    command: (keys) => `/regression-scope${keys ? ` ${keys}` : ''}`,
    runnableId: "regression-scope",
    what: 'builds a runnable regression scope in QMetry from the tickets that went into a release',
  },
]
