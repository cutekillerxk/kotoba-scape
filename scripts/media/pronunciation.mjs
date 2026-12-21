import { splitMora } from '../../src/phonetics.mjs'
import { isAudio } from './materials.mjs'
import { digest, ensure } from './storage.mjs'

const results = { pass: '通过', fix: '建议返工' }
const problems = {
  reading: '读音',
  length: '长短音',
  sokuon: '促音',
  accent: '音调',
  particle: '助词',
  pace: '语速',
  pause: '停顿',
  noise: '杂音',
  other: '其他',
}

const headword = (item) => item.kind === 'word' || item.kind === 'pair'

// A draft may repair a missing or invalid live clip. Resolve its own audition
// parameters, including the legacy defaults used by the inventory after promotion.
function clipOf(item) {
  if (!isAudio(item) || item.status === 'blocked') return null
  const draft = item.draft
  if (!draft && (!item.available || item.issues?.length)) return null
  const meta = draft ? draft.meta : item
  const hash = draft ? draft.hash : item.sha256
  if (!meta || !hash || !meta.kana || !item.text || !item.reading || !item.spoken) return null
  if (!Number.isFinite(meta.seconds) || meta.seconds <= 0) return null
  if (
    draft &&
    (meta.sha256 !== hash ||
      meta.text !== item.spoken ||
      (meta.source !== undefined && meta.source !== item.text) ||
      (meta.reading !== undefined && meta.reading !== item.reading))
  )
    return null
  const { speed = headword(item) ? 0.88 : 0.92, semitones = 0 } = meta
  if (
    !Number.isFinite(speed) ||
    speed < 0.75 ||
    speed > 1.15 ||
    !Number.isFinite(semitones) ||
    Math.abs(semitones) > 4
  )
    return null
  const { text, reading, spoken } = item
  return { text, reading, spoken, kana: meta.kana, hash, speed, semitones }
}

// Deliberately exclude the workflow status, title and storage path. Moving
// the reviewed bytes into the live folder does not invalidate the review.
function versionOf(item, clip = clipOf(item)) {
  return clip ? digest(JSON.stringify([item.id, clip])) : null
}

export function pronunciationInfo(item, data) {
  const version = versionOf(item)
  if (!version) return null
  const history = data.pronunciation?.[item.id] ?? []
  const reviews = history.filter((r) => r.version === version)
  const latest = reviews.at(-1) ?? null
  return {
    version,
    draft: !!item.draft,
    reviews,
    latest,
    archived: history.length - reviews.length,
    outcome: latest?.result ?? 'untested',
    accent: reviews.findLast((r) => r.accent != null)?.accent ?? null,
  }
}

function field(value, name, max) {
  if (value == null) return ''
  ensure(typeof value === 'string' && value.length <= max, name + '格式有误或超过 ' + max + ' 字')
  return value.trim()
}

// The caller owns the writer lock and checks the workspace revision. Record
// observations only. Reworking or approving the clip is a separate action.
export function recordPronunciation(item, data, req) {
  const clip = clipOf(item)
  ensure(clip, '只能评估可用的正式语音或候选语音')
  const version = versionOf(item, clip)
  ensure(req.version === version, '语音版本已变化，请刷新后重新试听')
  const { token, result, flags, accent = null } = req
  ensure(
    typeof token === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token),
    '质检提交编号有误',
  )
  const history = data.pronunciation ?? {}
  ensure(typeof history === 'object' && !Array.isArray(history), '发音记录格式有误，未覆盖原文件')
  ensure(
    !Object.values(history).some((list) => list.some((r) => r.token === token.toLowerCase())),
    '这次发音质检已提交，请勿重复提交',
  )
  const reviewer = field(req.reviewer, '审校人', 40)
  const note = field(req.note, '备注', 400)
  ensure(result === 'pass' || result === 'fix', '请选择有效的发音质检结果')
  ensure(
    Array.isArray(flags) &&
      flags.length <= Object.keys(problems).length &&
      flags.every((flag) => typeof flag === 'string' && Object.hasOwn(problems, flag)) &&
      new Set(flags).size === flags.length,
    '问题标记无效或重复',
  )
  if (result === 'pass') ensure(!flags.length, '通过时请清空问题标记')
  else ensure(flags.length && note, '建议返工时请选择问题并填写具体原因')
  if (accent !== null) {
    ensure(headword(item), '只可为词头标注音调')
    const count = splitMora(clip.reading).length
    ensure(
      count > 0 && Number.isSafeInteger(accent) && accent >= 0 && accent <= count,
      '音调核须为 0 到 ' + count + ' 之间的整数',
    )
  }
  const entry = {
    at: new Date().toISOString(),
    version,
    draft: !!item.draft,
    kind: item.kind,
    title: item.title,
    ...clip,
    seconds: item.draft ? item.draft.meta.seconds : item.seconds,
    reviewer,
    result,
    flags: flags.slice(),
    note,
    accent,
    token: token.toLowerCase(),
  }
  const reviews = (history[item.id] ??= [])
  reviews.push(entry)
  data.pronunciation = history
  return entry
}

export function pronunciationSummary(items, data) {
  const totals = { total: 0, untested: 0, pass: 0, fix: 0, reviews: 0, archived: 0, annotated: 0 }
  for (const item of items) {
    const info = item.pronunciation ?? (data && pronunciationInfo(item, data))
    if (!info) continue
    totals.total++
    totals[info.outcome]++
    totals.reviews += info.reviews.length
    totals.archived += info.archived
    if (info.accent != null) totals.annotated++
  }
  if (data) {
    // Missing clips or removed words can still have reviews in the export.
    const all = Object.values(data.pronunciation ?? {}).reduce((n, list) => n + list.length, 0)
    totals.archived = all - totals.reviews
  }
  return totals
}

function cell(x) {
  const s = String(x ?? '')
  const formula = typeof x === 'string' && /^\s*[=+@\-＝＋＠－\t\r\n]/u.test(s)
  return '"' + (formula ? "'" : '') + s.replaceAll('"', '""') + '"'
}

export function pronunciationCSV(items, data) {
  const current = new Map(items.map((i) => [i.id, versionOf(i)]))
  const rows = [
    [
      '素材编号',
      '标题',
      '原文',
      '读音',
      '合成文本',
      '合成假名',
      '文件摘要',
      '语速',
      '音高调整（半音）',
      '时长（秒）',
      '版本',
      '版本状态',
      '受测来源',
      '时间',
      '审校人',
      '本次音调核',
      '结论',
      '问题标记',
      '备注',
      '提交编号',
    ],
  ]
  for (const [id, history] of Object.entries(data.pronunciation ?? {})) {
    for (const r of history) {
      rows.push([
        id,
        r.title,
        r.text,
        r.reading,
        r.spoken,
        r.kana,
        r.hash,
        r.speed,
        r.semitones,
        r.seconds,
        r.version,
        current.get(id) === r.version ? '当前' : '历史',
        r.draft ? '候选语音' : '正式语音',
        r.at,
        r.reviewer,
        r.accent,
        results[r.result],
        r.flags.map((f) => problems[f]).join(' / '),
        r.note,
        r.token,
      ])
    }
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
