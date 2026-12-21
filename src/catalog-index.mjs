// A layout is shared by the learner and Studio. It contains no audio or progress.
// IDs are also used as filenames. Keep "-ex" free for example recordings.
export function validId(id) {
  return (
    typeof id === 'string' &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) &&
    !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]|constructor)$/.test(id)
  )
}

export function validWordId(id) {
  return validId(id) && id.includes('-') && !id.endsWith('-ex')
}

export function indexCatalog(catalog, words) {
  const scenes = new Map()
  const positions = new Map()
  const errors = []
  const groups = new Set()
  const slots = new Set()
  const ids = new Set()
  const named = (s) => typeof s === 'string' && s.trim().length
  const sceneRows = Array.isArray(catalog?.scenes) ? catalog.scenes : []
  const groupRows = Array.isArray(catalog?.groups) ? catalog.groups : []
  if (!sceneRows.length || !groupRows.length) errors.push('场景与词组目录均不能为空')
  for (const row of sceneRows) {
    if (!validId(row?.id) || scenes.has(row.id) || !named(row.zh) || !named(row.ja)) {
      errors.push('场景标识或名称无效或重复 ' + row?.id)
      continue
    }
    // A slot is an optional reference to the original 3 × 2 scene atlas.
    // New scenes can start with text alone, in any position in the catalog.
    const slot = row.slot
    if (slot != null) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= 6 || slots.has(slot)) {
        errors.push('场景图格无效或重复 ' + row.id)
        continue
      }
      slots.add(slot)
    }
    scenes.set(row.id, row)
  }
  for (const word of words) {
    if (!validWordId(word?.id) || !scenes.has(word.scene) || ids.has(word.id)) {
      errors.push('词条 ID 或场景无效或重复 ' + word?.id)
      continue
    }
    ids.add(word.id)
  }
  groupRows.forEach((row, group) => {
    if (
      !validId(row?.id) ||
      groups.has(row.id) ||
      !named(row.title) ||
      !Array.isArray(row.words) ||
      !row.words.length
    ) {
      errors.push('词组无效、重复或为空 ' + row?.id)
      return
    }
    groups.add(row.id)
    row.words.forEach((id, index) => {
      if (!ids.has(id) || positions.has(id)) errors.push('基础目录词条无效或重复 ' + id)
      else positions.set(id, { group, index })
    })
  })
  // Exactly one canonical return location per word in the original library.
  // Learning packs may independently reference the same word many times.
  for (const id of ids) if (!positions.has(id)) errors.push('词条缺少基础目录位置 ' + id)
  return { scenes, positions, errors }
}
