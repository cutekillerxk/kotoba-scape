import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  deserialize,
  emptyProgress,
  getDue,
  history,
  record,
  seen,
  serialize,
  skillState,
  starred,
  toggleSeen,
  toggleStar,
} from '../src/memory.ts'

const now = new Date(2026, 2, 10, 14, 10).getTime()
const ids = ['train-01', 'rain-04']

test('viewing, bookmarking and grading have independent effects', () => {
  const initial = emptyProgress()
  const saved = toggleStar(initial, 'train-01')
  assert.equal(starred(saved, 'train-01'), true)
  assert.equal(starred(initial, 'train-01'), false)
  assert.equal(seen(saved, 'train-01'), false)
  const viewed = toggleSeen(saved, 'train-01')
  assert.deepEqual(toggleSeen(viewed, 'train-01'), viewed)
  assert.equal(seen(viewed, 'train-01'), true)
  assert.equal(starred(toggleStar(viewed, 'train-01'), 'train-01'), false)
  assert.deepEqual(getDue(viewed, now), [])
  assert.deepEqual(history(viewed), [])
  assert.deepEqual(deserialize(serialize(viewed), ids), viewed)
})

test('one skill never changes the schedule of another skill or the original snapshot', () => {
  const listening = record(emptyProgress(), 'train-01', 'listening', false, now)
  const before = serialize(listening)
  const both = record(listening, 'train-01', 'meaning', true, now)
  assert.equal(serialize(listening), before)
  assert.equal(seen(both, 'train-01'), true)
  assert.deepEqual(skillState(both, 'train-01', 'reading'), {
    attempts: 0,
    correct: 0,
    due: null,
  })
  assert.deepEqual(
    skillState(both, 'train-01', 'listening'),
    skillState(listening, 'train-01', 'listening'),
  )
  const early = skillState(both, 'train-01', 'listening').due!
  const later = skillState(both, 'train-01', 'meaning').due!
  assert.ok(early > now && later > early)
  assert.deepEqual(getDue(both, early - 1), [])
  assert.deepEqual(getDue(both, early), [{ id: 'train-01', skill: 'listening' }])
  assert.deepEqual(getDue(both, later), [
    { id: 'train-01', skill: 'listening' },
    { id: 'train-01', skill: 'meaning' },
  ])
})

test('history uses local calendar days and chronological order', () => {
  const beforeMidnight = new Date(2026, 2, 10, 23, 59).getTime()
  const midnight = new Date(2026, 2, 11).getTime()
  let p = record(emptyProgress(), 'train-01', 'reading', true, midnight)
  p = record(p, 'rain-04', 'meaning', false, beforeMidnight)
  p = record(p, 'train-01', 'reading', false, midnight + 1000)
  assert.deepEqual(history(p), [
    { day: '2026-03-10', attempts: 1, correct: 0 },
    { day: '2026-03-11', attempts: 2, correct: 1 },
  ])
  assert.equal(skillState(p, 'train-01', 'reading').attempts, 2)
  assert.equal(skillState(p, 'train-01', 'reading').correct, 1)
})

test('FSRS schedules survive backup, review and relearning', () => {
  let p = toggleStar(emptyProgress(), 'rain-04')
  for (const ok of [true, true, true, false, true, true, false, false, true]) {
    const copy = deserialize(serialize(p), ids)
    const at = skillState(p, 'rain-04', 'meaning').due ?? now
    p = record(p, 'rain-04', 'meaning', ok, at)
    assert.deepEqual(record(copy, 'rain-04', 'meaning', ok, at), p)
    assert.ok(skillState(p, 'rain-04', 'meaning').due! > at)
  }
  assert.equal(skillState(p, 'rain-04', 'meaning').correct, 6)
})

test('damaged, foreign and inconsistent backups are rejected before replacement', () => {
  const valid = record(emptyProgress(), 'train-01', 'meaning', true, now)
  const original = serialize(valid)
  for (const bad of ['{', '{}', '[]', 'null', '{"__proto__": {}}']) {
    assert.throws(() => deserialize(bad, ids))
  }
  assert.throws(() => deserialize(original, ['rain-04']))
  const entry = valid.cards['meaning:train-01']!
  const corrupt = (patch: object) => ({ cards: { 'meaning:train-01': { ...entry, ...patch } } })
  for (const patch of [
    { format: 'kotobascape/v9' },
    { stars: ['unknown'] },
    { seen: [] },
    { seen: ['train-01', 'train-01'] },
    { days: {} },
    { cards: [] },
    { days: { '2026-04-31': { attempts: 1, correct: 1 } } },
    { days: { '2026-03-10': { attempts: 1, correct: 0 } } },
    { unexpected: true },
    corrupt({ skill: 'reading' }),
    corrupt({ correct: 2 }),
    corrupt({ card: { ...entry.card, due: 1 } }),
    corrupt({ card: null }),
    corrupt({ card: { ...entry.card, difficulty: '1' } }),
    corrupt({ card: { ...entry.card, state: -1 } }),
  ]) {
    assert.throws(() => deserialize(JSON.stringify({ ...valid, ...patch }), ids))
  }
  assert.equal(serialize(valid), original)
})
