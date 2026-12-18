import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { Locked } from './Locked.tsx'

const root = createRoot(document.getElementById('root')!)

/**
 * The page only for a browser holding the console's key: without it every request would be
 * refused one by one, so the one thing worth saying is said instead (server/src/access.ts). The
 * health check answers either way and says which. A server that cannot be reached gets the page,
 * which says so where it matters.
 */
async function start(): Promise<void> {
  let locked = false
  try {
    const health = (await (await fetch('/api/health')).json()) as { locked?: boolean }
    locked = health.locked === true
  } catch {
    // Not reachable: the page reports it stage by stage, as before.
  }
  root.render(<StrictMode>{locked ? <Locked /> : <App />}</StrictMode>)
}

void start()
