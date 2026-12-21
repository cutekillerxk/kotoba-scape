import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { scan } from './inventory.mjs'
import { qualityInfo } from './quality.mjs'
import { digest, encoded, ensure, promote, save } from './storage.mjs'

// Resolve the entry from the server's scan, never from a client file or slot.
function manifest(root, item) {
  const single = item.slot === null
  const file = single ? 'src/art/singles.json' : 'src/art/catalog.json'
  const bytes = readFileSync(join(root, file))
  const index = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/u, ''))
  let panel
  if (single) {
    panel = index[item.key]
    ensure(panel?.sha256 === item.sha256, '单图索引已变化，请刷新')
  } else {
    const sheets = index.filter((row) => 'src/art/' + row?.sheet + '.png' === item.file)
    panel = sheets[0]?.panels?.[item.slot]
    ensure(
      sheets.length === 1 && sheets[0].sha256 === item.sha256 && panel?.id === item.key,
      '图集或格位已变化，请刷新',
    )
  }
  ensure(
    (panel.focusX ?? 50) === item.focusX && (panel.focusY ?? 50) === item.focusY,
    '裁切焦点已变化，请刷新',
  )
  return { file, index, panel, original: digest(bytes) }
}

// Called while the workflow holds the writer lock. A candidate only needs one
// state write. For published art the manifest and the new status commit together.
export function updateFocus(root, req, data, { item, record, current }, inventory) {
  const info = qualityInfo(current, data)
  ensure(
    info && (info.draft || ['review', 'approved'].includes(current.status)),
    '仅可调整待审或已通过的词图及可用候选图',
  )
  ensure(req.qualityVersion === info.version, '插画版本已变化，请刷新后再调整')
  const { focusX, focusY } = req
  ensure(
    [focusX, focusY].every((n) => Number.isFinite(n) && n >= 0 && n <= 100),
    '横纵焦点都需要填写 0 到 100 的数值',
  )
  const original = current.draft?.meta ?? item
  const x = original.focusX ?? 50
  const y = original.focusY ?? 50
  ensure(x !== focusX || y !== focusY, '裁切焦点没有变化')
  const event = {
    type: 'focus',
    at: new Date().toISOString(),
    reason:
      (info.draft ? '候选图' : '正式图') + `焦点从（${x}，${y}）调整为（${focusX}，${focusY}）`,
    qualityVersion: info.version,
    hash: current.draft?.hash ?? item.sha256,
  }

  if (info.draft) {
    Object.assign(record.draft.meta, { focusX, focusY })
    record.events.push({ ...event, fingerprint: item.fingerprint })
    return save(root, data)
  }

  const source = manifest(root, item)
  Object.assign(source.panel, { focusX, focusY })
  return promote(root, [[source.file, encoded(source.index)]], (backups) => {
    ensure(backups[0].before === source.original, '索引已被修改，已撤销此次调整')
    const after = scan(root)
    const actual = after.items.find((row) => row.id === item.id)
    // Only the target's focus and fingerprint may differ in a fresh scan.
    const expected = inventory.items.map((row) =>
      row.id === item.id ? { ...row, focusX, focusY, fingerprint: actual?.fingerprint } : row,
    )
    ensure(
      actual?.available &&
        !actual.issues.length &&
        actual.fingerprint !== item.fingerprint &&
        isDeepStrictEqual(after.items, expected) &&
        isDeepStrictEqual(after.errors, inventory.errors),
      '焦点或其他素材复核失败，已撤销此次调整',
    )
    record.events.push({ ...event, fingerprint: actual.fingerprint, backups })
    Object.assign(record, { status: 'review', fingerprint: actual.fingerprint })
    return data
  })
}
