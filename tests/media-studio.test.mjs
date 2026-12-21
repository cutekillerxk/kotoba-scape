import { randomUUID } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, existsSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { studioServer } from '../scripts/media/server.mjs'
import {
  atomic,
  encoded,
  digest,
  work,
  remember,
  promote,
  exclusive,
} from '../scripts/media/storage.mjs'
import { csv } from '../scripts/media/workflow.mjs'

function dir(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotoba-studio-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('Studio accepts catalog IDs for material updates and rejects unrelated paths', (t) => {
  const root = dir(t)
  const files = [
    'src/art/singles/port-100.png',
    'src/audio/route-change.mp3',
    'src/audio/route-change-ex.mp3',
    'src/transfer/train-second.mp3',
  ].map((name) => [name, 'bytes'])
  assert.throws(
    () =>
      promote(root, files, () => {
        throw Error('reject')
      }),
    /reject/,
  )
  for (const [name] of files) assert.ok(!existsSync(join(root, name)))
  promote(root, files, () => ({ schema: 1, revision: 0, records: {} }))
  for (const [name] of files) assert.equal(readFileSync(join(root, name), 'utf8'), 'bytes')
  for (const name of [
    '../src/transfer/train.mp3',
    'src/audio/../audio/route-change.mp3',
    'src/audio/route-change-ex-ex.mp3',
    'src/transfer/con.mp3',
    'src/art/singles/route-ex.png',
    'src/art/singles/route-change.exe',
    'src/catalog.json',
  ])
    assert.throws(() => promote(root, [[name, 'bad']], () => ({})), /不允许写入此位置/)
})

test('An interrupted approval recovers both existing and newly created files', (t) => {
  const root = dir(t)
  const name = 'src/art/singles.json',
    png = 'src/art/singles/train-01.png'
  const before = remember(root, Buffer.from('{}'))
  atomic(join(root, name), 'new')
  atomic(join(root, png), 'bytes')
  atomic(
    join(work(root), 'pending.json'),
    encoded([
      { name, before, after: digest('new') },
      { name: png, before: null, after: digest('bytes') },
    ]),
  )
  exclusive(root, () => {
    assert.equal(readFileSync(join(root, name), 'utf8'), '{}')
    assert.ok(!existsSync(join(root, png)))
    assert.throws(() => exclusive(root, () => {}))
    assert.throws(
      () =>
        promote(
          root,
          [
            [name, 'bad'],
            [png, 'other'],
          ],
          () => {
            throw Error('reject')
          },
        ),
      /reject/,
    )
    assert.equal(readFileSync(join(root, name), 'utf8'), '{}')
    assert.ok(!existsSync(join(root, png)))
    assert.ok(!existsSync(join(work(root), 'pending.json')))
  })
})

test('Local studio accepts same-origin commands, exports a resumable prompt list, and protects prior approvals', async (t) => {
  const root = dir(t)
  for (const name of ['src', 'docs', 'public', 'studio'])
    cpSync(name, join(root, name), { recursive: true })
  const server = studioServer(root)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const base = 'http://127.0.0.1:' + server.address().port
    const request = (path, options) => fetch(base + path, options)
    const info = await (await request('/api/state')).json()
    const artwork = info.items.find((i) => i.kind === 'art' && i.available)
    const items = [{ id: artwork.id, fingerprint: artwork.fingerprint }]
    const post = (action, revision, other = {}, origin = base) =>
      request('/api/action', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-studio': '1' },
        body: JSON.stringify({ items, action, revision, ...other }),
      })
    assert.equal((await post('approve', 0, {}, 'https://example.org')).status, 403)
    assert.equal((await request('/docs/audio-audit.json')).status, 404)
    const apply = await post('approve', 0, { costCny: 0, minutes: 2, reviewer: 'editor' })
    assert.equal(apply.status, 200)
    assert.equal((await post('approve', 0)).status, 400)
    assert.equal((await post('queue', 1, { note: 'new sketch' })).status, 200)
    const jobs = await (await request('/api/export?format=prompts')).json()
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].filename, artwork.key + '.png')
    assert.match(jobs[0].prompt, /new sketch/)
    const canceled = await (await post('cancel', 2)).json()
    const restored = canceled.items.find((i) => i.id === artwork.id)
    assert.equal(restored.status, 'approved')
    assert.equal(restored.reviewer, 'editor')
    assert.equal(restored.minutes, 2)
    assert.equal(restored.costCny, 0)
    assert.ok(csv([{ title: '=evil' }]).includes('"\'=evil"'))
  } finally {
    server.close()
  }
})

test('Local blind review keeps neutral image URLs, explicit rework and a separate audit trail', async (t) => {
  const root = dir(t)
  for (const folder of ['src', 'docs', 'public', 'studio'])
    cpSync(folder, join(root, folder), { recursive: true })
  const server = studioServer(root)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const base = 'http://127.0.0.1:' + server.address().port
    const get = (path) => fetch(base + path)
    const send = (item, revision, fields, origin = base) =>
      fetch(base + '/api/action', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-studio': '1' },
        body: JSON.stringify({
          revision,
          items: [{ id: item.id, fingerprint: item.fingerprint }],
          ...fields,
        }),
      })
    const page = await get('/quality')
    assert.equal(page.status, 200)
    assert.match(await page.text(), /src="\/quality\.js"/)
    for (const resource of ['/quality.css', '/quality.js', '/art-guide.json'])
      assert.equal((await get(resource)).status, 200)
    const before = await (await get('/api/state')).json()
    const original = before.items.find((i) => i.id === 'art:train-04')
    const expected = readFileSync(join(root, original.file))
    const version = original.quality.version
    const imageUrl = '/api/quality-image?v=' + version
    const img = await get(imageUrl)
    assert.equal(img.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), expected)
    assert.equal((await get('/api/quality-image')).status, 400)
    assert.equal((await get('/api/quality-image?v=not-a-version')).status, 400)
    const observation = {
      action: 'quality',
      token: randomUUID(),
      version,
      mode: 'blind',
      guess: '离开站台',
      result: 'miss',
      flags: ['direction'],
      note: '本机质检备注',
    }
    assert.equal((await send(original, 0, observation, 'https://example.org')).status, 403)
    assert.equal((await send(original, 0, { ...observation, version: 'stale' })).status, 400)
    const saved = await (await send(original, 0, observation)).json()
    assert.equal(saved.summary.quality.fix, 1)
    assert.equal(saved.summary.approved, 0)
    assert.deepEqual(saved.items.find((i) => i.id === original.id).events, [])
    assert.equal((await send(original, 1, observation)).status, 400)
    const file = await get('/api/export?format=quality')
    assert.match(file.headers.get('content-disposition'), /kotobascape-quality\.csv/)
    assert.match(await file.text(), /离开站台/)
    const details = await (await get('/api/export?format=json')).json()
    assert.equal(details.qualityHistory[original.id][0].note, observation.note)
    const rework = { action: 'rework', qualityVersion: version, note: '保留跨过车门的动作' }
    assert.equal((await send(original, 1, { ...rework, qualityVersion: 'stale' })).status, 400)
    const again = await (await send(original, 1, rework)).json()
    const row = again.items.find((i) => i.id === original.id)
    assert.equal(row.status, 'rework')
    assert.equal(row.events.at(-1).qualityVersion, version)
    assert.match(row.prompt, /保留跨过车门的动作/)
    assert.doesNotMatch(row.prompt, /离开站台|本机质检备注/)
    assert.equal(again.summary.quality.reviews, 1)
    assert.deepEqual(readFileSync(join(root, original.file)), expected)
  } finally {
    server.close()
  }
})
