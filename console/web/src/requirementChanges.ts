// The agent's jira:requirement-changes output, and the line diff the card draws from it.

export type RequirementField = 'summary' | 'description' | 'acceptanceCriteria'

export interface RequirementChange {
  field: RequirementField
  edits: number
  lastEditedAt: string
  lastEditedBy: string | null
  /** The text when the analysis was saved, and now — colour markup already stripped by the agent. */
  before: string
  after: string
  /** The agent's answer to "did the words change", so the page never decides it. */
  formattingOnly: boolean
}

export interface RequirementChanges {
  key: string
  since: string | null
  changes: RequirementChange[]
}

export const FIELD_LABEL: Record<RequirementField, string> = {
  summary: 'Summary',
  description: 'Description',
  acceptanceCriteria: 'Acceptance criteria',
}

/** The edits that changed words, which is what makes a saved analysis out of date. */
export function wordChanges(changes: RequirementChanges | null): RequirementChange[] {
  return changes?.changes.filter((change) => !change.formattingOnly) ?? []
}

export type DiffLine = { kind: 'same' | 'removed' | 'added'; text: string } | { kind: 'gap'; lines: number }

// Past this a description is a document, and a quadratic diff of it would hold the tab; both
// versions are shown whole instead.
const MAX_LINES = 600
const CONTEXT = 1

/**
 * Lines removed and added between two texts, with unchanged runs folded down to a line of context
 * either side — what changed is the point, and a 4,000-character AC with one edited line should
 * read as one edited line. Null when the texts are too long to compare here.
 */
export function lineDiff(before: string, after: string): DiffLine[] | null {
  const a = before ? before.split('\n') : []
  const b = after ? after.split('\n') : []
  if (a.length > MAX_LINES || b.length > MAX_LINES) return null

  // Longest common subsequence, by table: plain and plenty for a few hundred lines.
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
    }
  }
  const lines: { kind: 'same' | 'removed' | 'added'; text: string }[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i]! })
      i++
      j++
    } else if (i < a.length && (j === b.length || table[i + 1]![j]! >= table[i]![j + 1]!)) {
      // On a tie the old line goes first, so a rewritten line reads as "was, now is".
      lines.push({ kind: 'removed', text: a[i]! })
      i++
    } else {
      lines.push({ kind: 'added', text: b[j]! })
      j++
    }
  }

  // Fold the unchanged runs, keeping CONTEXT lines next to each change.
  const near = lines.map((_, index) =>
    lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line.kind !== 'same'),
  )
  const folded: DiffLine[] = []
  for (let index = 0; index < lines.length; index++) {
    if (near[index]) {
      folded.push(lines[index]!)
      continue
    }
    const last = folded[folded.length - 1]
    if (last?.kind === 'gap') last.lines++
    else folded.push({ kind: 'gap', lines: 1 })
  }
  return folded
}
