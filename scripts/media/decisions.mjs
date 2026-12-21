import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { validWordId } from '../../src/catalog-index.mjs'
import { scan } from './inventory.mjs'
import { atomic, encoded, ensure, exclusive, json, state, work } from './storage.mjs'

const file = (root) => join(root, 'src/decisions.json')
const artId = (id) => typeof id === 'string' && id.startsWith('art:') && validWordId(id.slice(4))
const sha = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const focus = (n) => Number.isFinite(n) && n >= 0 && n <= 100
const exact = (x, fields) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === fields.length &&
  fields.every((k) => Object.hasOwn(x, k))

// Public output contains only a production approval for one word-card crop.
// Never project an event or a Studio record into a public file.
function decision(item) {
  ensure(item?.kind === 'art' && item.available && !item.issues.length, '插画文件或索引不匹配')
  return {
    kind: 'art-production',
    id: item.id,
    version: { fingerprint: item.fingerprint, sha256: item.sha256, inputHash: item.inputHash },
    usage: { target: 'word-card', slot: item.slot, focusX: item.focusX, focusY: item.focusY },
  }
}

function read(root) {
  const rows = json(file(root))
  ensure(Array.isArray(rows), '公开决定清单无效')
  const ids = new Set()
  for (const row of rows) {
    ensure(
      exact(row, ['kind', 'id', 'version', 'usage']) &&
        row.kind === 'art-production' &&
        artId(row.id) &&
        !ids.has(row.id) &&
        exact(row.version, ['fingerprint', 'sha256', 'inputHash']) &&
        Object.values(row.version).every(sha) &&
        exact(row.usage, ['target', 'slot', 'focusX', 'focusY']) &&
        row.usage.target === 'word-card' &&
        (row.usage.slot === null ||
          (Number.isInteger(row.usage.slot) && row.usage.slot >= 0 && row.usage.slot < 6)) &&
        focus(row.usage.focusX) &&
        focus(row.usage.focusY),
      '公开决定字段、用途或标识无效',
    )
    ids.add(row.id)
  }
  return rows
}

function inventory(root) {
  const { items, errors } = scan(root)
  ensure(!errors.length, '素材索引异常，请运行 npm run media:check')
  return new Map(items.map((item) => [item.id, item]))
}

function verify(rows, items) {
  for (const row of rows) {
    ensure(
      isDeepStrictEqual(row, decision(items.get(row.id))),
      row.id + ' 制作决定已过期，请重新审校并发布，或先撤回',
    )
  }
}

// A clean checkout has no private ledger. Validate public versions against
// file bytes and current usage without accessing the producer's workspace.
export function checkDecisions(root) {
  const rows = read(root)
  verify(rows, inventory(root))
  return rows.length
}

export function updateDecision(root, operation, id) {
  ensure(
    ['publish', 'withdraw'].includes(operation) && artId(id),
    '请指定 publish 或 withdraw 和有效的插画 ID',
  )
  // Recovery belongs to Studio. A publication command never modifies its ledger.
  ensure(!existsSync(join(work(root), 'pending.json')), '请先在工作台恢复未完成的写入')
  return exclusive(root, () => {
    const current = existsSync(file(root)) ? read(root) : []
    const rows = current.filter((row) => row.id !== id)
    if (operation === 'withdraw') {
      // Removal must remain possible when the source image is stale or missing.
      ensure(rows.length < current.length, '该插画没有公开制作决定')
    } else {
      const items = inventory(root)
      const row = decision(items.get(id))
      const record = state(root).records[id]
      const accepted = record?.events?.findLast((e) => e.type === 'approve' || e.type === 'apply')
      ensure(
        record?.status === 'approved' &&
          !record.draft &&
          record.fingerprint === row.version.fingerprint &&
          accepted?.fingerprint === row.version.fingerprint &&
          accepted.hash === row.version.sha256,
        '本机没有与当前插画版本匹配的正式制作审批',
      )
      verify(rows, items)
      rows.push(row)
      rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }
    if (!isDeepStrictEqual(current, rows)) atomic(file(root), encoded(rows))
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const [op, id, ...extra] = process.argv.slice(2)
  try {
    if (op === 'check' && id === undefined)
      console.log('已核对公开插画制作决定 ' + checkDecisions(root) + ' 项')
    else {
      ensure(!extra.length, '每次只操作一条制作决定')
      updateDecision(root, op, id)
      console.log((op === 'publish' ? '本地清单已收录 ' : '本地清单已撤回 ') + id)
    }
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
