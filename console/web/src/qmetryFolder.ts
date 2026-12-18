// The QMetry folder this browser last created test cases in. A per-browser convenience, like the
// recent stories: the viewer names the folder, and the next story starts from the same one rather
// than from an empty field, because a path like "QA / Payments / Release 25" is a lot to retype.
// Nothing is created from this value without the viewer confirming it first.

const STORAGE_KEY = 'qa-pipeline:qmetry-folder'
const MAX_LENGTH = 300

export function readFolder(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    // A value this page did not write (or an old one) is ignored rather than offered.
    return typeof stored === 'string' && stored.length <= MAX_LENGTH && !stored.includes('\n') ? stored : ''
  } catch {
    return ''
  }
}

export function rememberFolder(folder: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, folder.slice(0, MAX_LENGTH))
  } catch {
    // Storage is full or blocked; the field still holds what was typed on this page.
  }
}

// The same idea for a test cycle, which needs four things rather than one: the prefix the team
// writes in front of RUN_NN, the cycle's folder and the plan's folder. Kept per project, because
// Two projects have separate QMetry trees and a folder id of one means nothing in the other.
// Written only after a cycle was really created, so what is offered is what the viewer confirmed.

const CYCLE_KEY = 'qa-pipeline:cycle-defaults'

export interface StoredFolder {
  id: number
  path: string
}

export interface CycleDefaults {
  prefix: string
  cycleFolder: StoredFolder | null
  planFolder: StoredFolder | null
}

const NO_DEFAULTS: CycleDefaults = { prefix: '', cycleFolder: null, planFolder: null }

export function readCycleDefaults(projectKey: string): CycleDefaults {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(CYCLE_KEY) ?? '{}')
    const stored = (all as Record<string, unknown>)?.[projectKey] as Partial<CycleDefaults> | undefined
    if (!stored) return NO_DEFAULTS
    return {
      prefix:
        typeof stored.prefix === 'string' && stored.prefix.length <= MAX_LENGTH && !stored.prefix.includes('\n')
          ? stored.prefix
          : '',
      cycleFolder: asFolder(stored.cycleFolder),
      planFolder: asFolder(stored.planFolder),
    }
  } catch {
    return NO_DEFAULTS
  }
}

export function rememberCycleDefaults(projectKey: string, defaults: CycleDefaults): void {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(CYCLE_KEY) ?? '{}')
    const next = { ...(typeof all === 'object' && all !== null ? all : {}), [projectKey]: defaults }
    localStorage.setItem(CYCLE_KEY, JSON.stringify(next))
  } catch {
    // Storage is full or blocked; this cycle was still created with what the viewer typed.
  }
}

/** A folder id is written into QMetry, so a stored value that is not one is dropped, not coerced. */
function asFolder(value: unknown): StoredFolder | null {
  const folder = value as StoredFolder | null
  return typeof folder?.id === 'number' && Number.isInteger(folder.id) && typeof folder.path === 'string'
    ? { id: folder.id, path: folder.path.slice(0, MAX_LENGTH) }
    : null
}
