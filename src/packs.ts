import source from './packs.json' with { type: 'json' }
import words from './words.json' with { type: 'json' }
import contrasts from './contrasts.json' with { type: 'json' }

// Bookmarks refer to (pack.id, entry.id). The existing word ID owns the
// shared sense, regardless of where each book places that lesson.
export type PackEntry = { id: string; wordId: string; section: string }

export type Pack = {
  id: string
  version: string
  title: string
  subtitle: string
  coverId: string
  entries: PackEntry[]
}

// Minor editorial fixes keep the ID and increment revision. Changing the
// assessed fact or input channel needs a new ID. Keep materialId for variants
// of the same stimulus, even when reused outside this pack.
export type PackQuestion = {
  id: string
  materialId: string
  revision: number
  text: string
  prompt: string
  choices: string[]
  routeParts?: { station: boolean; vehicle: boolean }[]
  correct: number
  explanation: string
}

export type RelatedWord = {
  id: string
  word: string
  reading: string
  zh: string
  example: string
  translation: string
}

// Separate sense IDs, intentionally no audio or accent fallback by spelling.
export type Usage = RelatedWord & { status: '待审' }

export type Lesson = {
  scene: string
  tip: string
  forms: string
  contrast: string
  related: string[]
  usages?: Usage[]
  guide: PackQuestion
  check: PackQuestion
  delayed: PackQuestion
}

export const packs: Pack[] = source.packs
export const packById = new Map(packs.map((pack) => [pack.id, pack]))

export const lessons: Record<string, Lesson> = Object.fromEntries(
  Object.entries(source.lessons).map(([wordId, lesson]) => {
    const usages = 'usages' in lesson ? lesson.usages : undefined
    return [wordId, { ...lesson, usages: usages?.map(textUsage) } satisfies Lesson]
  }),
)

function textUsage(usage: RelatedWord & { status: string }): Usage {
  if (usage.status !== '待审') throw new Error('未识别的用法审校状态 ' + usage.id)
  return { ...usage, status: usage.status }
}

export const questions: PackQuestion[] = Object.values(lessons).flatMap((lesson) => [
  lesson.guide,
  lesson.check,
  lesson.delayed,
])

const glossary = new Map<string, RelatedWord>(words.map((w) => [w.id, w]))
for (const pair of contrasts) {
  pair.items.forEach((item, index) => {
    // Where the original card exists, only that ID is valid for lookup.
    if (item.wordId) return
    const id = 'pair:' + pair.id + '-' + (index + 1)
    glossary.set(id, { ...item, id })
  })
}

export function relatedWord(id: string): RelatedWord | undefined {
  return glossary.get(id)
}
