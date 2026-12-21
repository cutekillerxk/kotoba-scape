import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { validId } from '../src/catalog-index.mjs'
import { parseRuby } from '../src/answers.ts'
import { deserialize, emptyProgress, serialize } from '../src/memory.ts'
import type { Word } from '../src/quiz.ts'
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
const words: Word[] = read('src/words.json')
const ids = words.map((w) => w.id)
const audit = read('docs/transfer-audit.json')
for (const kind of ['read', 'listen']) {
  test(kind + ' · unseen prompts with matching context and unique answers', () => {
    const rows = read('src/' + kind + '.json')
    const seen = new Set()
    for (const row of rows) {
      assert.ok(validId(row.id) && !seen.has(row.id))
      seen.add(row.id)
      assert.equal(words.find((w) => w.id === row.focus)?.scene, row.scene ?? row.id)
      assert.ok(!words.some((w) => w.example === row.text))
      assert.equal(row.choices.length, 4)
      assert.equal(new Set(row.choices).size, 4)
      assert.ok(row.question && row.explanation && row.translation)
      assert.equal(
        parseRuby(row.ruby)
          .map((v) => v.text)
          .join(''),
        row.text,
      )
      if (kind === 'listen') {
        assert.equal(audit[row.id].text, row.text)
        const mp3 = readFileSync('src/transfer/' + row.id + '.mp3')
        assert.equal(createHash('sha256').update(mp3).digest('hex'), audit[row.id].sha256)
      }
    }
    assert.ok(rows.length)
    assert.equal(seen.size, rows.length)
  })
}
test('First-attempt results survive restore and reject forged entries', () => {
  const p = { ...emptyProgress(), transfer: { 'read:train': true, 'listen:night': false } }
  assert.deepEqual(deserialize(serialize(p), ids), p)
  for (const bad of [[], { 'listen:bad': true }, { 'read:train': 0 }]) {
    assert.throws(() => deserialize(JSON.stringify({ ...p, transfer: bad }), ids))
  }
})
