import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { scan } from '../scripts/media/inventory.mjs'
import { audioConfig } from '../scripts/media/materials.mjs'
import { render } from '../scripts/media/workflow.mjs'
import { studioServer } from '../scripts/media/server.mjs'
import { digest, state } from '../scripts/media/storage.mjs'
import {
  pronunciationInfo,
  pronunciationSummary,
  pronunciationCSV,
  recordPronunciation,
} from '../scripts/media/pronunciation.mjs'

const word = {
  kind: 'word',
  id: 'word:train-01',
  title: '電車',
  text: '電車',
  reading: 'でんしゃ',
  spoken: '電車',
  kana: 'デンシャ',
  sha256: digest('published'),
  seconds: 1.235,
  speed: 0.88,
  available: true,
  issues: [],
}

const pair = {
  ...word,
  kind: 'pair',
  id: 'pair:open-door-1',
  title: '開く',
  text: '開く',
  spoken: 'あく',
  reading: 'あく',
  kana: 'アク',
}

function request(item, fields = {}) {
  return {
    action: 'pronunciation',
    token: randomUUID(),
    version: pronunciationInfo(item, {})?.version,
    result: 'pass',
    flags: [],
    ...fields,
  }
}

function candidate(item) {
  const hash = digest('replacement')
  return {
    ...item,
    status: 'candidate',
    draft: {
      hash,
      meta: {
        sha256: hash,
        text: item.spoken,
        reading: item.reading,
        source: item.text,
        kana: item.kana,
        seconds: 0.967,
        speed: 1,
        semitones: -3,
      },
    },
  }
}

const empty = { total: 0, untested: 0, pass: 0, fix: 0, reviews: 0, archived: 0, annotated: 0 }

test('Stock recordings start untested, excluding unavailable clips and artwork', () => {
  const { items } = scan('.')
  const data = { records: {} }
  const rows = items.map((i) => ({ ...i, pronunciation: pronunciationInfo(i, data) }))
  const eligible = items.filter(
    (i) =>
      ['word', 'example', 'pair', 'transfer'].includes(i.kind) && i.available && !i.issues.length,
  )
  assert.deepEqual(
    rows.filter((i) => i.pronunciation).map((i) => i.id),
    eligible.map((i) => i.id),
  )
  assert.deepEqual(pronunciationSummary(rows), {
    ...empty,
    total: eligible.length,
    untested: eligible.length,
  })
  for (const changes of [
    { kind: 'art' },
    { kind: 'scene' },
    { available: false },
    { sha256: null },
    { kana: '' },
    { seconds: 0 },
    { speed: null },
    { semitones: null },
    { speed: 1.16 },
    { semitones: -5 },
    { issues: ['broken MP3'] },
    { status: 'blocked' },
    { draft: { hash: digest('wrong'), meta: candidate(word).draft.meta } },
    { draft: { hash: digest('bad'), meta: {} } },
  ]) {
    const row = { ...word, ...changes }
    assert.equal(pronunciationInfo(row, data), null)
    assert.throws(() => recordPronunciation(row, data, request(row)), /可用/)
  }
  assert.deepEqual(data, { records: {} })
})

test('Latest decision wins, preserving explicit zero and separating approvals from observations', () => {
  const records = { [word.id]: { status: 'approved', events: [] } }
  const data = { revision: 3, records: structuredClone(records) }
  const first = request(word, {
    at: 'invented',
    hash: 'fake',
    speed: 0.81,
    draft: true,
    reviewer: '  甲 ',
    result: 'fix',
    flags: ['accent', 'pace'],
    note: ' 请重听末拍 ',
    accent: 3,
  })
  const entry = recordPronunciation(word, data, first)
  first.flags[0] = 'other'
  assert.equal(entry.hash, word.sha256)
  assert.equal(entry.speed, word.speed)
  assert.equal(entry.draft, false)
  assert.equal(entry.reviewer, '甲')
  assert.equal(entry.note, '请重听末拍')
  assert.deepEqual(entry.flags, ['accent', 'pace'])
  assert.ok(Number.isFinite(Date.parse(entry.at)))
  assert.equal(pronunciationInfo(word, data).outcome, 'fix')
  assert.equal(pronunciationInfo(word, data).accent, 3)
  recordPronunciation(word, data, request(word, { accent: 0 }))
  recordPronunciation(word, data, request(word, { accent: null }))
  recordPronunciation(word, data, request(word))
  const restored = JSON.parse(JSON.stringify(data))
  const info = pronunciationInfo(word, restored)
  assert.equal(info.accent, 0)
  assert.equal(info.outcome, 'pass')
  assert.equal(info.latest.accent, null)
  assert.deepEqual(
    info.reviews.map((r) => r.accent),
    [3, 0, null, null],
  )
  assert.deepEqual(pronunciationSummary([word], restored), {
    ...empty,
    total: 1,
    pass: 1,
    reviews: 4,
    annotated: 1,
  })
  assert.deepEqual(data.records, records)
  assert.equal(data.revision, 3)
})

test('Any change in the spoken material or synthesis profile isolates old reviews', () => {
  const data = {}
  const saved = recordPronunciation(word, data, request(word, { accent: 1 }))
  for (const changes of [
    { text: '電車で' },
    { reading: 'でんしや' },
    { spoken: 'でんしゃ' },
    { kana: 'デンシヤ' },
    { speed: 1 },
    { semitones: -1 },
    { sha256: digest('different MP3') },
  ]) {
    const row = { ...word, ...changes }
    const info = pronunciationInfo(row, data)
    assert.equal(info.outcome, 'untested')
    assert.equal(info.accent, null)
    assert.equal(info.archived, 1)
    assert.notEqual(info.version, saved.version)
    assert.throws(() => recordPronunciation(row, data, request(word)), /版本/)
  }
  assert.equal(
    pronunciationInfo({ ...word, semitones: 0, status: 'rework' }, data).version,
    saved.version,
  )
  assert.deepEqual(pronunciationSummary([], data), { ...empty, archived: 1 })
  assert.deepEqual(pronunciationSummary([{ ...word, available: false }], data), {
    ...empty,
    archived: 1,
  })
})

test('The exact clip and annotation survive candidate promotion and export', () => {
  const data = {}
  recordPronunciation(pair, data, request(pair, { accent: 0 }))
  const staged = candidate(pair)
  const eligible = { ...staged, available: false, issues: ['缺少正式录音'] }
  const review = recordPronunciation(eligible, data, request(eligible, { accent: 1 }))
  assert.equal(review.draft, true)
  assert.equal(review.hash, staged.draft.hash)
  assert.equal(review.text, '開く')
  assert.equal(review.spoken, 'あく')
  assert.equal(review.speed, 1)
  assert.equal(review.semitones, -3)
  assert.equal(review.seconds, 0.967)
  const live = { ...pair, sha256: staged.draft.hash, speed: 1, semitones: -3, seconds: 0.967 }
  const info = pronunciationInfo(live, data)
  assert.equal(info.version, review.version)
  assert.equal(info.draft, false)
  assert.equal(info.latest.draft, true)
  assert.equal(info.accent, 1)
  assert.equal(info.reviews.length, 1)
  assert.equal(info.archived, 1)
  assert.equal(pronunciationInfo(pair, data).accent, 0)
  const csv = pronunciationCSV([live], data)
  assert.match(csv, /"历史","正式语音"/)
  assert.match(csv, /"当前","候选语音"/)
  assert.match(csv, /"1","-3","0.967"/)
  assert.match(csv, /"開く","あく","あく","アク"/)
})

test('Only headwords accept downsteps, counted in morae rather than code points', () => {
  const data = {}
  for (const [reading, count] of [
    ['でんしゃ', 3],
    ['きっぷ', 3],
    ['きゅうこう', 4],
    ['おじいさん', 5],
    ['コーヒー', 4],
  ]) {
    const item = { ...word, reading }
    assert.throws(
      () => recordPronunciation(item, data, request(item, { accent: count + 1 })),
      /音调/,
    )
    for (const accent of [0, 1, count]) {
      recordPronunciation(item, data, request(item, { accent }))
      assert.equal(pronunciationInfo(item, data).accent, accent)
    }
  }
  for (const kind of ['example', 'transfer']) {
    const item = { ...word, id: kind + ':train-01', kind }
    assert.throws(() => recordPronunciation(item, data, request(item, { accent: 0 })), /词头/)
    recordPronunciation(item, data, request(item, { accent: null }))
    assert.equal(pronunciationInfo(item, data).accent, null)
  }
})

test('Reject invalid decisions, mismatched versions and duplicate submissions atomically', () => {
  const data = {}
  for (const patch of [
    { version: 'wrong' },
    { token: 'wrong' },
    { token: null },
    { result: 'approved' },
    { result: 'fix', note: '没有勾选标签' },
    { result: 'fix', flags: ['pace'], note: '   ' },
    { result: 'fix', flags: ['pace', 'pace'], note: '重复' },
    { result: 'fix', flags: ['__proto__'], note: '错误' },
    { result: 'fix', flags: ['accent', null], note: '错误' },
    { result: 'pass', flags: ['noise'] },
    { flags: null },
    { flags: 'accent' },
    { reviewer: 1 },
    { reviewer: 'x'.repeat(41) },
    { note: 'x'.repeat(401) },
    ...[-1, 4, 1.1, NaN, Infinity, true, '0', '', [], {}].map((accent) => ({ accent })),
  ]) {
    assert.throws(() => recordPronunciation(word, data, request(word, patch)))
    assert.deepEqual(data, {})
  }
  const valid = request(word)
  recordPronunciation(word, data, valid)
  const before = structuredClone(data)
  assert.throws(() => recordPronunciation(word, data, valid), /重复/)
  assert.throws(
    () => recordPronunciation(pair, data, request(pair, { token: valid.token.toUpperCase() })),
    /重复/,
  )
  assert.deepEqual(data, before)
})

test('CSV guards formula-like comments, escapes multiline fields and keeps archived labels', () => {
  const data = {}
  const row = { ...word, title: '＝危险' }
  recordPronunciation(
    row,
    data,
    request(row, {
      reviewer: '+1',
      result: 'fix',
      flags: ['sokuon', 'length'],
      note: '@试听,"标记"\n下一行',
      accent: 0,
    }),
  )
  const csv = pronunciationCSV([], data)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.match(csv, /"'＝危险"/)
  assert.match(csv, /"历史","正式语音"/)
  assert.match(csv, /"'\+1","0","建议返工","促音 \/ 长短音"/)
  assert.match(csv, /"'@试听,""标记""\n下一行"/)
  assert.ok(csv.endsWith('\r\n'))
})

test('HTTP reviews, explicit rework, draft audition and approval remain separate and versioned', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kotobascape-pronunciation-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['src', 'docs', 'public', 'studio'])
    cpSync(dir, join(root, dir), { recursive: true })
  const server = studioServer(root)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const base = 'http://127.0.0.1:' + server.address().port
    const get = (path) => fetch(base + path)
    const snapshot = async () => (await get('/api/state')).json()
    const row = (report) => report.items.find((i) => i.id === pair.id)
    const payload = (report, fields) => ({
      revision: report.revision,
      items: [{ id: pair.id, fingerprint: row(report).fingerprint }],
      ...fields,
    })
    const send = async (report, fields, status = 200, origin = base) => {
      const response = await fetch(base + '/api/action', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-studio': '1' },
        body: JSON.stringify(payload(report, fields)),
      })
      const result = await response.json()
      assert.equal(response.status, status, result.error)
      return result
    }
    const before = await snapshot()
    const original = row(before)
    const cfg = audioConfig(original)
    const bytes = readFileSync(join(root, cfg.file))
    const audit = JSON.parse(readFileSync(join(root, cfg.report), 'utf8'))
    const issue = request(original, {
      result: 'fix',
      flags: ['reading'],
      note: '请检查「開く」的读法',
      reviewer: '甲',
      accent: 1,
    })
    await send(before, issue, 403, 'https://example.org')
    const flagged = await send(before, issue)
    assert.equal(row(flagged).status, 'review')
    assert.equal(row(flagged).pronunciation.outcome, 'fix')
    assert.equal(flagged.summary.approved, 0)
    assert.deepEqual(state(root).records, {})
    await send(before, request(original), 400)
    await send(flagged, issue, 400)
    const rework = { action: 'rework', pronunciationVersion: issue.version, note: '核对合成读音' }
    await send(flagged, { ...rework, pronunciationVersion: 'stale' }, 400)
    const returned = await send(flagged, rework)
    assert.equal(row(returned).status, 'rework')
    assert.equal(row(returned).events.at(-1).pronunciationVersion, issue.version)
    assert.equal(row(returned).note, rework.note)
    const entry = { ...audit[cfg.key], speed: 1.1, semitones: -1 }
    const queued = await send(returned, {
      action: 'queue',
      speed: entry.speed,
      semitones: entry.semitones,
    })
    // Reuse the real encoded clip in a disposable copy. Changing just the
    // audited parameters must start a new review even if the bytes match.
    await render(root, payload(queued, { action: 'render' }), async () => ({ bytes, entry }))
    const staged = await snapshot()
    const candidate = row(staged)
    assert.equal(candidate.status, 'candidate')
    assert.equal(candidate.pronunciation.draft, true)
    assert.equal(candidate.pronunciation.accent, null)
    assert.equal(candidate.pronunciation.outcome, 'untested')
    assert.equal(candidate.pronunciation.archived, 1)
    assert.notEqual(candidate.pronunciation.version, issue.version)
    const mediaURL = '/api/file?id=' + encodeURIComponent(pair.id) + '&draft=1&v='
    assert.equal((await get(mediaURL + 'wrong')).status, 400)
    const audio = await get(mediaURL + candidate.draft.hash)
    assert.equal(audio.headers.get('content-type'), 'audio/mpeg')
    assert.deepEqual(Buffer.from(await audio.arrayBuffer()), bytes)
    assert.equal(audio.headers.get('accept-ranges'), 'bytes')
    const partial = (range) =>
      fetch(base + mediaURL + candidate.draft.hash, { headers: { Range: range } })
    for (const [range, from, to] of [
      ['bytes=12-34', 12, 35],
      ['bytes=-64', bytes.length - 64, bytes.length],
      ['bytes=80-', 80, bytes.length],
    ]) {
      const fragment = await partial(range)
      assert.equal(fragment.status, 206)
      assert.equal(
        fragment.headers.get('content-range'),
        'bytes ' + from + '-' + (to - 1) + '/' + bytes.length,
      )
      assert.deepEqual(Buffer.from(await fragment.arrayBuffer()), bytes.subarray(from, to))
    }
    const invalid = await partial('bytes=' + bytes.length + '-')
    assert.equal(invalid.status, 416)
    assert.equal(invalid.headers.get('content-range'), 'bytes */' + bytes.length)
    await send(staged, request(original), 400)
    await send(staged, rework, 400)
    const assessment = request(candidate, { accent: 0, reviewer: '乙' })
    const passed = await send(staged, assessment)
    assert.equal(row(passed).status, 'candidate')
    assert.equal(row(passed).pronunciation.outcome, 'pass')
    assert.equal(passed.summary.approved, 0)
    assert.deepEqual(JSON.parse(readFileSync(join(root, cfg.report), 'utf8')), audit)
    await send(passed, { ...rework, pronunciationVersion: assessment.version }, 400)
    const live = await send(passed, { action: 'apply', hash: candidate.draft.hash, reviewer: '丙' })
    const promoted = row(live)
    assert.equal(promoted.status, 'approved')
    assert.equal(promoted.reviewer, '丙')
    assert.equal(promoted.pronunciation.latest.reviewer, '乙')
    assert.equal(promoted.pronunciation.draft, false)
    assert.equal(promoted.pronunciation.version, assessment.version)
    assert.equal(promoted.pronunciation.accent, 0)
    assert.equal(promoted.pronunciation.latest.draft, true)
    assert.equal(live.summary.pronunciation.reviews, 1)
    assert.equal(live.summary.pronunciation.annotated, 1)
    assert.equal(live.summary.pronunciation.archived, 1)
    assert.deepEqual(live.summary.quality, before.summary.quality)
    assert.deepEqual(live.qualityHistory, before.qualityHistory)
    assert.deepEqual(JSON.parse(readFileSync(join(root, cfg.report), 'utf8')), {
      ...audit,
      [cfg.key]: entry,
    })
    const exportFile = await get('/api/export?format=pronunciation')
    assert.match(exportFile.headers.get('content-disposition'), /kotobascape-pronunciation\.csv/)
    const csv = await exportFile.text()
    assert.match(csv, /"历史","正式语音"/)
    assert.match(csv, /"当前","候选语音"/)
    assert.ok(csv.includes(issue.token) && csv.includes(assessment.token))
    const json = await (await get('/api/export?format=json')).json()
    assert.deepEqual(
      json.pronunciationHistory[pair.id].map((r) => r.version),
      [issue.version, assessment.version],
    )
    assert.deepEqual(
      (await get('/api/export?format=quality')).headers.get('content-type'),
      'text/csv; charset=utf-8',
    )
    assert.equal((await snapshot()).revision, live.revision)
  } finally {
    server.close()
  }
})
