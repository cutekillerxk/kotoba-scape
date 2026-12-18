import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeQuiz, type Word } from '../src/quiz.ts'

const all: Word[] = JSON.parse(readFileSync('src/words.json', 'utf8'))
const word = all.find((item) => item.word === '電車')!
const kana = all.find((item) => item.word === 'コーヒー')!

test('one saved word can draw distractors from the entire dictionary', () => {
  for (const skill of ['meaning', 'listening'] as const) {
    const [q] = makeQuiz([word, word], all, skill, 10, true)
    assert.ok(q)
    assert.equal(q.word.id, word.id)
    assert.equal(q.answer, word.zh)
    assert.equal(q.options.length, 4)
    assert.equal(new Set(q.options).size, 4)
    assert.ok(q.options.includes(q.answer))
    assert.ok(q.options.every((option) => all.some((w) => w.zh === option)))
  }
})

test('reading requires kana recall and skips prompts spelling their own answer', () => {
  const halfWidth = { ...kana, id: 'half', word: 'ｺｰﾋｰ', reading: 'こーひー' }
  assert.deepEqual(makeQuiz([word, kana, halfWidth], all, 'reading', 10, false), [
    { word, skill: 'reading', answer: 'でんしゃ', options: [] },
  ])
})

test('mixed practice balances skills, respects pool and limit, never repeats an ID', () => {
  const pool = all.filter((item) => item.scene === 'train')
  const original = all.slice()
  const questions = makeQuiz(pool, all, 'mixed', 9, true)
  assert.equal(questions.length, 9)
  assert.equal(new Set(questions.map((q) => q.word.id)).size, 9)
  assert.ok(questions.every((q) => q.word.scene === 'train'))
  for (const skill of ['meaning', 'reading', 'listening']) {
    assert.equal(questions.filter((q) => q.skill === skill).length, 3)
  }
  assert.deepEqual(all, original)
  assert.deepEqual(makeQuiz([], all, 'mixed', 10, true), [])
  assert.deepEqual(makeQuiz(pool, all, 'mixed', 0, true), [])
})

test('due lists are strict and intersect the mode, pool and speech availability', () => {
  const due = [
    { id: word.id, skill: 'listening' },
    { id: kana.id, skill: 'meaning' },
    { id: 'orphan', skill: 'reading' },
  ] as const
  assert.deepEqual(makeQuiz(all, all, 'mixed', 10, true, []), [])
  assert.deepEqual(makeQuiz([word], all, 'meaning', 10, true, [...due]), [])
  assert.deepEqual(makeQuiz(all, all, 'listening', 10, false), [])
  const mixed = makeQuiz(all, all, 'mixed', 10, false, [...due])
  assert.deepEqual(
    mixed.map((q) => [q.word.id, q.skill]),
    [[kana.id, 'meaning']],
  )
  const competing = makeQuiz([word], all, 'mixed', 10, true, [
    ...due,
    { id: word.id, skill: 'reading' },
  ])
  assert.equal(competing.length, 1)
  assert.notEqual(competing[0]!.skill, 'meaning')
})

test('ambiguous or duplicate distractors cannot fill a four-choice question', () => {
  const small = [word, kana, all[1]!, { ...word, id: 'same-sound', zh: '同音词' }]
  assert.deepEqual(makeQuiz([word], small, 'listening', 1, true), [])
  assert.deepEqual(makeQuiz([word], small, 'meaning', 1, true), [])
})
