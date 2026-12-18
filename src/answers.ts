/**
 * Fold width and kana differences only. Keep long vowels, small kana and
 * internal spaces significant. Call after IME composition has finished.
 */
export function normalizeAnswer(input: string): string {
  return input
    .normalize('NFKD')
    .trim()
    .replace(/[ァ-ヶヽヾ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .normalize('NFC')
}

export type RubyPart = { text: string; reading?: string }

/** Parse [電車|でんしゃ]に[乗|の]る into text nodes, never HTML. */
export function parseRuby(markup: string): RubyPart[] {
  const parts: RubyPart[] = []
  const pattern = /\[([^\[\]|\r\n]+)\|([^\[\]|\r\n]+)\]/gu
  let start = 0

  for (const match of markup.matchAll(pattern)) {
    if (match.index > start) parts.push({ text: markup.slice(start, match.index) })
    parts.push({ text: match[1]!, reading: match[2]! })
    start = match.index + match[0].length
  }
  // Leaving broken markup visible makes content mistakes easy to catch.
  if (start < markup.length) parts.push({ text: markup.slice(start) })
  return parts
}
