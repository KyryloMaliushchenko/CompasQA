import { useState } from 'react'

interface Folder {
  id: number
  path: string
}

interface FolderSearch {
  kind: string
  total: number
  folders: Folder[]
}

/**
 * Picks one QMetry folder by searching for it. The project's trees run to a thousand folders, so
 * there is no list to scroll — the viewer types part of the name and chooses from what matches.
 * The id is what QMetry is written with; the path is what a person recognises, so both are shown.
 */
export function FolderPicker({
  kind,
  label,
  value,
  onChange,
  disabled,
}: {
  kind: 'cycle' | 'plan' | 'case'
  label: string
  value: Folder | null
  onChange: (folder: Folder | null) => void
  disabled?: boolean
}) {
  const [term, setTerm] = useState('')
  const [found, setFound] = useState<Folder[] | null>(null)
  const [state, setState] = useState<'idle' | 'searching' | string>('idle')

  async function search() {
    setState('searching')
    setFound(null)
    try {
      const response = await fetch(`/api/folders?kind=${kind}&match=${encodeURIComponent(term.trim())}`)
      const body = (await response.json()) as FolderSearch & { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'The folders could not be read.')
      setFound(body.folders)
      setState('idle')
    } catch (error) {
      setState((error as Error).message)
    }
  }

  return (
    <div className="folder-picker">
      <label className="folder">
        {label}{' '}
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (term.trim().length >= 2) void search()
            }
          }}
          placeholder="part of the folder name"
          size={24}
          disabled={disabled}
        />
      </label>
      <button
        type="button"
        className="action"
        onClick={search}
        disabled={disabled || term.trim().length < 2 || state === 'searching'}
      >
        {state === 'searching' ? 'Searching…' : 'Find'}
      </button>
      {value && (
        <span className="meta">
          <span className="badge done">{value.path}</span> <span className="row-id">#{value.id}</span>
        </span>
      )}
      {state !== 'idle' && state !== 'searching' && (
        <span className="meta" role="alert">
          {state}
        </span>
      )}
      {found !== null && (
        <select
          className="folder-results"
          value={value?.id ?? ''}
          onChange={(event) => onChange(found.find((folder) => String(folder.id) === event.target.value) ?? null)}
          disabled={disabled}
          size={Math.min(6, Math.max(2, found.length + 1))}
        >
          <option value="">{found.length ? `${found.length} found — choose one` : 'nothing matched'}</option>
          {found.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.path}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

export type { Folder }
