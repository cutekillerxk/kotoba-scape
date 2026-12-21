import test from 'node:test'
import assert from 'node:assert/strict'
import { splitMora, accentPattern, moraKind, referenceFor } from '../src/phonetics.mjs'
import { analyse, stablePitch } from '../studio/acoustics.mjs'
import { scan } from '../scripts/media/inventory.mjs'
import references from '../src/accent-reference.json' with { type: 'json' }
test('Japanese beats retain script and separate the nasal, long sound and geminate', () => {
  for (const [word, s] of Object.entries({
    でんしゃ: 'で ん しゃ',
    きゅうこう: 'きゅ う こ う',
    ｺｰﾋｰ: 'コ ー ヒ ー',
    しゅっぱつ: 'しゅ っ ぱ つ',
    'オジーサン。': 'オ ジ ー サ ン',
    おじいさん: 'お じ い さ ん',
    ティッシュ: 'ティ ッ シュ',
    'チョコ、ケーキ': 'チョ コ ケ ー キ',
    おじさん: 'お じ さ ん',
  }))
    assert.equal(splitMora(word).join(' '), s)
  assert.deepEqual(['ン', 'ん', 'っ', 'ー', 'きゅ'].map(moraKind), [
    '拨音',
    '拨音',
    '促音',
    '长音',
    '拗音',
  ])
})
test('Tokyo-style diagram preserves final-accent ambiguity and rejects stale hints', () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => accentPattern(3, n).levels.join('')),
    ['低高高', '高低低', '低高低', '低高高'],
  )
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => accentPattern(3, n).type),
    ['平板型', '头高型', '中高型', '尾高型'],
  )
  for (const invalid of [null, undefined, -1, 4, 1.5, '0'])
    assert.equal(accentPattern(3, invalid), null)
  assert.equal(referenceFor(references.entries['word:train-01'], '電車', 'でんしゃ'), 0)
  assert.equal(referenceFor(references.entries['word:train-01'], '電車', 'でんさ'), null)
  assert.equal(referenceFor(references.entries['word:train-01'], '別', 'でんしゃ'), null)
})
test('Spelled and spoken beats match for every clip, and word references match their readings', () => {
  const sources = scan().items.filter((i) => i.kana)
  for (const i of sources) {
    const count = splitMora(i.reading).length
    assert.ok(count > 0)
    assert.equal(count, splitMora(i.kana).length, i.id)
    if (i.kind === 'word' || i.kind === 'pair') {
      const e = references.entries[i.id]
      assert.equal(e.spoken, i.spoken, i.id)
      assert.equal(e.moras, count)
      assert.equal(referenceFor(e, i.text, i.reading), e.accent)
    }
  }
})
test('Estimated pitch follows known tones, leaving quiet and noisy frames blank', () => {
  for (const rate of [24000, 44100, 48000]) {
    const tone = Float32Array.from({ length: rate }, (_, i) =>
      i < rate * 0.45
        ? 0.4 * Math.sin((2 * Math.PI * 190 * i) / rate)
        : i > rate * 0.55
          ? 0.4 * Math.sin((2 * Math.PI * 330 * i) / rate)
          : 0,
    )
    const { duration, pitch, peaks } = analyse(tone, rate)
    assert.equal(duration, 1)
    assert.ok(Math.abs(Math.max(...peaks) - 0.4) < 0.001)
    for (const p of pitch) {
      if (p.time < 0.42) assert.ok(Math.abs(p.hz - 190) <= 2)
      if (p.time > 0.58) assert.ok(Math.abs(p.hz - 330) <= 2)
      if (Math.abs(p.time - 0.5) < 0.025) assert.equal(p.hz, null)
    }
  }
  let seed = 4
  const noise = Float32Array.from(
    { length: 24000 },
    () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5,
  )
  assert.ok(analyse(noise, 24000).pitch.every((p) => p.hz === null))
  assert.throws(() => analyse([], 24000))
})
test('Pitch traces leave isolated frames and sudden octave errors unconnected', () => {
  const frames = [null, 209, 210, 216, 435, 220, 219, 220, null, 279, 88, null, 330, 329].map(
    (hz, time) => ({ time, hz }),
  )
  const filtered = stablePitch(frames)
  assert.deepEqual(
    filtered.map((p) => p.hz),
    [null, 209, 210, 216, null, 220, 219, 220, null, null, null, null, null, null],
  )
  assert.deepEqual(
    filtered.map((p) => p.time),
    Array.from({ length: frames.length }, (_, n) => n),
  )
})
