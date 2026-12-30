import { postWrite } from './write.ts'
import type { XrayRegion } from './xrayRegions.ts'

/** What of QA Compass is set up on this machine — server/src/onboarding.ts, from the agent's setup:status. */
export interface Onboarding {
  /** A Jira connection and one project on a site it can sign in to: what every part of the page needs. */
  ready: boolean
  home: string
  envFile: string
  envFileExists: boolean
  jira: { baseUrl: string | null; email: string | null; tokenSet: boolean; accountIdSet: boolean; complete: boolean }
  qmetry: { baseUrl: string | null; keySet: boolean }
  /** Both halves of an Xray API key saved; the region is each project's own. */
  xray: { keySet: boolean }
  figma: { tokenSet: boolean }
  productionHosts: string[]
  defaultProject: string | null
  projects: {
    key: string
    name: string
    site: string
    testManagement: 'qmetry' | 'xray' | 'csv' | 'none'
    /** What an experimental tool holds back until tool:check passes it on this computer. */
    awaitingCheck?: string[]
    /** For "csv": when its exports were imported on this computer; null when they have not been. */
    imported?: { at: string; files: string[]; runs: boolean } | null
    siteHasCredentials: boolean
  }[]
  brokenProfiles: { file: string; problem: string }[]
  claude: { path: string; problem: string | null; found: string[] }
  /** Variables the shell sets, which win over the file: a value saved for them is not the one used. */
  setOutsideTheFile: string[]
}

export async function readOnboarding(): Promise<Onboarding> {
  let response: Response
  try {
    response = await fetch('/api/onboarding')
  } catch {
    throw new Error('The server is not reachable.')
  }
  const body = (await response.json()) as Onboarding & { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'The setup could not be read.')
  return body
}

export function connectJira(site: string, email: string, token: string) {
  return postWrite<{ displayName: string; note: string | null }>('/api/onboarding/jira', { site, email, token })
}

export function connectFigma(token: string) {
  return postWrite<{ handle: string; note: string | null }>('/api/onboarding/figma', { token })
}

export interface AddedProject {
  written: string
  key: string
  name: string
  site: string
  testManagement: 'qmetry' | 'xray' | 'csv' | 'none'
  /** What discovery guessed or could not find — to read before relying on the profile. */
  notes: string[]
  note: string | null
}

export function addProject(input: {
  key: string
  testManagement: 'qmetry' | 'xray' | 'csv' | 'none'
  region?: 'us' | 'au'
  apiKey?: string
  qmetryLink?: string
  xrayRegion?: XrayRegion
  clientId?: string
  clientSecret?: string
  replace?: boolean
}) {
  return postWrite<AddedProject>('/api/onboarding/project', input)
}

export function saveSettings(settings: { productionHosts?: string; defaultProject?: string; claudePath?: string }) {
  return postWrite<{ note: string | null }>('/api/onboarding/settings', settings)
}

/** The QMetry region a saved base URL is, so the form opens on it. */
export function regionOf(baseUrl: string | null): 'us' | 'au' {
  return baseUrl?.includes('syd-') ? 'au' : 'us'
}
