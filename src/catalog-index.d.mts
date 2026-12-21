export type CatalogScene = { id: string; zh: string; ja: string; slot?: number | null }
export type CatalogGroup = { id: string; title: string; words: string[] }
export function validId(id: unknown): id is string
export function validWordId(id: unknown): id is string
export function indexCatalog(
  catalog: { scenes: CatalogScene[]; groups: CatalogGroup[] },
  words: { id: string; scene: string }[],
): {
  scenes: Map<string, CatalogScene>
  positions: Map<string, { group: number; index: number }>
  errors: string[]
}
