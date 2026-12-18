import { useState } from 'react'
import { useCopy } from './copy.ts'
import { CopyButton } from './CopyCommand.tsx'
import { useRunnableSkills, type RunnableSkill } from './runnableSkills.ts'
import { RunSkill } from './RunSkill.tsx'
import { useSetup } from './setup.ts'
import { MAX_ARGUMENT, cleanArgument, type SkillCommand } from './skills.ts'
import { HandOff, WhereToRun } from './WhereToRun.tsx'

/**
 * The agent's skills for this stage. Each row offers up to two things, and the difference is the
 * point:
 *
 * - **Run here** — the page starts it headless with its writing tool removed, and shows what it
 *   answered. A draft to read, nothing written anywhere.
 * - **Copy** — the command, for running it in Claude Code, where it can ask you things and,
 *   once you have read the wording, actually write.
 *
 * Some rows have only the second, because the skill's whole job is a write, or because it acts on
 * an environment other people use.
 *
 * Collapsed by default: this is the exception on a page whose job is to show where a story
 * stands, and a row of commands beside the real actions would read as if the page could not do
 * its own work.
 */
export function SkillCommands({
  issueKey,
  skills,
  whereToRun = true,
}: {
  /** The story the stage is about; empty where there is none, and then a row asks for one. */
  issueKey: string
  skills: SkillCommand[]
  /** False where the section says it once for several blocks of commands, as Environment does. */
  whereToRun?: boolean
}) {
  const runnable = useRunnableSkills()
  const unavailable = useSetup()?.claudeProblem ?? null
  if (skills.length === 0) return null

  // "4 of 5 runnable here" with no CLI to run them was a promise the buttons could not keep.
  const canRun = unavailable ? 0 : skills.filter((skill) => skill.runnableId).length
  return (
    <details className="picker skills">
      <summary>
        Skills <span className="meta">({canRun ? `${canRun} of ${skills.length} runnable here` : skills.length})</span>
      </summary>
      {unavailable && skills.some((skill) => skill.runnableId) && (
        <p className="meta" role="note">
          <strong>Run here is off:</strong> {unavailable}
        </p>
      )}
      <ul>
        {skills.map((skill) => (
          // Keyed by the story too: another story must get a field holding its key, not the
          // one before it, whether or not the stage around this remounts.
          <SkillRow
            key={`${issueKey}:${skill.command('')}`}
            skill={skill}
            issueKey={issueKey}
            runnable={runnable}
          />
        ))}
      </ul>

      <p className="meta">
        <strong>Run here</strong> starts it with its writing tool removed — it answers with a draft and writes
        nothing. <strong>Copy</strong> is for running it in Claude Code, where it can ask you things and, once you
        have read the wording, write.
      </p>
      {whereToRun && <WhereToRun />}
    </details>
  )
}

/**
 * One skill, and the one argument both of its buttons take.
 *
 * The field is shared on purpose. A skill like `/regression-scope` is about a set
 * of tickets nobody but the presenter can name — which sprint, which of them are really being
 * shown — so the page asks instead of guessing. Giving the run its own box while Copy handed over
 * a bare `/regression-scope` was the same question asked twice, and the copied half silently
 * dropped the answer.
 */
function SkillRow({
  skill,
  issueKey,
  runnable,
}: {
  skill: SkillCommand
  issueKey: string
  runnable: RunnableSkill[]
}) {
  const run = skill.runnableId ? runnable.find((item) => item.id === skill.runnableId) : undefined
  const field = fieldFor(skill, run, issueKey)
  // A field on a story's card starts from that story — but only where the command really uses
  // its argument. /bug-report takes what you saw go wrong and ignores the key, so putting the
  // key there would be a wrong answer typed into the box for the tester.
  //
  // Not conditioned on `field`: which skills are runnable arrives from the server after this
  // mounts, so a field that appears a moment later would have missed its initial value. Where no
  // field is ever shown this is simply unused.
  const [typed, setTyped] = useState(() =>
    issueKey && skill.command('x') !== skill.command('') ? issueKey : '',
  )
  // With no field the story key is the argument — which is what every stage row already passes.
  const argument = field ? typed.trim() : issueKey
  const command = skill.command(argument)
  const { copy, copied } = useCopy(command)

  return (
    <li>
      {field && (
        <label className="folder">
          {field.label}{' '}
          <input
            value={typed}
            onChange={(event) => setTyped(cleanArgument(event.target.value))}
            // Enter is what a person presses after typing into a box. Copying is what this row
            // does, so Enter does it — and the button saying "Copied!" is the answer the field
            // otherwise never gave.
            onKeyDown={(event) => {
              if (event.key === 'Enter' && argument !== '') {
                event.preventDefault()
                void copy()
              }
            }}
            placeholder={field.placeholder}
            size={30}
            maxLength={MAX_ARGUMENT}
          />
        </label>
      )}
      <CopyButton command={command} copy={copy} copied={copied} />
      <span className="meta">{skill.what}</span>
      {run ? <RunSkill skill={run} argument={argument} /> : skill.handOff && <HandOff reason={skill.handOff} />}
    </li>
  )
}

/**
 * The field this row needs, or null when it needs none.
 *
 * A runnable skill already says what it takes (`GET /api/skills`), so that answer wins — the page
 * must not disagree with the server about what a run expects. A story key the stage already knows
 * is never asked for.
 */
function fieldFor(
  skill: SkillCommand,
  run: RunnableSkill | undefined,
  issueKey: string,
): { label: string; placeholder: string } | null {
  if (run) {
    const needsTyping = run.input.kind === 'text' || (run.input.kind === 'issue' && !issueKey)
    return needsTyping ? { label: run.input.label, placeholder: run.input.placeholder } : null
  }
  return skill.input ?? null
}
