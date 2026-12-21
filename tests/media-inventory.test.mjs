import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { artInput, audioIssues, scan } from '../scripts/media/inventory.mjs'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const byId = (report, id) => report.items.find((row) => row.id === id)
const source = scan(process.cwd())

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotobascape-inventory-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ['src', 'docs', 'public']) {
    cpSync(file, join(root, file), { recursive: true })
  }
  function change(file, edit) {
    const path = join(root, file)
    const data = read(path)
    edit(data)
    writeFileSync(path, JSON.stringify(data))
  }
  return { root, change }
}

// A grayscale test fixture generated in memory, independent of any learner artwork.
function square(size) {
  const chunk = (name, bytes) => {
    const block = Buffer.alloc(bytes.length + 12)
    block.writeUInt32BE(bytes.length)
    block.write(name, 4)
    bytes.copy(block, 8)
    block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4)
    return block
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(size * (size + 1)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('Inventory accounts for all cards, listening prompts and shared scenes', () => {
  const { items, errors } = source
  assert.deepEqual(errors, [])
  assert.deepEqual(
    items.filter((item) => item.issues.length),
    [],
  )
  const words = read('src/words.json')
  assert.equal(items.length, words.length * 3 + 12)
  assert.equal(new Set(items.map((item) => item.id)).size, items.length)
  const catalog = read('src/art/catalog.json')
  const registered = new Set(
    catalog.flatMap((sheet) => sheet.panels.filter(Boolean).map((p) => p.id)),
  )
  for (const key of Object.keys(read('src/art/singles.json'))) registered.add(key)
  for (const word of words) {
    const art = byId(source, 'art:' + word.id)
    assert.equal(art.inputHash, artInput(word))
    assert.equal(art.available, registered.has(word.id))
    if (!art.available) assert.equal(art.file, null)
    for (const kind of ['word', 'example']) {
      const clip = byId(source, kind + ':' + word.id)
      assert.ok(clip.available && clip.seconds > 0)
      assert.match(clip.fingerprint, /^[a-f0-9]{64}$/)
    }
  }
  assert.deepEqual(
    items.filter((item) => item.kind === 'scene').map((item) => item.slot),
    [0, 1, 2, 3, 4, 5],
  )
  assert.equal(items.filter((item) => item.kind === 'transfer' && item.available).length, 6)
})

test('Audio candidates must match the exact clip, spelling, duration and MP3 profile', () => {
  const audit = read('docs/audio-audit.json')
  const item = byId(source, 'example:train-07')
  const bytes = readFileSync(item.file)
  const entry = { ...audit['train-07-ex'], source: item.text, reading: item.reading }
  assert.match(item.spoken, /ごふん/)
  assert.deepEqual(audioIssues(item, bytes, entry), [])
  for (const patch of [
    { kana: 'イ' },
    { text: '電車' },
    { source: '別の文' },
    { reading: 'う' },
    { seconds: 0 },
    { seconds: 123 },
    { sha256: 'changed' },
  ]) {
    assert.ok(audioIssues(item, bytes, { ...entry, ...patch }).length)
  }
  const wrong = readFileSync('src/audio/train-07.mp3')
  assert.match(audioIssues(item, wrong, { ...entry, sha256: sha(wrong) }).join(), /ID/)
  assert.ok(audioIssues(item, bytes.subarray(0, -1), entry).length)
  assert.ok(audioIssues(item, bytes, null).length)
  assert.ok(audioIssues(item, null, entry).length)
  const transfer = byId(source, 'transfer:night')
  const audited = read('docs/transfer-audit.json').night
  // A は in 花火 is not the topic marker.
  assert.match(
    audioIssues(transfer, readFileSync(transfer.file), {
      ...audited,
      kana: audited.kana.replace('ハナビ', 'ワナビ'),
    }).join(),
    /读音/,
  )
})

test('A single-word replacement takes priority without moving the other five cells', (t) => {
  const { root, change } = fixture(t)
  const key = 'train-01'
  const picture = square(480)
  const folder = join(root, 'src/art/singles')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, key + '.png'), picture)
  change('src/art/singles.json', (data) => {
    data[key] = {
      sha256: sha(picture),
      inputHash: byId(source, 'art:' + key).inputHash,
      alt: '海岸电车',
      focusY: 30,
      prompt: '海边',
    }
  })
  const next = scan(root)
  const item = byId(next, 'art:' + key)
  assert.deepEqual(next.errors, [])
  assert.deepEqual(item.issues, [])
  assert.equal(item.slot, null)
  assert.equal(item.file, 'src/art/singles/train-01.png')
  assert.equal(item.prompt, '海边')
  assert.equal(item.focusY, 30)
  assert.notEqual(item.fingerprint, byId(source, item.id).fingerprint)
  assert.equal(byId(next, 'art:cafe-01').fingerprint, byId(source, 'art:cafe-01').fingerprint)
  change('src/words.json', (words) => {
    words.find((w) => w.id === key).zh = '更换义项'
  })
  const changed = byId(scan(root), item.id)
  assert.notEqual(changed.fingerprint, item.fingerprint)
  assert.match(changed.issues.join(), /词义/)
})

test('Orphans, broken links, stale audits and changed image bytes are reported separately', (t) => {
  const { root, change } = fixture(t)
  change('docs/audio-audit.json', (data) => {
    data['rain-01'].seconds = 0
    data.orphan = data['rain-02']
  })
  change('src/art/catalog.json', (data) => {
    data.push(data[0])
  })
  writeFileSync(join(root, 'src/audio/unlinked.mp3'), 'not a clip')
  writeFileSync(join(root, 'public/scenes.png'), 'bad')
  writeFileSync(join(root, 'src/art/group-01.png'), square(480))
  rmSync(join(root, 'src/transfer/books.mp3'))
  const next = scan(root)
  assert.match(next.errors.join(), /unlinked/)
  assert.match(next.errors.join(), /orphan/)
  assert.match(next.errors.join(), /重复/)
  assert.match(byId(next, 'scene:train').issues.join(), /PNG/)
  assert.match(next.errors.join(), /SHA-256/)
  assert.equal(byId(next, 'transfer:books').available, false)
  assert.ok(byId(next, 'transfer:books').issues.length)
  assert.match(byId(next, 'word:rain-01').issues.join(), /时长/)
  assert.notEqual(byId(next, 'word:rain-01').fingerprint, byId(source, 'word:rain-01').fingerprint)
  assert.equal(byId(next, 'word:rain-02').fingerprint, byId(source, 'word:rain-02').fingerprint)
})
