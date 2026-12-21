import source from './words.json' with { type: 'json' }
import catalog from './catalog.json' with { type: 'json' }
import { indexCatalog } from './catalog-index.mjs'
import type { Word } from './quiz.ts'
import type { Skill } from './memory.ts'

export const words: Word[] = source
const layout = indexCatalog(catalog, words)
if (layout.errors.length) throw new Error(layout.errors.join('\n'))
export const scenes = [...layout.scenes.values()].map(({ id, zh, ja }) => [id, zh, ja] as const)
export const sceneSlot = (id: string) => layout.scenes.get(id)?.slot
export const locateWord = (id: string) => layout.positions.get(id)
export const byId = new Map(words.map((w) => [w.id, w]))
export const ids = words.map((w) => w.id)
export const skills: Record<Skill, string> = { meaning: '认义', reading: '读音', listening: '听辨' }
export const groupIds = catalog.groups.map((group) => group.id)
export const groups = catalog.groups.map((group) => group.title)
export const groupWords = (n: number) => (catalog.groups[n]?.words ?? []).map((id) => byId.get(id)!)
export const sceneWords = (s: string) => words.filter((w) => w.scene === s)
export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function sceneNo(s: string) {
  return scenes.findIndex((a) => a[0] === s)
}
export function rate(correct: number, total: number) {
  return total ? Math.round((correct * 100) / total) + '%' : '—'
}
