import { useState } from 'react'

/**
 * Copying one command, kept apart from the button so a row can fire it too.
 *
 * A field whose only visible effect is small text inside a button next to it reads as a field
 * that does nothing — the thing a person then does is press Enter. That has to copy, and the
 * button has to say "Copied!", which it cannot do if it owns the state privately.
 *
 * In its own module rather than beside the button, because a file that exports both components
 * and a hook loses fast refresh.
 */
export function useCopy(command: string): { copy: () => Promise<void>; copied: boolean | null } {
  const [copied, setCopied] = useState<boolean | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
    } catch {
      setCopied(false)
    }
    setTimeout(() => setCopied(null), 2000)
  }

  return { copy, copied }
}
