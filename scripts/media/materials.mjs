import { crc32, inflateSync } from 'node:zlib'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { delimiter, join, relative } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { ensure, json, work, encoded, loadBlob } from './storage.mjs'
import { audioIssues } from './inventory.mjs'

const run = promisify(execFile)
export const isAudio = (item) => ['word', 'example', 'transfer', 'pair'].includes(item.kind)

export function artPrompt(item, note = '') {
  return [
    '为《言景町》制作一幅日语词卡插画。只输出一张 1:1 正方形、无边框的 PNG，建议 1024 × 1024。',
    '目标词「' + item.title + '」　' + item.reading + '　' + item.meaning,
    '例句「' + item.example + '」　' + item.translation,
    '请根据例句表现这个义项。动作需要清晰的主语、方向和对象。主体位于画面中部，适应手机横向裁切。',
    '参考 src/art/group-01.png 左上角「電車」的日系手绘动画风。保持海边小镇的自然光影、清晰细线、通透色彩和冷暖层次。装饰让开主体，左下角和右下角预留界面空间。',
    '不要出现任何文字、数字、标志、水印或拼图分隔线。',
    note && '返工要求：' + note,
  ]
    .filter(Boolean)
    .join('\n')
}

// The browser decodes the picture for review. Also check the actual file at
// import and at promotion, independent of the browser's extension or MIME.
export function validatePNG(bytes) {
  const bad = '需要完整的非交错正方形 PNG，480～2048 像素，最大 6 MiB'
  ensure(
    bytes.length <= 6 * 1024 * 1024 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    bad,
  )
  let width = 0,
    stride = 0,
    end = false
  const data = []
  for (let p = 8; p < bytes.length;) {
    ensure(p + 12 <= bytes.length, bad)
    const n = bytes.readUInt32BE(p)
    const type = bytes.toString('ascii', p + 4, p + 8)
    ensure(
      p + n + 12 <= bytes.length &&
        crc32(bytes.subarray(p + 4, p + 8 + n)) === bytes.readUInt32BE(p + 8 + n),
      bad,
    )
    const chunk = bytes.subarray(p + 8, p + 8 + n)
    if (p === 8) {
      ensure(type === 'IHDR' && n === 13, bad)
      width = chunk.readUInt32BE(0)
      const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[chunk[9]]
      ensure(
        width === chunk.readUInt32BE(4) &&
          width >= 480 &&
          width <= 2048 &&
          channels &&
          [1, 2, 4, 8, 16].includes(chunk[8]) &&
          !chunk[10] &&
          !chunk[11] &&
          !chunk[12],
        bad,
      )
      stride = Math.ceil((width * channels * chunk[8]) / 8) + 1
    } else if (type === 'IDAT') data.push(chunk)
    else if (type === 'IEND') {
      ensure(!n && p + 12 === bytes.length, bad)
      end = true
    } else ensure(type !== 'IHDR' && type !== 'acTL', bad)
    p += 12 + n
  }
  ensure(end && data.length, bad)
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: stride * width })
  ensure(raw.length === stride * width, bad)
  for (let p = 0; p < raw.length; p += stride) ensure(raw[p] <= 4, bad)
  return width
}

export function audioConfig(item) {
  const transfer = item.kind === 'transfer',
    pair = item.kind === 'pair'
  const key = item.key + (item.kind === 'example' ? '-ex' : '')
  const folder = transfer ? 'transfer' : pair ? 'pairs' : 'audio'
  return {
    key,
    file: 'src/' + folder + '/' + key + '.mp3',
    report: 'docs/' + (pair ? 'pair' : folder) + '-audit.json',
    script: 'scripts/generate' + (transfer || pair ? '_' + folder : '') + '.py',
    source: transfer ? 'src/listen.json' : pair ? 'src/contrasts.json' : 'src/words.json',
  }
}

// Only generate into staging. A job-specific checkpoint survives an interrupted
// browser request or server process. A new rework request gets a fresh run ID.
export async function synthesize(root, item, runId, speed, semitones) {
  const cfg = audioConfig(item)
  ensure(/^[a-f0-9-]{36}$/.test(runId) && isAudio(item), '无效的合成任务')
  const folder = join(work(root), 'renders', runId)
  const audit = join(folder, 'audit.json')
  const args = [
    cfg.script,
    cfg.source,
    relative(root, folder),
    '--audit',
    relative(root, audit),
    '--only',
    cfg.key,
    '--resume',
  ]
  if (speed != null) args.push('--speed', String(speed))
  if (semitones != null && semitones !== 0) {
    ensure(Number.isFinite(semitones) && Math.abs(semitones) <= 4, '合成音高超出范围')
    args.push('--semitones', String(semitones))
  }
  const vendor = join(root, 'preview', 'vendor')
  const env = { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }
  if (existsSync(vendor)) env.PYTHONPATH = [vendor, env.PYTHONPATH].filter(Boolean).join(delimiter)
  try {
    await run(
      process.env.KOTOBA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      args,
      {
        cwd: root,
        windowsHide: true,
        timeout: 120000,
        env,
      },
    )
  } catch (err) {
    const details = (err.stderr || err.message).trim().split('\n').slice(-2).join(' ').slice(-320)
    throw new Error('本地合成未完成，请检查 Python、Open JTalk 和 FFmpeg。' + details)
  }
  const bytes = readFileSync(join(folder, cfg.key + '.mp3'))
  const entry = json(audit)[cfg.key]
  const issues = audioIssues(item, bytes, entry)
  ensure(!issues.length, issues.join('、'))
  return { bytes, entry }
}

export function candidateFiles(root, item, draft) {
  const bytes = loadBlob(root, draft.hash)
  if (item.kind === 'art') {
    validatePNG(bytes)
    const path = 'src/art/singles.json'
    const singles = json(join(root, path))
    singles[item.key] = { sha256: draft.hash, inputHash: item.inputHash, ...draft.meta }
    return [
      ['src/art/singles/' + item.key + '.png', bytes],
      [path, encoded(singles)],
    ]
  }
  ensure(isAudio(item), '共用场景只支持复核，不能替换整张图集')
  const cfg = audioConfig(item)
  const issues = audioIssues(item, bytes, draft.meta)
  ensure(!issues.length, issues.join('、'))
  const audit = existsSync(join(root, cfg.report)) ? json(join(root, cfg.report)) : {}
  audit[cfg.key] = draft.meta
  return [
    [cfg.file, bytes],
    [cfg.report, encoded(audit)],
  ]
}
