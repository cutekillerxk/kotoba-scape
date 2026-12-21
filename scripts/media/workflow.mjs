import { randomUUID } from 'node:crypto'
import { updateFocus } from './focus.mjs'
import { qualityInfo, qualitySummary, recordQuality } from './quality.mjs'
import { pronunciationInfo, pronunciationSummary, recordPronunciation } from './pronunciation.mjs'
import { scan } from './inventory.mjs'
import { artPrompt, candidateFiles, isAudio, synthesize, validatePNG } from './materials.mjs'
import {
  ensure,
  exclusive,
  lockRenderer,
  loadBlob,
  promote,
  remember,
  save,
  state,
} from './storage.mjs'

const text = (v, n = 500) => {
  if (v == null) return ''
  ensure(typeof v === 'string' && v.trim().length <= n, '内容过长或格式有误')
  return v.trim()
}
function number(v, max = 1e6) {
  if (v == null || v === '') return null
  ensure(Number.isFinite(v) && v >= 0 && v <= max, '请填写有效的非负数')
  return v
}
function addEvent(record, type, info = {}) {
  record.events.push({ type, at: new Date().toISOString(), ...info })
}

function describe(root, item, record) {
  const events = record?.events ?? []
  let status = item.available ? 'review' : 'missing'
  if (record) status = record.fingerprint !== item.fingerprint ? 'stale' : record.status
  const draft = record?.draft
  const issues = [...item.issues]
  if (draft && status === 'candidate') {
    try {
      loadBlob(root, draft.hash)
    } catch {
      issues.push('暂存文件缺失或损坏，请重新制作')
      status = 'blocked'
    }
  } else if (issues.length && !['queued', 'rework', 'failed'].includes(status)) status = 'blocked'
  const last = events.at(-1)
  const note = record?.note ?? ''
  const approved = status === 'approved'
  const decision = approved ? events.findLast((e) => ['approve', 'apply'].includes(e.type)) : null
  return {
    ...item,
    issues,
    status,
    note,
    events,
    updated: last?.at ?? null,
    reviewer: decision?.reviewer ?? null,
    costCny: decision?.costCny ?? null,
    minutes: decision?.minutes ?? null,
    attempts: decision ? decision.attempts : item.attempts,
    savedPrompt: item.prompt || undefined,
    requestedSpeed: record?.speed ?? null,
    requestedSemitones: record?.semitones ?? null,
    prompt: item.kind === 'art' ? artPrompt(item, note) : undefined,
    draft: status === 'candidate' ? draft : undefined,
    failure: status === 'failed' ? last.message : undefined,
  }
}

function summary(items) {
  const counts = {},
    approved = items.filter((i) => i.status === 'approved')
  for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1
  function mean(field, fn = (n) => n) {
    const values = approved
      .map((a) => a[field])
      .filter(Number.isFinite)
      .map(fn)
    return {
      n: values.length,
      value: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    }
  }
  return {
    counts,
    total: items.length,
    available: items.filter((i) => i.available).length,
    issues: items.filter((i) => i.issues.length).length,
    approved: approved.length,
    costCny: mean('costCny'),
    minutes: mean('minutes'),
    reworkRate: mean('attempts', (n) => Number(n > 1)),
  }
}

export function snapshot(root) {
  const { items: raw, errors } = scan(root)
  const data = state(root)
  const items = raw.map((item) => {
    const row = describe(root, item, data.records[item.id])
    if (isAudio(row)) row.pronunciation = pronunciationInfo(row, data)
    if (row.kind === 'art') row.quality = qualityInfo(row, data)
    return row
  })
  const known = new Set(items.map((i) => i.id))
  for (const id of Object.keys(data.records))
    if (!known.has(id)) errors.push('找不到历史记录对应的素材 ' + id)
  return {
    revision: data.revision,
    summary: {
      ...summary(items),
      quality: qualitySummary(items, data),
      pronunciation: pronunciationSummary(items, data),
    },
    qualityHistory: data.quality ?? {},
    pronunciationHistory: data.pronunciation ?? {},
    items,
    errors,
  }
}

function select(root, req) {
  const data = state(root)
  ensure(req.revision === data.revision, '任务已更新，请刷新后重试')
  const inventory = scan(root)
  const all = inventory.items
  const entries = req.items
  ensure(Array.isArray(entries) && entries.length && entries.length <= all.length, '请选择素材')
  ensure(new Set(entries.map((x) => x.id)).size === entries.length, '重复的任务')
  const selection = entries.map(({ id, fingerprint }) => {
    const item = all.find((x) => x.id === id)
    ensure(item && item.fingerprint === fingerprint, '素材已变化，请刷新后重新核对')
    const record = data.records[id] ?? { events: [] }
    if (!['quality', 'pronunciation'].includes(req.action)) data.records[id] = record
    const current = describe(root, item, record.fingerprint ? record : null)
    return { item, record, current }
  })
  return { data, selection, inventory }
}

function queue({ item, record, current }, reason, speed, semitones) {
  ensure(item.kind !== 'scene', '场景图可逐格复核，返工时请维护原图集')
  ensure(!['candidate', 'queued'].includes(current.status), '请先处理已有候选或队列')
  const note = reason || record.note || ''
  if (item.available && !['stale', 'blocked', 'failed'].includes(current.status))
    ensure(note, '重新制作已有素材需要说明原因')
  if (speed != null)
    ensure(Number.isFinite(speed) && speed >= 0.75 && speed <= 1.15, '语速超出可选范围')
  if (semitones != null)
    ensure(Number.isFinite(semitones) && Math.abs(semitones) <= 4, '音高超出可选范围')
  if (current.status !== 'failed')
    record.beforeQueue = {
      status: current.status,
      note: record.note ?? '',
      fingerprint: record.fingerprint ?? item.fingerprint,
    }
  Object.assign(record, {
    speed: isAudio(item) ? (speed ?? item.speed ?? (item.kind === 'example' ? 1 : null)) : null,
    semitones: isAudio(item) ? (semitones ?? item.semitones ?? 0) : null,
    fingerprint: item.fingerprint,
    status: 'queued',
    note,
    runId: randomUUID(),
  })
  delete record.draft
  addEvent(record, 'queued', {
    reason: note,
    speed: record.speed,
    semitones: record.semitones,
    fingerprint: item.fingerprint,
  })
}

function stage(root, item, record, bytes, meta) {
  record.fingerprint = item.fingerprint
  record.status = 'candidate'
  record.draft = { hash: remember(root, bytes), meta }
  addEvent(record, 'candidate', { hash: record.draft.hash, fingerprint: item.fingerprint })
}

// No history is accepted on the client's authority. Look up each source again
// under the write lock, bind the decision to that exact material revision.
export function action(root, req) {
  return exclusive(root, () => {
    const { data, selection, inventory } = select(root, req)
    const { item, record, current } = selection[0]
    const note = text(req.note)
    ensure(req.action === 'queue' || selection.length === 1, '请逐项复核')
    if (req.action === 'focus') return updateFocus(root, req, data, selection[0], inventory)
    if (req.action === 'pronunciation') {
      recordPronunciation(current, data, req)
    } else if (req.action === 'quality') {
      recordQuality(current, data, req)
    } else if (req.action === 'queue') {
      for (const row of selection) queue(row, note, req.speed, req.semitones)
    } else if (req.action === 'cancel') {
      ensure(['queued', 'failed'].includes(current.status), '此任务不在队列中')
      Object.assign(
        record,
        record.beforeQueue ?? { status: item.available ? 'review' : 'missing', note: '' },
      )
      delete record.beforeQueue
      delete record.speed
      delete record.semitones
      addEvent(record, 'cancel', { fingerprint: item.fingerprint })
    } else if (req.action === 'import') {
      ensure(item.kind === 'art' && current.status === 'queued', '请先将词图加入制作队列')
      ensure(req.confirm === true, '请确认图片来源和使用许可')
      const alt = text(req.alt, 180)
      ensure(alt, '需要填写画面说明')
      const prompt = text(req.prompt, 4000) || current.prompt
      ensure(typeof req.png === 'string' && req.png.length <= 8388608, 'PNG 最大 6 MiB')
      const bytes = Buffer.from(req.png, 'base64')
      validatePNG(bytes)
      stage(root, item, record, bytes, {
        alt,
        prompt,
        focusX: number(req.focusX, 100) ?? 50,
        focusY: number(req.focusY, 100) ?? 50,
      })
    } else if (req.action === 'rework') {
      ensure(note, '请说明返工原因')
      if (req.pronunciationVersion !== undefined) {
        const review = pronunciationInfo(current, data)
        ensure(
          review?.version === req.pronunciationVersion &&
            review?.outcome === 'fix' &&
            !['queued', 'failed', 'rework'].includes(current.status),
          '发音质检或语音状态已变化，请刷新后再操作',
        )
      }
      if (req.qualityVersion !== undefined) {
        const q = qualityInfo(current, data)
        ensure(
          q &&
            q.version === req.qualityVersion &&
            q.reviews.length &&
            !['queued', 'failed', 'rework'].includes(current.status),
          '质检记录或任务状态已变化，请重新核对',
        )
      }
      ensure(
        item.available || current.status === 'candidate' || current.status === 'blocked',
        '还没有可复核的素材',
      )
      Object.assign(record, { fingerprint: item.fingerprint, status: 'rework', note })
      addEvent(record, 'rework', {
        reason: note,
        ...(req.pronunciationVersion ? { pronunciationVersion: req.pronunciationVersion } : {}),
        ...(req.qualityVersion ? { qualityVersion: req.qualityVersion } : {}),
        reviewer: text(req.reviewer, 60) || '本地审校',
        fingerprint: item.fingerprint,
        hash: record.draft?.hash ?? item.sha256,
      })
      delete record.draft
    } else if (req.action === 'approve' || req.action === 'apply') {
      const apply = req.action === 'apply'
      if (apply)
        ensure(
          current.status === 'candidate' && req.hash === record.draft?.hash,
          '候选已变更，请重新预览',
        )
      else
        ensure(
          ['review', 'stale', 'rework'].includes(current.status) &&
            item.available &&
            !item.issues.length,
          '当前版本暂不可通过',
        )
      const details = {
        reviewer: text(req.reviewer, 60) || '本地审校',
        note,
        minutes: number(req.minutes),
        costCny: number(req.costCny),
        attempts: number(req.attempts, 100000),
      }
      if (details.attempts == null) details.attempts = apply ? null : (item.attempts ?? null)
      ensure(
        details.attempts == null || (Number.isInteger(details.attempts) && details.attempts >= 1),
        '生成次数应为正整数',
      )
      function accept(actual, backups) {
        delete record.beforeQueue
        delete record.speed
        delete record.semitones
        ensure(actual?.available && !actual.issues.length, '应用后检查未通过，已撤销此次写入')
        if (apply) ensure(actual.sha256 === record.draft.hash, '候选与写入结果不一致')
        addEvent(record, apply ? 'apply' : 'approve', {
          ...details,
          hash: actual.sha256,
          fingerprint: actual.fingerprint,
          backups,
        })
        Object.assign(record, { status: 'approved', note: '', fingerprint: actual.fingerprint })
        delete record.draft
        return data
      }
      if (apply) {
        if (item.kind === 'art' && details.attempts != null)
          record.draft.meta.attempts = details.attempts
        const files = candidateFiles(root, item, record.draft)
        return promote(root, files, (backups) =>
          accept(
            scan(root).items.find((i) => i.id === item.id),
            backups,
          ),
        )
      }
      accept(item)
    } else throw new Error('未知的操作')
    save(root, data)
  })
}

export async function render(root, req, generate = synthesize) {
  const release = lockRenderer(root)
  try {
    const { item, record, current } = exclusive(root, () => {
      const plan = select(root, req)
      ensure(plan.selection.length === 1, '每次合成一条')
      return plan.selection[0]
    })
    ensure(isAudio(item) && ['queued', 'failed'].includes(current.status), '请先将语音加入队列')
    let result, error
    try {
      result = await generate(root, item, record.runId, record.speed, record.semitones)
    } catch (e) {
      error = e
    }
    exclusive(root, () => {
      const data = state(root)
      const now = data.records[item.id]
      ensure(
        now?.runId === record.runId &&
          ['queued', 'failed'].includes(now.status) &&
          scan(root).items.find((i) => i.id === item.id)?.fingerprint === item.fingerprint,
        '原任务已改变，未应用本次合成',
      )
      if (error) {
        now.status = 'failed'
        addEvent(now, 'failed', { message: error.message.slice(0, 600) })
      } else stage(root, item, now, result.bytes, result.entry)
      save(root, data)
    })
    if (error) throw error
  } finally {
    release()
  }
}

export function csv(items) {
  const keys = [
    'id',
    'kind',
    'group',
    'title',
    'meaning',
    'text',
    'reading',
    'status',
    'file',
    'slot',
    'sha256',
    'fingerprint',
    'seconds',
    'speed',
    'semitones',
    'tool',
    'license',
    'source',
    'reviewer',
    'attempts',
    'costCny',
    'minutes',
    'note',
    'failure',
    'issues',
    'updated',
  ]
  function cell(x) {
    const value = Array.isArray(x) ? x.join(' / ') : String(x ?? '')
    const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return (
    '\uFEFF' +
    [keys, ...items.map((i) => keys.map((k) => i[k]))]
      .map((row) => row.map(cell).join(','))
      .join('\r\n') +
    '\r\n'
  )
}
