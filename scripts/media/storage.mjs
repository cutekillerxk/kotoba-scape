// Local workspace files never enter the static build or the default Git commit.
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { validId, validWordId } from '../../src/catalog-index.mjs'

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const work = (root) => join(root, 'preview', 'studio')
export const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
export const encoded = (data) => JSON.stringify(data, null, 2) + '\n'
export function ensure(condition, message) {
  if (!condition) throw new Error(message)
}

export function atomic(file, bytes) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx')
  try {
    try {
      writeFileSync(fd, bytes)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

export function state(root) {
  const file = join(work(root), 'state.json')
  if (!existsSync(file)) return { schema: 1, revision: 0, records: {} }
  const data = json(file)
  ensure(
    data.schema === 1 &&
      Number.isSafeInteger(data.revision) &&
      data.records &&
      typeof data.records === 'object',
    '工作记录格式有误，未覆盖原文件',
  )
  return data
}

export function save(root, data) {
  data.revision++
  atomic(join(work(root), 'state.json'), encoded(data))
}

export function blob(root, hash) {
  ensure(/^[a-f0-9]{64}$/.test(hash), '无效的文件标识')
  return join(work(root), 'blobs', hash)
}

export function remember(root, bytes) {
  const hash = digest(bytes)
  const file = blob(root, hash)
  if (!existsSync(file) || digest(readFileSync(file)) !== hash) atomic(file, bytes)
  return hash
}

export function loadBlob(root, hash) {
  const bytes = readFileSync(blob(root, hash))
  ensure(digest(bytes) === hash, '暂存文件损坏，需重新制作')
  return bytes
}

// Restrict both forward writes and crash recovery to known material paths.
function materialPath(name) {
  if (typeof name !== 'string') return false
  if (
    /^(?:src\/art\/(?:catalog|singles)\.json|docs\/(?:audio|transfer|pair)-audit\.json|preview\/studio\/state\.json)$/.test(
      name,
    )
  )
    return true
  if (/^src\/pairs\/[a-z]+(?:-[a-z]+)*-[12]\.mp3$/.test(name)) return true
  const single = /^src\/art\/singles\/([^/]+)\.png$/.exec(name)
  if (single) return validWordId(single[1])
  const clip = /^src\/(audio|transfer)\/([^/]+)\.mp3$/.exec(name)
  if (!clip) return false
  const [, dir, key] = clip
  return dir === 'transfer' ? validId(key) : validWordId(key.replace(/-ex$/, ''))
}

function target(root, name) {
  ensure(materialPath(name), '不允许写入此位置')
  return join(root, name)
}

function restore(root, journal) {
  for (const { name, before, after } of journal) {
    const file = target(root, name)
    const current = existsSync(file) ? digest(readFileSync(file)) : null
    ensure(current === before || current === after, '发现外部改动，请先核对 ' + name)
    if (current === before) continue
    if (before === null) rmSync(file, { force: true })
    else atomic(file, loadBlob(root, before))
  }
}

// Official bytes, their manifest and the approval form one transaction.
// A crash leaves the before-images in the journal until the next launch.
export function promote(root, files, inspect) {
  const pending = join(work(root), 'pending.json')
  const journal = []
  function track(name, bytes) {
    const file = target(root, name)
    const before = existsSync(file) ? remember(root, readFileSync(file)) : null
    journal.push({ name, before, after: digest(bytes) })
  }
  for (const [name, bytes] of files) track(name, bytes)
  atomic(pending, encoded(journal))
  try {
    for (const [name, bytes] of files) atomic(target(root, name), bytes)
    const data = inspect(journal.map(({ name, before }) => ({ name, before })))
    data.revision++
    const stateName = 'preview/studio/state.json'
    const bytes = encoded(data)
    track(stateName, bytes)
    atomic(pending, encoded(journal))
    atomic(target(root, stateName), bytes)
    rmSync(pending)
  } catch (error) {
    restore(root, journal)
    rmSync(pending)
    throw error
  }
}

export function recover(root) {
  const pending = join(work(root), 'pending.json')
  if (!existsSync(pending)) return
  restore(root, json(pending))
  rmSync(pending)
}

// A separate CLI and a second server must not commit over each other.
function acquire(root, name) {
  const file = join(work(root), name)
  mkdirSync(work(root), { recursive: true })
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'))
    if (Number.isSafeInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0)
      } catch (e) {
        if (e.code === 'ESRCH') rmSync(file, { force: true })
      }
    }
  }
  try {
    writeFileSync(file, String(process.pid), { flag: 'wx' })
  } catch (e) {
    if (e.code === 'EEXIST') throw new Error('工作台正在写入，请稍后重试')
    throw e
  }
  return () => rmSync(file, { force: true })
}

export function lockRenderer(root) {
  return acquire(root, 'renderer.lock')
}

export function exclusive(root, fn) {
  const release = acquire(root, 'writer.lock')
  try {
    recover(root)
    return fn()
  } finally {
    release()
  }
}
