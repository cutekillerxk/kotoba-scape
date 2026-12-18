import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { normalizeAnswer, parseRuby } from '../src/answers.ts'
import type { Word } from '../src/quiz.ts'

const words: Word[] = JSON.parse(readFileSync('src/words.json', 'utf8'))
const audit: Record<string, { sha256: string; text: string; kana: string }> = JSON.parse(
  readFileSync('docs/audio-audit.json', 'utf8'),
)
test('Every scene and every card in the first 16 groups is reachable', () => {
  const seen = new Set()
  for (const w of words) {
    assert.match(w.id, /^(train|cafe|rain|books|food|night)-(0[1-9]|1[0-6])$/)
    assert.equal(w.scene, w.id.split('-')[0])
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
  assert.equal(seen.size, 96)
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
