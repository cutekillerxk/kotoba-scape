const $ = (s) => document.querySelector(s)
const kinds = {
  art: '词图',
  word: '词头语音',
  example: '例句语音',
  pair: '辨析词头',
  transfer: '情境听力',
  scene: '场景图',
}
const statuses = {
  review: '待审校',
  missing: '待制作',
  queued: '已排队',
  candidate: '候选待审',
  approved: '已通过',
  rework: '需返工',
  failed: '制作失败',
  stale: '需重审',
  blocked: '检查异常',
}
const events = {
  queued: '加入队列',
  approve: '审校通过',
  apply: '已应用候选',
  rework: '退回返工',
  cancel: '移出队列',
  candidate: '候选已就绪',
  failed: '制作失败',
  focus: '调整裁切焦点',
}
const tabs = {
  library: '素材库',
  queue: '制作队列',
  quality: '插画质检',
  pronunciation: '发音质检',
  history: '审校记录',
}
const conclusions = { untested: '未检测', clear: '图意清晰', context: '需要语境', fix: '建议复核' }
const paths = {
  refresh: 'M21 4v6h-6M3 20v-6h6M20.5 9a9 9 0 0 0-16.9-.6M3.5 15a9 9 0 0 0 16.9.6',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0M16 16l5 5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  plus: 'M12 5v14m-7-7h14',
  check: 'M4 12l5 5L20 6',
  back: 'm14 6-6 6 6 6',
  next: 'm10 6 6 6-6 6',
  sound: 'M3 10v4m4-8v12M12 3v18m5-14v10m4-7v4',
  empty: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.01',
  close: 'M6 6l12 12M6 18 18 6',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1',
  zoom: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
}
const icon = (k) =>
  `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"></path></svg>`
const html = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const pad = (n) => String(n).padStart(2, '0')
const btn = (op, label, cls = '', disabled = false) =>
  `<button type="button" data-do="${op}" class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`
const option = (s, v) => `<option value="${html(s)}">${html(v)}</option>`
const audio = (i) => !['art', 'scene'].includes(i.kind)
const queueItem = (i) =>
  ['queued', 'failed', 'rework', 'candidate', 'stale', 'blocked'].includes(i.status)
const canQueue = (i) => i.kind !== 'scene' && !['queued', 'candidate'].includes(i.status)
const label = (i) => `<span class="tag ${i.status}">${statuses[i.status]}</span>`
const date = (v) =>
  new Date(v).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const note = (x) => `<p class="warning">${html(x)}</p>`
const modal = $('#modal')
let data,
  tab = 'library',
  kind = 'art',
  id,
  visible = [],
  page = 0,
  selected = new Set(),
  timer,
  pending = false,
  working = false,
  stop = false
const current = () => data.items.find((i) => i.id === id)
const nextJobs = () => data.items.filter((i) => audio(i) && ['queued', 'failed'].includes(i.status))
const pageSize = 12
function url(i, draft = false) {
  const source = draft ? i.draft : i
  const ref = !draft && i.slot != null ? data.items.find((x) => x.file === i.file) : i
  return `/api/file?id=${encodeURIComponent(ref.id)}&v=${draft ? source.hash : source.sha256}${draft ? '&draft=1' : ''}`
}
function picture(i, draft = false) {
  if (audio(i))
    return `<div class="placeholder sound">${icon('sound')}<small>${(i.draft?.meta.seconds ?? i.seconds) ? (i.draft?.meta.seconds ?? i.seconds).toFixed(2) + ' s' : '—'}</small></div>`
  if (!draft && !i.available)
    return `<div class="placeholder">${icon('empty')}<small>${html(i.key)}</small></div>`
  const slot = draft ? null : i.slot
  const x = slot == null ? 0 : (slot % 3) * 50,
    y = slot == null ? 0 : Math.floor(slot / 3) * 100
  const focus = draft ? i.draft.meta : i
  return `<div role="img" aria-label="${html(focus.alt || i.title)}" class="picture"><div style="background-image:url('${url(i, draft)}');background-size:${slot == null ? '100% 100%' : '300% 200%'};background-position:${x}% ${y}%;left:${focus.focusX ?? 50}%;top:${focus.focusY ?? 50}%;transform:translate(-${focus.focusX ?? 50}%,-${focus.focusY ?? 50}%) scale(1.012)"></div></div>`
}
function toast(s) {
  clearTimeout(timer)
  $('#toast').hidden = false
  $('#toast').textContent = s
  timer = setTimeout(() => ($('#toast').hidden = true), 4000)
}
function filter() {
  const q = $('#query').value.trim().toLocaleLowerCase(),
    st = $('#status').value,
    group = $('#group').value
  return data.items
    .filter(
      (i) =>
        (tab === 'library' || (tab === 'queue' ? queueItem(i) : i.events.length)) &&
        (!kind || i.kind === kind) &&
        (!group || Number(group) === i.group) &&
        (!st || i.status === st) &&
        (!q ||
          [i.title, i.id, i.reading, i.meaning, i.text, i.example, i.translation, i.note]
            .join(' ')
            .toLocaleLowerCase()
            .includes(q)),
    )
    .sort((a, b) =>
      tab === 'history'
        ? String(b.updated).localeCompare(String(a.updated))
        : (a.group ?? Infinity) - (b.group ?? Infinity),
    )
}
function statusBar() {
  const total = data.summary
  const queue = data.items.filter(queueItem)
  $('#heading').textContent = tabs[tab]
  $('#nav').innerHTML = Object.entries(tabs)
    .map(([k, v]) =>
      btn(
        'tab:' + k,
        v + (k === 'queue' && queue.length ? `<b>${queue.length}</b>` : ''),
        k === tab ? 'active' : '',
      ),
    )
    .join('')
  $('#summary').textContent =
    tab === 'library'
      ? `共 ${total.total} 项 · 已有素材 ${total.available} 项 · ${total.counts.missing ?? 0} 项待制作`
      : tab === 'queue'
        ? `${queue.length} 项待处理 · ${nextJobs().length} 条语音可合成 · ${total.counts.candidate ?? 0} 项候选待审`
        : `已通过 ${total.approved} 项 · 复核记录保存在本机`
  $('#tools').innerHTML =
    tab === 'queue'
      ? (working
          ? btn('pause', stop ? '当前一条完成后暂停' : '暂停合成', 'primary', stop)
          : btn('run', '合成队列语音', 'primary', !nextJobs().length)) +
        btn(
          'prompts',
          icon('download') + '导出绘图任务',
          '',
          !data.items.some((i) => i.kind === 'art' && i.status === 'queued'),
        ) +
        btn(
          'bulk',
          '批量导入词图',
          '',
          working || !data.items.some((i) => i.kind === 'art' && i.status === 'queued'),
        )
      : btn('export', icon('download') + '台账与导出')
  $('#warning').innerHTML = [
    ...data.errors,
    total.issues ? `${total.issues} 项检查异常，请在制作队列中核对。` : '',
  ]
    .filter(Boolean)
    .map(note)
    .join('')
  const scope = data.items.filter(
    (i) => tab === 'library' || (tab === 'queue' ? queueItem(i) : i.events.length),
  )
  $('#tabs').innerHTML = Object.entries(tab === 'library' ? kinds : { '': '全部', ...kinds })
    .map(([k, v]) =>
      btn(
        'kind:' + k,
        v + ` <b>${k ? scope.filter((i) => i.kind === k).length : scope.length}</b>`,
        k === kind ? 'active' : '',
      ),
    )
    .join('')
}
function batch() {
  const all = visible.filter(canQueue)
  const chosen = all.filter((i) => selected.has(i.id))
  $('#batch').innerHTML =
    `<label><input type="checkbox" id="all" ${chosen.length && chosen.length === all.length ? 'checked' : ''} ${!all.length ? 'disabled' : ''}>全选可排队项</label><span>${chosen.length ? '已选 ' + chosen.length + ' 项' : '共 ' + visible.length + ' 项'}</span>` +
    btn('batch', icon('plus') + '加入队列', 'small', !chosen.length || working)
  $('#all').indeterminate = chosen.length > 0 && chosen.length < all.length
}
function display() {
  if (!data) return
  statusBar()
  visible = filter()
  page = Math.min(page, Math.max(0, Math.ceil(visible.length / pageSize) - 1))
  const slice = visible.slice(page * pageSize, (page + 1) * pageSize)
  if (!slice.some((i) => i.id === id)) id = slice[0]?.id
  batch()
  $('#list').innerHTML =
    slice
      .map(
        (i) => `<article class="card ${id === i.id ? 'picked' : ''}">
    ${canQueue(i) ? `<input type="checkbox" aria-label="选择 ${html(i.title)} ${kinds[i.kind]}" value="${i.id}" ${selected.has(i.id) ? 'checked' : ''}>` : ''}
    <button class="open" data-do="item:${i.id}" aria-pressed="${id === i.id}">
    ${picture(i, !!i.draft)}
    <div class="meta"><div><strong lang="ja">${html(i.title)}</strong>${label(i)}</div><small>${tab === 'library' && !audio(i) ? html(i.reading || i.key) : kinds[i.kind]} ${i.meaning !== i.title ? '· ' + html(i.meaning) : ''}</small></div></button></article>`,
      )
      .join('') ||
    `<div class="empty">${icon('check')}<h3>${tab === 'queue' ? '当前没有匹配的任务' : tab === 'history' ? '暂无匹配的记录' : '没有匹配的素材'}</h3>${btn('reset', '查看全部素材')}</div>`
  $('#pages').innerHTML =
    visible.length > pageSize
      ? btn('prev', icon('back') + '上一页', '', !page) +
        `<span>${page + 1} / ${Math.ceil(visible.length / pageSize)}</span>` +
        btn('next', '下一页' + icon('next'), '', (page + 1) * pageSize >= visible.length)
      : ''
  details()
}
function media(i, draft) {
  if (!i.available && !draft) return ''
  if (audio(i))
    return `<audio controls preload="metadata" aria-label="${draft ? '试听候选' : '试听当前语音'}" src="${url(i, draft)}"></audio>`
  return `<button type="button" data-do="${draft ? 'zoomDraft' : 'zoom'}" class="hero" aria-label="放大${draft ? '候选图' : '插画'}">${picture(i, draft)}<span class="expand">${icon('zoom')}</span></button>`
}
function details() {
  const i = current(),
    el = $('#detail')
  if (!i) {
    el.innerHTML = ''
    el.hidden = true
    return
  }
  el.hidden = false
  const d = !!i.draft
  const parts = []
  if (d)
    parts.push(btn('apply', icon('check') + '通过并应用', 'primary'), btn('rework', '退回返工'))
  else if (i.status === 'queued' || i.status === 'failed') {
    if (audio(i)) parts.push(btn('render', '合成候选语音', 'primary', working))
    else parts.push(btn('import', '导入候选图', 'primary'), btn('prompt', '绘图提示词'))
    parts.push(btn('cancel', '移出队列', 'plain', working))
  } else {
    if (i.available && !i.issues.length && i.status !== 'approved')
      parts.push(btn('approve', icon('check') + '审校通过', 'primary'))
    if (i.available && i.status !== 'rework') parts.push(btn('rework', '退回返工'))
    if (canQueue(i) && !['review', 'approved'].includes(i.status))
      parts.push(btn('queue', icon('plus') + '加入队列', parts.length ? '' : 'primary'))
    if (i.kind === 'art' && !i.available) parts.push(btn('prompt', '绘图提示词'))
  }
  const alt = d ? i.draft.meta.alt : i.alt
  const reading = i.kind === 'example' || i.kind === 'transfer' ? '' : i.reading
  const line = audio(i) && i.kind !== 'word' && i.kind !== 'pair' ? i.text : i.example
  el.innerHTML = `<div class="stamp"><span>${kinds[i.kind]} · ${html(i.key)}</span>${label(i)}</div>
    ${d ? '<small>候选版本</small>' : ''}${media(i, d)}
    ${d && i.available ? `<details><summary>对照当前正式版</summary>${media(i, false)}</details>` : ''}
    <div class="title"><h2 lang="ja">${html(i.title)}</h2><span>${html(reading)}</span></div>
    ${i.title !== i.meaning ? `<div class="meaning">${html(i.meaning)}</div>` : ''}
    ${line ? `<div class="excerpt"><p lang="ja">${html(line)}</p><p>${html(i.translation)}</p></div>` : ''}
    ${audio(i) ? `<p class="kana">合成读音　${html((d ? i.draft.meta.kana : i.kana) || '—')}</p>` : ''}
    ${i.note ? note('制作说明 · ' + i.note) : ''}${i.issues.map(note).join('')}${i.failure ? note(i.failure) : ''}
    ${i.pronunciation ? `<div class="art-check"><span>发音 · ${{ untested: '未听审', pass: '听审通过', fix: '建议返工' }[i.pronunciation.outcome]} · ${i.pronunciation.reviews.length} 条记录</span><a href="/pronunciation?item=${encodeURIComponent(i.id)}">发音质检 →</a></div>` : ''}
    ${i.quality ? `<div class="art-check"><span>图意 · ${conclusions[i.quality.outcome]} · ${i.quality.reviews.length} 条记录</span>${['candidate', 'review', 'approved'].includes(i.status) ? `<a href="/quality?focus=${encodeURIComponent(i.id)}">调整焦点</a>` : ''}<a href="/quality?item=${encodeURIComponent(i.id)}">单图复核 →</a></div>` : ''}
    <div class="actions">${parts.join('')}</div>
    ${!i.available && !d && !audio(i) ? '<p class="hint">按例句制作独立词图。应用前，学习页会继续使用共用场景。</p>' : ''}
    <details><summary>来源与文件</summary><dl>${[
      ['工具', i.tool],
      ['许可', i.license],
      ['说明', i.source],
      ['正式文件', i.file],
      ['合成语速', i.draft?.meta.speed ?? i.requestedSpeed ?? i.speed],
      [
        '音高调整',
        audio(i)
          ? (i.draft?.meta.semitones ?? i.requestedSemitones ?? i.semitones ?? 0) + ' 半音'
          : null,
      ],
      ['已用提示词', i.draft?.meta.prompt ?? i.savedPrompt],
      ['画面', alt],
      ['候选摘要', i.draft?.hash],
      ['文件摘要', i.sha256],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `<dt>${k}</dt><dd>${html(v)}</dd>`)
      .join('')}</dl></details>
    ${
      i.events.length
        ? `<details ${tab === 'history' ? 'open' : ''}><summary>操作记录 · ${i.events.length}</summary>${i.events
            .toReversed()
            .map(
              (e) =>
                `<p class="record">${date(e.at)}　${events[e.type]} ${html(e.reviewer)}<br>${html(e.reason || e.note || e.message)}</p>`,
            )
            .join('')}</details>`
        : ''
    }`
}
function dialog(title, body, submit, fn) {
  modal.className = ''
  modal.innerHTML = `<form><div class="modal-title"><h2>${html(title)}</h2>${btn('close', icon('close'), 'plain')}</div>${body}<p id="error" role="alert"></p>${submit ? `<footer>${btn('close', '取消')}<button class="primary" type="submit">${submit}</button></footer>` : ''}</form>`
  modal.querySelector('.modal-title button').setAttribute('aria-label', '关闭')
  modal.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    if (pending || !fn) return
    const form = e.target
    form.querySelector('[type=submit]').disabled = true
    const error = form.querySelector('#error')
    try {
      await fn(Object.fromEntries(new FormData(form)))
      modal.close()
    } catch (err) {
      error.textContent = err.message
    } finally {
      form.querySelector('[type=submit]').disabled = false
    }
  }
  modal.showModal()
}
function jobList(entries) {
  const must = entries.some(
    (i) => i.available && !['stale', 'failed', 'blocked'].includes(i.status) && !i.note,
  )
  const speech = entries.some(audio)
  const settings = speech
    ? '<label>本地合成语速 <select name="speed"><option value="">沿用当前语速（新例句 1.00）</option><option value="0.8">慢速 0.8</option><option value="1">自然语速 1.0</option><option value="1.1">快速 1.1</option></select></label><label>音高 <select name="semitones"><option value="">沿用当前音高</option><option value="0">原音高</option><option value="-3">降低 3 个半音</option><option value="2">升高 2 个半音</option></select></label><p class="hint">新例句默认 1.00 倍、原音高。语速和音高会实际改变合成。备注供审校参考，纠正读音需修改合成文本。</p>'
    : ''
  dialog(
    `加入 ${entries.length} 项制作任务`,
    `<p>插画任务可导出提示词。语音需在队列中启动本地合成。正式素材会保留到审批完成。</p><div class="pills">${entries
      .slice(0, 10)
      .map((i) => `<span>${html(i.title)} · ${kinds[i.kind]}</span>`)
      .join(
        '',
      )}${entries.length > 10 ? '…' : ''}</div>${settings}<label>制作说明${must ? '（重做已有素材必填）' : ''}<textarea name="note" placeholder="${speech ? '例如：放慢句子，检查长音。' : '例如：窗外应能看到海，画面中间保留窗框。'}" maxlength="500" ${must ? 'required' : ''}></textarea></label>`,
    '确认加入',
    async (fields) => {
      fields.speed = fields.speed ? Number(fields.speed) : null
      fields.semitones = fields.semitones ? Number(fields.semitones) : null
      await post('queue', entries, fields)
      switchTab('queue')
      toast('已保存到本机队列')
    },
  )
}
function review(i, act) {
  const redo = act === 'rework',
    apply = act === 'apply'
  const flagged = !redo && i.quality?.outcome === 'fix'
  const msg = audio(i) ? '请核对读音、长短音、停顿与音量。' : '请核对主体、动作、例句和横向裁切。'
  dialog(
    (redo ? '退回返工' : apply ? '通过并应用候选' : '确认审校通过') + ' · ' + i.title,
    `<p>${msg}${apply ? '将更新本地正式文件和索引，原文件保存在本机。不自动提交 Git。' : ''}</p>
    ${!redo && i.pronunciation?.outcome === 'fix' ? note('这条语音有待处理的听审问题，请先核对发音质检记录。') : ''}
    ${flagged ? note('这幅插画有误认或画面问题记录。请先在插画质检中核对，确认仍可使用再通过。') : ''}
    ${apply && !audio(i) ? '<p class="hint">画面说明和提示词将随图片保存到项目。请确认其中没有隐私或内部备注。</p>' : ''}
    <label>审校人<input name="reviewer" maxlength="60" placeholder="本地审校"></label>
    <label>${redo ? '返工原因（必填）' : '审校备注'}<textarea name="note" maxlength="500" placeholder="${redo ? '例如：请重做例句里的长音。' : '可留空'}" ${redo ? 'required' : ''}></textarea></label>
    ${
      redo
        ? ''
        : `<div class="fields">${[
            ['attempts', '生成次数'],
            ['costCny', '成本（元）'],
            ['minutes', '审校（分钟）'],
          ]
            .map(
              ([k, v]) =>
                `<label>${v}<input name="${k}" type="number" step="${k === 'attempts' ? 1 : 'any'}" min="${k === 'attempts' ? 1 : 0}" placeholder="未知" value="${k === 'attempts' && !apply ? (i.attempts ?? '') : ''}"></label>`,
            )
            .join('')}</div><p class="hint">仅填已知数据，留空不计入均值。</p>`
    }`,
    redo ? '退回返工' : apply ? '通过并应用' : '确认通过',
    async (f) => {
      for (const k of ['minutes', 'costCny', 'attempts']) f[k] = f[k] ? Number(f[k]) : null
      await post(act, [i], { ...f, hash: i.draft?.hash })
      toast('已保存复核记录')
    },
  )
}
function showPrompt(i) {
  dialog(
    '绘图任务 · ' + i.title,
    `<p>将提示词和第一组参考图交给内置 ImageGen。得到单张 PNG 后回到这里导入。</p><textarea id="prompt" rows="11" readonly>${html(i.prompt)}</textarea>${btn('copy', icon('copy') + '复制提示词', 'primary')}`,
  )
}
function readPNG(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 6 * 1024 * 1024) {
      reject(Error(file.name + ' 超出 6 MiB'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(Error('图片读取失败'))
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(file)
  })
}
function bulk() {
  const urls = []
  let jobs = []
  dialog(
    '批量导入词图',
    `<p>使用任务清单中的文件名，例如 train-03.png。只导入仍在队列中的图片，已保存的候选会跳过。</p>
  <input type="file" multiple accept="image/png" required aria-label="选择多张 PNG">
  <p id="match"></p><div id="thumbs"></div>
  <label class="inline"><input name="confirm" type="checkbox" required>这些图使用清单提示词及内置 ImageGen 制作，可按 CC BY 4.0 公开使用。</label>`,
    '逐张保存候选',
    async (f) => {
      if (!jobs.length) throw Error('没有与队列匹配的 PNG')
      const valid = new Set(jobs.map((j) => j.i.id))
      if (valid.size !== jobs.length) throw Error('发现同名词图，请只选择每项的一个版本')
      const area = $('#match')
      for (const [n, { file, i, img }] of jobs.entries()) {
        if (!data.items.some((row) => row.id === i.id && row.status === 'queued')) continue
        area.textContent = `正在保存 ${n + 1} / ${jobs.length} · ${file.name}`
        await img.decode()
        if (!img.naturalWidth || img.naturalWidth !== img.naturalHeight)
          throw Error(file.name + ' 应为正方形 PNG')
        await post('import', [i], {
          confirm: f.confirm === 'on',
          png: await readPNG(file),
          alt: f['alt' + n],
          prompt: i.prompt,
        })
      }
      toast('匹配的词图已保存，请逐项复核')
    },
  )
  modal.addEventListener('close', () => urls.forEach((u) => URL.revokeObjectURL(u)), { once: true })
  const input = modal.querySelector('input[type=file]')
  input.onchange = () => {
    jobs = []
    const gallery = $('#thumbs')
    gallery.innerHTML = ''
    for (const file of input.files) {
      const i = data.items.find(
        (x) =>
          x.kind === 'art' && x.status === 'queued' && x.key + '.png' === file.name.toLowerCase(),
      )
      if (!i) continue
      const url = URL.createObjectURL(file)
      urls.push(url)
      const row = document.createElement('div')
      row.className = 'thumb'
      row.innerHTML = `<img alt="预览" src="${url}"><label>${html(i.title)} · ${html(i.key)}<input name="alt${jobs.length}" required maxlength="180" placeholder="填写画面说明"></label>`
      gallery.append(row)
      jobs.push({ i, file, img: row.querySelector('img') })
    }
    $('#match').textContent = `匹配 ${jobs.length} 张 · 跳过 ${input.files.length - jobs.length} 张`
  }
}
function upload(i) {
  dialog(
    '导入候选图 · ' + i.title,
    `<p>单张正方形 PNG，边长 480～2048 像素，最大 6 MiB。</p>
    <input type="file" name="file" accept="image/png" required aria-label="选择 PNG">
    <img id="localImage" hidden alt="预览">
    <label>画面说明<input name="alt" required maxlength="180" placeholder="例如：从电车的车窗望见蔚蓝的大海。"></label>
    <details><summary>横图裁切与实际提示词</summary><div class="fields">
    <label>横向焦点<input type="number" name="focusX" min="0" max="100" value="50"></label>
    <label>纵向焦点<input type="number" name="focusY" min="0" max="100" value="50"></label></div>
    <textarea name="prompt" aria-label="实际提示词" maxlength="4000" rows="5">${html(i.prompt)}</textarea></details>
    <label class="inline"><input name="confirm" type="checkbox" required>此图为本项目用 OpenAI ImageGen 生成，可按 CC BY 4.0 公开使用。</label>`,
    '保存候选',
    async (f) => {
      const image = $('#localImage')
      await image.decode()
      if (
        image.naturalWidth !== image.naturalHeight ||
        !image.src.startsWith('data:image/png;base64,')
      )
        throw Error('需要一张正方形 PNG')
      await post('import', [i], {
        alt: f.alt,
        focusX: Number(f.focusX),
        focusY: Number(f.focusY),
        prompt: f.prompt,
        confirm: f.confirm === 'on',
        png: image.src.split(',')[1],
      })
      toast('已暂存，请检查候选后再应用')
    },
  )
  const input = modal.querySelector('input[type=file]')
  input.onchange = () => {
    const img = $('#localImage')
    img.hidden = true
    img.removeAttribute('src')
    const file = input.files[0]
    if (!file) return
    if (file.size > 6 * 1024 * 1024) {
      input.value = ''
      $('#error').textContent = '文件过大'
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (input.files[0] === file) {
        img.src = reader.result
        img.hidden = false
      }
    }
    reader.readAsDataURL(file)
  }
}
async function api(url, options) {
  const res = await fetch(url, options)
  const info = await res.json()
  if (!res.ok) throw Error(info.error || '读取失败')
  return info
}
async function refresh() {
  data = await api('/api/state')
  const filter = $('#group')
  const previous = Number(filter.value)
  const groups = [...new Set(data.items.map((i) => i.group).filter(Number.isInteger))].sort(
    (a, b) => a - b,
  )
  filter.innerHTML =
    option('', '所有词组') + groups.map((n) => option(n, '第 ' + pad(n) + ' 组')).join('')
  if (groups.includes(previous)) filter.value = String(previous)
  selected.clear()
  display()
}
async function post(action, entries, fields = {}) {
  if (pending) throw Error('正在保存上一条操作')
  pending = true
  try {
    const items = entries.map((i) => ({ id: i.id, fingerprint: i.fingerprint }))
    data = await api('/api/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio': '1' },
      body: JSON.stringify({ ...fields, revision: data.revision, items, action }),
    })
    selected.clear()
    display()
  } finally {
    pending = false
  }
}
function batchAudio(jobs) {
  dialog(
    '合成候选语音',
    `<p>共有 ${jobs.length} 条。使用本机 Open JTalk 和 FFmpeg，逐条保存候选。已合成的候选不会重复制作。</p>`,
    '开始合成',
    async () => {
      modal.close()
      stop = false
      working = true
      let n = 0
      try {
        for (const i of jobs) {
          if (stop) break
          statusBar()
          $('#summary').textContent =
            `正在合成 ${n + 1} / ${jobs.length} · ${i.title} · ${kinds[i.kind]}`
          await post('render', [i])
          n++
        }
        toast(`${stop ? '已暂停，' : '已完成，'}生成 ${n} 条候选`)
      } catch (e) {
        await refresh()
        toast(e.message)
      } finally {
        working = false
        display()
      }
    },
  )
}
function report() {
  const s = data.summary
  const stat = (v, unit, n = 1) =>
    v.value == null ? '未记录' : `${(v.value * n).toFixed(2)} ${unit}（${v.n} 项）`
  dialog(
    '生产台账',
    `<p>本机共 ${s.total} 项，已通过 ${s.approved} 项。以下指标只统计通过审校且有记录的素材。</p>
  <dl><dt>平均成本</dt><dd>${stat(s.costCny, '元')}</dd><dt>平均审校</dt><dd>${stat(s.minutes, '分钟')}</dd><dt>返工率</dt><dd>${stat(s.reworkRate, '%', 100)}</dd></dl>
  <div class="actions"><a class="button primary" href="/api/export?format=csv" download>导出 CSV</a><a class="button" href="/api/export?format=json" download>完整记录 JSON</a></div>
  <p class="hint">导出内容含本机审校人及备注。完整记录还包含历史操作、插画质检回答和发音听审记录。</p>`,
  )
}
function change() {
  page = 0
  id = undefined
  selected.clear()
  display()
}
function clearFilters() {
  $('#query').value = ''
  $('#group').value = ''
  $('#status').value = ''
  change()
}
function switchTab(t) {
  if (t === 'quality' || t === 'pronunciation') {
    if (working || pending) return toast('请等待当前任务完成或暂停队列')
    location.href = '/' + t
    return
  }
  tab = t
  kind = t === 'library' ? 'art' : ''
  clearFilters()
}
document.addEventListener('click', async (e) => {
  const cmd = e.target.closest('[data-do]')?.dataset.do
  if (!cmd) return
  const [op, ...args] = cmd.split(':'),
    arg = args.join(':'),
    i = current()
  try {
    if (op === 'close') return modal.close()
    if (op === 'pause') {
      stop = true
      statusBar()
      return
    }
    if (op === 'refresh') {
      await refresh()
      toast('已重新核对文件、词义和审校记录')
      return
    }
    if (!data) return
    if (op === 'tab' || op === 'reset') return switchTab(arg || 'library')
    if (op === 'kind') {
      kind = arg
      return clearFilters()
    }
    if (op === 'item') {
      id = arg
      display()
      if (window.innerWidth <= 850) $('#detail').scrollIntoView({ block: 'start' })
      return
    }
    if (op === 'prev' || op === 'next') {
      page += op === 'next' ? 1 : -1
      display()
      $('#tabs').scrollIntoView({ block: 'start' })
      return
    }
    if (op === 'zoom' || op === 'zoomDraft') {
      dialog(i.title, picture(i, op === 'zoomDraft'))
      modal.className = 'zoom'
      return
    }
    if (op === 'export') return report()
    if (op === 'prompts') {
      location.href = '/api/export?format=prompts'
      return
    }
    if (op === 'copy') {
      try {
        await navigator.clipboard.writeText($('#prompt').value)
        e.target.closest('button').textContent = '已复制'
      } catch {
        $('#prompt').select()
        $('#error').textContent = '已选中，请按 Ctrl+C 复制'
      }
      return
    }
    if (pending || working) throw Error('请等待当前合成完成或暂停队列')
    if (op === 'bulk') return bulk()
    if (op === 'batch') return jobList(visible.filter((x) => selected.has(x.id) && canQueue(x)))
    if (op === 'queue') return jobList([i])
    if (op === 'cancel') {
      await post('cancel', [i])
      toast('已移出队列')
      return
    }
    if (['approve', 'rework', 'apply'].includes(op)) return review(i, op)
    if (op === 'run' || op === 'render') return batchAudio(op === 'run' ? nextJobs() : [i])
    if (op === 'prompt') return showPrompt(i)
    if (op === 'import') return upload(i)
  } catch (err) {
    toast(err.message)
  }
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.id === 'group' || el.id === 'status') return change()
  if (el.id === 'all') {
    selected = new Set(el.checked ? visible.filter(canQueue).map((i) => i.id) : [])
    display()
  } else if (el.closest('#list') && el.type === 'checkbox') {
    el.checked ? selected.add(el.value) : selected.delete(el.value)
    batch()
  }
})
$('#search').insertAdjacentHTML('afterbegin', icon('search'))
$('#refresh').innerHTML = icon('refresh')
$('#query').addEventListener('input', change)
$('#status').innerHTML =
  option('', '全部状态') +
  Object.entries(statuses)
    .map(([k, v]) => option(k, v))
    .join('')
const params = new URLSearchParams(location.search)
if (['queue', 'history'].includes(params.get('tab'))) {
  tab = params.get('tab')
  kind = ''
}
const linked = params.get('item')
if (Object.hasOwn(kinds, linked?.split(':')[0])) {
  kind = linked.split(':')[0]
  $('#query').value = linked
}
refresh().catch((e) => ($('#summary').textContent = e.message))
