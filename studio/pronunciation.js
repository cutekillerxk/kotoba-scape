import { splitMora, moraKind, accentPattern, referenceFor } from './phonetics.mjs'
import { analyse } from './acoustics.mjs'
let contrasts = [],
  reviewer = ''
const $ = (s) => document.querySelector(s)
const desk = $('#desk')
const esc = (x) =>
  String(x ?? '').replace(
    /[<>&'"]/g,
    (c) => ({ '>': '&gt;', '<': '&lt;', '&': '&amp;', "'": '&#39;', '"': '&quot;' })[c],
  )
const options = (obj) =>
  Object.entries(obj)
    .map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`)
    .join('')
const types = { all: '全部', word: '词头', example: '例句', pair: '辨析词头', transfer: '情境听力' }
const statuses = { untested: '未听审', pass: '听审通过', fix: '建议返工' }
const flags = {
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
const headword = (i) => i.kind === 'word' || i.kind === 'pair'
const meta = (i) => i.draft?.meta ?? i
const idFor = (i) => i.pronunciation.version
const refFor = (i) =>
  headword(i) && refs[i.id]?.spoken === i.spoken
    ? referenceFor(refs[i.id], i.text, i.reading)
    : null
const asKana = (s) =>
  s
    .normalize('NFKC')
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .toLowerCase()
const fmt = (s) => Number(s).toFixed(2)
let data,
  refs,
  all = [],
  visible = [],
  current,
  kind = 'all',
  rate = 1,
  pending = false,
  timer
const pageSize = 8
const drafts = new Map()
const heard = new Set()
const player = new Audio()
let sequence = 0,
  playing = null,
  frame = 0
function message(text) {
  clearTimeout(timer)
  $('#toast').textContent = text
  $('#toast').hidden = false
  timer = setTimeout(() => ($('#toast').hidden = true), 4400)
}
const url = (i, draft = !!i.draft) =>
  `/api/file?id=${encodeURIComponent(i.id)}&v=${draft ? i.draft.hash : i.sha256}${draft ? '&draft=1' : ''}`
async function api(path, init) {
  const res = await fetch(path, init)
  const v = await res.json()
  if (!res.ok) throw Error(v.error || '工作台请求失败')
  return v
}
async function post(item, action, fields) {
  const items = [{ id: item.id, fingerprint: item.fingerprint }]
  return api('/api/action', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-studio': '1' },
    body: JSON.stringify({ ...fields, items, action, revision: data.revision }),
  })
}
function highlights(i) {
  const result = new Set(splitMora(meta(i).kana).map(moraKind).filter(Boolean))
  if (!headword(i) && /[はをへ]/.test(i.ruby?.replace(/\[[^\]]+\]/g, '') ?? '')) result.add('助词')
  if (/[0-9０-９一二三四五六七八九十百千万零何]/.test(i.text) && !headword(i))
    result.add('数字与量词')
  if (i.spoken !== i.text) result.add('指定读音')
  if (headword(i) && refFor(i) == null) result.add('音调待核')
  return [...result]
}
function stats() {
  const s = data.summary.pronunciation
  $('#stats').textContent =
    `可听审 ${s.total} 段 · 未听审 ${s.untested} · 通过 ${s.pass} · 建议返工 ${s.fix} · 已标音调 ${s.annotated}`
  $('#filters').hidden = false
  $('#inventory').hidden = false
  $('#types').innerHTML = Object.entries(types)
    .map(
      ([k, v]) =>
        `<button data-kind="${k}" aria-pressed="${kind === k}">${v} <small>${all.filter((i) => k === 'all' || i.kind === k).length}</small></button>`,
    )
    .join('')
}
function match(i) {
  const state = $('#state').value,
    risk = $('#risk').value,
    p = i.pronunciation
  const q = asKana($('#searchInput').value.trim())
  return (
    (kind === 'all' || kind === i.kind) &&
    (!risk || i.tags.includes(risk)) &&
    (!state ||
      p.outcome === state ||
      (state === 'draft' && p.draft) ||
      (state === 'marked' && p.accent != null) ||
      (state.startsWith('flag:') && p.latest?.flags.includes(state.slice(5)))) &&
    (!q ||
      asKana(
        [i.id, i.title, i.meaning, i.reading, meta(i).kana, i.text, i.translation].join(' '),
      ).includes(q))
  )
}
function load(result, preferred) {
  data = result
  all = data.items.filter((i) => i.pronunciation).map((i) => ({ ...i, tags: highlights(i) }))
  stats()
  select(preferred)
}
function select(id) {
  if (pending) return
  stop()
  visible = all.filter(match)
  current = visible.find((i) => i.id === id) ?? visible[0]
  const page = Math.floor(Math.max(0, visible.indexOf(current)) / pageSize)
  $('#rows').innerHTML = visible
    .slice(page * pageSize, (page + 1) * pageSize)
    .map(
      (i) => `<button data-item="${esc(i.id)}" aria-pressed="${current === i}">
 <span><strong lang="ja">${esc(i.title)}</strong><small class="badge ${i.pronunciation.outcome}">${statuses[i.pronunciation.outcome]}</small></span>
 <span><small>${i.draft ? '候选 · ' : ''}${types[i.kind]} · ${esc(headword(i) ? i.reading : i.text)}</small><time>${fmt(meta(i).seconds)} s</time></span></button>`,
    )
    .join('')
  const count = visible.length
  $('#pager').innerHTML = count
    ? `<button id="prevPage" ${!page ? 'disabled' : ''} aria-label="上一页">‹</button><small>${page + 1} / ${Math.ceil(count / pageSize)} 页 · ${count} 条</small><button id="nextPage" ${(page + 1) * pageSize >= count ? 'disabled' : ''} aria-label="下一页">›</button>`
    : ''
  if (count) {
    $('#prevPage').onclick = () => select(visible[(page - 1) * pageSize]?.id)
    $('#nextPage').onclick = () => select(visible[(page + 1) * pageSize]?.id)
  }
  if (!current) {
    desk.innerHTML =
      '<div class="box empty"><h3>没有匹配的语音</h3><p>调整素材类型、检查要点或听审状态。</p><button id="reset">清除筛选</button></div>'
    $('#reset').onclick = () => {
      kind = 'all'
      $('#risk').value = $('#state').value = $('#searchInput').value = ''
      stats()
      select()
    }
    return
  }
  const active = $('#rows [aria-pressed="true"]')
  if (active) $('#rows').scrollLeft = active.offsetLeft - $('#rows').firstElementChild.offsetLeft
  render(current)
}
function step(next) {
  if (!next || pending) return
  select(next.id)
  desk.scrollIntoView({ block: 'start' })
}
function sourceButtons(i) {
  const sources = [{ item: i, draft: !!i.draft, label: i.draft ? '候选录音' : '当前录音' }]
  if (i.draft && i.available && !i.issues.length)
    sources.push({ item: i, draft: false, label: '正式录音' })
  const add = (id, contrast = false) => {
    const item = all.find((r) => r.id === id)
    if (!item) return
    sources.push({
      item,
      draft: !!item.draft,
      label: (item.draft ? '候选' : '') + (contrast ? '对照 · ' + item.title : types[item.kind]),
    })
  }
  if (i.kind === 'word' || i.kind === 'example') add((headword(i) ? 'example:' : 'word:') + i.key)
  if (headword(i)) {
    for (const pair of contrasts) {
      const ids = pair.items.map((item, n) =>
        item.wordId ? 'word:' + item.wordId : 'pair:' + pair.id + '-' + (n + 1),
      )
      if (ids.includes(i.id)) add(ids[1 - ids.indexOf(i.id)], true)
    }
  }
  return sources
}
function activeBadge(i) {
  return `<span class="badge ${i.pronunciation.outcome}">${statuses[i.pronunciation.outcome]}</span>`
}
function moraStrip(i) {
  const spelled = splitMora(i.reading)
  const pronounced = splitMora(meta(i).kana)
  const pairs = spelled.length === pronounced.length
  const tags = i.tags.map((v) => `<span>${esc(v)}</span>`).join('')
  return `<div class="mora-top"><h3>音拍 · ${spelled.length} 拍</h3><div class="tags">${tags}</div></div>
 <div class="beats" lang="ja">${spelled
   .map((c, n) => {
     const special = pairs ? moraKind(pronounced[n]) : moraKind(c)
     return `<div class="beat ${special ? 'special' : ''}"><strong>${esc(c)}</strong><span>${pairs ? esc(pronounced[n]) : ''}</span>${headword(i) ? `<small>${special || n + 1}</small>` : ''}</div>`
   })
   .join('')}</div>
 <p class="hint">${pairs ? '上排为书写读音，下排为合成假名。每格一拍，格宽不表示录音时长。' : '假名拍数不一致，请核对录音。'}</p>`
}
function accentHTML(i, entered) {
  const units = splitMora(i.reading)
  const reference = refFor(i)
  const manual = i.pronunciation.accent
  const chosen = entered ?? manual ?? reference
  const shape = accentPattern(units.length, chosen)
  const label = entered != null ? '本次标注预览' : manual != null ? '本机标注' : '机器参考 · 待核验'
  return `<div class="pitch-title"><strong>词头音调</strong><small>${label}</small></div>
 ${
   shape
     ? `<div class="stairs" role="img" aria-label="${units.join('・')}，${shape.levels.join('、')}，${shape.hint}">${units.map((u, n) => `<div class="${shape.levels[n] === '高' ? 'high' : 'low'} ${n === chosen - 1 ? 'drop' : ''}"><small>${shape.levels[n]}</small><span lang="ja">${esc(u)}</span></div>`).join('')}</div>
 <p class="pattern"><strong>${chosen} 型 · ${shape.type}</strong>　${shape.hint}${chosen === 0 || chosen === units.length ? '。平板与尾高仅听单词通常难以区分。' : ''}</p>`
     : `<p class="unknown">待核验 · ${esc(refs[i.id]?.reason || '暂无可靠的单词音调建议。')}</p>`
 }
 <p class="hint">机器建议 ${reference == null ? '待核验' : reference + ' 型'}　·　本机记录 ${manual == null ? '未标注' : manual + ' 型'}。示意图不代表测得的音高曲线。</p>`
}
function audioPanel(i, sources) {
  return `<div class="listen">
 <div class="select-source">${sources.map((s, n) => `<button data-source="${n}" aria-pressed="${n === 0}">${esc(s.label)}</button>`).join('')}</div>
 <div class="plot"><span id="plotText">正在解码录音…</span><div id="chart"></div><div id="cursor"></div>
 <input id="seek" type="range" min="0" max="1000" value="0" aria-label="录音播放位置"></div>
 <div class="legend"><span>波形</span><span>基频估计</span><small id="range"></small></div>
 <div class="player-bar"><button class="primary" id="play">▶　试听</button>
 <output id="clock">0.00 / ${fmt(meta(i).seconds)} s</output>
 <div class="rates">${[0.75, 1, 1.15].map((r) => `<button data-rate="${r}" aria-pressed="${rate === r}">${r}×</button>`).join('')}</div>
 <button id="repeat" aria-pressed="false">循环</button></div>
 <p class="hint" id="sourceNote"></p>
 </div>`
}
function reviewPane(i) {
  const decision = i.pronunciation
  const last = decision.latest
  const needsFix =
    decision.outcome === 'fix' && ['candidate', 'review', 'approved', 'stale'].includes(i.status)
  const draft = drafts.get(idFor(i))
  const value = draft?.accent ?? null
  const count = splitMora(i.reading).length
  return `<form id="evaluation" class="box">
 <div class="rowtitle"><h3>听审记录</h3><a href="/?item=${encodeURIComponent(i.id)}">素材详情 ↗</a></div>
 ${
   last
     ? `<div class="last">${activeBadge(i)}　${esc(last.flags.map((x) => flags[x]).join('、'))} ${esc(last.note)}
 ${needsFix ? '<button class="warn small" id="rework" type="button">退回返工</button>' : i.status === 'rework' ? ' · 已退回' : ''}</div>`
     : ''
 }
 ${headword(i) ? `<div class="accentField"><label for="accent">标注音调核 <small>可选</small></label><select id="accent" name="accent"><option value="">本次不标注</option>${Array.from({ length: count + 1 }, (_, n) => `<option ${value === n ? 'selected' : ''} value="${n}">${n} 型 · ${n ? '第 ' + n + ' 拍后下降' : '平板，无下降核'}</option>`).join('')}</select></div>` : ''}
 <fieldset class="choices"><legend>听审结论</legend>${Object.entries({
   pass: '听审通过',
   fix: '建议返工',
 })
   .map(
     ([k, v]) =>
       `<label><input type="radio" name="result" value="${k}" ${draft?.result === k ? 'checked' : ''} required>${v}</label>`,
   )
   .join('')}</fieldset>
 <fieldset id="problems" ${draft?.result === 'fix' ? '' : 'hidden'}><legend>问题标记 · 至少一项</legend>${Object.entries(
   flags,
 )
   .map(
     ([k, v]) =>
       `<label><input type="checkbox" name="flags" value="${k}" ${draft?.flags?.includes(k) ? 'checked' : ''}>${v}</label>`,
   )
   .join('')}</fieldset>
 <textarea placeholder="返工时写明位置和原因，例如第二拍促音太短" aria-label="听审备注" id="note" name="note" maxlength="400" rows="2">${esc(draft?.note)}</textarea>
 <div class="submit-row"><input id="reviewer" name="reviewer" placeholder="昵称（可选）" aria-label="审校人" value="${esc(draft?.reviewer ?? reviewer)}" maxlength="40">
 <button id="save" class="primary" disabled>保存听审</button></div>
 <p id="notice" class="hint" role="status"></p>
 ${
   decision.reviews.length
     ? `<details><summary>本版本 ${decision.reviews.length} 条记录</summary>${decision.reviews
         .slice()
         .reverse()
         .map(
           (r) =>
             `<p class="log">${esc(new Date(r.at).toLocaleString('zh-CN'))} · ${esc(r.reviewer || '匿名')} · ${statuses[r.result]} ${r.accent != null ? '· ' + r.accent + ' 型' : ''}<br>${esc(r.flags.map((x) => flags[x]).join('、'))} ${esc(r.note)}</p>`,
         )
         .join('')}</details>`
     : ''
 }
 </form>`
}
function stop() {
  sequence++
  playing = null
  cancelAnimationFrame(frame)
  player.pause()
  player.removeAttribute('src')
  player.load()
}
function draw({ duration, peaks, pitch }) {
  const max = Math.max(...peaks, 0.001)
  const bars = Array.from(peaks, (p, n) => {
    const height = Math.max(0.4, (p * 27) / max)
    return `M${((n + 0.5) * 600) / peaks.length} ${81 - height}v${2 * height}`
  }).join('')
  const values = pitch.flatMap((v) => (v.hz == null ? [] : [v.hz]))
  const min = Math.min(...values),
    high = Math.max(...values)
  const span = Math.max(65, high - min),
    mid = (min + high) / 2
  let line = '',
    join = false
  for (const { time, hz } of pitch) {
    if (hz == null) {
      join = false
      continue
    }
    line +=
      (join ? 'L' : 'M') + fmt((time / duration) * 600) + ' ' + fmt(27 - ((hz - mid) * 39) / span)
    join = true
  }
  $('#plotText').hidden = true
  $('#range').textContent = values.length
    ? `约 ${min}–${high} Hz · 空缺为不确定区间`
    : '未测得稳定基频'
  $('#chart').innerHTML = `<svg viewBox="0 0 600 112" preserveAspectRatio="none" aria-hidden="true">
 <path d="M0 27h600M0 81h600" stroke="#dce7df" stroke-dasharray="4 4"/>
 <path d="${bars}" stroke="#398473" stroke-width="1.54"/>
 <path d="${line}" fill="none" stroke="#bf6428" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
async function plot(path, token) {
  $('#plotText').hidden = false
  $('#plotText').textContent = '正在解码录音…'
  $('#chart').replaceChildren()
  $('#range').textContent = ''
  try {
    const response = await fetch(path)
    if (!response.ok) throw Error()
    const bytes = await response.arrayBuffer()
    if (sequence !== token) return
    const decoded = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(bytes)
    if (sequence === token) draw(analyse(decoded.getChannelData(0), decoded.sampleRate))
  } catch {
    if (sequence === token) $('#plotText').textContent = '无法绘制曲线，可尝试直接试听'
  }
}
function progress() {
  if (!playing) return
  const { item, draft } = playing
  const duration = player.duration || (draft ? item.draft.meta : item).seconds
  // A jump to the end or a comparison track must not unlock the target.
  if (
    playing.index === 0 &&
    playing.started &&
    !heard.has(idFor(item)) &&
    Number.isFinite(player.duration)
  ) {
    const ranges = player.played
    let covered = 0
    for (let n = 0; n < ranges.length; n++) covered += ranges.end(n) - ranges.start(n)
    if (covered >= duration * 0.97) {
      heard.add(idFor(item))
      ready()
    }
  }
  const pos = player.currentTime / duration
  $('#seek').value = pos * 1000
  $('#cursor').style.left = pos * 100 + '%'
  $('#clock').textContent = `${fmt(player.currentTime)} / ${fmt(duration)} s`
  $('#play').textContent = player.paused ? '▶　试听' : 'Ⅱ　暂停'
  cancelAnimationFrame(frame)
  if (!player.paused) frame = requestAnimationFrame(progress)
}
function play() {
  const token = sequence
  player.playbackRate = rate
  player.play().catch((e) => {
    if (token === sequence && e.name !== 'AbortError') message('录音播放失败，请刷新后重试')
  })
}
function switchSource(source, start) {
  stop()
  playing = source
  const { item, draft, index } = source
  const token = sequence
  const path = url(item, draft)
  const clip = draft ? item.draft.meta : item
  player.src = path
  player.preservesPitch = true
  player.defaultPlaybackRate = player.playbackRate = rate
  player.onloadedmetadata = player.onpause = player.onended = player.ontimeupdate = progress
  player.onplaying = () => {
    if (
      token !== sequence ||
      player.paused ||
      player.currentSrc !== new URL(path, location.href).href
    )
      return
    source.started = true
    ready()
    progress()
  }
  for (const btn of desk.querySelectorAll('[data-source]'))
    btn.setAttribute('aria-pressed', Number(btn.dataset.source) === index)
  $('#sourceNote').textContent = index
    ? `正在对照「${item.text}」。音拍和听审表仍对应「${current.text}」。`
    : `合成速度 ${fmt(clip.speed ?? (headword(item) ? 0.88 : 0.92))}× · ${clip.semitones ? clip.semitones + ' 半音' : '原音高'} · 曲线仅辅助听辨`
  progress()
  ready()
  plot(path, token)
  if (start) play()
}
function setupPlayer(sources) {
  sources.forEach((s, index) => {
    const source = { ...s, index }
    $(`[data-source="${index}"]`).onclick = () => {
      if (playing?.index === index) {
        player.currentTime = 0
        play()
      } else switchSource(source, true)
    }
  })
  $('#play').onclick = () => (player.paused ? play() : player.pause())
  $('#repeat').onclick = () => {
    player.loop = !player.loop
    $('#repeat').setAttribute('aria-pressed', player.loop)
  }
  $('#repeat').setAttribute('aria-pressed', player.loop)
  for (const btn of desk.querySelectorAll('[data-rate]')) {
    btn.onclick = () => {
      rate = Number(btn.dataset.rate)
      player.playbackRate = rate
      for (const other of desk.querySelectorAll('[data-rate]'))
        other.setAttribute('aria-pressed', other === btn)
    }
  }
  $('#seek').oninput = (e) => {
    if (!Number.isFinite(player.duration)) return
    player.currentTime = (player.duration * Number(e.target.value)) / 1000
    progress()
  }
  switchSource({ ...sources[0], index: 0 }, false)
}
function ready() {
  if (!current || !$('#evaluation')) return
  const d = drafts.get(idFor(current))
  const reason = pending
    ? '正在保存…'
    : playing?.index !== 0
      ? '请切回待审录音，再保存结论。'
      : !heard.has(idFor(current))
        ? '请先完整试听当前录音。'
        : !d?.result
          ? '请选择听审结论。'
          : d.result === 'fix' && (!d.flags.length || !d.note.trim())
            ? '请选择问题并填写返工原因。'
            : ''
  $('#save').disabled = !!reason
  $('#notice').textContent = reason || '仅保存本机听审记录，不会自动审批或替换素材。'
}
async function submit(i, action, fields) {
  if (pending) return
  pending = true
  $('#evaluation').inert = true
  $('#filters').inert = $('#inventory').inert = true
  ready()
  try {
    const result = await post(i, action, fields)
    drafts.delete(idFor(i))
    $('#redo').close()
    pending = false
    load(result, i.id)
    message(action === 'rework' ? '已退回制作队列，正式文件保留' : '已保存本版本的听审记录')
  } catch (error) {
    message(error.message)
  } finally {
    pending = false
    $('#filters').inert = $('#inventory').inert = false
    if ($('#evaluation')) $('#evaluation').inert = false
    ready()
  }
}
function redo(i) {
  player.pause()
  const dialog = $('#redo')
  dialog.innerHTML = `<h2>退回返工 · ${esc(i.title)}</h2>
 <p>${i.draft ? '这会撤下当前候选，保留正式文件和听审历史。' : '这会将素材标为待返工，保留正式录音。'}不会自动合成。</p>
 <label for="reason">写入制作队列的返工原因</label>
 <textarea id="reason" rows="3" maxlength="300">${esc(i.pronunciation.latest.note.slice(0, 300))}</textarea>
 <div class="actions"><button id="cancel">取消</button><button class="primary" id="sendRework">确认退回</button></div>`
  $('#cancel').onclick = () => dialog.close()
  $('#sendRework').onclick = async (e) => {
    const note = $('#reason').value.trim()
    if (!note) {
      $('#reason').focus()
      return
    }
    const btn = e.currentTarget
    btn.disabled = true
    await submit(i, 'rework', { pronunciationVersion: idFor(i), note })
    btn.disabled = false
  }
  dialog.showModal()
}
function setupForm(i) {
  const form = $('#evaluation')
  const version = idFor(i)
  form.oninput = () => {
    const fields = new FormData(form)
    const result = fields.get('result')
    const accent = fields.get('accent') ? Number(fields.get('accent')) : null
    reviewer = fields.get('reviewer')
    const token = drafts.get(version)?.token ?? crypto.randomUUID()
    drafts.set(version, {
      version,
      token,
      accent,
      result,
      note: fields.get('note'),
      reviewer,
      flags: result === 'fix' ? fields.getAll('flags') : [],
    })
    $('#problems').hidden = result !== 'fix'
    if (headword(i)) $('#pattern').innerHTML = accentHTML(i, accent)
    ready()
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!$('#save').disabled) submit(i, 'pronunciation', drafts.get(version))
  }
  if ($('#rework')) $('#rework').onclick = () => redo(i)
}
function render(i) {
  const n = visible.indexOf(i)
  const sources = sourceButtons(i)
  desk.innerHTML = `<article class="box">
 <div class="rowtitle"><div class="category">${types[i.kind]}　${esc(i.key)}　${activeBadge(i)}</div>
 <div class="steps"><button id="previous" ${!n ? 'disabled' : ''} aria-label="上一条">‹</button><small>${n + 1} / ${visible.length}</small><button id="next" ${n === visible.length - 1 ? 'disabled' : ''} aria-label="下一条">›</button></div></div>
 <div class="subject"><h2 class="${headword(i) ? '' : 'sentence'}" lang="ja">${esc(i.text)}</h2>
 <p><span lang="ja">${esc(i.reading)}</span>　${esc(headword(i) ? i.meaning : i.translation)}</p>
 ${i.spoken === i.text ? '' : `<p class="hint">指定合成文本　${esc(i.spoken)}</p>`}</div>
 ${audioPanel(i, sources)}
 ${moraStrip(i)}
 ${headword(i) ? `<section id="pattern">${accentHTML(i, drafts.get(idFor(i))?.accent)}</section>` : ''}
 </article>
 <aside>${reviewPane(i)}
 <div class="tips"><h3>听审提示</h3>
 <p>${headword(i) ? '先确认每一拍，再听下降位置。拿不准时保留音调空白。' : '留意助词、数字读法和句间停顿。句子不套用单词音调。'}</p>
 <p>建议返工只记录问题。确认退回后，才会进入制作队列。</p>
 ${i.pronunciation.archived ? `<p>另有 ${i.pronunciation.archived} 条其他版本记录，可导出查看。</p>` : ''}</div></aside>`
  $('#previous').onclick = () => step(visible[n - 1])
  $('#next').onclick = () => step(visible[n + 1])
  setupForm(i)
  setupPlayer(sources)
  history.replaceState(null, '', '/pronunciation?item=' + encodeURIComponent(i.id))
}
$('#state').innerHTML =
  options({
    '': '全部听审状态',
    ...statuses,
    draft: '有候选录音',
    marked: '已标音调',
  }) +
  '<optgroup label="最新听审问题">' +
  options(
    Object.fromEntries(Object.entries(flags).map(([key, v]) => ['flag:' + key, '返工 · ' + v])),
  ) +
  '</optgroup>'
$('#risk').innerHTML = options({
  '': '全部检查要点',
  ...Object.fromEntries(
    ['长音', '促音', '拗音', '拨音', '合写', '助词', '数字与量词', '指定读音', '音调待核'].map(
      (k) => [k, k],
    ),
  ),
})
$('#types').onclick = (e) => {
  const btn = e.target.closest('[data-kind]')
  if (btn && !pending) {
    kind = btn.dataset.kind
    stats()
    select(current?.id)
  }
}
$('#rows').onclick = (e) => {
  const btn = e.target.closest('[data-item]')
  if (btn) step(visible.find((i) => i.id === btn.dataset.item))
}
$('#searchInput').oninput = $('#risk').onchange = $('#state').onchange = () => select(current?.id)
async function refresh() {
  if (pending || $('#refresh').disabled) return
  $('#refresh').disabled = true
  try {
    const [result, machine, pairs] = await Promise.all([
      api('/api/state'),
      api('/accent-reference.json'),
      api('/contrasts.json'),
    ])
    if (pending || (data && result.revision < data.revision)) return
    refs = machine.entries
    contrasts = pairs
    load(result, new URLSearchParams(location.search).get('item') ?? 'word:train-01')
  } catch (error) {
    $('#stats').textContent = '读取失败，请重新扫描'
    message(error.message)
  } finally {
    $('#refresh').disabled = false
  }
}
$('#refresh').onclick = refresh
refresh()
