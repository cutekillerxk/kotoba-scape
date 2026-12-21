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
