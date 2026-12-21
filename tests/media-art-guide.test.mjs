import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const guide = JSON.parse(readFileSync('studio/art-guide.json', 'utf8'))
const words = JSON.parse(readFileSync('src/words.json', 'utf8'))

test('Art guidance uses real word IDs and contains only editorial cues', () => {
  const ids = new Set(words.map((word) => word.id))
  for (const [id, entry] of Object.entries(guide)) {
    assert.ok(ids.has(id), id)
    assert.deepEqual(Object.keys(entry).sort(), ['confusion', 'look', 'use'], id)
    assert.ok(['direct', 'context'].includes(entry.use), id)
    for (const cue of [entry.look, entry.confusion]) {
      assert.equal(typeof cue, 'string', id)
      assert.ok(cue.trim() && cue.length <= 48, id)
    }
  }
})

test('All 25 pilot targets have guidance without requiring it for later additions', () => {
  // Use stable word IDs so replacing an image or adding a scene needs no test change.
  for (const scene of ['train', 'cafe', 'rain', 'books', 'food', 'night']) {
    for (const number of ['01', '02', '03', '04']) {
      const id = scene + '-' + number
      assert.ok(Object.hasOwn(guide, id), id)
    }
  }
  for (const id of ['cafe-04', 'books-04', 'food-04', 'night-04', 'food-16']) {
    assert.equal(guide[id].use, 'context', id)
  }
})
