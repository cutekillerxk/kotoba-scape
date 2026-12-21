import { normalizeAnswer } from './answers.ts'
import type { Skill } from './memory.ts'

export type Word = {
  id: string
  word: string
  reading: string
  level: string
  scene: string
  pos: string
  zh: string
  example: string
  ruby: string
  translation: string
  phrase: string
  phraseZh: string
  note: string
}

export type Question = {
  word: Word
  skill: Skill
  options: string[]
  answer: string
}

const skills: Skill[] = ['meaning', 'reading', 'listening']
type Review = { id: string; skill: Skill }

export function shuffled<T>(items: T[]): T[] {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = result[i]!
    result[i] = result[j]!
    result[j] = temp
  }
  return result
}

function question(word: Word, skill: Skill, all: Word[]): Question | undefined {
  if (skill === 'reading') return { word, skill, answer: word.reading, options: [] }

  // The pool limits prompts only. Even a single saved card can use distractors
  // from the full dictionary. Avoid other senses of the same visible/sound cue.
  const cue = (entry: Word) => (skill === 'listening' ? entry.reading : entry.word)
  const key = normalizeAnswer(cue(word))
  const candidates = shuffled(all).filter(
    (item) => item.id !== word.id && normalizeAnswer(cue(item)) !== key,
  )
  const options = new Set([word.zh])
  // Prefer the same part of speech and scene. Shuffling first breaks score ties.
  const rank = (item: Word) => Number(item.pos === word.pos) * 2 + Number(item.scene === word.scene)
  for (const item of candidates.sort((a, b) => rank(b) - rank(a))) {
    options.add(item.zh)
    if (options.size === 4) return { word, skill, answer: word.zh, options: shuffled([...options]) }
  }
  // A tiny custom dictionary might not have three distinct distractors.
  return undefined
}

/**
 * An explicit due list (even []) restricts both ID and skill. Each word can
 * be graded only once per round, so later skills stay due for the next round.
 */
export function makeQuiz(
  pool: Word[],
  all: Word[],
  mode: Skill | 'mixed',
  limit: number,
  canListen: boolean,
  due?: Review[],
): Question[] {
  const words = new Map(pool.map((word) => [word.id, word]))
  const active = skills.filter(
    (skill) => (mode === 'mixed' || skill === mode) && (canListen || skill !== 'listening'),
  )
  const queues = active.map((skill) => {
    const ids =
      due === undefined
        ? shuffled([...words.keys()])
        : due.filter((item) => item.skill === skill).map((item) => item.id)
    const eligible = new Set(
      ids.filter((id) => {
        const w = words.get(id)
        return w && (skill !== 'reading' || normalizeAnswer(w.word) !== normalizeAnswer(w.reading))
      }),
    )
    return { skill, eligible, count: 0 }
  })

  const result: Question[] = []
  while (result.length < Math.floor(limit)) {
    // Rotate between skills. In a tie handle the scarcest available group
    // first, e.g. reading items in a set containing many kana-only words.
    const next = shuffled(queues)
      .filter((queue) => queue.eligible.size)
      .sort((a, b) => a.count - b.count || a.eligible.size - b.eligible.size)[0]
    if (!next) break
    const id = next.eligible.values().next().value!
    next.eligible.delete(id)
    const item = question(words.get(id)!, next.skill, all)
    if (!item) continue
    result.push(item)
    next.count++
    for (const queue of queues) queue.eligible.delete(id)
  }
  return result
}
