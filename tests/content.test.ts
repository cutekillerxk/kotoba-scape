import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { normalizeAnswer, parseRuby } from '../src/answers.ts'
import { groups, groupIds, groupWords, locateWord, scenes } from '../src/content.ts'
import { indexCatalog, validId, validWordId } from '../src/catalog-index.mjs'
import catalog from '../src/catalog.json' with { type: 'json' }
import type { Word } from '../src/quiz.ts'

const words: Word[] = JSON.parse(readFileSync('src/words.json', 'utf8'))
const audit: Record<string, { sha256: string; text: string; kana: string }> = JSON.parse(
  readFileSync('docs/audio-audit.json', 'utf8'),
)
test('Every card is reachable by ID from its catalog group and scene', () => {
  assert.ok(groups.length && scenes.length && words.length)
  assert.equal(new Set(groupIds).size, groups.length)
  assert.equal(locateWord('not-in-catalog'), undefined)
  const assigned = groups.flatMap((_, n) => groupWords(n).map((w) => w.id))
  assert.deepEqual(assigned.sort(), words.map((w) => w.id).sort())
  const seen = new Set()
  for (const w of words) {
    assert.ok(validWordId(w.id))
    assert.ok(scenes.some(([id]) => id === w.scene))
    const location = locateWord(w.id)
    assert.ok(location)
    assert.equal(groupWords(location.group)[location.index].id, w.id)
    assert.ok(!seen.has(w.id), w.id)
    seen.add(w.id)
    for (const key of [
      'word',
      'reading',
      'zh',
      'pos',
      'example',
      'ruby',
      'translation',
      'phrase',
      'phraseZh',
      'note',
    ] as const) {
      assert.ok(w[key].trim(), w.id + ' ' + key)
    }
    assert.match(w.level, /^N[2-5]$/)
    const ruby = parseRuby(w.ruby)
    assert.equal(ruby.map((p) => p.text).join(''), w.example, w.id)
    assert.ok(
      ruby.every((p) => p.reading || !/[\p{Script=Han}]/u.test(p.text)),
      w.id,
    )
    assert.ok(w.example.includes(w.word), w.id)
    assert.ok(
      normalizeAnswer(ruby.map((p) => p.reading || p.text).join('')).includes(
        normalizeAnswer(w.reading),
      ),
      w.id,
    )
  }
  assert.equal(seen.size, words.length)
})
test('An extra scene supports uneven groups and identifiers independent of position', () => {
  const extra = Array.from({ length: 100 }, (_, i) => ({ id: 'port-' + (i + 1), scene: 'harbor' }))
  const named = { id: 'route-change', scene: 'harbor' }
  const extended = {
    scenes: [{ id: 'harbor', zh: '港口', ja: '港' }, ...catalog.scenes],
    groups: [
      ...catalog.groups,
      { id: 'journey', title: '旅途', words: extra.map((w) => w.id) },
      { id: 'route', title: '换乘', words: [named.id] },
    ],
  }
  const layout = indexCatalog(extended, [...words, ...extra, named])
  assert.deepEqual(layout.errors, [])
  assert.equal(layout.scenes.get('train')?.slot, 0)
  assert.equal(layout.scenes.get('harbor')?.slot, undefined)
  assert.deepEqual(layout.positions.get('port-100'), { group: groups.length, index: 99 })
  assert.deepEqual(layout.positions.get(named.id), { group: groups.length + 1, index: 0 })
})
test('Unsafe, duplicate and unassigned catalog entries are rejected', () => {
  for (const id of ['../train', 'com1', 'aux', 'constructor', 'two--dashes'])
    assert.ok(!validId(id))
  assert.ok(!validWordId('port-ex'))
  const bad = {
    scenes: [
      { id: 'primary', zh: '公园', ja: '公園', slot: 0 },
      { id: 'other', zh: '车站', ja: '駅', slot: 0 },
    ],
    groups: [{ id: 'repeat', title: '重复', words: ['word-a', 'word-a'] }],
  }
  const { errors } = indexCatalog(bad, [
    { id: 'word-a', scene: 'primary' },
    { id: 'word-b', scene: 'primary' },
  ])
  assert.match(errors.join(), /场景图格/)
  assert.match(errors.join(), /基础目录词条无效或重复/)
  assert.match(errors.join(), /缺少基础目录位置/)
})
test('Audio filenames, SHA-256, source text and readings match the corpus', () => {
  const names = readdirSync('src/audio').filter((f) => f.endsWith('.mp3'))
  assert.equal(names.length, words.length * 2)
  assert.equal(Object.keys(audit).length, names.length)
  const clean = (s: string) => normalizeAnswer(s.replace(/[、。?!’]/g, ''))
  for (const w of words) {
    for (const suffix of ['', '-ex']) {
      const key = w.id + suffix
      const bytes = readFileSync('src/audio/' + key + '.mp3')
      assert.equal(createHash('sha256').update(bytes).digest('hex'), audit[key].sha256, key)
      const source = suffix ? w.example : w.word
      const value =
        key === 'train-07-ex'
          ? source.replace('五分', 'ごふん')
          : key === 'cafe-03-ex'
            ? source.replace('開きます', 'あきます')
            : source
      assert.equal(audit[key].text, value, key)
      const expected = suffix
        ? parseRuby(w.ruby)
            .map((p) => p.reading || p.text)
            .join('')
        : w.reading
      // G2P reports sounds whereas the learning field uses kana spelling.
      // The generator checks dictionary readings on input. Here we also check
      // every sound against the spelling, allowing explicit pronunciation rules.
      const actual = clean(audit[key].kana),
        spelled = clean(expected)
      assert.equal(actual.length, spelled.length, key)
      for (let i = 0; i < actual.length; i++) {
        if (actual[i] === spelled[i]) continue
        const vowel = spelled[i - 1] || ''
        const extension =
          actual[i] === 'ー' &&
          ((spelled[i] === 'う' &&
            /[おうくすつぬふむゆるぐずづぶぷこそとのほもよろごぞどぼぽゅょ]/.test(vowel)) ||
            (spelled[i] === 'お' && /[おと]/.test(vowel)) ||
            (spelled[i] === 'い' && /[えけせてねへめれげぜでべぺ]/.test(vowel)))
        const sound = spelled[i] + actual[i]
        assert.ok(
          extension ||
            ['ぢじ', 'づず'].includes(sound) ||
            (suffix &&
              sound === 'はわ' &&
              parseRuby(w.ruby).some((r) => !r.reading && r.text.includes('は'))),
          key + ' ' + spelled + ' vs ' + actual,
        )
      }
    }
  }
})
