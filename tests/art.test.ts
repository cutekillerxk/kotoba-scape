import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { panelPosition, sheetArt, withSingles, wordArt } from '../src/art.ts'
import catalog from '../src/art/catalog.json' with { type: 'json' }
import singles from '../src/art/singles.json' with { type: 'json' }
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
      const art = sheetArt.get(id)!
      assert.equal(art.sheet, sheet)
      assert.equal(panelPosition(art.slot), positions[slot], id)
      assert.ok(art.alt.trim(), id)
      for (const focus of [art.focusX ?? 50, art.focusY ?? 50]) {
        assert.ok(focus >= 0 && focus <= 100, id)
      }
    })
  }
  assert.equal(sheetArt.size, used.size)
})

test('Single-word PNGs match their source records, dimensions, alt text and focus', () => {
  const dir = 'src/art/singles'
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => /\.png$/i.test(name)) : []
  const entries: Parameters<typeof withSingles>[0] = singles
  assert.deepEqual(
    files.sort(),
    Object.keys(entries)
      .map((id) => id + '.png')
      .sort(),
  )
  for (const [id, entry] of Object.entries(entries)) {
    assert.ok(
      words.some((w) => w.id === id),
      id,
    )
    const bytes = readFileSync(dir + '/' + id + '.png')
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, id)
    assert.match(entry.inputHash, /^[a-f0-9]{64}$/)
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    const width = bytes.readUInt32BE(16)
    assert.ok(width >= 480 && width <= 2048 && width === bytes.readUInt32BE(20), id)
    assert.ok(bytes.length <= 6 * 1024 * 1024, id)
    assert.ok(entry.alt.trim(), id)
    for (const focus of [entry.focusX, entry.focusY]) {
      assert.ok(Number.isFinite(focus) && focus >= 0 && focus <= 100, id)
    }
  }
})

test('The first two sheets keep their original slots and single overrides take precedence', () => {
  const scenes = ['train', 'cafe', 'rain', 'books', 'food', 'night']
  for (const scene of scenes) {
    for (const group of ['01', '02']) {
      const id = scene + '-' + group
      assert.equal(sheetArt.get(id)?.sheet, 'group-' + group)
      assert.equal(sheetArt.get(id)?.slot, scenes.indexOf(scene))
    }
  }
  for (const { id } of words) {
    if (Object.hasOwn(singles, id)) assert.equal(wordArt.get(id)?.slot, null, id)
    else assert.equal(wordArt.get(id), sheetArt.get(id), id)
  }
  assert.equal(wordArt.size, new Set([...sheetArt.keys(), ...Object.keys(singles)]).size)
})

test('A single redraw can override a sheet or add a new word without changing other tiles', () => {
  const single = {
    alt: '单独重画',
    focusX: 20,
    focusY: 70,
    sha256: 'a'.repeat(64),
    inputHash: 'b'.repeat(64),
  }
  const staged = withSingles({ 'books-02': single, 'train-03': single })
  for (const id of ['books-02', 'train-03']) {
    const art = staged.get(id)!
    assert.equal(art.slot, null)
    assert.equal(art.sheet, undefined)
    assert.equal(art.alt, single.alt)
    assert.equal(art.focusX, single.focusX)
    assert.equal(art.focusY, single.focusY)
  }
  assert.equal(staged.get('books-02')?.location, '窗边卧室')
  assert.equal(staged.get('food-02'), sheetArt.get('food-02'))
  assert.equal(withSingles({}).get('books-02'), sheetArt.get('books-02'))
})
