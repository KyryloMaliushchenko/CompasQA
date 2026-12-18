// What to put in the cycle and plan fields before the viewer types anything.
//
// The page still proposes no convention of its own. Every part of a proposed name comes from
// somewhere real and is named in the form, so the viewer can see what it is agreeing with:
//
//   - the run number, from the cycles the story's own cases already ran in;
//   - the prefix, from those cycles' names, or failing that from the last cycle this browser
//     created in this project;
//   - the plan name, from the story summary — which is the agent's own rule, not ours: the plan
//     carries the story, the cycle carries the run number (.claude/skills/test-cycle);
//   - the two folders, from where this browser last created a cycle and a plan.
//
// Every field stays editable, and what the viewer actually used is what gets remembered. The
// first cycle in a fresh browser therefore proposes no prefix rather than inventing one.

import type { RunCycle } from './testRuns.ts'

/** `SHOP_RUN_01_Checkout with a saved card` — prefix, run number, the rest. */
const RUN_NAME = /^(.*)_RUN_(\d+)_(.*)$/

export interface NumberedRun {
  key: string
  summary: string
  number: number
}

export interface RunPlacement {
  /** Which run this would be: one past the highest the story already has. */
  number: number
  /** How many digits to write it with, copied from the runs that are already there. */
  width: number
  /** The story's cycles that are named as numbered runs, highest number first. */
  previous: NumberedRun[]
  /** Cycles its cases appear in that are not numbered runs — a release-wide UAT, usually. */
  others: RunCycle[]
  /** The prefix those numbered runs share, or '' when they disagree or there are none. */
  prefix: string
}

/**
 * Reads the story's existing cycles as "this would be run N". Only cycles named the way the team
 * names runs are counted: a release UAT that happens to contain the story's cases is somebody
 * else's cycle, and numbering a story's next run after it would be wrong.
 */
export function placeRun(cycles: RunCycle[]): RunPlacement {
  const previous: NumberedRun[] = []
  const others: RunCycle[] = []
  const prefixes = new Set<string>()
  let width = 2

  for (const cycle of cycles) {
    const match = RUN_NAME.exec(cycle.summary)
    if (!match) {
      others.push(cycle)
      continue
    }
    previous.push({ key: cycle.key, summary: cycle.summary, number: Number(match[2]) })
    prefixes.add(match[1])
    width = Math.max(width, match[2].length)
  }

  previous.sort((a, b) => b.number - a.number)
  return {
    number: (previous[0]?.number ?? 0) + 1,
    width,
    previous,
    others,
    // Two different prefixes among a story's own runs is a team mid-rename; propose neither.
    prefix: prefixes.size === 1 ? [...prefixes][0] : '',
  }
}

/** The name to put in the field: the parts that are known, joined the way the runs that exist are. */
export function proposeCycleName(prefix: string, placement: RunPlacement, storySummary: string): string {
  const run = `RUN_${String(placement.number).padStart(placement.width, '0')}`
  return [prefix, run, storySummary].filter((part) => part !== '').join('_')
}

/** The prefix out of a name the viewer actually used, so the next story starts from theirs. */
export function prefixOf(cycleName: string): string {
  return RUN_NAME.exec(cycleName)?.[1] ?? ''
}
