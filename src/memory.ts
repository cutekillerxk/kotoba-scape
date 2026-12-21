import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs'
import contrasts from './contrasts.json' with { type: 'json' }
import reading from './read.json' with { type: 'json' }
import listening from './listen.json' with { type: 'json' }
import type { PackProgress } from './packProgress.ts'

const contrastIds = new Set(contrasts.map((q) => q.id))
const transferIds = new Set([
  ...reading.map((q) => 'read:' + q.id),
  ...listening.map((q) => 'listen:' + q.id),
])

const skills = ['meaning', 'reading', 'listening'] as const
export type Skill = (typeof skills)[number]
type Score = { attempts: number; correct: number }
type Day = Score & { day: string }
type Item = { id: string; skill: Skill }

// Store only JSON values. Restore Date objects at the FSRS boundary.
type SavedCard = Omit<Card, 'due' | 'last_review'> & {
  due: number
  last_review: number
}
type Entry = Item & { correct: number; card: SavedCard }
export type Progress = {
  format: 'kotobascape/v1'
  seen: string[]
  stars: string[]
  cards: Record<string, Entry>
  days: Record<string, Score>
  transfer?: Record<string, boolean>
  contrasts?: Record<string, { first: boolean | null; last: boolean | null }>
  packs?: PackProgress
}

// Opening a solution before attempting it permanently exempts this item
// from the first-attempt score. A retry only updates the review queue.
export function recordContrast(p: Progress, id: string, answer: boolean | null): Progress {
  if (!contrastIds.has(id)) throw new RangeError('无法识别的辨析题')
  const prev = p.contrasts?.[id]
  if (prev && answer === null) return p
  return {
    ...p,
    contrasts: { ...p.contrasts, [id]: { first: prev ? prev.first : answer, last: answer } },
  }
}

export function contrastStats(p: Progress) {
  const results = Object.values(p.contrasts ?? {})
  return {
    scored: results.filter((r) => r.first !== null).length,
    correct: results.filter((r) => r.first).length,
    missed: results.filter((r) => r.last === false).length,
    unseen: contrasts.length - results.length,
  }
}

const scheduler = fsrs({ enable_fuzz: false })
const key = (id: string, skill: Skill) => skill + ':' + id

export function emptyProgress(): Progress {
  return { format: 'kotobascape/v1', seen: [], stars: [], cards: {}, days: {} }
}

export function starred(p: Progress, id: string): boolean {
  return p.stars.includes(id)
}

export function seen(p: Progress, id: string): boolean {
  return p.seen.includes(id)
}

export function toggleStar(p: Progress, id: string): Progress {
  const stars = starred(p, id) ? p.stars.filter((item) => item !== id) : [...p.stars, id]
  return { ...p, stars }
}

/** Marking a card seen is idempotent. It never creates a review. */
export function toggleSeen(p: Progress, id: string): Progress {
  return seen(p, id) ? p : { ...p, seen: [...p.seen, id] }
}

function localDay(now: number): string {
  const date = new Date(now)
  return [
    date.getFullYear().toString().padStart(4, '0'),
    (date.getMonth() + 1).toString().padStart(2, '0'),
    date.getDate().toString().padStart(2, '0'),
  ].join('-')
}

/** Record one graded answer. An unseen skill starts its own FSRS card. */
export function record(
  p: Progress,
  id: string,
  skill: Skill,
  correct: boolean,
  now = Date.now(),
): Progress {
  if (!timestamp(now)) throw new RangeError('Invalid review time')
  const index = key(id, skill)
  const previous = p.cards[index]
  const prior = previous?.card
  const at = new Date(Math.max(now, prior?.last_review ?? now))
  const input: Card = prior
    ? { ...prior, due: new Date(prior.due), last_review: new Date(prior.last_review) }
    : createEmptyCard(at)
  const grade = correct ? Rating.Good : Rating.Again
  const next = scheduler.next(input, at, grade).card
  const entry: Entry = {
    id,
    skill,
    correct: (previous?.correct ?? 0) + Number(correct),
    card: { ...next, due: next.due.getTime(), last_review: at.getTime() },
  }

  const day = localDay(now)
  const totals = p.days[day] ?? { attempts: 0, correct: 0 }
  const score = { attempts: totals.attempts + 1, correct: totals.correct + Number(correct) }
  return {
    ...toggleSeen(p, id),
    cards: { ...p.cards, [index]: entry },
    days: { ...p.days, [day]: score },
  }
}

export function getDue(p: Progress, now = Date.now()): Item[] {
  return Object.values(p.cards)
    .filter((entry) => entry.card.due <= now)
    .sort((a, b) => a.card.due - b.card.due)
    .map(({ id, skill }) => ({ id, skill }))
}

export function skillState(p: Progress, id: string, skill: Skill): Score & { due: number | null } {
  const entry = p.cards[key(id, skill)]
  return {
    attempts: entry?.card.reps ?? 0,
    correct: entry?.correct ?? 0,
    due: entry?.card.due ?? null,
  }
}

export function history(p: Progress): Day[] {
  return Object.keys(p.days)
    .sort()
    .map((day) => ({ day, ...p.days[day]! }))
}

export function serialize(p: Progress): string {
  return JSON.stringify(p)
}

function check(value: unknown): asserts value {
  if (!value) throw new Error('备份内容无效，或与当前词库、版本不兼容。')
}

function object(value: unknown, fields?: string): void {
  check(value !== null && typeof value === 'object' && !Array.isArray(value))
  if (!fields) return
  const keys = fields.split(' ')
  check(
    Object.keys(value).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(value, k)),
  )
}

function count(value: number, max = Number.MAX_SAFE_INTEGER): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= max
}

export function timestamp(value: number): boolean {
  return count(value, 253402300799999) // Last millisecond of year 9999.
}

// Retired packs, entries and tasks keep their history. The active catalog
// determines what is shown; a pack update must not invalidate older backups.
export function progressId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    /^[A-Za-z0-9._:-]{1,160}$/.test(id) &&
    !Object.hasOwn(Object.prototype, id) &&
    id !== 'prototype'
  )
}

function validatePacks(p: PackProgress): void {
  object(p, 'active books tasks')
  object(p.books)
  object(p.tasks)
  check(
    p.active === ''
      ? !Object.keys(p.books).length
      : progressId(p.active) && Object.hasOwn(p.books, p.active),
  )
  for (const [id, book] of Object.entries(p.books)) {
    check(progressId(id))
    object(book, 'bookmark seen')
    check(Array.isArray(book.seen) && book.seen.every(progressId))
    check(new Set(book.seen).size === book.seen.length)
    check(book.seen.length ? book.seen.includes(book.bookmark) : book.bookmark === '')
  }
  for (const [id, task] of Object.entries(p.tasks)) {
    check(progressId(id))
    object(task, 'round at responses')
    check(progressId(task.round) && timestamp(task.at) && Array.isArray(task.responses))
    const submitted = new Set<string>()
    let prior = task.at
    for (const [i, row] of task.responses.entries()) {
      object(row)
      const evidence = row.evidence
      object(row, evidence === undefined ? 'round at answer' : 'round at answer evidence')
      if (evidence !== undefined) {
        object(evidence)
        const route = evidence.route
        object(evidence, route === undefined ? 'revision materialId' : 'revision materialId route')
        check(progressId(evidence.materialId) && count(evidence.revision) && evidence.revision > 0)
        if (route !== undefined) {
          object(route, 'station vehicle')
          check(typeof route.station === 'boolean' && typeof route.vehicle === 'boolean')
          check(row.answer === (route.station && route.vehicle))
        }
      }
      check(progressId(row.round) && timestamp(row.at) && row.at >= prior)
      prior = row.at
      // A peek may precede the first practice answer in the same round.
      if (row.answer === null) check(i === 0)
      else {
        check(typeof row.answer === 'boolean' && !submitted.has(row.round))
        submitted.add(row.round)
      }
    }
  }
}

function validateCard(c: SavedCard): void {
  object(
    c,
    'due last_review stability difficulty elapsed_days scheduled_days learning_steps reps lapses state',
  )
  check(timestamp(c.due) && timestamp(c.last_review) && c.due >= c.last_review)
  check(Number.isFinite(c.stability) && c.stability > 0 && c.stability <= 36500)
  check(Number.isFinite(c.difficulty) && c.difficulty >= 1 && c.difficulty <= 10)
  // At the upper interval limit FSRS can add one day to separate Good and Hard.
  check(count(c.elapsed_days) && count(c.scheduled_days, 36501))
  const delay = c.due - c.last_review
  check(
    c.scheduled_days > 0
      ? delay === c.scheduled_days * 86400000
      : delay === 60000 || delay === 600000,
  )
  check(count(c.learning_steps, 2) && count(c.reps) && c.reps > 0)
  check(count(c.lapses, c.reps) && count(c.state, 3) && c.state > 0)
}

/** Validate the full backup before the caller commits anything to local storage. */
export function deserialize(text: string, allowedIds: string[]): Progress {
  check(typeof text === 'string' && text.length <= 8 * 1024 * 1024)
  let p: Progress
  try {
    p = JSON.parse(text)
  } catch {
    throw new Error('无法解析备份，请选择完整的 JSON 文件。')
  }
  object(p)
  object(
    p,
    'format seen stars cards days' +
      (p.transfer === undefined ? '' : ' transfer') +
      (p.contrasts === undefined ? '' : ' contrasts') +
      (p.packs === undefined ? '' : ' packs'),
  )
  if (p.packs !== undefined) validatePacks(p.packs)
  if (p.contrasts !== undefined) {
    object(p.contrasts)
    for (const [id, result] of Object.entries(p.contrasts)) {
      check(contrastIds.has(id))
      object(result, 'first last')
      check(result.first === null || typeof result.first === 'boolean')
      check(typeof result.last === 'boolean' || (result.last === null && result.first === null))
    }
  }
  if (p.transfer !== undefined) {
    object(p.transfer)
    for (const [key, value] of Object.entries(p.transfer)) {
      check(transferIds.has(key) && typeof value === 'boolean')
    }
  }
  check(p.format === 'kotobascape/v1')
  const allowed = new Set(allowedIds)
  for (const list of [p.seen, p.stars]) {
    check(Array.isArray(list) && list.length <= allowed.size)
    check(new Set(list).size === list.length && list.every((id) => allowed.has(id)))
  }

  object(p.cards)
  const known = new Set(p.seen)
  let attempts = 0
  let correct = 0
  for (const [index, entry] of Object.entries(p.cards)) {
    object(entry, 'id skill correct card')
    check(known.has(entry.id) && skills.includes(entry.skill))
    check(index === key(entry.id, entry.skill))
    validateCard(entry.card)
    check(count(entry.correct, entry.card.reps))
    attempts += entry.card.reps
    correct += entry.correct
  }
  check(count(attempts) && count(correct))

  object(p.days)
  for (const [day, score] of Object.entries(p.days)) {
    check(/^\d{4}-\d{2}-\d{2}$/.test(day))
    const date = new Date(day + 'T00:00:00Z')
    check(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day)
    object(score, 'attempts correct')
    check(count(score.attempts, attempts) && score.attempts > 0)
    check(count(score.correct, Math.min(correct, score.attempts)))
    attempts -= score.attempts
    correct -= score.correct
  }
  check(attempts === 0 && correct === 0)
  return p
}
