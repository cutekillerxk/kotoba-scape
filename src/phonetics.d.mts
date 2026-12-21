export function splitMora(reading: string): string[]
export function moraKind(unit: string): string
export function accentPattern(
  count: number,
  accent: number | null,
): { type: string; levels: ('高' | '低')[]; hint: string } | null
export type ReferenceEntry = { word: string; reading: string; moras: number; accent: number | null }
export function referenceFor(
  entry: ReferenceEntry | undefined,
  word: string,
  reading: string,
): number | null
