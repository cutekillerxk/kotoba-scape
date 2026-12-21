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
  const extraClips = read('src/contrasts.json').flatMap((pair) =>
    pair.items.filter((term) => term.wordId == null),
  )
  const sceneRows = read('src/catalog.json').scenes
  const sceneCount = sceneRows.length
  const transferCount = read('src/listen.json').length
  assert.equal(items.length, words.length * 3 + sceneCount + transferCount + extraClips.length)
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
    sceneRows.map((scene) => scene.slot ?? null),
  )
  assert.equal(
    items.filter((item) => item.kind === 'transfer' && item.available).length,
    transferCount,
  )
})

test('Each unlinked contrast term uses its original side number and linked audio is reused', () => {
  const audit = read('docs/pair-audit.json')
  const expected = []
  for (const pair of read('src/contrasts.json')) {
    pair.items.forEach((term, index) => {
      const key = pair.id + '-' + (index + 1)
      const clip = byId(source, 'pair:' + key)
      if (term.wordId != null) {
        assert.equal(clip, undefined)
        assert.equal(byId(source, 'word:' + term.wordId).reading, term.reading)
        return
      }
      expected.push(key)
      assert.equal(clip.file, 'src/pairs/' + key + '.mp3')
      assert.equal(clip.title, term.word)
      assert.equal(clip.reading, term.reading)
      assert.equal(clip.meaning, term.zh)
      assert.equal(clip.scene, pair.scene)
      assert.equal(clip.speed, audit[key].speed ?? 0.88)
      assert.equal(clip.semitones ?? 0, audit[key].semitones ?? 0)
      assert.deepEqual(audioIssues(clip, readFileSync(clip.file), audit[key]), [])
    })
  }
  assert.deepEqual(expected.sort(), Object.keys(audit).sort())
  assert.equal(byId(source, 'pair:open-door-1').spoken, 'あく')
  const long = byId(source, 'pair:uncle-grandfather-2')
  const bytes = readFileSync(long.file)
  const issues = (kana) => audioIssues(long, bytes, { ...audit[long.key], kana })
  assert.deepEqual(issues('オジーサン'), [])
  assert.deepEqual(issues('オジイサン'), [])
  assert.match(issues('オジサン').join(), /读音/)
})

test('Speed and pitch defaults respect existing audits and new example jobs', (t) => {
  const { root, change } = fixture(t)
  change('docs/audio-audit.json', (audit) => {
    delete audit['train-01-ex']
    delete audit['train-02-ex'].speed
    delete audit['train-02-ex'].semitones
    audit['train-03-ex'].speed = 0.85
    audit['train-03-ex'].semitones = -2
  })
  change('docs/pair-audit.json', (audit) => {
    delete audit['board-exit-2'].speed
    delete audit['board-exit-2'].semitones
  })
  const result = scan(root)
  assert.equal(byId(result, 'example:train-01').speed, 1)
  assert.equal(byId(result, 'example:train-02').speed, 0.92)
  assert.equal(byId(result, 'example:train-02').semitones, undefined)
  assert.equal(byId(result, 'example:train-03').speed, 0.85)
  assert.equal(byId(result, 'example:train-03').semitones, -2)
  assert.equal(byId(result, 'pair:board-exit-2').speed, 0.88)
  const clip = byId(source, 'pair:board-exit-2')
  const bytes = readFileSync(clip.file)
  const entry = read('docs/pair-audit.json')[clip.key]
  for (const semitones of [undefined, 0, -4, 4, 1.5]) {
    assert.deepEqual(audioIssues(clip, bytes, { ...entry, semitones }), [])
  }
  for (const semitones of [null, false, '2', NaN, Infinity, -4.1, 4.1]) {
    assert.match(audioIssues(clip, bytes, { ...entry, semitones }).join(), /音高/)
  }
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
    { speed: 0.7 },
    { speed: 1.2 },
    { speed: '1.0' },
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
  change('docs/pair-audit.json', (data) => {
    data['stray-pair-2'] = data['board-exit-2']
  })
  change('src/contrasts.json', (data) => {
    data.find((pair) => pair.id === 'board-exit').items[0].wordId = 'train-01'
    data.push({ ...data[0], id: '../invalid' })
  })
  writeFileSync(join(root, 'src/audio/unlinked.mp3'), 'not a clip')
  writeFileSync(join(root, 'src/pairs/unlinked-pair-1.mp3'), 'not a clip')
  writeFileSync(join(root, 'public/scenes.png'), 'bad')
  writeFileSync(join(root, 'src/art/group-01.png'), square(480))
  rmSync(join(root, 'src/transfer/books.mp3'))
  const next = scan(root)
  assert.match(next.errors.join(), /unlinked/)
  assert.match(next.errors.join(), /orphan/)
  assert.match(next.errors.join(), /unlinked-pair-1/)
  assert.match(next.errors.join(), /stray-pair-2/)
  assert.match(next.errors.join(), /辨析词头引用不符/)
  assert.match(next.errors.join(), /辨析组无效/)
  assert.match(next.errors.join(), /重复/)
  assert.match(byId(next, 'scene:train').issues.join(), /PNG/)
  assert.match(next.errors.join(), /SHA-256/)
  assert.equal(byId(next, 'transfer:books').available, false)
  assert.ok(byId(next, 'transfer:books').issues.length)
  assert.match(byId(next, 'word:rain-01').issues.join(), /时长/)
  assert.notEqual(byId(next, 'word:rain-01').fingerprint, byId(source, 'word:rain-01').fingerprint)
  assert.equal(byId(next, 'word:rain-02').fingerprint, byId(source, 'word:rain-02').fingerprint)
})

test('An extra scene, three-digit word and second listening task share the learner catalog', (t) => {
  const { root, change } = fixture(t)
  const initial = read(join(root, 'src/catalog.json'))
  change('src/catalog.json', (catalog) => {
    catalog.scenes.unshift({ id: 'port', zh: '港口', ja: '港' })
    catalog.groups.push({ id: 'journey', title: '旅途', words: ['port-100'] })
  })
  change('src/words.json', (rows) =>
    rows.push({ ...rows.find((w) => w.id === 'train-01'), id: 'port-100', scene: 'port' }),
  )
  change('src/listen.json', (rows) =>
    rows.push({ ...rows.find((q) => q.id === 'train'), id: 't-alt', scene: 'train' }),
  )

  // Re-label the same-length metadata keys in the temporary MP3 fixtures only.
  for (const [dir, original, key] of [
    ['audio', 'train-01', 'port-100'],
    ['audio', 'train-01-ex', 'port-100-ex'],
    ['transfer', 'train', 't-alt'],
  ]) {
    const bytes = readFileSync(join(root, 'src', dir, original + '.mp3'))
    const prefix = 'KotobaScape '
    const index = bytes.indexOf(prefix + original + ' (synthetic speech)')
    assert.ok(index >= 0, original)
    assert.equal(key.length, original.length)
    bytes.write(key, index + prefix.length, 'ascii')
    writeFileSync(join(root, 'src', dir, key + '.mp3'), bytes)
    change('docs/' + dir + '-audit.json', (audit) => {
      audit[key] = { ...audit[original], sha256: sha(bytes) }
    })
  }
  const report = scan(root)
  assert.deepEqual(report.errors, [])
  assert.deepEqual(
    report.items.filter((i) => i.issues.length),
    [],
  )
  assert.equal(byId(report, 'scene:port').slot, null)
  assert.equal(byId(report, 'scene:port').available, false)
  assert.equal(byId(report, 'art:port-100').group, initial.groups.length + 1)
  assert.equal(byId(report, 'word:port-100').available, true)
  assert.equal(byId(report, 'example:port-100').scene, 'port')
  assert.equal(byId(report, 'transfer:t-alt').scene, 'train')
  assert.equal(byId(report, 'transfer:t-alt').file, 'src/transfer/t-alt.mp3')
  for (const row of source.items)
    assert.equal(byId(report, row.id).fingerprint, row.fingerprint, row.id)

  change('src/listen.json', (rows) =>
    rows.push({ ...rows[0], id: '../x', scene: 'train' }, rows[0]),
  )
  const invalid = scan(root)
  assert.match(invalid.errors.join(), /听力场景或题号无效或重复/)
  assert.equal(byId(invalid, 'transfer:../x'), undefined)
  assert.equal(invalid.items.filter((i) => i.id === 'transfer:train').length, 1)
})
