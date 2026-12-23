import type { TestManagement } from './issue.ts'

/**
 * What an experimental tool waits for before this page reads it from the project — said as the
 * command that does it. "No test cases" would be a statement about coverage nobody made.
 */
export function ToolCheckNote({ tool, projectKey, what }: { tool: TestManagement; projectKey: string; what: string }) {
  return (
    <p className="meta">
      QA Compass's {tool.label} support is experimental: it shows {what} once it has read real ones from your site. Run{' '}
      <code>qa-compass tool:check {projectKey}</code>, then reload this page.
    </p>
  )
}
