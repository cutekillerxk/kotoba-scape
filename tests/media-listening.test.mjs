import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { renderLab } from '../scripts/media/listening-lab.mjs'
import { atomic, digest, encoded, json } from '../scripts/media/storage.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'kotoba-listening-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of [
    'studio/samples',
    'docs/pair-audit.json',
    'public/mark.svg',
    'src/pairs/uncle-grandfather-1.mp3',
    'src/pairs/uncle-grandfather-2.mp3',
    'src/pairs/ticket-stamp-2.mp3',
  ]) {
    cpSync(name, join(root, name), { recursive: true })
  }
  return root
}

test('A fresh Studio embeds seven attributed samples and three live clips, ignoring preview', (t) => {
  const root = fixture(t)
  const samples = join(root, 'studio/samples')
  const names = Object.keys(json(join(samples, 'audit.json')))
  assert.equal(names.length, 7)
  assert.deepEqual(
    readdirSync(samples)
      .filter((f) => f.endsWith('.mp3'))
      .sort(),
    names.map((id) => id + '.mp3').sort(),
  )
  const html = renderLab(root)
  const clips = html.match(/data:audio\/mpeg;base64,[A-Za-z0-9+/=]+/g)
  assert.equal(clips.length, 10)
  assert.equal(new Set(clips).size, 10)
  for (const uri of clips) {
    const mp3 = Buffer.from(uri.split(',')[1], 'base64')
    assert.ok(mp3.includes('MMDAgent Project Team'))
    assert.ok(mp3.includes('Nagoya Institute of Technology'))
    assert.ok(mp3.includes('CC BY 3.0'))
    assert.ok(mp3.includes('LICENSE_mei_normal.htsvoice'))
  }
  assert.match(html, /"beats":\["ビ","ー","ル"\]/)
  assert.equal(existsSync(join(root, 'preview')), false)
  atomic(join(root, 'preview/pronunciation/KotobaScape-listening.html'), 'stale')
  assert.equal(renderLab(root), html)
})

test('Studio rejects corrupted samples, even if rehashed after losing the voice license', (t) => {
  const root = fixture(t)
  const file = join(root, 'studio/samples/beer.mp3')
  const bytes = readFileSync(file)
  bytes[bytes.indexOf('https://creativecommons.org/')] = 0
  atomic(file, bytes)
  assert.throws(() => renderLab(root), /SHA-256/)
  const report = join(root, 'studio/samples/audit.json')
  const audit = json(report)
  audit.beer.sha256 = digest(bytes)
  atomic(report, encoded(audit))
  assert.throws(() => renderLab(root), /许可/)
})

test('Studio validates official readings and accepts no manifest paths', (t) => {
  const root = fixture(t)
  const report = join(root, 'docs/pair-audit.json')
  const audit = json(report)
  audit['uncle-grandfather-1'].kana = 'オジーサン'
  atomic(report, encoded(audit))
  assert.throws(() => renderLab(root), /假名/)
  const manifest = join(root, 'studio/samples/terms.json')
  const groups = json(manifest)
  groups[0].terms[0].key = '../../preview/untrusted'
  atomic(manifest, encoded(groups))
  assert.throws(() => renderLab(root), /标识/)
})
