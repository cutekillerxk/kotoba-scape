import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { panelPosition, wordArt } from '../src/art.ts'
import catalog from '../src/art/catalog.json' with { type: 'json' }
import words from '../src/words.json' with { type: 'json' }

test('Shipped word sheets match the manifest, dimensions and source bytes', () => {
  const files = readdirSync('src/art').filter((name) => name.endsWith('.png'))
  assert.deepEqual(files.sort(), catalog.map(({ sheet }) => sheet + '.png').sort())
  for (const { sheet, panels, sha256 } of catalog) {
    const bytes = readFileSync('src/art/' + sheet + '.png')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, sheet)
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    const width = bytes.readUInt32BE(16),
      height = bytes.readUInt32BE(20)
    assert.ok(width >= 3 * 480)
    assert.equal(width / 3, height / 2, sheet)
    assert.equal(panels.length, 6)
  }
})

test('Every published painting has one word, alt text, a safe focus and a stable slot', () => {
  const ids = new Set(words.map((w) => w.id))
  const positions = ['0% 0%', '50% 0%', '100% 0%', '0% 100%', '50% 100%', '100% 100%']
  const used = new Set<string>()
  for (const { sheet, panels } of catalog) {
    panels.forEach((panel, slot) => {
      if (!panel) return
      const { id } = panel
      assert.ok(ids.has(id) && !used.has(id), id)
      used.add(id)
      const art = wordArt.get(id)!
      assert.equal(art.sheet, sheet)
      assert.equal(panelPosition(art.slot), positions[slot], id)
      assert.ok(art.alt.trim(), id)
      for (const focus of [art.focusX ?? 50, art.focusY ?? 50]) {
        assert.ok(focus >= 0 && focus <= 100, id)
      }
    })
  }
  assert.equal(wordArt.size, used.size)
})

test('First two groups use individual artwork, later unchanged cards use their scene', () => {
  const scenes = ['train', 'cafe', 'rain', 'books', 'food', 'night']
  for (const { id, scene } of words) {
    const group = id.slice(-2)
    if (group === '01' || group === '02') {
      assert.equal(wordArt.get(id)?.sheet, 'group-' + group)
      assert.equal(wordArt.get(id)?.slot, scenes.indexOf(scene))
    } else {
      assert.equal(wordArt.has(id), false, id)
    }
  }
  assert.equal(wordArt.size, 12)
  assert.equal(words.length - wordArt.size, 84)
})
