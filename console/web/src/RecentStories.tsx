import type { RecentStory } from './recent.ts'
import './RecentStories.css'

export function RecentStories({
  stories,
  onOpen,
}: {
  stories: RecentStory[]
  /** The element is the key that was clicked, which the view transition carries into the card. */
  onOpen: (key: string, from?: HTMLElement | null) => void
}) {
  if (stories.length === 0) return null
  return (
    <section className="recent">
      <h3>Recent stories</h3>
      <ul>
        {stories.map((story) => (
          <li key={story.key}>
            <button
              type="button"
              onClick={(event) => onOpen(story.key, event.currentTarget.querySelector<HTMLElement>('.recent-key'))}
              title={story.summary}
            >
              <span className="recent-key">{story.key}</span>
              <span className="recent-summary">{story.summary}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
