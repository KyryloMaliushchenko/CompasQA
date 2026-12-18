// The server's current Claude Code run, as GET /api/run returns it. There is one at a time
// whichever started it — a story review or a skill — so a run started in one place on the page
// shows up in the other. That is the point: both spend the same Claude limits.
export interface ClaudeRun {
  /** "review:deep" for a review, the skill's id for a skill. */
  id: string
  label: string
  /** The story key, the epic key, or the words the viewer typed. */
  subject: string
  state: 'running' | 'succeeded' | 'failed'
  step: string
  /** Every step so far and when it began. */
  steps: { label: string; at: string }[]
  /** The last thing Claude wrote between tool calls, on one line. */
  thought: string | null
  /** Tokens so far as the CLI reports them: read (prompt and cache) and written. */
  usage: { input: number; output: number }
  /** How long it took by the CLI's count, once finished. */
  durationMs?: number
  startedAt: string
  finishedAt?: string
  error?: string
  /** What Claude answered; null for a run whose result is a file the page re-reads instead. */
  output?: string | null
}

export const POLL_MS = 2000

export async function fetchRun(): Promise<ClaudeRun | null> {
  const response = await fetch('/api/run')
  return (await response.json()) as ClaudeRun | null
}
