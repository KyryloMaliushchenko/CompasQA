import { useState, type FormEvent, type ReactNode } from 'react'
import './Setup.css'
import {
  addProject,
  connectFigma,
  connectJira,
  regionOf,
  saveSettings,
  type AddedProject,
  type Onboarding,
} from './onboarding.ts'
import { XRAY_REGIONS, type XrayRegion } from './xrayRegions.ts'
import type { ToolCheckResult } from './toolCheck.ts'
import { ToolCheck } from './ToolCheckNote.tsx'
import { CsvImport } from './CsvImport.tsx'

/**
 * Setting QA Compass up, for somebody who has just installed it — and later for changing what they
 * set. It is the whole page until a Jira site and one project are connected, because every other
 * part of the page needs both and would only fail one request at a time.
 *
 * Every form is checked against the service before anything is kept, so "saved" always means
 * "works": a token Jira refuses is reported here and never written. Tokens are never shown again —
 * the field says one is saved, and an empty field keeps it.
 */
export function Setup({
  status,
  onChanged,
  onClose,
}: {
  status: Onboarding
  onChanged: () => Promise<void>
  /** Back to the stories; null on a first run that is not finished, where there is nothing to go back to. */
  onClose: (() => void) | null
}) {
  return (
    <section className="setup" aria-labelledby="setup-title">
      <div className="setup-head">
        <h2 id="setup-title">{status.ready ? 'Setup' : 'Set up QA Compass'}</h2>
        {onClose && (
          <button type="button" className="action" onClick={onClose}>
            {status.ready ? 'Back to stories' : 'Close'}
          </button>
        )}
      </div>
      <p className="meta prose">
        {status.ready
          ? 'Everything below is kept on this computer, in '
          : 'Two things are needed before anything else works: your Jira site and one project. Everything you enter is checked before it is kept, on this computer only, in '}
        <code>{status.envFile}</code>.
      </p>
      {status.setOutsideTheFile.length > 0 && (
        <p className="notice">
          Set in your system environment, and so used instead of what is saved here:{' '}
          {status.setOutsideTheFile.map((name) => (
            <code key={name}>{name} </code>
          ))}
        </p>
      )}

      <ol className="setup-steps">
        <ClaudeStep status={status} onChanged={onChanged} />
        <JiraStep status={status} onChanged={onChanged} />
        <ProjectStep status={status} onChanged={onChanged} />
        <OptionalStep status={status} onChanged={onChanged} />
      </ol>

      {status.ready && onClose && (
        <div className="actions">
          <button type="button" className="action primary" onClick={onClose}>
            Start with your stories
          </button>
        </div>
      )}
    </section>
  )
}

type StepState = 'done' | 'todo' | 'optional' | 'waiting'

const STATE_WORD: Record<StepState, { word: string; tone: string }> = {
  done: { word: 'Done', tone: 'done' },
  todo: { word: 'To do', tone: 'missing' },
  optional: { word: 'Optional', tone: 'todo' },
  waiting: { word: 'After Jira', tone: 'todo' },
}

function Step({ title, state, children }: { title: string; state: StepState; children: ReactNode }) {
  return (
    <li className={`setup-step ${state}`}>
      <h3>
        {title} <span className={`badge ${STATE_WORD[state].tone}`}>{STATE_WORD[state].word}</span>
      </h3>
      {children}
    </li>
  )
}

/** One form's request: idle, working, or how it ended — the same shape for every form here. */
type Outcome = { kind: 'idle' } | { kind: 'working'; what: string } | { kind: 'done'; text: string } | { kind: 'error'; text: string }

function useOutcome(onChanged: () => Promise<void>) {
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })
  async function run(what: string, action: () => Promise<string>) {
    setOutcome({ kind: 'working', what })
    try {
      const text = await action()
      await onChanged()
      setOutcome({ kind: 'done', text })
    } catch (error) {
      setOutcome({ kind: 'error', text: error instanceof Error ? error.message : String(error) })
    }
  }
  return { outcome, run, working: outcome.kind === 'working' }
}

function OutcomeLine({ outcome }: { outcome: Outcome }) {
  if (outcome.kind === 'working') return <p className="meta" role="status">{outcome.what}</p>
  if (outcome.kind === 'done') return <p className="meta setup-done" role="status">{outcome.text}</p>
  if (outcome.kind === 'error') return <p className="notice" role="alert">{outcome.text}</p>
  return null
}

const withNote = (text: string, note: string | null) => (note ? `${text} ${note}` : text)

function ClaudeStep({ status, onChanged }: { status: Onboarding; onChanged: () => Promise<void> }) {
  const [path, setPath] = useState('')
  const { outcome, run, working } = useOutcome(onChanged)
  const use = (value: string) =>
    run('Saving…', async () => withNote(`Claude Code: ${value}.`, (await saveSettings({ claudePath: value })).note))

  return (
    <Step title="Claude Code" state={status.claude.problem ? 'todo' : 'done'}>
      <p className="meta prose">
        Analyses, skills and questions about a story run in Claude Code on this computer, under your own Claude plan.
        Stories, test cases and runs open without it.
      </p>
      {!status.claude.problem && (
        <p className="meta">
          Found: <code>{status.claude.path}</code>. If it has never been opened, run <code>claude</code> once in a
          terminal to sign in.
        </p>
      )}
      {status.claude.problem && (
        <>
          <p className="notice">{status.claude.problem}</p>
          {status.claude.found.map((candidate) => (
            <p key={candidate} className="meta">
              Found at <code>{candidate}</code>{' '}
              <button type="button" className="action" disabled={working} onClick={() => void use(candidate)}>
                Use this one
              </button>
            </p>
          ))}
          <p className="meta prose">
            To install it: <code>irm https://claude.ai/install.ps1 | iex</code> in PowerShell on Windows, or{' '}
            <code>curl -fsSL https://claude.ai/install.sh | bash</code> on macOS and Linux. Then run{' '}
            <code>claude</code> once to sign in, and reload this page.
          </p>
          <form
            className="setup-form"
            onSubmit={(event: FormEvent) => {
              event.preventDefault()
              void use(path.trim())
            }}
          >
            <label>
              Or the path to the program
              <input value={path} onChange={(event) => setPath(event.target.value)} placeholder="…/claude" spellCheck={false} />
            </label>
            <div className="actions">
              <button type="submit" className="action" disabled={working || !path.trim()}>
                Use this path
              </button>
            </div>
          </form>
        </>
      )}
      <OutcomeLine outcome={outcome} />
    </Step>
  )
}

/** Whether what is typed names the saved site — the server compares origins, so this does too. */
function sameJiraSite(typed: string, saved: string | null): boolean {
  if (!saved) return false
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`)
    return url.origin.toLowerCase() === new URL(saved).origin.toLowerCase()
  } catch {
    return false
  }
}

function JiraStep({ status, onChanged }: { status: Onboarding; onChanged: () => Promise<void> }) {
  const [site, setSite] = useState(status.jira.baseUrl ?? '')
  const [email, setEmail] = useState(status.jira.email ?? '')
  const [token, setToken] = useState('')
  const { outcome, run, working } = useOutcome(onChanged)
  // A saved token is reused for the site it was saved with only (the server refuses otherwise).
  const sameSite = sameJiraSite(site, status.jira.baseUrl)
  const keepsToken = status.jira.tokenSet && sameSite
  const canSend = site.trim() && email.trim() && (token.trim() || keepsToken)

  return (
    <Step title="Jira" state={status.jira.complete ? 'done' : 'todo'}>
      <p className="meta prose">
        Your Jira Cloud site and your own Atlassian account. QA Compass acts as you: it reads what you can read, and
        what it writes carries your name. Confluence uses the same account.
      </p>
      <form
        className="setup-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void run('Asking Jira…', async () => {
            const answer = await connectJira(site, email, token)
            setToken('')
            return withNote(`Connected as ${answer.displayName}.`, answer.note)
          })
        }}
      >
        <label>
          Site
          <input
            value={site}
            onChange={(event) => setSite(event.target.value)}
            placeholder="https://your-team.atlassian.net"
            autoComplete="url"
            spellCheck={false}
          />
        </label>
        <label>
          Email of your Atlassian account
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" spellCheck={false} />
        </label>
        <label>
          <span>
            API token{' '}
            <span className="meta">
              —{' '}
              <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">
                create one at id.atlassian.com
              </a>
            </span>
          </span>
          <input
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={
              keepsToken ? 'Saved — leave empty to keep it' : status.jira.tokenSet ? 'Paste it again for this site' : 'Paste the token'
            }
            autoComplete="off"
          />
        </label>
        <div className="actions">
          <button type="submit" className="action primary" disabled={working || !canSend}>
            {status.jira.complete ? 'Check and save' : 'Connect'}
          </button>
        </div>
      </form>
      <OutcomeLine outcome={outcome} />
    </Step>
  )
}

const TOOL_NAME: Record<Onboarding['projects'][number]['testManagement'], string> = {
  qmetry: 'QMetry',
  xray: 'Xray (experimental)',
  csv: 'CSV exports',
  none: 'no test management',
}

function importedWhen(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function ProjectStep({ status, onChanged }: { status: Onboarding; onChanged: () => Promise<void> }) {
  const [key, setKey] = useState('')
  const [testManagement, setTestManagement] = useState<AddedProject['testManagement']>('none')
  const [region, setRegion] = useState<'us' | 'au'>(regionOf(status.qmetry.baseUrl))
  const [apiKey, setApiKey] = useState('')
  const [qmetryLink, setQmetryLink] = useState('')
  const [xrayRegion, setXrayRegion] = useState<XrayRegion>('global')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [replace, setReplace] = useState(false)
  const [added, setAdded] = useState<AddedProject | null>(null)
  // The last check of each project from this page; kept after it passes, so its lines stay readable.
  const [checks, setChecks] = useState<Record<string, ToolCheckResult>>({})
  // The project whose CSV exports are being imported, and what each import here ended with.
  const [importing, setImporting] = useState<string | null>(null)
  const [importedHere, setImportedHere] = useState<Record<string, string>>({})
  const { outcome, run, working } = useOutcome(onChanged)
  const defaults = useOutcome(onChanged)

  const wanted = key.trim().toUpperCase()
  const exists = status.projects.some((project) => project.key === wanted)
  const usable = status.projects.some((project) => project.siteHasCredentials)
  const toolReady =
    testManagement === 'none' ||
    testManagement === 'csv' ||
    (testManagement === 'qmetry' && Boolean(apiKey.trim() || status.qmetry.keySet)) ||
    (testManagement === 'xray' && Boolean((clientId.trim() && clientSecret.trim()) || status.xray.keySet))
  const canSend = status.jira.complete && /^[A-Z][A-Z0-9]+$/.test(wanted) && (!exists || replace) && toolReady

  return (
    <Step title="Your project" state={!status.jira.complete ? 'waiting' : usable ? 'done' : 'todo'}>
      <p className="meta prose">
        A project's profile says which of its Jira fields hold the acceptance criteria and the sprint, and where its
        test cases are kept. It is read from Jira for you; add one per project you test.
      </p>
      {status.projects.length > 0 && (
        <ul className="setup-list">
          {status.projects.map((project) => (
            <li key={project.key}>
              <strong>{project.key}</strong> {project.name}{' '}
              <span className="meta">· test cases in {TOOL_NAME[project.testManagement]}</span>
              {!project.siteHasCredentials && <span className="badge missing">no sign-in for {project.site}</span>}
              {project.awaitingCheck && project.awaitingCheck.length > 0 && <span className="badge missing">waits for tool:check</span>}
              {project.testManagement === 'csv' &&
                (project.imported ? (
                  <span className="meta"> · imported {importedWhen(project.imported.at)}</span>
                ) : (
                  <span className="badge missing">nothing imported here yet</span>
                ))}
              {(project.testManagement === 'csv' || project.testManagement === 'none') && importing !== project.key && (
                <button type="button" className="action ghost setup-row-action" onClick={() => setImporting(project.key)}>
                  {project.imported ? 'Import again' : 'Import CSV'}
                </button>
              )}
              {importing === project.key && (
                <CsvImport
                  projectKey={project.key}
                  becomesCsv={project.testManagement === 'none'}
                  onCancel={() => setImporting(null)}
                  onImported={async (line) => {
                    setImportedHere((before) => ({ ...before, [project.key]: line }))
                    setImporting(null)
                    await onChanged()
                  }}
                />
              )}
              {importing !== project.key && importedHere[project.key] && (
                <p className="meta setup-done" role="status">
                  {importedHere[project.key]}
                </p>
              )}
              {project.siteHasCredentials && ((project.awaitingCheck?.length ?? 0) > 0 || checks[project.key]) && (
                <ToolCheck
                  projectKey={project.key}
                  label={`Check ${project.key} now`}
                  result={checks[project.key] ?? null}
                  onResult={(result) => {
                    setChecks((before) => ({ ...before, [project.key]: result }))
                    void onChanged()
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {status.brokenProfiles.map((broken) => (
        <p key={broken.file} className="notice">
          <code>{broken.file}</code> does not load: {broken.problem}
        </p>
      ))}

      <form
        className="setup-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          setAdded(null)
          const asking = { qmetry: ' and QMetry', xray: ' and checking the Xray key', csv: '', none: '' }[testManagement]
          void run(`Reading ${wanted} from Jira${asking}…`, async () => {
            const result = await addProject({
              key: wanted,
              testManagement,
              ...(testManagement === 'qmetry' ? { region, apiKey, qmetryLink } : {}),
              ...(testManagement === 'xray' ? { xrayRegion, clientId, clientSecret } : {}),
              replace,
            })
            setAdded(result)
            // The next thing such a project needs is its exports: the form opens on its line above.
            if (result.testManagement === 'csv') setImporting(result.key)
            setApiKey('')
            setClientId('')
            setClientSecret('')
            setReplace(false)
            setKey('')
            return withNote(`${result.key} "${result.name}" is set up.`, result.note)
          })
        }}
      >
        <label>
          Project key
          <input
            value={key}
            onChange={(event) => {
              setKey(event.target.value)
              // Reading a project again starts from where it keeps its cases now, so a re-read does
              // not quietly move it to "nowhere" and forget how its CSV exports are read.
              const known = status.projects.find((project) => project.key === event.target.value.trim().toUpperCase())
              if (known) setTestManagement(known.testManagement)
            }}
            placeholder="PROJ"
            disabled={!status.jira.complete}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <fieldset disabled={!status.jira.complete}>
          <legend>Where the project keeps its test cases</legend>
          <label className="setup-choice">
            <input type="radio" name="tm" checked={testManagement === 'none'} onChange={() => setTestManagement('none')} />
            Nowhere yet — analyses and suggested test cases stay on this computer
          </label>
          <label className="setup-choice">
            <input type="radio" name="tm" checked={testManagement === 'qmetry'} onChange={() => setTestManagement('qmetry')} />
            QMetry Test Management for Jira
          </label>
          <label className="setup-choice">
            <input type="radio" name="tm" checked={testManagement === 'xray'} onChange={() => setTestManagement('xray')} />
            Xray Cloud — experimental
          </label>
          <label className="setup-choice">
            <input type="radio" name="tm" checked={testManagement === 'csv'} onChange={() => setTestManagement('csv')} />
            Another tool — TestRail, Zephyr Scale or any other — read from its CSV exports
          </label>
        </fieldset>
        {testManagement === 'qmetry' && (
          <>
            <label>
              QMetry region
              <select value={region} onChange={(event) => setRegion(event.target.value as 'us' | 'au')}>
                <option value="us">United States (qtmcloud.qmetry.com)</option>
                <option value="au">Australia (syd-qtmcloud.qmetry.com)</option>
              </select>
            </label>
            <label>
              <span>
                QMetry API key <span className="meta">— in Jira: QMetry → Configuration → Open API</span>
              </span>
              <input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={status.qmetry.keySet ? 'Saved — leave empty to keep it' : 'Paste the key'}
                autoComplete="off"
              />
            </label>
            <label>
              <span>
                Any link from the project in QMetry <span className="meta">— optional; gives links to test cases in reports</span>
              </span>
              <input value={qmetryLink} onChange={(event) => setQmetryLink(event.target.value)} spellCheck={false} />
            </label>
          </>
        )}
        {testManagement === 'csv' && (
          <p className="meta prose">
            QA Compass cannot ask every tool, so it reads their exports instead: once the project is added, import the CSV
            export of its test cases — and of their results, for runs — in the list above. Nothing is asked of the tool, and
            the stories say how old the import is, so import again when it changes.
          </p>
        )}
        {testManagement === 'xray' && (
          <>
            <p className="meta prose">
              Xray support was built from Xray's documentation: nobody working on QA Compass could try it. The key is
              checked with Xray now. The test cases and runs are read only after <code>qa-compass tool:check</code> has
              read real ones from your site, and nothing is ever written to Xray.
            </p>
            <label>
              <span>
                Xray region <span className="meta">— Global, unless your Xray keeps its data in one region</span>
              </span>
              <select value={xrayRegion} onChange={(event) => setXrayRegion(event.target.value as XrayRegion)}>
                {(Object.keys(XRAY_REGIONS) as XrayRegion[]).map((name) => (
                  <option key={name} value={name}>
                    {XRAY_REGIONS[name]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>
                Xray client id <span className="meta">— in Jira: Apps → Xray → API Keys</span>
              </span>
              <input
                type="password"
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
                placeholder={status.xray.keySet ? 'Saved — leave empty to keep it' : 'Paste the client id'}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label>
              Xray client secret
              <input
                type="password"
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
                placeholder={status.xray.keySet ? 'Saved — leave empty to keep it' : 'Paste the client secret'}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          </>
        )}
        {exists && (
          <label className="setup-choice">
            <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
            {wanted} is already set up — read it again and replace its profile
          </label>
        )}
        <div className="actions">
          <button type="submit" className="action primary" disabled={working || !canSend}>
            {exists ? 'Read it again' : 'Add project'}
          </button>
        </div>
      </form>
      <OutcomeLine outcome={outcome} />
      {added?.testManagement === 'xray' && (
        <p className="notice">
          Next: <strong>Check {added.key} now</strong>, in the list above. It reads the test cases and runs of a recent story
          with your key and changes nothing in Xray. Until it has read real ones, the stories of {added.key} show no test
          cases or runs from Xray.
        </p>
      )}
      {added && added.notes.length > 0 && (
        <div className="setup-notes">
          <p className="meta">Worth a look — what was guessed or not found:</p>
          <ul>
            {added.notes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="meta">
            The profile is <code>{added.written}</code>; edit it there.
          </p>
        </div>
      )}

      {status.projects.length > 1 && (
        <form className="setup-form setup-inline" onSubmit={(event) => event.preventDefault()}>
          <label>
            The project a command uses when it names none
            <select
              value={status.defaultProject ?? ''}
              disabled={defaults.working}
              onChange={(event) =>
                void defaults.run('Saving…', async () =>
                  withNote('Saved.', (await saveSettings({ defaultProject: event.target.value })).note),
                )
              }
            >
              <option value="">None — ask each time</option>
              {status.projects.map((project) => (
                <option key={project.key} value={project.key}>
                  {project.key}
                </option>
              ))}
            </select>
          </label>
          <OutcomeLine outcome={defaults.outcome} />
        </form>
      )}
    </Step>
  )
}

function OptionalStep({ status, onChanged }: { status: Onboarding; onChanged: () => Promise<void> }) {
  const [figma, setFigma] = useState('')
  const [hosts, setHosts] = useState(status.productionHosts.join(', '))
  const figmaOutcome = useOutcome(onChanged)
  const hostsOutcome = useOutcome(onChanged)

  return (
    <Step title="More, when you need it" state="optional">
      <form
        className="setup-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void figmaOutcome.run('Asking Figma…', async () => {
            const answer = await connectFigma(figma)
            setFigma('')
            return withNote(`Figma: signed in as ${answer.handle}.`, answer.note)
          })
        }}
      >
        <label>
          <span>
            Figma token <span className="meta">— to look at a design a ticket links to; it is only ever opened when you ask</span>
          </span>
          <input
            type="password"
            value={figma}
            onChange={(event) => setFigma(event.target.value)}
            placeholder={status.figma.tokenSet ? 'Saved — paste a new one to replace it' : 'figd_…, with the "File content: Read" scope'}
            autoComplete="off"
          />
        </label>
        <div className="actions">
          <button type="submit" className="action" disabled={figmaOutcome.working || !figma.trim()}>
            Check and save
          </button>
        </div>
        <OutcomeLine outcome={figmaOutcome.outcome} />
      </form>

      <form
        className="setup-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void hostsOutcome.run('Saving…', async () => withNote('Saved.', (await saveSettings({ productionHosts: hosts })).note))
        }}
      >
        <label>
          <span>
            Production hosts <span className="meta">— the UI suite refuses them in code, and runs nowhere until they are listed</span>
          </span>
          <input value={hosts} onChange={(event) => setHosts(event.target.value)} placeholder="app.example.com, www.example.com" spellCheck={false} />
        </label>
        <div className="actions">
          <button type="submit" className="action" disabled={hostsOutcome.working}>
            Save
          </button>
        </div>
        <OutcomeLine outcome={hostsOutcome.outcome} />
      </form>
    </Step>
  )
}
