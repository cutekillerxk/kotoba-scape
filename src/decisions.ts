import decisions from './decisions.json' with { type: 'json' }
import singles from './art/singles.json' with { type: 'json' }
import catalog from './art/catalog.json' with { type: 'json' }
import { wordArt } from './art.ts'

// The public check in scripts/media/decisions.mjs verifies the actual PNG,
// source text and full Studio fingerprint. Check the selected crop again here
// so a different sheet slot or single-image override cannot inherit a badge.
type Decision = {
  kind: string
  id: string
  version: { fingerprint: string; sha256: string; inputHash: string }
  usage: { target: string; slot: number | null; focusX: number; focusY: number }
}
const rows: Decision[] = decisions
const images: Record<string, { sha256: string; inputHash: string }> = singles

/** Production review only. Does not imply semantic or language review. */
export function publishedArt(wordId: string): boolean {
  const art = wordArt.get(wordId)
  if (!art) return false
  const row = rows.find((r) => r.id === 'art:' + wordId)
  if (row?.kind !== 'art-production' || row.usage.target !== 'word-card') return false
  const { usage, version } = row
  if (
    usage.slot !== art.slot ||
    usage.focusX !== (art.focusX ?? 50) ||
    usage.focusY !== (art.focusY ?? 50)
  )
    return false
  if (art.slot === null) {
    const image = images[wordId]
    return image?.sha256 === version.sha256 && image.inputHash === version.inputHash
  }
  return catalog.some((sheet) => sheet.sheet === art.sheet && sheet.sha256 === version.sha256)
}
