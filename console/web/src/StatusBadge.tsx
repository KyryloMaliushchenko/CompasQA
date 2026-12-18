// Jira's status category decides the colour; the status name differs per workflow.
const CATEGORY_CLASS: Record<string, string> = { new: 'todo', indeterminate: 'progress', done: 'done' }

export function StatusBadge({ status, category }: { status: string; category: string | null }) {
  const modifier = (category && CATEGORY_CLASS[category]) || ''
  return <span className={`badge ${modifier}`.trim()}>{status}</span>
}
