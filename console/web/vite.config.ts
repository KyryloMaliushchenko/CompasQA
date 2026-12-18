import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * What the page says about itself in a feedback issue: the version, and where issues go. Both come
 * from the root package.json — the one place npm reads them from too — and are checked here, at
 * build time, so a page is never built that sends feedback to a guessed address.
 */
function aboutQaCompass(): { version: string; issues: string } {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version?: unknown
    bugs?: { url?: unknown }
  }
  const version = pkg.version
  const issues = pkg.bugs?.url
  if (typeof version !== 'string' || !version) throw new Error('package.json has no version.')
  if (typeof issues !== 'string' || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues$/.test(issues)) {
    throw new Error(`package.json's bugs.url must be a GitHub issues page (https://github.com/<owner>/<repo>/issues), not ${String(issues)}.`)
  }
  return { version, issues }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __QA_COMPASS__: JSON.stringify(aboutQaCompass()),
  },
  server: {
    // Not Vite's default 5173: another console on this machine may hold it, and a page that drifts
    // to the next free port fails the server's Origin check. strictPort makes a taken port an error.
    port: 5273,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:3101',
    },
  },
})
