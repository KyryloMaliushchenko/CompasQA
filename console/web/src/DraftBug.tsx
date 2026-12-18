import { useState } from 'react'
import { useCopy } from './copy.ts'
import { CopyButton } from './CopyCommand.tsx'
import { useRunnableSkills } from './runnableSkills.ts'
import { RunSkill } from './RunSkill.tsx'
import { cleanArgument, MAX_ARGUMENT } from './skills.ts'
import './DraftBug.css'

const SUMMARY_ROOM = 110
// Fewer characters than this added to the facts is not yet a description of anything.
const OBSERVATION_MIN = 8

/**
 * A bug report for one failure that has none, started from the facts the page already holds.
 *
 * "A failure with no bug linked is how a defect gets lost" — the run report has always said it;
 * this is the way out of it without retyping what QMetry already knows. The field starts with the
 * case, its title, the cycle and the story, and stops there: what went wrong is the one thing only
 * the tester who saw it can write, which is why `/bug-report` takes free text and why the run
 * stays off until something has been added. The result is a draft from the skill with its filing
 * tool removed, shown and not filed — the same as the skill's own row.
 */
export function DraftBug({
  caseKey,
  caseSummary,
  cycleKey,
  issueKey,
}: {
  caseKey: string
  caseSummary: string
  cycleKey: string
  issueKey: string
}) {
  const skill = useRunnableSkills().find((runnable) => runnable.id === 'bug-report')
  const title = caseSummary.length > SUMMARY_ROOM ? `${caseSummary.slice(0, SUMMARY_ROOM).trimEnd()}…` : caseSummary
  const facts = cleanArgument(`${caseKey}${title ? ` "${title}"` : ''} failed in ${cycleKey} for ${issueKey}. Seen: `)
  const [text, setText] = useState(facts)
  const argument = text.trim()
  const command = `/bug-report ${argument}`
  const { copy, copied } = useCopy(command)
  // Anything past the facts counts, and so does rewriting them: the tester owns the wording.
  const observed = text.startsWith(facts) ? text.slice(facts.length).trim().length >= OBSERVATION_MIN : argument !== ''

  return (
    <div className="draft-bug">
      <label className="folder">
        What went wrong{' '}
        <input
          value={text}
          onChange={(event) => setText(cleanArgument(event.target.value))}
          maxLength={MAX_ARGUMENT}
          size={60}
          // The cursor lands after "Seen: ", where the part nobody else can write begins.
          autoFocus
          onFocus={(event) => event.currentTarget.setSelectionRange(text.length, text.length)}
        />
      </label>
      <div className="actions">
        <CopyButton command={command} copy={copy} copied={copied} />
        {skill && observed && <RunSkill skill={skill} argument={argument} />}
        {skill && !observed && <span className="meta">Add what you saw after "Seen:" — only you know that.</span>}
      </div>
    </div>
  )
}
