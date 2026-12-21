import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { audioConfig, isAudio } from '../scripts/media/materials.mjs'
import { blob, digest, json, state, work } from '../scripts/media/storage.mjs'
import { action, render, snapshot } from '../scripts/media/workflow.mjs'

// Each test owns a complete, disposable working copy. Do not copy live review
// history or the developer's staged candidates into the tests.
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotobascape-workflow-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of ['src', 'docs', 'public']) cpSync(path, join(root, path), { recursive: true })
  const path = (file) => join(root, file)
  const bytes = (file) => readFileSync(path(file))
  return { root, path, bytes }
}

function row(report, id) {
  const item = report.items.find((item) => item.id === id)
  assert.ok(item, 'Missing fixture item ' + id)
  return item
}

function request(report, ids, action, options = {}) {
  const items = [ids].flat().map((id) => ({ id, fingerprint: row(report, id).fingerprint }))
  return { revision: report.revision, action, items, ...options }
}

function clip(fixture, item) {
  const cfg = audioConfig(item)
  return { bytes: fixture.bytes(cfg.file), entry: json(fixture.path(cfg.report))[cfg.key] }
}

test('A clean workspace starts with existing files awaiting review and no invented costs', (t) => {
  const { root, path } = fixture(t)
  const { revision, items, errors, summary } = snapshot(root)
  const words = json(path('src/words.json'))
  const singles = json(path('src/art/singles.json'))
  const sheets = json(path('src/art/catalog.json'))
  const ids = new Set(sheets.flatMap((sheet) => sheet.panels.filter(Boolean).map((p) => p.id)))
  for (const key of Object.keys(singles)) ids.add(key)
  const textScenes = json(path('src/catalog.json')).scenes.filter((s) => s.slot == null)
  const missing = words.length - ids.size + textScenes.length
  assert.equal(revision, 0)
  assert.deepEqual(errors, [])
  assert.equal(summary.total, items.length)
  assert.equal(summary.available, summary.total - missing)
  assert.equal(summary.counts.review, summary.available)
  assert.equal(summary.counts.missing ?? 0, missing)
  assert.equal(summary.approved, 0)
  assert.equal(summary.issues, 0)
  for (const field of ['costCny', 'minutes', 'reworkRate']) {
    assert.deepEqual(summary[field], { n: 0, value: null })
  }
  assert.equal(existsSync(work(root)), false)
})

test('Batch queue changes are atomic and stale tabs cannot overwrite a newer revision', (t) => {
  const { root } = fixture(t)
  const before = snapshot(root)
  const queue = (ids) => request(before, ids, 'queue', { note: '复查尾音' })
  const word = 'word:train-01',
    example = 'example:train-01'
  assert.throws(() => action(root, queue([word, 'scene:train'])), /场景图/)
  assert.throws(() => action(root, queue([word, word])), /重复/)
  assert.deepEqual(state(root).records, {})
  action(root, queue([word, example]))
  const queued = snapshot(root)
  assert.equal(queued.revision, before.revision + 1)
  assert.equal(queued.summary.counts.queued, 2)
  assert.throws(() => action(root, request(before, word, 'cancel')), /刷新/)
  action(root, request(queued, word, 'cancel'))
  const after = snapshot(root)
  assert.equal(row(after, word).status, 'review')
  assert.equal(row(after, example).status, 'queued')
})

test('Rework requires a reason and unknown measurements stay out of approval averages', (t) => {
  const { root } = fixture(t)
  const first = snapshot(root),
    id = 'word:cafe-01'
  assert.throws(() => action(root, request(first, id, 'rework', { note: '   ' })), /原因/)
  assert.throws(() => action(root, request(first, id, 'queue')), /原因/)
  action(root, request(first, id, 'rework', { note: '核对长音', reviewer: '甲' }))
  const returned = snapshot(root)
  assert.equal(row(returned, id).status, 'rework')
  assert.equal(row(returned, id).note, '核对长音')
  action(root, request(returned, id, 'approve', { reviewer: '乙', costCny: '', minutes: null }))
  const partial = snapshot(root)
  assert.equal(row(partial, id).reviewer, '乙')
  assert.equal(row(partial, id).events[0].reason, '核对长音')
  assert.deepEqual(partial.summary.costCny, { n: 0, value: null })
  assert.deepEqual(partial.summary.minutes, { n: 0, value: null })
  action(
    root,
    request(partial, 'word:books-02', 'approve', {
      costCny: 0,
      minutes: 3,
      attempts: 2,
      note: '第二次调整停顿',
    }),
  )
  const { summary } = snapshot(root)
  assert.equal(summary.approved, 2)
  assert.deepEqual(summary.costCny, { n: 1, value: 0 })
  assert.deepEqual(summary.minutes, { n: 1, value: 3 })
  assert.deepEqual(summary.reworkRate, { n: 1, value: 1 })
})

test('Approval is tied to both meaning and bytes, independent of workspace revision', (t) => {
  const { root, path } = fixture(t)
  const id = 'word:train-01'
  action(root, request(snapshot(root), id, 'approve', { costCny: 1, reviewer: '甲' }))
  const approved = snapshot(root)
  const staleTab = request(approved, id, 'rework', { note: '复查' })
  const words = json(path('src/words.json'))
  words.find((word) => word.id === 'train-01').zh = '已调整的中文义项'
  writeFileSync(path('src/words.json'), JSON.stringify(words))
  assert.throws(() => action(root, staleTab), /素材已变化/)
  const changed = snapshot(root)
  assert.equal(changed.revision, approved.revision)
  assert.equal(row(changed, id).status, 'stale')
  assert.equal(changed.summary.approved, 0)
  assert.equal(changed.summary.costCny.n, 0)
  action(root, request(changed, id, 'approve'))
  const current = snapshot(root)
  writeFileSync(path(row(current, id).file), 'not an MP3')
  const broken = snapshot(root)
  assert.notEqual(row(broken, id).fingerprint, row(current, id).fingerprint)
  assert.equal(row(broken, id).status, 'blocked')
  assert.equal(broken.summary.approved, 0)
  assert.throws(() => action(root, request(broken, id, 'approve')))
})

test('A failed render resumes the same job and only promotion repairs the live clip', async (t) => {
  const copy = fixture(t)
  const { root, path, bytes } = copy
  const id = 'example:train-01'
  const original = row(snapshot(root), id)
  const generated = clip(copy, original)
  const cfg = audioConfig(original)
  const audit = json(path(cfg.report))
  delete audit[cfg.key]
  rmSync(path(cfg.file))
  writeFileSync(path(cfg.report), JSON.stringify(audit))
  action(root, request(snapshot(root), id, 'queue', { note: '恢复缺失的例句' }))
  const runs = []
  async function simulate(dir, item, runId) {
    assert.equal(dir, root)
    assert.equal(item.id, id)
    runs.push(runId)
    if (runs.length === 1) throw new Error('模拟编码器中断')
    return generated
  }
  await assert.rejects(render(root, request(snapshot(root), id, 'render'), simulate), /中断/)
  const failure = snapshot(root)
  assert.equal(row(failure, id).status, 'failed')
  assert.match(row(failure, id).failure, /编码器/)
  await render(root, request(failure, id, 'render'), simulate)
  assert.ok(runs[0] && runs[0] === runs[1])
  const staged = snapshot(root)
  const candidate = row(staged, id)
  assert.equal(candidate.status, 'candidate')
  assert.equal(candidate.draft.hash, generated.entry.sha256)
  assert.equal(existsSync(path(cfg.file)), false)
  assert.equal(json(path(cfg.report))[cfg.key], undefined)
  assert.throws(() => action(root, request(staged, id, 'apply', { hash: '0'.repeat(64) })))
  action(root, request(staged, id, 'apply', { hash: candidate.draft.hash, reviewer: '甲' }))
  const applied = row(snapshot(root), id)
  assert.equal(applied.status, 'approved')
  assert.equal(applied.draft, undefined)
  assert.equal(applied.reviewer, '甲')
  assert.deepEqual(
    applied.events.map((e) => e.type),
    ['queued', 'failed', 'candidate', 'apply'],
  )
  assert.deepEqual(bytes(cfg.file), generated.bytes)
  assert.deepEqual(json(path(cfg.report)), { ...audit, [cfg.key]: generated.entry })
})

test('Corrupt staged audio cannot replace the live file or audit', async (t) => {
  const copy = fixture(t)
  const { root, bytes } = copy
  const id = 'transfer:train'
  const before = snapshot(root)
  const cfg = audioConfig(row(before, id))
  const oldAudio = bytes(cfg.file),
    oldAudit = bytes(cfg.report)
  action(root, request(before, id, 'queue', { note: '重听车站广播' }))
  await render(root, request(snapshot(root), id, 'render'), async (_, item) => clip(copy, item))
  const staged = snapshot(root)
  const { hash } = row(staged, id).draft
  writeFileSync(blob(root, hash), 'broken staging bytes')
  assert.equal(row(snapshot(root), id).status, 'blocked')
  assert.throws(() => action(root, request(staged, id, 'apply', { hash })))
  assert.equal(state(root).revision, staged.revision)
  assert.deepEqual(bytes(cfg.file), oldAudio)
  assert.deepEqual(bytes(cfg.report), oldAudit)
})

test('Contrast clip rework stages and applies only its own MP3 and audit with the requested pitch', async (t) => {
  const copy = fixture(t)
  const { root, path, bytes } = copy
  const initial = snapshot(root)
  const id = 'pair:board-exit-2'
  const item = row(initial, id)
  assert.ok(isAudio(item))
  const cfg = audioConfig(item)
  assert.deepEqual(cfg, {
    key: 'board-exit-2',
    file: 'src/pairs/board-exit-2.mp3',
    report: 'docs/pair-audit.json',
    script: 'scripts/generate_pairs.py',
    source: 'src/contrasts.json',
  })
  const wordAudit = bytes('docs/audio-audit.json')
  const pairAudit = json(path(cfg.report))
  const original = clip(copy, item)
  const entry = { ...original.entry, speed: 0.95, semitones: -1.5 }
  rmSync(path(cfg.file))
  const before = snapshot(root)
  assert.equal(row(before, id).status, 'blocked')
  const opts = { note: '辨析词头音高对照', speed: entry.speed, semitones: entry.semitones }
  assert.throws(
    () => action(root, request(before, id, 'queue', { ...opts, semitones: -5 })),
    /音高/,
  )
  action(root, request(before, id, 'queue', opts))
  await render(
    root,
    request(snapshot(root), id, 'render'),
    async (_, source, runId, speed, pitch) => {
      assert.ok(runId)
      assert.equal(source.id, id)
      assert.equal(speed, opts.speed)
      assert.equal(pitch, opts.semitones)
      return { bytes: original.bytes, entry }
    },
  )
  const staged = snapshot(root)
  assert.equal(row(staged, id).status, 'candidate')
  assert.ok(!existsSync(path(cfg.file)))
  assert.deepEqual(json(path(cfg.report)), pairAudit)
  action(root, request(staged, id, 'apply', { hash: row(staged, id).draft.hash }))
  const after = snapshot(root)
  assert.equal(row(after, id).status, 'approved')
  assert.equal(row(after, id).semitones, opts.semitones)
  assert.notEqual(row(after, id).fingerprint, item.fingerprint)
  assert.equal(row(after, 'word:train-04').fingerprint, row(initial, 'word:train-04').fingerprint)
  assert.deepEqual(bytes(cfg.file), original.bytes)
  assert.deepEqual(json(path(cfg.report)), { ...pairAudit, [cfg.key]: entry })
  assert.deepEqual(bytes('docs/audio-audit.json'), wordAudit)
})

// Minimal 480 x 480 grayscale PNG. The tests never contact an image service.
function pngFixture() {
  function chunk(type, data) {
    const b = Buffer.alloc(data.length + 12)
    b.writeUInt32BE(data.length)
    b.write(type, 4)
    data.copy(b, 8)
    b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4)
    return b
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(480)
  header.writeUInt32BE(480, 4)
  header[8] = 8
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc(481 * 480))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('Import requires provenance and applies to one card without modifying a sprite sheet', (t) => {
  const { root, path, bytes } = fixture(t)
  const id = 'art:train-01'
  const before = snapshot(root)
  const sheet = 'src/art/group-01.png'
  const sheetDigest = digest(bytes(sheet))
  const catalog = bytes('src/art/catalog.json')
  const previous = bytes('src/art/singles.json')
  const image = pngFixture()
  action(root, request(before, id, 'queue', { note: '突出电车轮廓' }))
  const queued = snapshot(root)
  const opts = { png: image.toString('base64'), alt: '海边的电车', focusY: 42 }
  assert.throws(() => action(root, request(queued, id, 'import', opts)), /许可/)
  action(root, request(queued, id, 'import', { ...opts, confirm: true }))
  assert.deepEqual(bytes('src/art/singles.json'), previous)
  const staged = snapshot(root)
  const hash = row(staged, id).draft.hash
  action(root, request(staged, id, 'apply', { hash }))
  const updated = snapshot(root)
  const item = row(updated, id)
  assert.equal(item.status, 'approved')
  assert.equal(item.slot, null)
  assert.equal(item.file, 'src/art/singles/train-01.png')
  assert.equal(item.focusY, 42)
  assert.equal(json(path('src/art/singles.json'))['train-01'].inputHash, item.inputHash)
  assert.deepEqual(bytes(item.file), image)
  assert.deepEqual(bytes('src/art/catalog.json'), catalog)
  assert.equal(digest(bytes(sheet)), sheetDigest)
  assert.equal(row(updated, 'art:cafe-01').fingerprint, row(before, 'art:cafe-01').fingerprint)
})
