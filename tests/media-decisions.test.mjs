import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { checkDecisions, updateDecision } from '../scripts/media/decisions.mjs'
import { action, snapshot } from '../scripts/media/workflow.mjs'
import { publishedArt } from '../src/decisions.ts'

const manifest = 'src/decisions.json'
const ledger = 'preview/studio/state.json'
const id = 'art:food-16'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotoba-decisions-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'docs', 'public', 'package.json'])
    cpSync(dir, join(root, dir), { recursive: true })
  const bytes = (file) => readFileSync(join(root, file))
  const read = (file) => JSON.parse(bytes(file))
  const write = (file, value) => writeFileSync(join(root, file), JSON.stringify(value))
  const badge = async (key) =>
    (await import(pathToFileURL(join(root, 'src/decisions.ts')).href)).publishedArt(key)
  write(manifest, [])
  const approve = (id) => {
    const report = snapshot(root)
    const item = report.items.find((row) => row.id === id)
    action(root, {
      revision: report.revision,
      action: 'approve',
      items: [{ id, fingerprint: item.fingerprint }],
      reviewer: 'private reviewer',
      note: 'private note',
      minutes: 41,
      costCny: 52,
    })
    return item
  }
  return { root, bytes, read, write, approve, badge }
}

test('Shipped production decisions match public files without requiring private Studio data', () => {
  const rows = JSON.parse(readFileSync(manifest))
  assert.equal(checkDecisions(process.cwd()), rows.length)
  for (const row of rows) assert.ok(publishedArt(row.id.slice(4)))
  assert.equal(publishedArt('missing'), false)
})

test('Only explicit matching production approvals can be published or individually withdrawn', async (t) => {
  const { root, bytes, read, write, approve, badge } = fixture(t)
  assert.throws(() => updateDecision(root, 'publish', id), /审批/)
  assert.throws(() => updateDecision(root, 'publish', 'word:food-16'))
  assert.throws(() => updateDecision(root, 'publish', 'art:..'))
  const item = approve(id)
  const other = 'art:train-01'
  approve(other)
  const before = bytes(ledger)
  updateDecision(root, 'publish', id)
  updateDecision(root, 'publish', id)
  assert.deepEqual(read(manifest), [
    {
      kind: 'art-production',
      id,
      version: { fingerprint: item.fingerprint, sha256: item.sha256, inputHash: item.inputHash },
      usage: { target: 'word-card', slot: null, focusX: item.focusX, focusY: item.focusY },
    },
  ])
  updateDecision(root, 'publish', other)
  assert.equal(checkDecisions(root), 2)
  const clean = read(manifest)
  write(manifest, [{ ...clean[0], note: 'private' }, clean[1]])
  assert.throws(() => checkDecisions(root))
  assert.throws(() => updateDecision(root, 'publish', other))
  write(manifest, clean)
  updateDecision(root, 'withdraw', id)
  assert.equal(checkDecisions(root), 1)
  assert.equal(await badge('food-16'), false)
  assert.equal(await badge('train-01'), true)
  assert.deepEqual(bytes(ledger), before)
})

test('Version mismatches reject stale approvals and never prevent explicit withdrawal', async (t) => {
  const { root, bytes, read, write, approve, badge } = fixture(t)
  const item = approve(id)
  updateDecision(root, 'publish', id)
  const original = bytes(manifest)
  const reject = () => {
    assert.throws(() => checkDecisions(root))
    assert.throws(() => updateDecision(root, 'publish', id))
    assert.deepEqual(bytes(manifest), original)
  }
  const words = read('src/words.json')
  const word = words.find((w) => w.id === item.key)
  write(
    'src/words.json',
    words.map((w) => (w === word ? { ...w, zh: '改变义项' } : w)),
  )
  reject()
  write('src/words.json', words)
  const png = bytes(item.file)
  writeFileSync(join(root, item.file), png.subarray(0, 120))
  reject()
  writeFileSync(join(root, item.file), png)
  const stale = read(ledger)
  stale.records[id].events.at(-1).hash = '0'.repeat(64)
  write(ledger, stale)
  assert.throws(() => updateDecision(root, 'publish', id), /审批/)
  stale.records[id].events.at(-1).hash = item.sha256
  write(ledger, stale)
  const singles = read('src/art/singles.json')
  singles[item.key].focusY = (item.focusY + 1) % 100
  write('src/art/singles.json', singles)
  reject()
  assert.equal(await badge(item.key), false)
  updateDecision(root, 'withdraw', id)
  assert.deepEqual(read(manifest), [])
})
