import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { updateFocus } from '../scripts/media/focus.mjs'
import { scan } from '../scripts/media/inventory.mjs'
import { exclusive, loadBlob, state } from '../scripts/media/storage.mjs'
import { action, snapshot } from '../scripts/media/workflow.mjs'

const catalog = 'src/art/catalog.json'
const singles = 'src/art/singles.json'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotoba-focus-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'docs', 'public']) cpSync(dir, join(root, dir), { recursive: true })
  const bytes = (file) => readFileSync(join(root, file))
  const report = () => snapshot(root)
  const submit = (req) => action(root, req)
  return { root, bytes, report, submit }
}

const row = (report, id) => report.items.find((i) => i.id === id)
function request(report, id, action, fields = {}) {
  const item = row(report, id)
  return {
    action,
    revision: report.revision,
    items: [{ id, fingerprint: item.fingerprint }],
    ...fields,
  }
}
function focus(report, id, fields = {}) {
  const item = row(report, id)
  return request(report, id, 'focus', {
    qualityVersion: item.quality?.version,
    focusX: 0,
    focusY: 100,
    ...fields,
  })
}
function vote(report, id) {
  return request(report, id, 'quality', {
    token: randomUUID(),
    version: row(report, id).quality.version,
    guess: '看不出',
    result: 'miss',
    flags: ['crop'],
  })
}

test('Sheet focus updates one cell, keeps the bytes, returns approval to review and saves a backup', (t) => {
  const { root, bytes, report, submit } = fixture(t)
  const id = 'art:train-01'
  const neighbor = 'art:cafe-01'
  submit(request(report(), neighbor, 'approve'))
  submit(request(report(), id, 'approve'))
  submit(vote(report(), id))
  const before = report()
  const previous = row(before, id)
  assert.equal(previous.status, 'approved')
  assert.equal(previous.quality.outcome, 'fix')
  const image = bytes(previous.file)
  const index = bytes(catalog)
  const untouched = bytes(singles)
  submit(focus(before, id))
  const after = report()
  const item = row(after, id)
  assert.equal(after.revision, before.revision + 1)
  assert.equal(item.status, 'review')
  assert.equal(item.quality.outcome, 'untested')
  assert.equal(item.quality.archived, 1)
  assert.deepEqual(row(after, neighbor), row(before, neighbor))
  assert.deepEqual(bytes(previous.file), image)
  assert.deepEqual(bytes(singles), untouched)
  const expected = JSON.parse(index)
  const panel = expected.flatMap((s) => s.panels).find((p) => p?.id === item.key)
  Object.assign(panel, { focusX: 0, focusY: 100 })
  assert.deepEqual(JSON.parse(bytes(catalog)), expected)
  const event = item.events.at(-1)
  assert.equal(event.type, 'focus')
  assert.ok(event.reason.includes('（' + previous.focusX + '，' + previous.focusY + '）'))
  assert.ok(event.reason.includes('（0，100）'))
  assert.equal(event.qualityVersion, previous.quality.version)
  assert.equal(event.fingerprint, item.fingerprint)
  assert.equal(event.backups[0].name, catalog)
  assert.deepEqual(loadBlob(root, event.backups[0].before), index)
  assert.throws(() => submit(focus(before, id)), /刷新/)
  assert.throws(() => submit({ ...focus(before, id), revision: after.revision }), /素材已变化/)
})

test('Single-image crops change only the target entry and need no prior votes', (t) => {
  const { root, bytes, report, submit } = fixture(t)
  const id = 'art:food-16'
  const index = bytes(singles)
  const sheets = bytes(catalog)
  const before = report()
  const previous = row(before, id)
  const image = bytes(previous.file)
  const change = { focusX: 51.5, focusY: 75 }
  submit(focus(before, id, { ...change, file: catalog, slot: 5 }))
  const item = row(report(), id)
  const expected = JSON.parse(index)
  Object.assign(expected[item.key], change)
  assert.deepEqual(JSON.parse(bytes(singles)), expected)
  assert.deepEqual(bytes(catalog), sheets)
  assert.deepEqual(bytes(previous.file), image)
  assert.equal(item.status, 'review')
  assert.notEqual(item.quality.version, previous.quality.version)
  const [backup] = item.events.at(-1).backups
  assert.equal(backup.name, singles)
  assert.deepEqual(loadBlob(root, backup.before), index)
})

test('Candidate recrops stay staged until explicitly applied and reject obsolete version keys', (t) => {
  const { bytes, report, submit } = fixture(t)
  const id = 'art:food-16'
  const initial = row(report(), id)
  const index = bytes(singles)
  const image = bytes(initial.file)
  submit(request(report(), id, 'queue', { note: '检查裁切' }))
  submit(
    request(report(), id, 'import', {
      png: image.toString('base64'),
      alt: initial.alt,
      confirm: true,
      focusX: 23,
      focusY: 45,
    }),
  )
  submit(vote(report(), id))
  const staged = report()
  const original = row(staged, id)
  assert.equal(original.quality.outcome, 'fix')
  assert.throws(
    () => submit(focus(staged, id, { qualityVersion: initial.quality.version })),
    /版本/,
  )
  submit(focus(staged, id))
  const after = report()
  const item = row(after, id)
  assert.equal(after.revision, staged.revision + 1)
  assert.equal(item.status, 'candidate')
  assert.equal(item.fingerprint, original.fingerprint)
  assert.equal(item.quality.archived, 1)
  assert.equal(item.quality.outcome, 'untested')
  assert.equal(item.events.at(-1).type, 'focus')
  assert.deepEqual(item.draft, {
    hash: original.draft.hash,
    meta: { ...original.draft.meta, focusX: 0, focusY: 100 },
  })
  assert.deepEqual(bytes(singles), index)
  assert.deepEqual(bytes(initial.file), image)
  assert.throws(() => submit({ ...focus(staged, id), revision: after.revision }), /版本/)
  submit(request(after, id, 'apply', { hash: item.draft.hash }))
  const applied = row(report(), id)
  assert.equal(applied.quality.version, item.quality.version)
  assert.equal(applied.focusX, 0)
  assert.equal(applied.focusY, 100)
  assert.deepEqual(bytes(initial.file), image)
})

test('Rejected inputs, unrelated kinds and conflicting jobs cannot write a new revision', (t) => {
  const { root, bytes, report, submit } = fixture(t)
  const before = report()
  const index = bytes(catalog)
  const id = 'art:train-01'
  const prior = row(before, id)
  for (const value of [undefined, null, true, '', '30', NaN, Infinity, -1, 100.01]) {
    assert.throws(() => submit(focus(before, id, { focusX: value })), /数值/)
  }
  assert.throws(() => submit(focus(before, id, { focusY: -1 })), /数值/)
  assert.throws(
    () => submit(focus(before, id, { focusX: prior.focusX, focusY: prior.focusY })),
    /没有变化/,
  )
  assert.throws(() => submit(focus(before, id, { qualityVersion: undefined })), /版本/)
  const batch = focus(before, id)
  batch.items.push(...focus(before, 'art:cafe-01').items)
  assert.throws(() => submit(batch), /逐项/)
  for (const key of [
    'word:train-01',
    'scene:train',
    before.items.find((i) => i.kind === 'art' && !i.available)?.id,
  ].filter(Boolean)) {
    assert.throws(() => submit(focus(before, key)), /仅可调整/)
  }
  assert.deepEqual(state(root).records, {})
  submit(request(before, id, 'rework', { note: '修正动作' }))
  assert.throws(() => submit(focus(report(), id)), /仅可调整/)
  submit(request(report(), id, 'queue'))
  assert.throws(() => submit(focus(report(), id)), /仅可调整/)
  assert.equal(state(root).revision, before.revision + 2)
  assert.deepEqual(bytes(catalog), index)
})

test('A mismatched post-write inventory rolls back the entire manifest and state', (t) => {
  const { root, bytes, report } = fixture(t)
  const index = bytes(catalog)
  const before = report()
  const id = 'art:train-01'
  const inventory = scan(root)
  const item = row(inventory, id)
  const current = row(before, id)
  const data = state(root)
  const record = (data.records[id] = { events: [] })
  // Simulate a different adjacent cell at the time of the second scan.
  row(inventory, 'art:cafe-01').fingerprint = 'changed'
  assert.throws(
    () =>
      exclusive(root, () =>
        updateFocus(root, focus(before, id), data, { item, current, record }, inventory),
      ),
    /撤销/,
  )
  assert.deepEqual(bytes(catalog), index)
  assert.deepEqual(state(root).records, {})
  assert.equal(report().revision, before.revision)
  // A real external edit also invalidates the stale request before writing.
  const edited = JSON.parse(index)
  edited.flatMap((s) => s.panels).find((p) => p?.id === item.key).alt += '。'
  writeFileSync(join(root, catalog), JSON.stringify(edited))
  assert.throws(() => action(root, focus(before, id)), /素材已变化/)
  assert.deepEqual(JSON.parse(bytes(catalog)), edited)
})
