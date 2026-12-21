import { test } from 'node:test'
import assert from 'node:assert/strict'
import { packs, lessons, questions } from '../src/packs.ts'
import { serialize, deserialize, emptyProgress } from '../src/memory.ts'
import { recordExposure, recordTask, selectPack, visitEntry } from '../src/packProgress.ts'
import { assessment, resumeIndex, stepsFor } from '../src/packTasks.ts'

const [verbs, transit] = packs
const { guide, check, delayed } = lessons['train-05']
const day = 86400000

test('switching books saves the current shelf but does not count as studying', () => {
  const initial = visitEntry(emptyProgress(), verbs.id, 'return-loan', 'books-05')
  const p = deserialize(serialize(selectPack(initial, transit.id)), ['books-05'])
  assert.equal(p.packs!.active, transit.id)
  assert.deepEqual(p.packs!.books[transit.id], { bookmark: '', seen: [] })
  assert.deepEqual(p.seen, ['books-05'])
  assert.equal(selectPack(p, transit.id), p)
  const bookmark = p.packs!.books[verbs.id].bookmark
  const reordered = { ...verbs, entries: [verbs.entries[1], verbs.entries[2], verbs.entries[0]] }
  assert.equal(resumeIndex(verbs, bookmark), 1)
  assert.equal(resumeIndex(reordered, bookmark), 0)
  assert.equal(resumeIndex(verbs, 'retired'), 0)
  assert.throws(() => selectPack(initial, 'constructor'))
})

test('guide, independent reading and delayed reading use separate scores and deadlines', () => {
  let p = recordTask(emptyProgress(), guide.id, true, 'guide', 10)
  assert.equal(assessment(p, verbs, 'check').fresh.length, 3)
  assert.equal(stepsFor(verbs, 'delayed', p, day + 10).length, 0)
  p = recordTask(p, check.id, false, 'first', 11)
  p = recordTask(p, check.id, true, 'second', 12)
  const report = assessment(p, transit, 'check')
  assert.deepEqual(
    [report.fresh.length, report.scored, report.correct, report.missed.length],
    [2, 1, 0, 0],
  )
  assert.equal(assessment(p, verbs, 'delayed', day + 10).nextTime, day + 11)
  assert.equal(stepsFor(verbs, 'delayed', p, day + 10).length, 0)
  assert.deepEqual(
    stepsFor(transit, 'delayed', p, day + 11).map((s) => s.question.id),
    [delayed.id],
  )
  p = recordTask(p, delayed.id, true, 'later', day + 11)
  assert.equal(assessment(p, verbs, 'delayed', day + 11).correct, 1)
  assert.equal(assessment(p, verbs, 'check').correct, 0)
  assert.deepEqual([p.cards, p.days], [{}, {}])
})

test('a previous view and a revealed solution cannot become fresh scores in another pack', () => {
  let p = recordExposure(emptyProgress(), check.id, 'skipped', 100)
  assert.equal(assessment(p, transit, 'check').fresh.length, 2)
  p = recordTask(p, check.id, true, 'retry', 101)
  p = recordTask(p, lessons['books-05'].check.id, null, 'peek', 102)
  const result = assessment(p, verbs, 'check')
  assert.equal(result.scored, 0)
  assert.deepEqual(
    result.fresh.map((s) => s.entry.wordId),
    ['night-08'],
  )
  assert.equal(assessment(p, verbs, 'delayed', day + 101).nextTime, day + 102)
})

test('route choices preserve station and vehicle errors separately, independent of display order', () => {
  const routes = questions.filter((q) => q.routeParts)
  assert.deepEqual(routes, [check, delayed])
  for (const q of routes) {
    const parts = q.routeParts!
    assert.equal(parts.length, q.choices.length)
    const correct = q.choices[q.correct].split(' · ')
    parts.forEach((route, i) => {
      const [station, vehicle] = q.choices[i].split(' · ')
      assert.deepEqual(route, { station: station === correct[0], vehicle: vehicle === correct[1] })
      const evidence = { materialId: q.materialId, revision: q.revision, route }
      const p = recordTask(emptyProgress(), q.id, i === q.correct, 'first', 15, evidence)
      const checked = deserialize(serialize(p), [])
      assert.deepEqual(checked.packs!.tasks[q.id].responses[0].evidence, evidence)
      for (const bad of [
        { ...evidence, revision: 0 },
        { ...evidence, materialId: '__proto__' },
        { ...evidence, route: { station: true, vehicle: i !== q.correct } },
      ]) {
        const invalid = recordTask(emptyProgress(), q.id, i === q.correct, 'first', 15, bad)
        assert.throws(() => deserialize(serialize(invalid), []))
      }
    })
  }
})
