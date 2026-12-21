import catalog from './art/catalog.json' with { type: 'json' }
import singles from './art/singles.json' with { type: 'json' }

type Panel = {
  id: string
  alt: string
  location?: string
  focusX?: number
  focusY?: number
}

type SheetArt = Panel & { sheet: string; slot: number }
type Single = { alt: string; focusX: number; focusY: number; sha256: string; inputHash: string }
type WordArt = SheetArt | (Panel & { sheet?: never; slot: null })

// Preserve slot numbers when one painting needs rework. Its neighbours must not move.
export const sheetArt = new Map<string, SheetArt>()
for (const { sheet, panels } of catalog) {
  panels.forEach((panel: Panel | null, slot) => {
    if (panel) sheetArt.set(panel.id, { ...panel, sheet, slot })
  })
}

export function withSingles(entries: Record<string, Single>) {
  const index = new Map<string, WordArt>(sheetArt)
  for (const [id, { alt, focusX, focusY }] of Object.entries(entries)) {
    index.set(id, { id, alt, focusX, focusY, location: sheetArt.get(id)?.location, slot: null })
  }
  return index
}

export const wordArt = withSingles(singles)

export function panelPosition(slot: number) {
  return (slot % 3) * 50 + '% ' + Math.floor(slot / 3) * 100 + '%'
}
