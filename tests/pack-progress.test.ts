import assert from 'node:assert/strict'
import { test } from 'node:test'
import words from '../src/words.json' with { type: 'json' }
import contrasts from '../src/contrasts.json' with { type: 'json' }
import reading from '../src/read.json' with { type: 'json' }
import listening from '../src/listen.json' with { type: 'json' }
import { lessons, packById } from '../src/packs.ts'
import {
  deserialize,
  emptyProgress,
  getDue,
  history,
  record,
  recordContrast,
  serialize,
  skillState,
  toggleSeen,
  toggleStar,
  type Progress,
} from '../src/memory.ts'
import {
  delayReady,
  firstExposure,
  loadProgress,
  newRoundId,
  packState,
  recordExposure,
  recordTask,
  saveProgress,
  taskState,
  visitEntry,
} from '../src/packProgress.ts'

const ids = words.map((w) => w.id)
const at = 1_800_000_000_000
const day = 24 * 60 * 60 * 1000
const v1 = 'kotobascape.progress.v1'
const v2 = 'kotobascape.progress.v2'
const copy = (p: Progress) => deserialize(serialize(p), ids)

// Each test uses a private in-memory store. Never read the browser's real keys.
function storage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    writes: [] as string[],
    full: false,
    getItem(key: string) {
      return data.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (this.full) throw new Error('storage full')
      this.writes.push(key)
      data.set(key, value)
    },
  }
}

test('v1 to v2 preserves every card and first answer without replaying reviews', () => {
  let p = emptyProgress()
  for (const [i, id] of ids.entries()) {
    p = record(p, id, 'meaning', i % 2 === 0, at + i)
    if (i % 3 === 0) p = toggleStar(p, id)
  }
  p = record(p, 'train-05', 'reading', true, at)
  p = record(p, 'train-05', 'listening', false, at)
  for (const [i, q] of contrasts.entries()) {
    p = recordContrast(p, q.id, i % 3 === 0 ? null : i % 3 === 1)
    if (i % 2 === 0) p = recordContrast(p, q.id, true)
  }
  p.transfer = Object.fromEntries([
    ...reading.map((q) => ['read:' + q.id, true]),
    ...listening.map((q) => ['listen:' + q.id, false]),
  ])
  const snapshot = serialize(p)
  const s = storage({ [v1]: snapshot })
  assert.deepEqual(loadProgress(ids, s), { p, source: 'v1', protected: false })
  assert.deepEqual(s.writes, [])
  const migrated = visitEntry(loadProgress(ids, s).p, 'n4-verbs', 'connection', 'train-05')
  saveProgress(migrated, ids, s)
  assert.deepEqual(loadProgress(ids, s), { p: migrated, source: 'v2', protected: false })
  const again = visitEntry(loadProgress(ids, s).p, 'n4-verbs', 'connection', 'train-05')
  saveProgress(again, ids, s)
  assert.equal(s.getItem(v1), snapshot)
  assert.deepEqual(s.writes, [v2, v2])
  assert.equal(s.getItem(v2), serialize(migrated))
  const { packs, ...legacy } = loadProgress(ids, s).p
  assert.ok(packs)
  assert.deepEqual(legacy, p)
  assert.deepEqual(history(again), history(p))
  assert.deepEqual(getDue(again, at + day * 365), getDue(p, at + day * 365))
})

test('failed storage reads, corrupt snapshots and quota errors never replace good progress', () => {
  const p = toggleStar(emptyProgress(), 'books-05')
  const snapshot = serialize(p)
  assert.equal(loadProgress(ids, storage()).source, 'empty')
  assert.equal(
    loadProgress(ids, {
      getItem() {
        throw new Error('denied')
      },
    }).protected,
    true,
  )
  const broken: Record<string, string>[] = [
    { [v1]: '{' },
    { [v1]: snapshot, [v2]: '' },
    { [v1]: snapshot, [v2]: '[]' },
  ]
  for (const bad of broken) {
    const s = storage(bad)
    assert.deepEqual(loadProgress(ids, s), {
      p: emptyProgress(),
      protected: true,
      source: 'invalid',
    })
    assert.deepEqual(s.writes, [])
  }
  const store = storage({ [v1]: snapshot })
  store.full = true
  assert.throws(() => saveProgress(p, ids, store), /full/)
  assert.equal(store.getItem(v2), null)
  assert.equal(loadProgress(ids, store).source, 'v1')
  store.full = false
  saveProgress(p, ids, store)
  assert.throws(() => saveProgress({ ...p, stars: ['missing'] }, ids, store))
  store.full = true
  assert.throws(() => saveProgress(toggleSeen(p, 'books-05'), ids, store), /full/)
  assert.deepEqual(store.writes, [v2])
  assert.equal(store.getItem(v1), snapshot)
  assert.equal(store.getItem(v2), snapshot)
})

test('bookmarks follow entry IDs after reorder, while words and schedules span packs', () => {
  const a = packById.get('n4-verbs')!
  const b = packById.get('transit')!
  const transfer = a.entries.find((e) => e.wordId === 'train-05')!
  const loan = a.entries.find((e) => e.wordId === 'books-05')!
  const connection = b.entries.find((e) => e.wordId === transfer.wordId)!
  const p = visitEntry(emptyProgress(), a.id, transfer.id, transfer.wordId)
  assert.deepEqual(packState(p, 'transit'), { bookmark: '', seen: [] })
  assert.equal(visitEntry(p, a.id, transfer.id, transfer.wordId), p)
  const graded = record(toggleStar(p, 'train-05'), 'train-05', 'listening', false, at)
  const moved = visitEntry(graded, a.id, loan.id, loan.wordId)
  const both = copy(visitEntry(moved, b.id, connection.id, connection.wordId))
  assert.equal(both.packs?.active, 'transit')
  assert.deepEqual(packState(both, 'n4-verbs'), {
    bookmark: loan.id,
    seen: [transfer.id, loan.id],
  })
  assert.deepEqual(packState(both, 'transit'), { bookmark: connection.id, seen: [connection.id] })
  const reordered = [loan, transfer]
  assert.equal(
    reordered.findIndex((e) => e.id === packState(both, 'n4-verbs').bookmark),
    0,
  )
  assert.deepEqual(both.seen, ['train-05', 'books-05'])
  assert.deepEqual(both.stars, ['train-05'])
  assert.equal(skillState(both, 'train-05', 'listening').attempts, 1)
  assert.deepEqual(getDue(both, at + day), [{ id: 'train-05', skill: 'listening' }])
  assert.deepEqual(p.cards, {})
})

test('a stable question has one independent result and one practice result per round', () => {
  const id = lessons['train-05'].check.id
  const shown = recordExposure(emptyProgress(), id, 'round-1', at)
  assert.equal(firstExposure(copy(shown), id), 'round-1')
  assert.equal(taskState(shown, id), undefined)
  assert.equal(delayReady(shown, id, at + day), false)
  const first = recordTask(shown, id, false, 'round-1', at + 500)
  assert.equal(recordTask(first, id, true, 'round-1', at + 1000), first)
  assert.equal(recordTask(first, id, null, 'round-2', at + 1000), first)
  const next = visitEntry(first, 'transit', 'bus-transfer', 'train-05')
  const retry = copy(recordTask(next, id, true, 'round-2', at + 1500))
  assert.equal(recordTask(retry, id, false, 'round-1', at + 2000), retry)
  assert.deepEqual(taskState(retry, id), {
    first: false,
    firstAt: at + 500,
    last: true,
    attempts: 2,
  })
  assert.equal(delayReady(retry, id, at + day + 499), false)
  assert.equal(delayReady(retry, id, at + day + 500), true)
  assert.equal(taskState(retry, lessons['train-05'].delayed.id), undefined)
  assert.equal(taskState(retry, 'transfer-direction-replacement'), undefined)
  assert.equal(taskState(retry, 'transfer-direction-listen'), undefined)
  assert.deepEqual(history(retry), [])
  assert.deepEqual(getDue(retry, at + day), [])
})

test('peeking or reopening a previously skipped task leaves only practice evidence', () => {
  const id = lessons['books-05'].check.id
  const peek = copy(recordTask(emptyProgress(), id, null, 'a', at))
  assert.deepEqual(taskState(peek, id), { first: null, firstAt: at, last: null, attempts: 0 })
  assert.equal(delayReady(peek, id, at + day), true)
  const answer = recordTask(peek, id, false, 'a', at + 1000)
  assert.deepEqual(taskState(answer, id), { first: null, firstAt: at, last: false, attempts: 1 })
  const retry = copy(recordTask(answer, id, true, 'b', at + 2000))
  assert.deepEqual(taskState(retry, id), { first: null, firstAt: at, last: true, attempts: 2 })
  const skipped = copy(recordExposure(emptyProgress(), id, 'a', at))
  assert.equal(recordExposure(skipped, id, 'b', at + 500), skipped)
  const late = copy(recordTask(skipped, id, true, 'b', at + 600))
  assert.deepEqual(taskState(late, id), { first: null, firstAt: at + 600, last: true, attempts: 1 })
  assert.equal(delayReady(late, id, at + day), false)
})

test('strict validation rejects forged pack and attempt fields before any write', () => {
  const p = visitEntry(emptyProgress(), 'retired-pack', 'former-entry', 'books-05')
  const completed = copy(recordTask(p, 'former-question', true, newRoundId(), at))
  const packs = completed.packs!
  const task = packs.tasks['former-question']
  const row = task.responses[0]
  const badBook = (patch: object) => ({
    books: { 'retired-pack': { ...packs.books['retired-pack'], ...patch } },
  })
  const badTask = (patch: object) => ({ tasks: { 'former-question': { ...task, ...patch } } })
  const valid = serialize(completed)
  const s = storage({ [v2]: valid })
  for (const patch of [
    { active: 'missing' },
    { books: [] },
    { tasks: null },
    { unknown: true },
    badBook({ bookmark: 'another-entry' }),
    badBook({ seen: ['former-entry', 'former-entry'] }),
    badBook({ bookmark: 'constructor', seen: ['constructor'] }),
    badTask({ at: -1 }),
    badTask({ round: '__proto__' }),
    badTask({ responses: {} }),
    badTask({ responses: [row, row] }),
    badTask({ responses: [{ ...row, at: at - 1 }] }),
    badTask({ responses: [row, { ...row, round: 'b', answer: null }] }),
    badTask({ responses: [{ ...row, answer: 1 }] }),
    badTask({ responses: [{ ...row, extra: 'bad' }] }),
  ]) {
    assert.throws(() =>
      saveProgress({ ...completed, packs: { ...packs, ...patch } as typeof packs }, ids, s),
    )
  }
  assert.equal(s.getItem(v2), valid)
  assert.deepEqual(s.writes, [])
  assert.throws(() => recordTask(p, '__proto__', true, 'b', at))
  assert.throws(() => visitEntry(p, '', 'a', 'books-05'))
  assert.throws(() => recordExposure(p, 'hello', 'x'.repeat(161), at))
})
