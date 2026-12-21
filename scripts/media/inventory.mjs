// Read only. Every managed slot exists even before its first rendition.
// Fingerprints bind the review to a particular source, asset and audit record.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from './storage.mjs'
import { indexCatalog, validId } from '../../src/catalog-index.mjs'

// The original scene atlas predates the per-word catalog.
const sceneHash = '29ee731984a3ae89ad6c531e9fbfd55c4a7ef7efa19cb0e775a39406e4bf255f'
const artSource = { tool: 'OpenAI ImageGen', license: 'CC BY 4.0', source: 'docs/art-direction.md' }
const voiceSource = {
  tool: 'Open JTalk / HTS Voice Mei',
  license: 'CC BY 3.0',
  source: 'docs/AUDIO.md',
}
const revision = (input) => digest(JSON.stringify(input))
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const string = (v) => (typeof v === 'string' ? v : '')
const headword = (kind) => kind === 'word' || kind === 'pair'
const ruby = /\[([^\[\]|\r\n]+)\|([^\[\]|\r\n]+)\]/gu

export function artInput(word) {
  const { id, scene, word: title, reading, pos, zh, example, ruby, translation } = word
  return revision({ id, scene, title, reading, pos, zh, example, ruby, translation })
}

function spoken({ kind, key, text, reading }) {
  if (kind === 'pair' && key === 'open-door-1' && text === '開く' && reading === 'あく')
    return reading
  if (kind === 'example') {
    if (key === 'train-07') return text.replace('五分', 'ごふん')
    if (key === 'cafe-03') return text.replace('開きます', 'あきます')
  }
  return text
}

function kana(s) {
  return string(s)
    .normalize('NFKC')
    .replace(/[、。?!’]/g, '')
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
}

// Open JTalk retains spelling in its front end, but g2p reports pronunciation.
function matchesKana(item, actual) {
  const expected = kana(item.reading),
    sounds = kana(actual)
  if (!/^[ぁ-ゖー]+$/.test(expected) || expected.length !== sounds.length) return false
  if (
    item.kind === 'pair' &&
    item.key === 'uncle-grandfather-2' &&
    expected === 'おじいさん' &&
    sounds === 'おじーさん'
  )
    return true
  // Preserve plain は outside ruby. A は in a word such as [花|はな] is not a particle.
  const plain = kana(
    string(item.ruby).replace(ruby, (_, text, reading) => '・'.repeat(kana(reading).length)),
  )
  const extensions = {
    う: 'おうくすつぬふむゆるぐずづぶぷこそとのほもよろごぞどぼぽゅょ',
    お: 'おと',
    い: 'えけせてねへめれげぜでべぺ',
  }
  for (let i = 0; i < expected.length; i++) {
    const pair = expected[i] + sounds[i]
    if (expected[i] === sounds[i] || pair === 'ぢじ' || pair === 'づず') continue
    if (pair === 'はわ' && !headword(item.kind) && plain[i] === 'は') continue
    if (sounds[i] === 'ー' && i > 0 && extensions[expected[i]]?.includes(expected[i - 1])) continue
    return false
  }
  return true
}

// Check the exact 24 kHz, mono, 64 kbps MP3 profile written by generate.py.
// MPEG-2 Layer III uses 576 samples per frame at this rate (192 bytes).
function mp3Issues(bytes, key, seconds) {
  if (!bytes?.length) return ['缺少语音文件或文件为空']
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  if (b.length < 10 || b.toString('ascii', 0, 3) !== 'ID3') return ['缺少 MP3 的 ID3 元数据']
  const start = 10 + b.subarray(6, 10).reduce((v, n) => v * 128 + n, 0)
  const tag = b.subarray(10, start)
  const issues = []
  if (!tag.includes('KotobaScape ' + key + ' (synthetic speech)'))
    issues.push('音频标签与素材 ID 不符')
  if (
    !tag.includes('HTS Voice "Mei"') ||
    !tag.includes('https://creativecommons.org/licenses/by/3.0/')
  ) {
    issues.push('音频缺少声库署名或许可')
  }
  const length = b.length - start
  if (length < 192 || length % 192) return [...issues, 'MP3 音频帧不完整']
  for (let p = start; p < b.length; p += 192) {
    if (b[p] !== 0xff || b[p + 1] !== 0xf3 || b[p + 2] !== 0x84 || (b[p + 3] & 0xc0) !== 0xc0) {
      return [...issues, 'MP3 帧格式与项目编码参数不符']
    }
  }
  // Allow for the Info frame, encoder delay and final padding.
  if (Number.isFinite(seconds) && Math.abs(length / 8000 - seconds) > 0.12) {
    issues.push('语音时长与 MP3 帧数不符')
  }
  return issues
}

export function audioIssues(item, bytes, auditEntry) {
  const key = item.key + (item.kind === 'example' ? '-ex' : '')
  const issues = mp3Issues(bytes, key, auditEntry?.seconds)
  if (!item.text || (!headword(item.kind) && string(item.ruby).replace(ruby, '$1') !== item.text)) {
    issues.push('原文与振假名不符')
  }
  if (!record(auditEntry)) return [...issues, '缺少语音审计记录']
  const { text, source, kana, reading, seconds, sha256 } = auditEntry
  if (bytes?.length && digest(bytes) !== sha256) issues.push('音频 SHA-256 与审计记录不符')
  if (text !== spoken(item) || (source !== undefined && source !== item.text))
    issues.push('合成文本已变化')
  if ((reading !== undefined && reading !== item.reading) || !matchesKana(item, kana)) {
    issues.push('合成读音与假名不符')
  }
  if (!Number.isFinite(seconds) || seconds <= 0) issues.push('音频审计时长无效')
  if (
    auditEntry.speed !== undefined &&
    (!Number.isFinite(auditEntry.speed) || auditEntry.speed < 0.75 || auditEntry.speed > 1.15)
  )
    issues.push('合成语速超出范围')
  if (
    auditEntry.semitones !== undefined &&
    (!Number.isFinite(auditEntry.semitones) || Math.abs(auditEntry.semitones) > 4)
  )
    issues.push('合成音高超出范围')
  return issues
}

function panelIssues(panel) {
  const issues = []
  if (!string(panel.alt).trim()) issues.push('缺少图像说明')
  for (const focus of [panel.focusX, panel.focusY]) {
    if (focus !== undefined && (!Number.isFinite(focus) || focus < 0 || focus > 100)) {
      issues.push('裁切锚点无效')
      break
    }
  }
  return issues
}

function pngIssues(bytes, single) {
  if (!bytes?.length) return ['缺少图片或图片为空']
  if (
    bytes.length < 45 ||
    bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    !bytes.includes('IDAT') ||
    bytes.toString('ascii', bytes.length - 8, bytes.length - 4) !== 'IEND'
  )
    return ['PNG 格式错误或文件不完整']
  const w = bytes.readUInt32BE(16),
    h = bytes.readUInt32BE(20)
  if (single && (w !== h || w < 480 || w > 2048 || bytes.length > 6 * 1024 * 1024))
    return ['单词插画须为 480～2048 像素的方图，最大 6 MiB']
  if (!single && (w < 3 * 480 || w / 3 !== h / 2)) return ['图集须为 3×2 格，每格至少 480 像素']
  return []
}

export function scan(root = process.cwd()) {
  const items = [],
    errors = []
  const linked = new Set()
  function json(file, shape = record, fallback = {}) {
    try {
      const data = JSON.parse(readFileSync(join(root, file), 'utf8').replace(/^\uFEFF/u, ''))
      if (shape(data)) return data
    } catch {
      /* consolidated error below */
    }
    errors.push('无法读取索引或格式错误 ' + file)
    return fallback
  }
  function resource(file) {
    linked.add(file)
    try {
      const bytes = readFileSync(join(root, file))
      return { file, bytes, sha256: digest(bytes), available: bytes.length > 0 }
    } catch {
      return { file, bytes: null, sha256: null, available: false }
    }
  }
  function picture(file, expected, single = false) {
    const { bytes, ...asset } = resource(file)
    const issues = pngIssues(bytes, single)
    if (!expected || expected !== asset.sha256) issues.push('图片 SHA-256 与记录不符')
    return { ...asset, issues }
  }
  function add(item, dependency) {
    items.push({ ...item, fingerprint: revision([item, dependency]) })
  }
  const words = new Map()
  const rows = json('src/words.json', Array.isArray, [])
  const { scenes, positions, errors: catalogErrors } = indexCatalog(json('src/catalog.json'), rows)
  errors.push(...catalogErrors)
  for (const word of rows) {
    if (!positions.has(word?.id) || words.has(word.id) || !scenes.has(word.scene)) continue
    if (
      ['word', 'reading', 'zh', 'example', 'ruby', 'translation'].some(
        (field) => !string(word[field]).trim(),
      )
    ) {
      errors.push('词条缺少必要文本 ' + word.id)
    }
    words.set(word.id, word)
  }
  const panels = new Map(),
    sheets = new Set()
  for (const row of json('src/art/catalog.json', Array.isArray, [])) {
    if (
      typeof row?.sheet !== 'string' ||
      !/^[a-z0-9-]+$/.test(row.sheet) ||
      sheets.has(row.sheet) ||
      !Array.isArray(row.panels) ||
      row.panels.length !== 6
    ) {
      errors.push('图集索引无效或重复 ' + row?.sheet)
      continue
    }
    const { sheet, sha256 } = row
    sheets.add(sheet)
    const asset = picture('src/art/' + sheet + '.png', sha256)
    // An override may hide all six panels, but a broken base sheet still needs repair.
    for (const issue of asset.issues) errors.push(asset.file + ' ' + issue)
    row.panels.forEach((panel, slot) => {
      if (panel === null) return
      if (!words.has(panel?.id) || panels.has(panel.id)) {
        errors.push('图集词条无效或重复 ' + panel?.id)
        return
      }
      const attempts = Number.isSafeInteger(row.attempts) && row.attempts > 0 ? row.attempts : null
      panels.set(panel.id, { asset, panel, slot, attempts })
    })
  }
  const singles = existsSync(join(root, 'src/art/singles.json')) ? json('src/art/singles.json') : {}
  for (const [key, single] of Object.entries(singles)) {
    if (!words.has(key) || !record(single)) errors.push('单图索引无效 ' + key)
  }
  const audio = json('docs/audio-audit.json'),
    transfer = json('docs/transfer-audit.json'),
    pairs = json('docs/pair-audit.json')

  function sound(base, kind, entry, context) {
    const { key } = base
    const dir = kind === 'transfer' ? 'transfer' : kind === 'pair' ? 'pairs' : 'audio'
    const audioKey = key + (kind === 'example' ? '-ex' : '')
    const { bytes, ...asset } = resource('src/' + dir + '/' + audioKey + '.mp3')
    const item = {
      ...base,
      id: kind + ':' + key,
      kind,
      ...asset,
      ...voiceSource,
      slot: null,
      attempts: null,
      kana: string(entry?.kana),
      // Previously published examples omitted speed and used 0.92. Only new
      // example jobs without an audit should start at natural speed.
      speed: entry?.speed ?? (headword(kind) ? 0.88 : kind === 'example' && !entry ? 1 : 0.92),
      // Keep pre-pitch fingerprints stable when older audit records lack this field.
      ...(entry?.semitones != null ? { semitones: entry.semitones } : {}),
      seconds: Number.isFinite(entry?.seconds) && entry.seconds > 0 ? entry.seconds : null,
    }
    item.spoken = spoken(item)
    item.issues = audioIssues(item, bytes, entry)
    add(item, [entry, context])
  }

  for (const [key, word] of words) {
    const base = {
      key,
      scene: word.scene,
      group: positions.get(key).group + 1,
      title: string(word.word),
      text: string(word.word),
      reading: string(word.reading),
      meaning: string(word.zh),
      example: string(word.example),
      translation: string(word.translation),
    }
    const inputHash = artInput(word)
    const single = singles[key],
      sheet = panels.get(key)
    const panel = record(single) ? single : sheet?.panel
    const pictureInfo = record(single)
      ? picture('src/art/singles/' + key + '.png', single.sha256, true)
      : (sheet?.asset ?? { file: null, sha256: null, available: false, issues: [] })
    const issues = [...pictureInfo.issues]
    if (panel) {
      issues.push(...panelIssues(panel))
      if ((record(single) || panel.inputHash !== undefined) && panel.inputHash !== inputHash) {
        issues.push('插画对应的词义或例句已变化')
      }
    }
    add(
      {
        ...base,
        ...artSource,
        ...pictureInfo,
        issues,
        id: 'art:' + key,
        kind: 'art',
        inputHash,
        slot: record(single) ? null : (sheet?.slot ?? null),
        alt: string(panel?.alt),
        focusX: panel?.focusX ?? 50,
        focusY: panel?.focusY ?? 50,
        prompt: string(panel?.prompt),
        seconds: null,
        attempts: record(single)
          ? Number.isSafeInteger(single.attempts) && single.attempts > 0
            ? single.attempts
            : null
          : (sheet?.attempts ?? null),
      },
      panel,
    )
    sound(base, 'word', audio[key], word.pos)
    const markup = string(word.ruby)
    sound(
      { ...base, text: base.example, reading: markup.replace(ruby, '$2'), ruby: markup },
      'example',
      audio[key + '-ex'],
      base.reading,
    )
  }

  // A linked contrast term uses its existing word audio and review record.
  // The side number of an unlinked term never shifts when its neighbour is linked.
  const contrasts = new Set()
  for (const pair of json('src/contrasts.json', Array.isArray, [])) {
    if (
      !/^[a-z]+(?:-[a-z]+)*$/.test(string(pair?.id)) ||
      contrasts.has(pair.id) ||
      !scenes.has(pair.scene) ||
      !Array.isArray(pair.items) ||
      pair.items.length !== 2
    ) {
      errors.push('辨析组无效或重复 ' + pair?.id)
      continue
    }
    contrasts.add(pair.id)
    pair.items.forEach((item, i) => {
      const key = pair.id + '-' + (i + 1)
      if (!string(item?.word).trim() || !string(item.reading).trim()) {
        errors.push('辨析词头或读音缺失 ' + key)
        return
      }
      if (item.wordId != null) {
        const existing = words.get(item.wordId)
        if (existing?.word !== item.word || existing.reading !== item.reading)
          errors.push('辨析词头引用不符 ' + key)
        return
      }
      sound(
        {
          key,
          scene: pair.scene,
          group: null,
          title: item.word,
          text: item.word,
          reading: item.reading,
          meaning: string(item.zh),
          example: string(item.example),
          translation: string(item.translation),
        },
        'pair',
        pairs[key],
        pair.title,
      )
    })
  }

  const listening = new Map()
  const questions = new Set()
  for (const question of json('src/listen.json', Array.isArray, [])) {
    const scene = question?.scene ?? question?.id
    if (!validId(question?.id) || !scenes.has(scene) || questions.has(question.id)) {
      errors.push('听力场景或题号无效或重复 ' + question?.id)
      continue
    }
    questions.add(question.id)
    if (words.get(question.focus)?.scene !== scene) errors.push('听力关联词条无效 ' + question.id)
    if (!listening.has(scene)) listening.set(scene, [])
    listening.get(scene).push(question)
  }
  const atlas = picture('public/scenes.png', sceneHash)
  for (const [key, { zh: title, slot }] of scenes) {
    const base = {
      key,
      scene: key,
      group: null,
      title,
      meaning: title,
      example: '',
      translation: '',
    }
    for (const question of listening.get(key) ?? []) {
      const markup = string(question.ruby)
      sound(
        {
          ...base,
          key: question.id,
          text: string(question.text),
          reading: markup.replace(ruby, '$2'),
          ruby: markup,
          translation: string(question.translation),
          focus: question.focus ?? null,
        },
        'transfer',
        transfer[question.id],
        question,
      )
    }
    // Text-only scenes have no position in the legacy sprite sheet.
    add(
      {
        ...base,
        ...artSource,
        ...(slot == null ? { file: null, sha256: null, available: false, issues: [] } : atlas),
        kind: 'scene',
        id: 'scene:' + key,
        slot: slot ?? null,
        text: title,
        reading: '',
        alt: title,
        attempts: slot == null ? null : 1,
        seconds: null,
      },
      slot == null ? null : sceneHash,
    )
  }
  for (const [dir, audit] of [
    ['audio', audio],
    ['transfer', transfer],
    ['pairs', pairs],
  ]) {
    for (const key of Object.keys(audit)) {
      if (!linked.has('src/' + dir + '/' + key + '.mp3'))
        errors.push('未关联的语音审计记录 ' + dir + '/' + key)
    }
  }
  for (const dir of ['src/audio', 'src/transfer', 'src/pairs', 'src/art', 'src/art/singles']) {
    const folder = join(root, dir)
    if (!existsSync(folder)) continue
    let files
    try {
      files = readdirSync(folder)
    } catch {
      errors.push('无法读取素材目录 ' + dir)
      continue
    }
    for (const name of files.sort()) {
      const file = dir + '/' + name
      if (/\.(png|mp3)$/i.test(name) && !linked.has(file)) errors.push('未关联的素材文件 ' + file)
    }
  }
  return { items, errors }
}
