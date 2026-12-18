import { useEffect, useState } from 'react'

/** A skill the server will start headless, as GET /api/skills describes it. */
export interface RunnableSkill {
  id: string
  label: string
  what: string
  input: { label: string; placeholder: string; kind: 'issue' | 'text' | 'none' }
  minutes: string
  /** Its result is a saved analysis the card re-reads, not an answer to show. */
  savesFiles: boolean
}

// Every hand-off block asks the same question and the answer does not change while the page is
// open, so one request serves all of them.
let pending: Promise<RunnableSkill[]> | null = null

export function useRunnableSkills(): RunnableSkill[] {
  const [skills, setSkills] = useState<RunnableSkill[]>([])

  useEffect(() => {
    pending ??= fetch('/api/skills').then((response) => response.json() as Promise<RunnableSkill[]>)
    let live = true
    pending.then(
      (value) => {
        if (live) setSkills(value)
      },
      () => {
        // The server is down; a block of commands to copy is still a block of commands.
        pending = null
      },
    )
    return () => {
      live = false
    }
  }, [])

  return skills
}
