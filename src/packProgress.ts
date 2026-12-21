import {
  deserialize,
  emptyProgress,
  progressId,
  serialize,
  timestamp,
  toggleSeen,
  type Progress,
} from './memory.ts'

type Bookmark = { bookmark: string; seen: string[] }
type Exposure = { round: string; at: number }
export type Evidence = {
  revision: number
  materialId: string
  route?: { station: boolean; vehicle: boolean }
}
type Response = Exposure & { answer: boolean | null; evidence?: Evidence }

export type PackProgress = {
  active: string
  books: Record<string, Bookmark>
  // Task IDs are stable across packs. A new assessment or channel gets a new ID.
  tasks: Record<string, Exposure & { responses: Response[] }>
}

export type TaskState = {
  first: boolean | null
  firstAt: number
  last: boolean | null
  attempts: number
}

const previousKey = 'kotobascape.progress.v1'
const currentKey = 'kotobascape.progress.v2'
type Loaded = { p: Progress; protected: boolean; source: 'v1' | 'v2' | 'empty' | 'invalid' }

/** Read only. Even an interrupted first save leaves the original v1 snapshot intact. */
export function loadProgress(ids: string[], storage?: Pick<Storage, 'getItem'>): Loaded {
  try {
    const store = storage ?? localStorage
    const current = store.getItem(currentKey)
    if (current !== null) return { p: deserialize(current, ids), protected: false, source: 'v2' }
    const previous = store.getItem(previousKey)
    if (previous !== null) return { p: deserialize(previous, ids), protected: false, source: 'v1' }
    return { p: emptyProgress(), protected: false, source: 'empty' }
  } catch {
    // A corrupt newer record must not silently fall back to an older one.
    return { p: emptyProgress(), protected: true, source: 'invalid' }
  }
}

/** Validate the exact snapshot before the single atomic Web Storage write.
 * The caller handles quota errors and explicit recovery of protected data. */
export function saveProgress(p: Progress, ids: string[], storage?: Pick<Storage, 'setItem'>): void {
  const snapshot = serialize(p)
  deserialize(snapshot, ids)
  const store = storage ?? localStorage
  store.setItem(currentKey, snapshot)
}

function packs(p: Progress): PackProgress {
  return p.packs ?? { active: '', books: {}, tasks: {} }
}

export function packState(p: Progress, packId: string): Bookmark {
  return (progressId(packId) && p.packs?.books[packId]) || { bookmark: '', seen: [] }
}

/** A cover switch selects the book, but leaves its reading position untouched. */
export function selectPack(p: Progress, packId: string): Progress {
  if (!progressId(packId)) throw new RangeError('无效的词包标识')
  const data = packs(p)
  if (data.active === packId) return p
  const books = { ...data.books, [packId]: packState(p, packId) }
  return { ...p, packs: { ...data, active: packId, books } }
}

/** Only an explicit visit in the study path moves a bookmark. Global word
 * exposure, favorites and review cards remain keyed by the existing sense ID. */
export function visitEntry(p: Progress, packId: string, entryId: string, wordId: string): Progress {
  if (![packId, entryId, wordId].every(progressId)) throw new RangeError('无效的词包条目标识')
  const data = packs(p)
  const book = packState(p, packId)
  const viewed = toggleSeen(p, wordId)
  if (data.active === packId && book.bookmark === entryId) return viewed
  const seen = book.seen.includes(entryId) ? book.seen : [...book.seen, entryId]
  const books = { ...data.books, [packId]: { bookmark: entryId, seen } }
  return { ...viewed, packs: { ...data, active: packId, books } }
}

/** A local attempt identifier only. Some file:// browsers do not provide randomUUID. */
export function newRoundId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  )
}

export function firstExposure(p: Progress, taskId: string): string | undefined {
  return progressId(taskId) ? p.packs?.tasks[taskId]?.round : undefined
}

export function recordExposure(
  p: Progress,
  taskId: string,
  roundId: string,
  now = Date.now(),
): Progress {
  if (!progressId(taskId) || !progressId(roundId) || !timestamp(now))
    throw new RangeError('无效的练习记录')
  if (firstExposure(p, taskId) !== undefined) return p
  const data = packs(p)
  const task = { round: roundId, at: now, responses: [] }
  return { ...p, packs: { ...data, tasks: { ...data.tasks, [taskId]: task } } }
}

/** null marks looking at the answer before submitting. A repeated callback
 * (even from an older round) never creates a second attempt or changes FSRS. */
export function recordTask(
  p: Progress,
  taskId: string,
  answer: boolean | null,
  roundId: string,
  now = Date.now(),
  evidence?: Evidence,
): Progress {
  if (answer !== null && typeof answer !== 'boolean') throw new RangeError('无效的答题结果')
  const data = recordExposure(p, taskId, roundId, now).packs!
  const task = data.tasks[taskId]
  const prior = task.responses
  if (
    answer === null ? prior.length > 0 : prior.some((r) => r.round === roundId && r.answer !== null)
  )
    return p
  const at = Math.max(now, prior.at(-1)?.at ?? task.at)
  const responses = [...prior, { round: roundId, at, answer, ...(evidence ? { evidence } : {}) }]
  return { ...p, packs: { ...data, tasks: { ...data.tasks, [taskId]: { ...task, responses } } } }
}

export function taskState(p: Progress, taskId: string): TaskState | undefined {
  if (!progressId(taskId)) return
  const task = p.packs?.tasks[taskId]
  if (!task?.responses.length) return
  const first = task.responses[0]
  return {
    first: first.round === task.round ? first.answer : null,
    firstAt: first.at,
    last: task.responses.at(-1)!.answer,
    attempts: task.responses.length - Number(first.answer === null),
  }
}

export function delayReady(p: Progress, prerequisiteTaskId: string, now = Date.now()): boolean {
  const first = taskState(p, prerequisiteTaskId)
  return !!first && timestamp(now) && now - first.firstAt >= 24 * 60 * 60 * 1000
}
