import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeAnswer, parseRuby } from '../src/answers.ts'

test('answers accept full-width, half-width, composed and decomposed kana', () => {
  assert.equal(normalizeAnswer('　ﾃﾞﾝｼｬ '), 'でんしゃ')
  assert.equal(normalizeAnswer('コーヒー'), 'こーひー')
  assert.equal(normalizeAnswer('カ\u3099ッコウ'), 'がっこう')
  assert.equal(normalizeAnswer('ヴァイオリン'), 'ゔぁいおりん')
  assert.equal(normalizeAnswer('ＡＢＣ１２３'), 'ABC123')
  assert.equal(normalizeAnswer(' 　'), '')
})

test('normalization preserves long vowels, small kana, kanji and internal spaces', () => {
  assert.notEqual(normalizeAnswer('キヤク'), normalizeAnswer('きゃく'))
  assert.notEqual(normalizeAnswer('コーヒー'), normalizeAnswer('コヒ'))
  assert.notEqual(normalizeAnswer('おばあさん'), normalizeAnswer('おばさん'))
  assert.equal(normalizeAnswer('駅　まで'), '駅 まで')
})

test('ruby parts preserve okurigana, punctuation and adjacent annotations', () => {
  assert.deepEqual(parseRuby('「[電車|でんしゃ]に[乗|の]る。」'), [
    { text: '「' },
    { text: '電車', reading: 'でんしゃ' },
    { text: 'に' },
    { text: '乗', reading: 'の' },
    { text: 'る。」' },
  ])
  assert.deepEqual(parseRuby('[図書|としょ][館|かん]'), [
    { text: '図書', reading: 'としょ' },
    { text: '館', reading: 'かん' },
  ])
})

test('plain text and incomplete markup are preserved verbatim', () => {
  assert.deepEqual(parseRuby(''), [])
  const text = '[駅|] [|えき] [] [a|b|c] <span> [未完成'
  assert.deepEqual(parseRuby(text), [{ text }])
})
