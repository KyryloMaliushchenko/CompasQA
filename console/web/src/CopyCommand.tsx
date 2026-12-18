import { useCopy } from './copy.ts'

/** The button itself, for a caller that already holds the copy state — see `useCopy`. */
export function CopyButton({
  command,
  copy,
  copied,
}: {
  command: string
  copy: () => Promise<void>
  copied: boolean | null
}) {
  return (
    <button type="button" className="action ghost" onClick={copy} title="Paste it into Claude Code">
      {copied === true ? (
        'Copied!'
      ) : copied === false ? (
        'Copy failed'
      ) : (
        <>
          Copy <code>{command}</code>
        </>
      )}
    </button>
  )
}

/**
 * Hands a command over to be run in Claude Code, rather than running it here.
 *
 * This is the page's honest answer for a skill that has to ask something: it takes free text, or
 * it needs the tester to approve a wording before it writes. Headless there is nobody to answer,
 * so the page does not pretend it can — it gives the command, with the story key already in it.
 */
export function CopyCommand({ command }: { command: string }) {
  const { copy, copied } = useCopy(command)
  return <CopyButton command={command} copy={copy} copied={copied} />
}
