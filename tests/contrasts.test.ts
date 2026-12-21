import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

type Item = {
  word: string
  reading: string
  zh: string
  example: string
  translation: string
  wordId: string | null
}
type Card = {
  id: string
  category: string
  scene: string
  title: string
  related: string[]
  items: [Item, Item]
  tip: string
  challenge: {
    sentence: string
    choices: [string, string]
    correct: 0 | 1
    translation: string
    explanation: string
  }
}
type Word = { id: string; scene: string; word: string; reading: string; example: string }

const cards: Card[] = JSON.parse(readFileSync('src/contrasts.json', 'utf8'))
const words: Word[] = JSON.parse(readFileSync('src/words.json', 'utf8'))
const byId = new Map(words.map((w) => [w.id, w]))
const scenes = new Set(words.map((w) => w.scene))
const pilotScenes = ['train', 'cafe', 'rain', 'books', 'food', 'night']
const categories = ['中日异义', '近音词', '自他动词', '相关词义']

test('Contrast cards have unique IDs and cover each pilot scene, category and both answer positions', () => {
  assert.equal(new Set(cards.map((c) => c.id)).size, cards.length)
  assert.equal(new Set(cards.map((c) => c.title)).size, cards.length)
  for (const c of cards) {
    assert.match(c.id, /^[a-z]+(?:-[a-z]+)*$/)
    assert.ok(scenes.has(c.scene) && categories.includes(c.category), c.id)
    assert.ok(c.title.trim() && c.tip.trim(), c.id)
  }
  for (const scene of pilotScenes) {
    assert.ok(cards.filter((c) => c.scene === scene).length >= 3, scene)
  }
  for (const category of categories) {
    const group = cards.filter((c) => c.category === category)
    for (const answer of [0, 1]) {
      assert.ok(group.filter((c) => c.challenge.correct === answer).length >= 2, category)
    }
  }
})

test('Every related link goes to its scene and audio links match both spelling and kana', () => {
  const covered = new Set<string>()
  for (const c of cards) {
    assert.ok(c.related.length > 0, c.id)
    assert.equal(new Set(c.related).size, c.related.length, c.id)
    for (const id of c.related) {
      assert.equal(byId.get(id)?.scene, c.scene, c.id + ' ' + id)
      covered.add(id)
    }
    for (const item of c.items) {
      const matches = words.filter((w) => w.word === item.word && w.reading === item.reading)
      if (item.wordId === null) {
        assert.equal(matches.length, 0, c.id + ' ' + item.word)
      } else {
        assert.ok(
          matches.some((w) => w.id === item.wordId),
          c.id + ' ' + item.word,
        )
        assert.ok(c.related.includes(item.wordId), c.id + ' ' + item.word)
      }
    }
  }
  for (const scene of pilotScenes) {
    for (const suffix of ['-03', '-04']) assert.ok(covered.has(scene + suffix), scene + suffix)
  }
})

test('Each contrast has translated examples and a new question with a single gap and both rationales', () => {
  const seen = new Set(words.map((w) => w.example))
  for (const c of cards) {
    assert.equal(c.items.length, 2, c.id)
    for (const item of c.items) {
      assert.ok(item.word.trim() && item.zh.trim() && item.translation.trim(), c.id)
      assert.match(item.reading, /^[ぁ-ゖァ-ヺー]+$/u, c.id)
      assert.ok(item.example.includes(item.word), c.id + ' ' + item.word)
      assert.ok(!seen.has(item.example), c.id)
      seen.add(item.example)
    }
    if (c.category === '近音词') {
      assert.notEqual(c.items[0].reading, c.items[1].reading, c.id)
    }
  }
  for (const { id, items, challenge: q } of cards) {
    assert.ok(q.correct === 0 || q.correct === 1, id)
    assert.ok(q.translation.trim() && q.explanation.trim(), id)
    assert.equal(q.sentence.split('＿').length, 2, id)
    assert.doesNotMatch(q.sentence, /[_\[\]|]/u, id)
    assert.deepEqual(
      q.choices,
      items.map((item) => item.word),
      id,
    )
    assert.equal(new Set(q.choices).size, 2, id)
    for (const word of q.choices) {
      assert.ok(!q.sentence.includes(word), id)
      assert.ok(q.explanation.includes(word), id + ' ' + word)
    }
    const completed = q.sentence.replace('＿', q.choices[q.correct])
    assert.ok(!seen.has(completed), id)
    seen.add(completed)
  }
})
