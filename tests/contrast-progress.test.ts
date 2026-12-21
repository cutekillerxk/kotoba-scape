import { test } from 'node:test'
import assert from 'node:assert/strict'
import contrasts from '../src/contrasts.json' with { type: 'json' }
import {
  emptyProgress,
  contrastStats,
  recordContrast,
  serialize,
  deserialize,
  getDue,
} from '../src/memory.ts'

const [one, two] = contrasts.map((q) => q.id)

test('an old v1 backup supports contrast progress without changing the word schedule', () => {
  const p = emptyProgress()
  assert.deepEqual(deserialize(serialize(p), []), p)
  const first = recordContrast(p, one, false)
  assert.equal(contrastStats(first).missed, 1)
  assert.equal(p.contrasts, undefined)
  assert.equal(recordContrast(first, one, null), first)
  const retry = recordContrast(first, one, true)
  assert.deepEqual(contrastStats(retry), {
    scored: 1,
    correct: 0,
    missed: 0,
    unseen: contrasts.length - 1,
  })
  const again = recordContrast(recordContrast(retry, two, true), two, false)
  assert.deepEqual(contrastStats(again), {
    scored: 2,
    correct: 1,
    missed: 1,
    unseen: contrasts.length - 2,
  })
  assert.deepEqual(deserialize(serialize(again), []), again)
  assert.deepEqual(getDue(again), [])
  assert.deepEqual(again.days, p.days)
  assert.deepEqual(again.cards, p.cards)
})

test('peeking excludes the question from first-attempt scores even after a reload', () => {
  const peek = recordContrast(emptyProgress(), one, null)
  const missed = recordContrast(deserialize(serialize(peek), []), one, false)
  assert.equal(contrastStats(missed).missed, 1)
  const done = recordContrast(missed, one, true)
  assert.deepEqual(contrastStats(done), {
    scored: 0,
    correct: 0,
    missed: 0,
    unseen: contrasts.length - 1,
  })
  assert.deepEqual(done.contrasts?.[one], { first: null, last: true })
})

test('invalid contrast backups are rejected before merging', () => {
  const p = emptyProgress()
  assert.throws(() => recordContrast(p, 'unknown', false))
  for (const value of [
    null,
    [],
    { wrong: { first: true, last: true } },
    ...[
      {},
      { first: true, last: null },
      { last: true },
      { first: 'true', last: true },
      { first: false, last: 0 },
      { first: null, last: true, unexpected: true },
      null,
    ].map((item) => ({ [one]: item })),
  ]) {
    assert.throws(() => deserialize(JSON.stringify({ ...p, contrasts: value }), []))
  }
})
