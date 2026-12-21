import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { action, snapshot } from '../scripts/media/workflow.mjs'
import { scan } from '../scripts/media/inventory.mjs'
import { digest, state } from '../scripts/media/storage.mjs'
import {
  qualityInfo,
  qualitySummary,
  qualityCSV,
  recordQuality,
} from '../scripts/media/quality.mjs'

const art = {
  id: 'art:train-04',
  kind: 'art',
  title: '乗る',
  meaning: '乘坐',
  inputHash: digest('entry'),
  sha256: digest('sheet'),
  slot: 0,
  focusX: 61,
  focusY: 70,
  available: true,
  issues: [],
}

function request(item = art, fields = {}) {
  return {
    action: 'quality',
    token: randomUUID(),
    version: qualityInfo(item, {})?.version,
    guess: '  上车  ',
    result: 'clear',
    flags: [],
    ...fields,
  }
}

test('Only available individual illustrations enter the initial blind pool', () => {
  const { items } = scan('.')
  const eligible = items.filter((i) => i.kind === 'art' && i.available && !i.issues.length)
  assert.ok(eligible.length)
  const data = { records: {} }
  const assessed = items.map((item) => ({ ...item, quality: qualityInfo(item, data) }))
  assert.deepEqual(
    assessed.filter((i) => i.quality).map((i) => i.id),
    eligible.map((i) => i.id),
  )
  assert.deepEqual(qualitySummary(assessed), {
    total: eligible.length,
    untested: eligible.length,
    clear: 0,
    context: 0,
    fix: 0,
    reviews: 0,
    archived: 0,
  })
  assert.deepEqual(data, { records: {} })
  for (const patch of [
    { kind: 'word' },
    { kind: 'scene' },
    { available: false },
    { issues: ['bad PNG'] },
    { status: 'blocked' },
  ]) {
    const item = { ...art, ...patch }
    assert.equal(qualityInfo(item, data), null)
    assert.throws(() => recordQuality(item, data, request()), /可用/)
  }
  assert.deepEqual(data, { records: {} })
})

test('A review keeps the first impression and cannot change editorial status', () => {
  const records = { [art.id]: { status: 'approved', events: [] } }
  const data = { records: structuredClone(records), revision: 3 }
  const first = request(art, { at: 'fake', reviewer: '  甲 ', draft: true, outcome: 'fix' })
  recordQuality(art, data, first)
  first.flags.push('other')
  const info = qualityInfo(art, data)
  assert.equal(info.outcome, 'clear')
  assert.equal(info.latest.guess, '上车')
  assert.equal(info.latest.reviewer, '甲')
  assert.equal(info.latest.mode, 'blind')
  assert.equal(info.latest.draft, false)
  assert.deepEqual(info.latest.flags, [])
  assert.ok(Number.isFinite(Date.parse(info.latest.at)))
  assert.deepEqual(data.records, records)
  assert.equal(data.revision, 3)
  const review = request(art, { mode: 'review', result: 'context', guess: '过门槛' })
  recordQuality(art, data, review)
  const restored = JSON.parse(JSON.stringify(data))
  assert.equal(qualityInfo(art, restored).latest.mode, 'review')
  assert.equal(qualityInfo(art, restored).outcome, 'context')
  recordQuality(art, restored, request(art, { result: 'miss', guess: '看不出' }))
  recordQuality(art, restored, request())
  const final = qualityInfo(art, restored)
  assert.equal(final.outcome, 'fix')
  assert.equal(final.latest.result, 'clear')
  assert.deepEqual(
    final.reviews.map((r) => r.guess),
    ['上车', '过门槛', '看不出', '上车'],
  )
  assert.deepEqual(qualitySummary([{ ...art, quality: final }]), {
    total: 1,
    untested: 0,
    clear: 0,
    context: 0,
    fix: 1,
    reviews: 4,
    archived: 0,
  })
})

test('A single issue overrides even a correct guess', () => {
  for (const flag of ['subject', 'direction', 'anatomy', 'crop', 'text', 'style', 'other']) {
    const data = {}
    recordQuality(art, data, request(art, { flags: [flag] }))
    assert.equal(qualityInfo(art, data).outcome, 'fix', flag)
  }
})

test('Changed words, pixels, cells and crop anchors separate review histories', () => {
  const data = {}
  recordQuality(art, data, request())
  for (const patch of [
    { id: 'art:rain-01' },
    { inputHash: digest('meaning') },
    { sha256: digest('replacement') },
    { slot: 1 },
    { slot: null },
    { focusX: 0 },
    { focusY: 100 },
  ]) {
    const changed = { ...art, ...patch }
    const q = qualityInfo(changed, data)
    assert.equal(q.outcome, 'untested')
    assert.equal(q.archived, patch.id ? 0 : 1)
    assert.equal(q.latest, null)
    assert.throws(() => recordQuality(changed, data, request()), /版本/)
  }
  assert.equal(
    qualityInfo({ ...art, attempts: 3, alt: '调整说明', status: 'queued' }, data).outcome,
    'clear',
  )
  assert.equal(qualitySummary([], data).archived, 1)
  assert.equal(qualitySummary([{ ...art, available: false }], data).archived, 1)
})

test('Candidate reviews survive promotion but never leak to a different candidate or the old image', () => {
  const data = {}
  const draft = { hash: digest('candidate'), meta: { focusX: 0, focusY: 45 } }
  const item = { ...art, draft }
  recordQuality(art, data, request(art, { result: 'miss' }))
  recordQuality(item, data, request(item, { guess: '乘车' }))
  const q = qualityInfo(item, data)
  assert.equal(q.draft, true)
  assert.equal(q.archived, 1)
  assert.equal(q.reviews.length, 1)
  assert.equal(q.outcome, 'clear')
  assert.equal(
    qualityInfo({ ...item, available: false, issues: ['missing'] }, data).outcome,
    'clear',
  )
  assert.equal(qualityInfo({ ...item, draft: { ...draft, hash: digest('new') } }, data).archived, 2)
  assert.equal(qualityInfo(art, data).outcome, 'fix')
  const published = { ...art, sha256: draft.hash, slot: null, ...draft.meta }
  const promoted = qualityInfo(published, data)
  assert.equal(promoted.draft, false)
  assert.equal(promoted.latest.draft, true)
  assert.equal(promoted.version, q.version)
  assert.equal(promoted.outcome, 'clear')
  assert.equal(promoted.archived, 1)
  assert.match(qualityCSV([published], data), /"当前","候选图"/)
})

test('Incomplete, forged and repeated submissions fail before adding any history', () => {
  const data = {}
  const valid = request()
  for (const patch of [
    { token: 'foo' },
    { token: null },
    { version: undefined },
    { mode: null },
    { mode: 'unknown' },
    { reviewer: 5 },
    { guess: '   ' },
    { guess: [] },
    { note: {} },
    { guess: 'a'.repeat(121) },
    { reviewer: 'a'.repeat(41) },
    { note: 'a'.repeat(401) },
    { result: 'toString' },
    { result: 'fix' },
    { result: null },
    { flags: null },
    { flags: ['crop', 'crop'] },
    { flags: ['__proto__'] },
    { flags: [['anatomy']] },
  ]) {
    assert.throws(() => recordQuality(art, data, { ...valid, ...patch }))
    assert.deepEqual(data, {})
  }
  recordQuality(art, data, valid)
  const before = structuredClone(data)
  assert.throws(() => recordQuality(art, data, valid), /重复/)
  const other = { ...art, id: 'art:food-16' }
  assert.throws(
    () => recordQuality(other, data, request(other, { token: valid.token.toUpperCase() })),
    /重复/,
  )
  assert.deepEqual(data, before)
})

test('CSV keeps the original word and safely quotes free text, even for retired images', () => {
  const data = {}
  recordQuality(
    art,
    data,
    request(art, {
      reviewer: ' +1',
      guess: '=1+2',
      flags: ['crop', 'text'],
      note: '@坏,"引号"\n下一行',
    }),
  )
  const now = qualityCSV([art], data)
  assert.ok(now.startsWith('\uFEFF'))
  assert.match(now, /"当前","正式图","盲测"/)
  assert.match(now, /"'\+1","'=1\+2"/)
  assert.match(now, /"裁切遮挡 \/ 文字或标志","需修正"/)
  assert.match(now, /"'@坏,""引号""\n下一行"/)
  const old = qualityCSV([], data)
  assert.match(old, /"art:train-04","乗る","乘坐"/)
  assert.match(old, /"历史","正式图"/)
  assert.ok(old.endsWith('\r\n'))
})

test('A crop change starts a new assessment and promotion retains only its current votes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kotoba-quality-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'docs', 'public']) cpSync(dir, join(root, dir), { recursive: true })
  const id = 'art:food-16'
  const item = (report) => report.items.find((i) => i.id === id)
  const initial = snapshot(root)
  const original = item(initial)
  const submit = (report, body) =>
    action(root, {
      revision: report.revision,
      items: [{ id, fingerprint: item(report).fingerprint }],
      ...body,
    })
  const vote = request(original, { guess: '熬汤', result: 'context', flags: ['crop'] })
  submit(initial, vote)
  assert.deepEqual(state(root).records, {})
  assert.throws(() => submit(initial, vote), /刷新/)
  const tested = snapshot(root)
  assert.equal(item(tested).status, 'review')
  assert.equal(tested.summary.quality.fix, 1)
  assert.throws(() => submit(tested, vote), /重复/)
  const rework = { action: 'rework', qualityVersion: vote.version, note: '调整焦点' }
  submit(tested, rework)
  submit(snapshot(root), { action: 'queue' })
  submit(snapshot(root), {
    action: 'import',
    png: readFileSync(join(root, original.file)).toString('base64'),
    confirm: true,
    alt: original.alt,
    focusX: original.focusX === 0 ? 50 : 0,
    focusY: original.focusY,
  })
  const candidate = snapshot(root)
  assert.equal(item(candidate).quality.outcome, 'untested')
  assert.equal(candidate.summary.quality.archived, 1)
  assert.throws(() => submit(candidate, rework), /变化/)
  assert.throws(() => submit(candidate, vote), /版本/)
  const reviewed = request(item(candidate), { guess: '花费工夫', mode: 'review' })
  submit(candidate, reviewed)
  const ready = snapshot(root)
  assert.equal(item(ready).status, 'candidate')
  submit(ready, { action: 'apply', hash: item(ready).draft.hash })
  const after = snapshot(root)
  assert.equal(item(after).status, 'approved')
  assert.equal(item(after).quality.version, reviewed.version)
  assert.equal(item(after).quality.outcome, 'clear')
  assert.equal(after.summary.quality.reviews, 1)
  assert.equal(after.summary.quality.archived, 1)
  assert.equal(after.qualityHistory[id].length, 2)
})
