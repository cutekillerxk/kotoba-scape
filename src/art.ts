import catalog from './art/catalog.json' with { type: 'json' }

type Panel = {
  id: string
  alt: string
  location?: string
  focusX?: number
  focusY?: number
}

type WordArt = Panel & { sheet: string; slot: number }

// Preserve slot numbers when one painting needs rework. Its neighbours must not move.
export const wordArt = new Map<string, WordArt>()
for (const { sheet, panels } of catalog) {
  panels.forEach((panel: Panel | null, slot) => {
    if (panel) wordArt.set(panel.id, { ...panel, sheet, slot })
  })
}

export function panelPosition(slot: number) {
  return (slot % 3) * 50 + '% ' + Math.floor(slot / 3) * 100 + '%'
}
