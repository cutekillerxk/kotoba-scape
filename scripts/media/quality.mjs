import { digest, ensure } from './storage.mjs'

const results = { clear: '清晰', context: '需语境', miss: '误认或看不出' }
const problems = {
  subject: '主体不清',
  direction: '动作或方向',
  anatomy: '人体或道具',
  crop: '裁切遮挡',
  text: '文字或标志',
  style: '画风不一致',
  other: '其他',
}

// A candidate and the single image it becomes have the same visible version.
// Attribution, prompt edits and workflow status do not change what people see.
function versionOf(item) {
  if (item.kind !== 'art') return null
  const draft = item.draft
  if (!draft && (!item.available || item.issues?.length || item.status === 'blocked')) return null
  const hash = draft ? draft.hash : item.sha256
  const focus = draft ? draft.meta : item
  const slot = draft ? null : item.slot
  if (!hash || !focus || !item.inputHash) return null
  return digest(
    JSON.stringify([item.id, item.inputHash, hash, slot, focus.focusX ?? 50, focus.focusY ?? 50]),
  )
}

function needsFix(review) {
  return review.result === 'miss' || review.flags.length > 0
}

export function qualityInfo(item, data) {
  const version = versionOf(item)
  if (!version) return null
  const history = data.quality?.[item.id] ?? []
  const reviews = history.filter((entry) => entry.version === version)
  let outcome = 'untested'
  if (reviews.some(needsFix)) outcome = 'fix'
  else if (reviews.some((entry) => entry.result === 'context')) outcome = 'context'
  else if (reviews.length) outcome = 'clear'
  return {
    version,
    draft: !!item.draft,
    reviews,
    archived: history.length - reviews.length,
    latest: reviews.at(-1) ?? null,
    outcome,
  }
}

function field(value, name, max) {
  if (value == null) return ''
  ensure(typeof value === 'string' && value.length <= max, name + '格式有误或超过 ' + max + ' 字')
  return value.trim()
}

// Called under the same revision check and exclusive lock as the production
// queue. A review alone must never approve, discard or replace an image.
export function recordQuality(item, data, req) {
  const info = qualityInfo(item, data)
  ensure(info, '只能评估可用的独立词图或候选图')
  ensure(req.version === info.version, '插画版本已变化，请刷新后重新辨图')
  const { mode = 'blind', token } = req
  ensure(mode === 'blind' || mode === 'review', '未知的质检方式')
  ensure(
    typeof token === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token),
    '质检提交编号有误',
  )
  const history = data.quality ?? {}
  ensure(typeof history === 'object' && !Array.isArray(history), '质检记录格式有误，未覆盖原文件')
  ensure(
    !Object.values(history).some((list) => list.some((r) => r.token === token.toLowerCase())),
    '这次质检已提交，请勿重复提交',
  )
  const guess = field(req.guess, '第一印象', 120)
  ensure(guess, '请先填写第一印象，无法辨认时可写“看不出”')
  const { result, flags } = req
  ensure(typeof result === 'string' && Object.hasOwn(results, result), '请选择有效的辨认结果')
  ensure(
    Array.isArray(flags) &&
      flags.length <= Object.keys(problems).length &&
      flags.every((flag) => typeof flag === 'string' && Object.hasOwn(problems, flag)) &&
      new Set(flags).size === flags.length,
    '问题标记无效或重复',
  )
  const entry = {
    at: new Date().toISOString(),
    version: info.version,
    draft: info.draft,
    mode,
    title: item.title,
    meaning: item.meaning,
    reviewer: field(req.reviewer, '审校人', 40),
    guess,
    result,
    flags: flags.slice(),
    note: field(req.note, '备注', 400),
    token: token.toLowerCase(),
  }
  const reviews = (history[item.id] ??= [])
  reviews.push(entry)
  data.quality = history
  return entry
}

export function qualitySummary(items, data) {
  const totals = { total: 0, untested: 0, clear: 0, context: 0, fix: 0, reviews: 0, archived: 0 }
  for (const item of items) {
    const quality = item.quality ?? (data && qualityInfo(item, data))
    if (!quality) continue
    totals.total++
    totals[quality.outcome]++
    totals.reviews += quality.reviews.length
    totals.archived += quality.archived
  }
  // A temporarily unavailable or deleted illustration may still have a history.
  if (data)
    totals.archived =
      Object.values(data.quality ?? {}).reduce((n, list) => n + list.length, 0) - totals.reviews
  return totals
}

function cell(x) {
  const s = String(x ?? '')
  const guarded = /^\s*[=+@\-＝＋＠－\t\r\n]/u.test(s) ? "'" + s : s
  return '"' + guarded.replaceAll('"', '""') + '"'
}

export function qualityCSV(items, data) {
  const current = new Map(items.map((i) => [i.id, versionOf(i)]))
  const header = [
    '素材编号',
    '词头',
    '中文义项',
    '版本',
    '版本状态',
    '受测来源',
    '方式',
    '时间',
    '审校人',
    '第一印象',
    '辨认结果',
    '问题标记',
    '本次结论',
    '备注',
    '提交编号',
  ]
  const rows = [header]
  for (const [id, history] of Object.entries(data.quality ?? {})) {
    for (const review of history) {
      rows.push([
        id,
        review.title,
        review.meaning,
        review.version,
        current.get(id) === review.version ? '当前' : '历史',
        review.draft ? '候选图' : '正式图',
        review.mode === 'review' ? '单图复核' : '盲测',
        review.at,
        review.reviewer,
        review.guess,
        results[review.result],
        review.flags.map((flag) => problems[flag]).join(' / '),
        needsFix(review) ? '需修正' : results[review.result],
        review.note,
        review.token,
      ])
    }
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
