// Kana and Open JTalk pronunciation strings. Small glide/vowel kana share
// a beat with the preceding base. The nasal, geminate and ー each take a beat.
const joining = /^[ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]$/u
export function splitMora(reading) {
  const units = []
  let join = false
  for (const c of reading.normalize('NFKC')) {
    if (!/[ぁ-ゖァ-ヺー]/u.test(c)) {
      join = false
      continue
    }
    if (join && joining.test(c)) units[units.length - 1] += c
    else units.push(c)
    join = !/[んンっッー]/u.test(c) && !joining.test(c)
  }
  return units
}

export function moraKind(unit) {
  if (unit === 'ー') return '长音'
  if (/[っッ]/u.test(unit)) return '促音'
  if (/[んン]/u.test(unit)) return '拨音'
  if (/[ゃゅょャュョ]/u.test(unit)) return '拗音'
  return unit.length > 1 ? '合写' : ''
}

// A schematic Tokyo-style isolated-word pattern, not a time-aligned F0 trace.
// Omit the following particle; its pitch matters for a word-final nucleus.
export function accentPattern(count, accent) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isInteger(accent) ||
    accent < 0 ||
    accent > count
  )
    return null
  const type =
    accent === 0 ? '平板型' : accent === 1 ? '头高型' : accent === count ? '尾高型' : '中高型'
  const levels = Array.from({ length: count }, (_, index) => {
    const high = accent === 1 ? index === 0 : index > 0 && (accent === 0 || index < accent)
    return high ? '高' : '低'
  })
  const hint =
    accent === 0 ? '无下降核' : accent === count ? '末拍后下降' : '第 ' + accent + ' 拍后下降'
  return { type, levels, hint }
}
export function referenceFor(entry, word, reading) {
  const n = splitMora(reading).length
  return entry &&
    entry.word === word &&
    entry.reading === reading &&
    entry.moras === n &&
    accentPattern(n, entry.accent)
    ? entry.accent
    : null
}
