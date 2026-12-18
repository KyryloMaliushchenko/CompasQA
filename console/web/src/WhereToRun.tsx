import { CopyCommand } from './CopyCommand.tsx'
import { openClaudeCommand, useSetup } from './setup.ts'

/**
 * Where a copied command is supposed to go.
 *
 * This belongs wherever there is a Copy button, not in one section that happens to have been
 * first. The skills live in the agent's `.claude/skills/`, so a Claude Code opened on *this*
 * repository has none of them and answers that the command does not exist — a copy button that
 * leaves the viewer guessing where to paste is half a feature.
 *
 * It was once written inside SkillCommands, which meant the Environment section's baseline rows
 * each offered a command while the only sentence saying where to run it sat inside a *collapsed*
 * "Skills" block further down, about different skills. That is the same half-feature one level up.
 */
/**
 * A command with no Run button: what to do, and only then why.
 *
 * It used to open with "No button here:" and spend the rest of the sentence justifying itself.
 * That answers a question nobody asked — a tester who cannot find the button wants the next
 * step, not the reasoning — and leaves them looking for a control that does not exist. The
 * action goes first and points at the block below; the reason follows, because it is also what
 * they will have to deal with once they paste it.
 *
 * Short on purpose: a section with three of these would otherwise say the same first clause
 * three times, and a paragraph people skip is no better than the missing button it replaced.
 */
export function HandOff({ reason }: { reason: string }) {
  return (
    <span className="meta hand-off">
      <strong>Run it in Claude Code</strong> — copy it, then paste it where it says below. Not here, because it{' '}
      {reason}.
    </span>
  )
}

export function WhereToRun() {
  const setup = useSetup()
  if (!setup) return null
  return (
    <div className="where">
      <p className="meta">
        Paste a copied command into a <strong>Claude Code session running in the agent folder</strong> —{' '}
        <code>{setup.agentPath}</code>. The skills live there, not in this repository, so a session opened here
        will not find them.
      </p>
      <span className="meta">No session open?</span>
      <CopyCommand command={openClaudeCommand(setup)} />
      <span className="meta">run that in a terminal first</span>
    </div>
  )
}
