import { AutomationRuns } from './AutomationRuns.tsx'
import { RELEASE_SKILLS } from './skills.ts'
import { SkillCommands } from './SkillCommands.tsx'
import { WhereToRun } from './WhereToRun.tsx'
import './Environment.css'

/**
 * What is not about one story: the UI suite's last runs and the release-wide skills. They sit
 * below the card and never inside it — a regression scope for a release has no ticket context, and
 * offering it on a story would say that it has.
 */
export function Environment() {
  return (
    <section className="environment">
      <div className="head">
        <h2>Environment &amp; release</h2>
      </div>
      <p className="meta prose">Not about one story — these cover the product and the release.</p>

      {/* First, because it is the one thing here that changes overnight: the suite's last runs. */}
      <AutomationRuns />

      <SkillCommands issueKey="" skills={RELEASE_SKILLS} whereToRun={false} />
      {/* Once for the whole section, wherever a command is handed over. */}
      <WhereToRun />
    </section>
  )
}
