// The agent's cases:story output.
export interface TestCase {
  key: string
  summary: string
  status: string | null
  priority: string | null
  folder: string | null
  url: string | null
}

export interface StoryTestCases {
  key: string
  testCases: TestCase[]
}

/** Groups items by a key, keeping the order in which each key first appears. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups]
}
