import { useEffect, useState } from 'react'

export interface Setup {
  /** The agent's folder (the repository root) — where the skills live, and so where the handed-over commands run. */
  agentPath: string
  /** `claude` on PATH, or the CLAUDE_PATH the server was given. */
  claudePath: string
  /** Why the server cannot start that CLI, or null when it can — every Run button reads it. */
  claudeProblem: string | null
}

// Every hand-off block needs the same two values and they do not change while the page is open,
// so one request serves all of them.
let pending: Promise<Setup> | null = null

export function useSetup(): Setup | null {
  const [setup, setSetup] = useState<Setup | null>(null)

  useEffect(() => {
    pending ??= fetch('/api/setup').then((response) => response.json() as Promise<Setup>)
    let live = true
    pending.then(
      (value) => {
        if (live) setSetup(value)
      },
      () => {
        // The server is down; the stage that needs it says so already, and a block of commands
        // without the folder is still a block of commands.
        pending = null
      },
    )
    return () => {
      live = false
    }
  }, [])

  return setup
}

/** The one line that opens Claude Code where the skills are, pasteable into any shell. */
export function openClaudeCommand(setup: Setup): string {
  const claude = setup.claudePath.includes(' ') ? `"${setup.claudePath}"` : setup.claudePath
  return `cd "${setup.agentPath}" && ${claude}`
}
