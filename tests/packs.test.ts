import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  packs,
  lessons,
  packById,
  questions,
  relatedWord,
  type PackQuestion,
} from '../src/packs.ts'
import words from '../src/words.json' with { type: 'json' }
import contrasts from '../src/contrasts.json' with { type: 'json' }
import reading from '../src/read.json' with { type: 'json' }
import listening from '../src/listen.json' with { type: 'json' }
import { wordArt } from '../src/art.ts'

const byId = new Map(words.map((word) => [word.id, word]))
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const answer = (question: PackQuestion) => question.choices[question.correct]

test('Book entries and section boundaries are explicit, preserving the shared transfer lesson', () => {
  assert.equal(packById.size, packs.length)
  const targets = new Set<string>()
  for (const pack of packs) {
    assert.match(pack.id, slug)
    assert.ok(pack.title.trim() && pack.subtitle.trim())
    assert.match(pack.version, /^\d+\.\d+\.\d+$/)
    assert.ok(wordArt.has(pack.coverId))
    assert.ok(pack.entries.length)
    assert.equal(new Set(pack.entries.map((e) => e.id)).size, pack.entries.length)
    for (const entry of pack.entries) {
      assert.match(entry.id, slug)
      assert.ok(entry.section.trim())
      assert.ok(byId.has(entry.wordId), entry.wordId)
      targets.add(entry.wordId)
    }
  }
  assert.deepEqual(targets, new Set(Object.keys(lessons)))

  const unit = packById.get('n4-verbs')!.entries
  const trip = packById.get('transit')!.entries
  assert.deepEqual(
    unit.slice(0, 3).map((e) => e.wordId),
    ['train-05', 'books-05', 'night-08'],
  )
  assert.deepEqual(
    trip.map((e) => e.wordId),
    ['train-04', 'train-05', 'train-16'],
  )
  assert.notEqual(unit[0].id, trip[1].id)
  assert.equal(lessons[unit[0].wordId].check, lessons[trip[1].wordId].check)
  assert.equal(trip[0].section, trip[1].section)
  assert.notEqual(trip[1].section, trip[2].section)
})

test('Scenes have a learning cue, a form, a contrast and resolvable dictionary references', () => {
  for (const [id, lesson] of Object.entries(lessons)) {
    for (const value of [lesson.scene, lesson.tip, lesson.forms, lesson.contrast]) {
      assert.ok(value.trim(), id)
    }
    assert.ok(lesson.forms.startsWith(byId.get(id)!.word + ' → '), id)
    assert.ok(lesson.related.length)
    assert.equal(new Set(lesson.related).size, lesson.related.length)
    for (const target of lesson.related) {
      assert.notEqual(target, id)
      const term = relatedWord(target)
      assert.ok(term, target)
      assert.equal(term.id, target)
      assert.ok(term.word && term.reading && term.zh && term.example && term.translation)
    }
  }
  assert.equal(relatedWord('train-04')?.word, '乗る')
  assert.equal(relatedWord('pair:board-exit-2')?.word, '降りる')
  assert.equal(relatedWord('pair:gather-crowd-2')?.word, '集める')
  assert.equal(relatedWord('pair:borrow-lend-2')?.word, '貸す')
  assert.equal(relatedWord('pair:board-exit-1'), undefined)
  assert.equal(relatedWord('開く'), undefined)
})

test('The three 開く senses stay separate, provisional and text-only', () => {
  const usages = lessons['train-04'].usages!
  assert.equal(new Set(usages.map((u) => u.id)).size, 3)
  assert.equal(new Set(usages.map((u) => u.zh)).size, 3)
  assert.deepEqual(usages.map((u) => u.reading).sort(), ['あく', 'あく', 'ひらく'])
  for (const u of usages) {
    assert.equal(u.word, '開く')
    assert.equal(u.status, '待审')
    assert.ok(u.example && u.translation)
    assert.equal(relatedWord(u.id), undefined)
    assert.deepEqual(Object.keys(u).sort(), [
      'example',
      'id',
      'reading',
      'status',
      'translation',
      'word',
      'zh',
    ])
  }
  assert.equal(usages.find((u) => u.example.includes('会議'))?.reading, 'ひらく')
  assert.equal(usages.find((u) => u.example === byId.get('cafe-03')!.example)?.reading, 'あく')
})

test('Each target has three distinct tasks. Checks and delayed texts stay separate from practice', () => {
  assert.equal(questions.length, Object.keys(lessons).length * 3)
  assert.equal(new Set(questions.map((q) => q.id)).size, questions.length)
  for (const q of questions) {
    assert.match(q.id, slug)
    assert.match(q.materialId, slug)
    assert.ok(Number.isSafeInteger(q.revision) && q.revision > 0)
    assert.ok(q.text.trim() && q.prompt.trim() && q.explanation.trim(), q.id)
    assert.ok(q.choices.length >= 2 && q.choices.every((c) => c.trim()))
    assert.equal(new Set(q.choices).size, q.choices.length, q.id)
    assert.ok(Number.isInteger(q.correct) && answer(q), q.id)
  }
  const used = new Set([
    ...words.map((w) => w.example),
    ...contrasts.flatMap((c) => [c.challenge.sentence, ...c.items.map((item) => item.example)]),
    ...reading.map((p) => p.text),
    ...listening.map((p) => p.text),
    ...Object.values(lessons).map((l) => l.guide.text),
  ])
  const materials = new Set(Object.values(lessons).map((l) => l.guide.materialId))
  for (const { check, delayed } of Object.values(lessons)) {
    for (const q of [check, delayed]) {
      assert.ok(!materials.has(q.materialId), q.materialId)
      assert.ok(!used.has(q.text), q.text)
      used.add(q.text)
      materials.add(q.materialId)
    }
  }
})

test('Pilot answer keys track the changed route, handover direction and organizer', () => {
  const route = lessons['train-05']
  assert.deepEqual([route.guide, route.check, route.delayed].map(answer), [
    'で／に',
    '港駅 · 公交车',
    '山川駅 · 地铁',
  ])
  for (const question of [route.check, route.delayed]) {
    const options = question.choices.map((choice) => choice.split(' · '))
    assert.equal(options.length, 4)
    assert.equal(new Set(options.map(([station]) => station)).size, 2)
    assert.equal(new Set(options.map(([, vehicle]) => vehicle)).size, 2)
  }
  const handover = lessons['books-05']
  assert.deepEqual([handover.guide, handover.check, handover.delayed].map(answer), [
    '返してください',
    '前台工作人员',
    '健太',
  ])
  const gathering = lessons['night-08']
  const original = contrasts.find((c) => c.id === gathering.guide.materialId)!.challenge
  assert.equal(gathering.guide.text, original.sentence)
  assert.equal(answer(gathering.guide), original.choices[original.correct])
  assert.equal(answer(gathering.check), '没有明说')
  assert.equal(answer(gathering.delayed), '引导人员')
})
