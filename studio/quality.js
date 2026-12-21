const $ = (s) => document.querySelector(s)
const main = $('#main')
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const flags = {
  subject: '主体不清',
  direction: '动作或方向',
  anatomy: '人体或道具',
  crop: '裁切遮挡',
  text: '文字或标志',
  style: '画风不一致',
  other: '其他',
}
const results = { clear: '一眼看懂', context: '需要语境', miss: '容易误认' }
const outcomes = { untested: '未检测', clear: '图意清晰', context: '需要语境', fix: '建议复核' }
const sessionKey = 'kotobascape.art-check.v1'
const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
const option = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`
const getItem = (id) => info.items.find((i) => i.id === id)
const available = () => info.items.filter((i) => i.quality)
const issue = (r) => r.result === 'miss' || r.flags.length > 0
const date = (t) => dates.format(new Date(t))
let info,
  guide = {},
  round,
  paused = false,
  pending = false,
  toastTimer,
  recordFilter = 'tested',
  problemFilter = '',
  lostStorage = false

function message(text) {
  clearTimeout(toastTimer)
  const el = $('#toast')
  el.textContent = text
  el.hidden = false
  toastTimer = setTimeout(() => (el.hidden = true), 4600)
}

async function request(url, options) {
  const res = await fetch(url, options)
  const payload = await res.json()
  if (!res.ok) throw Error(payload.error || '读取失败')
  return payload
}

async function post(item, action, fields) {
  if (pending) throw Error('正在保存，请稍候')
  pending = true
  try {
    info = await request('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Studio': '1' },
      body: JSON.stringify({
        ...fields,
        action,
        revision: info.revision,
        items: [{ id: item.id, fingerprint: item.fingerprint }],
      }),
    })
  } finally {
    pending = false
  }
}

function remember() {
  try {
    if (round) sessionStorage.setItem(sessionKey, JSON.stringify({ ...round, paused }))
    else sessionStorage.removeItem(sessionKey)
  } catch {
    if (!lostStorage) message('浏览器未允许暂存，本轮进度在刷新后会丢失。已提交的记录仍在工作台。')
    lostStorage = true
  }
}
function restore() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(sessionKey))
    if (
      saved &&
      Array.isArray(saved.jobs) &&
      saved.jobs.length &&
      Array.isArray(saved.done) &&
      saved.done.length <= saved.jobs.length
    ) {
      round = saved
      paused = !!saved.paused
    }
  } catch {
    round = null
  }
}
function selected() {
  const scope = $('#scope').value,
    group = $('#artGroup').value
  return available().filter(
    (i) =>
      (!group || i.group === Number(group)) &&
      (scope === 'all' || (scope === 'draft' ? i.quality.draft : i.quality.outcome === scope)),
  )
}

function launch(list, mode, reviewer = '') {
  if (!list.length) return message('没有符合条件的词图')
  round = {
    mode,
    reviewer,
    jobs: list.map((i) => ({ id: i.id, version: i.quality.version, token: crypto.randomUUID() })),
    done: [],
  }
  paused = false
  remember()
  draw()
}

function begin(e) {
  e.preventDefault()
  const list = selected()
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  launch(list.slice(0, Number($('#size').value)), 'blind', $('#reviewer').value.trim())
}

function home() {
  const s = info.summary.quality
  const n = s.total - s.untested
  const solo = available().reduce(
    (n, i) => n + i.quality.reviews.filter((r) => r.mode === 'review').length,
    0,
  )
  const groups = Array.from(new Set(available().map((i) => i.group))).sort((a, b) => a - b)
  const drafts = available().filter((i) => i.quality.draft).length
  const hidden = info.items.filter((i) => i.kind === 'art' && !i.quality).length
  main.innerHTML = `<div class="intro"><div><h1>插画质检</h1><p>共 ${s.total} 张可检词图${drafts ? ` · 其中 ${drafts} 张为候选图` : ''} · ${hidden} 个位置暂不参与</p></div>
  <a class="button" href="/api/export?format=quality" download><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>导出质检 CSV</a></div>
  <div class="overview">
    <div class="box cover">
      <div class="eyebrow"><span class="aperture" aria-hidden="true"></span>图意盲测</div>
      <h2>先看图，再看词</h2>
      <p>写下第一眼看到的事物或动作。揭晓后对照例句，检查主体、动作方向和不同尺寸的裁切。</p>
      ${
        round
          ? `<div class="resume"><strong>${round.mode === 'blind' ? '盲测' : '单图复核'}进行中 · 第 ${round.done.length + 1} / ${round.jobs.length} 张</strong>
      <div class="actions"><button class="primary" id="resume">继续本轮</button><button id="end">结束本轮</button></div></div>`
          : `<form id="options"><div class="option-grid">
        <label>抽取范围<select id="scope">
        ${option('untested', '未检测 · ' + s.untested)}${option('all', '全部词图 · ' + s.total)}${option('draft', '仅候选 · ' + drafts)}${option('context', '需要语境 · ' + s.context)}${option('fix', '建议复核 · ' + s.fix)}${option('clear', '图意清晰 · ' + s.clear)}
        </select></label>
        <label>词组<select id="artGroup">${option('', '所有词组')}${groups.map((g) => option(g, '第 ' + String(g).padStart(2, '0') + ' 组')).join('')}</select></label>
        <label>每轮张数<select id="size">${option(6, '6 张')}${option(12, '12 张')}${option(999999, '全部')}</select></label>
        <label>审校人<input id="reviewer" placeholder="昵称，可留空" maxlength="40" autocomplete="off"></label>
      </div>
      <div class="start-row"><button class="primary" id="start">开始盲测</button><small>顺序随机 · 可随时暂停</small></div></form>`
      }
    </div>
    <div class="box meter">
      <h3>当前版本</h3>
      <div class="number"><strong>${n}</strong> / ${s.total} 张已检测</div>
      <div class="line">${['clear', 'context', 'fix', 'untested'].map((k) => `<i class="${k}" style="width:${s.total ? (100 * s[k]) / s.total : 0}%"></i>`).join('')}</div>
      <div class="measures">${Object.entries(outcomes)
        .map(([k, v]) => `<div><span><i class="${k}"></i>${v}</span><strong>${s[k]}</strong></div>`)
        .join('')}</div>
      <p class="hint">盲测 ${s.reviews - solo} 次 · 单图复核 ${solo} 次 · 历史记录 ${s.archived} 条。<br>同一版本有多次判断时，优先显示需复核的结论。</p>
    </div>
  </div>
  <section class="box log"><div class="log-top"><div><h3>质检明细</h3><p class="hint">展开后可见词义与原始回答。质检和正式入库分别操作。</p></div>
  <button id="records" aria-expanded="false" aria-controls="ledger">查看明细 ↓</button></div><div hidden id="ledger"></div></section>
  <div class="footnote">本机保存 · 导出包含昵称、第一印象和备注。已有候选时优先检测候选，缺图和异常文件请在<a href="/">素材库</a>处理。</div>`
  if (round) {
    $('#resume').onclick = () => {
      paused = false
      remember()
      draw()
    }
    $('#end').onclick = () => {
      if (window.confirm('结束本轮会丢弃当前尚未提交的内容。已保存的记录仍会保留。')) finish()
    }
  } else {
    const form = $('#options')
    if (!s.untested) $('#scope').value = 'all'
    function update() {
      const count = Math.min(Number($('#size').value), selected().length)
      $('#start').disabled = count === 0
      $('#start').textContent = count ? '开始盲测 · ' + count + ' 张 →' : '没有匹配的词图'
    }
    form.onchange = update
    form.onsubmit = begin
    update()
  }
  $('#records').onclick = () => {
    const show = $('#ledger').hidden
    $('#ledger').hidden = !show
    $('#records').setAttribute('aria-expanded', String(show))
    $('#records').textContent = show ? '收起明细 ↑' : '查看明细 ↓'
    if (show) ledger()
    else $('#ledger').replaceChildren()
  }
}

function badges(i) {
  const q = i.quality
  const names = new Set(q.reviews.flatMap((r) => r.flags))
  return `<span class="qc-tag ${q.outcome}">${outcomes[q.outcome]}</span>${[...names].map((f) => `<span class="qc-tag flag">${esc(flags[f])}</span>`).join('')}`
}
function controls(i) {
  const attrs = `data-key="${esc(i.id)}"`
  const canReturn = ['candidate', 'review', 'approved', 'stale'].includes(i.status)
  return `<div class="row-actions"><a class="button small" href="/?item=${encodeURIComponent(i.id)}">${i.status === 'rework' ? '已退回 · 去排队' : i.status === 'queued' ? '已排队' : '素材详情'}</a>
  ${!round ? `<button class="small" data-inspect ${attrs}>单图复核</button>` : ''}
  ${['review', 'approved', 'candidate'].includes(i.status) ? `<button class="small" data-focus ${attrs}>调整焦点</button>` : ''}
  ${canReturn && i.quality.outcome === 'fix' ? `<button class="small warn" data-fix ${attrs}>退回返工</button>` : ''}</div>`
}
function reportRow(i) {
  const q = i.quality
  return `<article data-item="${esc(i.id)}" class="entry">
    <div class="entry-top">${art(i, 'thumb')}
    <div class="word"><strong lang="ja">${esc(i.title)}</strong> <span>${esc(i.meaning)}</span><small>${q.draft ? '候选' : '正式图'} · ${esc(i.key)}</small></div>
    <div class="labels">${badges(i)}</div>${controls(i)}</div>
    ${
      q.reviews.length
        ? `<details><summary>${q.reviews.length} 条记录 · 最近的第一印象「${esc(q.latest.guess)}」</summary>${q.reviews
            .slice()
            .reverse()
            .map(
              (r) =>
                `<div class="review-row"><small>${date(r.at)}　${r.mode === 'review' ? '单图复核' : '盲测'} · ${esc(r.reviewer || '匿名')} · ${esc(results[r.result])}</small><p>${esc(r.guess)}</p>${r.flags.length ? `<p>${r.flags.map((f) => esc(flags[f])).join('、')}</p>` : ''}${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>`,
            )
            .join('')}</details>`
        : ''
    }
  </article>`
}
function ledger() {
  const all = available().filter(
    (i) => !problemFilter || i.quality.reviews.some((r) => r.flags.includes(problemFilter)),
  )
  const rows = all.filter(
    (i) =>
      recordFilter === 'all' ||
      (recordFilter === 'tested' ? i.quality.reviews.length : i.quality.outcome === recordFilter),
  )
  rows.sort(
    (a, b) =>
      Number(b.quality.outcome === 'fix') - Number(a.quality.outcome === 'fix') ||
      String(b.quality.latest?.at ?? '').localeCompare(a.quality.latest?.at ?? ''),
  )
  $('#ledger').innerHTML =
    `<div class="segments">${Object.entries({
      tested: '已检测',
      fix: '建议复核',
      context: '需要语境',
      clear: '图意清晰',
      all: '全部',
    })
      .map(
        ([k, v]) =>
          `<button class="small" data-filter="${k}" aria-pressed="${recordFilter === k}">${v}</button>`,
      )
      .join(
        '',
      )}<select id="byIssue" aria-label="按画面问题筛选">${option('', '所有画面问题')}${Object.entries(
      flags,
    )
      .map(([k, v]) => option(k, v))
      .join('')}</select></div>` +
    (rows.map(reportRow).join('') || '<div class="blank">当前没有匹配记录</div>')
  $('#byIssue').value = problemFilter
  $('#byIssue').onchange = (e) => {
    problemFilter = e.target.value
    ledger()
    $('#byIssue').focus()
  }
}
function imageURL(i) {
  return '/api/quality-image?v=' + encodeURIComponent(i.quality.version)
}
// Neutral labels and opaque URLs keep the word and description out of the
// blind view. Show the same square cell and crop anchor as the study card.
function art(i, view = 'original', preview) {
  const draft = i.quality.draft
  const slot = draft ? null : i.slot
  const focus = preview ?? (draft ? i.draft.meta : i)
  const x = Number(focus.focusX ?? 50),
    y = Number(focus.focusY ?? 50)
  const position = slot == null ? 'center' : `${(slot % 3) * 50}% ${Math.floor(slot / 3) * 100}%`
  const ratio =
    view === 'original'
      ? 1
      : view === 'portrait'
        ? 0.76
        : view === 'thumb'
          ? 1.86
          : i.group === 4
            ? 352 / 300
            : 352 / 226
  return `<div class="picture ${view}" role="img" aria-label="待检插画" style="aspect-ratio:${ratio}"><div style="background-image:url('${imageURL(i)}');background-size:${slot == null ? '100% 100%' : '300% 200%'};background-position:${position};left:${x}%;top:${y}%;transform:translate(-${x}%,-${y}%) scale(1.012)"></div></div>`
}

function lightbox(i) {
  const modal = $('#zoom')
  modal.innerHTML = art(i) + '<button aria-label="关闭大图">×</button>'
  modal.onclick = () => modal.close()
  modal.onclose = () => modal.replaceChildren()
  modal.showModal()
}
function viewPanel(i, open) {
  return `<section class="box view-panel">
    <div class="picture-area"><button class="art-view" type="button" aria-label="放大插画">${art(i)}</button></div>
    ${
      open
        ? `<div class="segments crops">${[
            ['original', '完整方图'],
            ['phone', '手机词卡'],
            ['thumb', '缩略图'],
          ]
            .map(
              ([key, v]) =>
                `<button data-view="${key}" type="button" class="small" aria-pressed="${key === 'original'}">${v}</button>`,
            )
            .join('')}</div>
    <p class="hint" id="cropHint">点击放大，检查人物、手指和道具。</p>`
        : `<p class="hint">点击插画可放大查看</p>`
    }
  </section>`
}
function applyView(i) {
  const btn = $('.art-view')
  btn.onclick = () => lightbox(i)
  for (const control of document.querySelectorAll('[data-view]')) {
    control.onclick = () => {
      for (const el of document.querySelectorAll('[data-view]'))
        el.setAttribute('aria-pressed', String(el === control))
      const view = control.dataset.view
      btn.innerHTML = art(i, view)
      btn.className = 'art-view mode-' + view
      $('#cropHint').textContent = {
        original: '点击放大，检查人物、手指和道具。',
        phone: '模拟 390 像素宽手机的裁切。注意下方两侧的控件。',
        thumb: '按词卡缩略图比例预览。看动作和主体是否仍可辨认。',
      }[view]
    }
  }
}
function formPrompt() {
  return `<form class="box guess-panel" id="guessForm">
    <div class="eyebrow">第一印象</div>
    <h2>这幅画让你想到什么？</h2>
    <p>用中文或日语写一个词或一句话。写下最先想到的意思即可。</p>
    <label for="guess">你的判断</label>
    <textarea id="guess" rows="3" maxlength="120" placeholder="写下看到的事物、动作或感受…" autocomplete="off" required>${esc(round.input)}</textarea>
    <div class="under"><button class="plain" type="button" id="unknown">看不出</button><small>揭晓后无法更改</small></div>
    <div class="save-row"><button type="button" id="skip">跳过</button><button class="primary" id="reveal" disabled>锁定并揭晓 →</button></div>
    <p class="error" role="alert"></p>
  </form>`
}
function answerPanel(i) {
  const tips = guide[i.key]
  return `<form class="box answer-panel" id="answer">
    <div class="impression">第一印象　<strong>${esc(round.guess)}</strong></div>
    <div class="answer-heading"><h2 lang="ja">${esc(i.title)}</h2><span lang="ja">${esc(i.reading)}</span><span>${esc(i.meaning)}</span></div>
    <p lang="ja" class="example">${esc(i.example)}</p><p class="hint">${esc(i.translation)}</p>
    <div class="guide"><strong>${i.quality.draft ? '候选图' : '正式图'} · ${tips ? (tips.use === 'context' ? '建议结合例句' : '建议直接辨认') : '图意检查'}</strong>
    <p>${esc(tips?.look ?? '检查主体是否突出，动作方向与例句是否一致。')} ${esc(tips?.confusion ?? '尝试解释第一印象与目标词之间的差异。')}</p></div>
    <fieldset><legend>对照词义，你的判断属于哪一类？</legend>
      <div class="verdicts">${Object.entries(results)
        .map(
          ([k, v]) =>
            `<label><input type="radio" name="result" value="${k}" required ${round.result === k ? 'checked' : ''}><span>${v}</span><small>${{ clear: '意思相符', context: '读例句才懂', miss: '不符或看不出' }[k]}</small></label>`,
        )
        .join('')}</div>
    </fieldset>
    <fieldset><legend>画面问题 <small>可多选，没有问题可留空</small></legend>
      <div class="flags">${Object.entries(flags)
        .map(
          ([k, v]) =>
            `<label><input type="checkbox" name="flags" value="${k}" ${round.flags?.includes(k) ? 'checked' : ''}>${v}</label>`,
        )
        .join('')}</div>
    </fieldset>
    <textarea aria-label="质检备注" rows="2" placeholder="可选，写下易误认的地方或修改建议" id="remarks" maxlength="400">${esc(round.note)}</textarea>
    <div class="save-row"><small>仅记录结果，不会自动通过或返工</small><button class="primary" disabled id="save">${round.done.length + 1 === round.jobs.length ? '保存并完成' : '保存并下一张 →'}</button></div>
    <p class="error" role="alert"></p>
  </form>`
}
function step(tag) {
  round.done.push(tag)
  for (const field of ['guess', 'input', 'flags', 'note', 'result']) delete round[field]
  remember()
  draw()
}
function attachForm(item, job) {
  const locked = !!round.guess
  const submit = $(locked ? '#save' : '#reveal')
  const form = submit.form
  const img = new Image()
  img.src = imageURL(item)
  img
    .decode()
    .then(() => (submit.disabled = false))
    .catch(() => {
      form.querySelector('.error').textContent = '插画未能加载，请重新扫描。'
    })
  if (!locked) {
    const guess = $('#guess')
    guess.oninput = () => {
      round.input = guess.value
      remember()
    }
    $('#unknown').onclick = () => {
      guess.value = '看不出'
      guess.oninput()
      submit.focus()
    }
    $('#skip').onclick = () => step('skip')
    form.onsubmit = (e) => {
      e.preventDefault()
      if (pending || submit.disabled) return
      if (!guess.value.trim()) return guess.focus()
      round.guess = guess.value.trim()
      remember()
      draw()
    }
    return
  }
  form.oninput = () => {
    const values = new FormData(form)
    round.result = values.get('result')
    round.flags = values.getAll('flags')
    round.note = $('#remarks').value
    remember()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (pending || submit.disabled) return
    form.oninput()
    submit.disabled = true
    const fields = {
      version: job.version,
      token: job.token,
      mode: round.mode,
      reviewer: round.reviewer,
      guess: round.guess,
      result: round.result,
      flags: round.flags,
      note: round.note,
    }
    try {
      await post(item, 'quality', fields)
      step(issue(fields) ? 'fix' : fields.result)
    } catch (err) {
      form.querySelector('.error').textContent =
        err.message + '。可点顶部重新扫描，已填写的内容会保留。'
      submit.disabled = false
    }
  }
}
function draw() {
  window.scrollTo(0, 0)
  if (!round || paused) return home()
  let job = round.jobs[round.done.length]
  while (job) {
    const saved = info.qualityHistory[job.id]?.find((r) => r.token === job.token)
    if (!saved) break
    round.done.push(issue(saved) ? 'fix' : saved.result)
    for (const field of ['guess', 'input', 'flags', 'note', 'result']) delete round[field]
    remember()
    job = round.jobs[round.done.length]
  }
  if (!job) return summary()
  const i = getItem(job.id)
  const title = round.mode === 'review' ? '单图复核' : '图意盲测'
  const active = i?.quality?.version === job.version
  main.innerHTML = `<div class="round-top"><h1>${title}</h1><div class="progress"><progress value="${round.done.length}" max="${round.jobs.length}"></progress><span>${round.done.length + 1} / ${round.jobs.length}</span></div><button id="pause" class="plain">暂停本轮</button></div>
    ${
      active
        ? `<div class="review-grid ${round.guess ? 'revealed' : ''}">${viewPanel(i, !!round.guess)}${round.guess ? answerPanel(i) : formPrompt()}</div>`
        : `<section class="box blank"><h3>这张插画已经变化</h3><p>旧版判断不会写入新图。请跳过，稍后再检测新版。</p><button id="skip">跳过</button></section>`
    }`
  $('#pause').onclick = () => {
    if (!pending) {
      paused = true
      remember()
      draw()
    }
  }
  if (!active) {
    $('#skip').onclick = () => step('skip')
    return
  }
  applyView(i)
  attachForm(i, job)
}
function summary() {
  const rows = round.jobs.flatMap((job, n) => {
    const i = getItem(job.id)
    return round.done[n] !== 'skip' && i?.quality?.version === job.version ? [i] : []
  })
  const skipped = round.done.filter((k) => k === 'skip').length
  const counts = Object.keys(outcomes)
    .slice(1)
    .map((k) => `${outcomes[k]} ${round.done.filter((o) => o === k).length}`)
    .join('　·　')
  main.innerHTML = `<section class="box log" id="done">
  <div class="log-top"><div><h1>本轮完成</h1><p>已记录 ${round.done.length - skipped} 张，跳过 ${skipped} 张</p></div><button id="finish" class="primary">返回质检首页</button></div>
  <p class="counts">${counts}</p>
  <p class="hint">下方列出仍为当前版本的词图，标签综合该版本所有记录。退回返工前可编辑原因。</p>
  ${rows.map(reportRow).join('')}</section>`
  $('#finish').onclick = finish
}
function finish() {
  round = null
  paused = false
  remember()
  draw()
}
function editFocus(i) {
  const modal = $('#focusDialog')
  const draft = i.quality.draft
  const focus = draft ? i.draft.meta : i
  modal.innerHTML = `<form>
    <h2>调整焦点 · ${esc(i.title)}</h2>
    <p>拖动滑块预览同一幅画在不同卡片中的裁切。横向控制左右取景，纵向控制上下取景。</p>
    <div class="focus-preview">
      <div><div id="landscape" class="mode-phone"></div><small>手机词卡</small></div>
      <div><div id="vertical"></div><small>窄幅主图</small></div>
      <div><div id="mini"></div><small>缩略图</small></div>
    </div>
    <div class="focus-fields">${['X', 'Y']
      .map(
        (k) => `<label>${k === 'X' ? '横向' : '纵向'}焦点 <output id="val${k}"></output>
    <input type="range" min="0" max="100" step="any" value="${Number(focus['focus' + k] ?? 50)}" id="focus${k}"></label>`,
      )
      .join('')}</div>
    <p class="hint">${draft ? '仅修改当前候选图的焦点，正式图保持不变。' : '将更新本地插画索引，存一份备份并将此图改为待审校。'}原始 PNG 保持不变。旧版质检结果将归入历史。</p>
    <p class="error" role="alert"></p>
    <footer><button type="reset">复原</button><button type="button" id="dismiss">取消</button><button class="primary" id="saveFocus" disabled>${draft ? '更新候选焦点' : '应用到本地词卡'}</button></footer>
  </form>`
  const form = modal.querySelector('form')
  const current = { focusX: focus.focusX ?? 50, focusY: focus.focusY ?? 50 }
  let values = { ...current },
    loaded = false
  function preview() {
    for (const axis of ['X', 'Y'])
      $('#val' + axis).textContent = Math.round(values['focus' + axis] * 10) / 10 + '%'
    $('#landscape').innerHTML = art(i, 'phone', values)
    $('#vertical').innerHTML = art(i, 'portrait', values)
    $('#mini').innerHTML = art(i, 'thumb', values)
    $('#saveFocus').disabled =
      !loaded || (values.focusX === current.focusX && values.focusY === current.focusY)
  }
  form.oninput = (e) => {
    const value = Math.round(e.target.valueAsNumber * 10) / 10
    values[e.target.id] = value
    preview()
  }
  form.onreset = () => {
    values = { ...current }
    preview()
  }
  $('#dismiss').onclick = () => modal.close()
  modal.oncancel = (e) => {
    if (pending) e.preventDefault()
  }
  modal.onclose = () => modal.replaceChildren()
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (pending || $('#saveFocus').disabled) return
    for (const el of form.elements) el.disabled = true
    try {
      await post(i, 'focus', { ...values, qualityVersion: i.quality.version })
      modal.close()
      if ($('#ledger')) {
        recordFilter = 'all'
        problemFilter = ''
        home()
        $('#records').click()
        document.querySelector(`[data-item="${i.id}"]`)?.scrollIntoView({ block: 'center' })
      } else summary()
      message('焦点已更新。请重新检查新裁切。')
    } catch (err) {
      for (const el of form.elements) el.disabled = false
      form.querySelector('.error').textContent = err.message
    }
  }
  modal.showModal()
  preview()
  const img = new Image()
  img.src = imageURL(i)
  img
    .decode()
    .then(() => {
      if (!form.isConnected) return
      loaded = true
      preview()
    })
    .catch(() => (form.querySelector('.error').textContent = '预览无法加载，请刷新。'))
}
function rework(item) {
  const q = item.quality
  const modal = $('#redo')
  const issues = [...new Set(q.reviews.flatMap((r) => r.flags.map((f) => flags[f])))]
  const reason = issues.length
    ? '请复查并调整' + issues.join('、') + '。'
    : '图意容易误认，请突出目标含义。'
  modal.innerHTML = `<form><h2>退回返工 · ${esc(item.title)}</h2>
    <p>${q.draft ? '退回后此候选将移出待审列表。' : ''}保留正式图片和质检历史，稍后可在制作队列中重新排队。</p>
    <label>返工原因<textarea id="reason" rows="3" maxlength="500" required>${esc(reason)}</textarea></label>
    <p class="hint">原因可能进入公开绘图提示词。第一印象、昵称和质检备注不会自动带入。</p>
    <p class="error" role="alert"></p>
    <footer><button type="button" id="cancel">取消</button><button id="sendRework" class="primary">确认退回</button></footer></form>`
  $('#cancel').onclick = () => modal.close()
  modal.oncancel = (e) => {
    if (pending) e.preventDefault()
  }
  modal.onclose = () => modal.replaceChildren()
  modal.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    const note = $('#reason').value.trim()
    if (!note || pending) return
    $('#sendRework').disabled = $('#cancel').disabled = true
    try {
      await post(item, 'rework', { note, qualityVersion: q.version })
      modal.close()
      if ($('#ledger')) ledger()
      else summary()
      message('已退回返工，可在制作队列中继续。')
      if (q.draft && $('#ledger')) {
        home()
        $('#records').click()
      }
    } catch (err) {
      modal.querySelector('.error').textContent = err.message
      $('#sendRework').disabled = $('#cancel').disabled = false
    }
  }
  modal.showModal()
}
main.onclick = (e) => {
  const b = e.target.closest('button')
  if (!b || pending) return
  if (b.dataset.filter) {
    recordFilter = b.dataset.filter
    ledger()
  }
  if (!b.dataset.key) return
  const i = getItem(b.dataset.key)
  if (!i?.quality) return
  if (b.hasAttribute('data-focus')) editFocus(i)
  if (b.hasAttribute('data-fix')) rework(i)
  if (b.hasAttribute('data-inspect')) launch([i], 'review', $('#reviewer')?.value.trim() ?? '')
}
async function refresh(initial = false) {
  if (pending) return
  pending = true
  try {
    const [state, guidance] = await Promise.all([request('/api/state'), request('/art-guide.json')])
    info = state
    guide = guidance
    if (initial) {
      restore()
      const params = new URLSearchParams(location.search)
      const id = params.get('item') ?? params.get('focus')
      if (id) {
        history.replaceState(null, '', '/quality')
        const i = getItem(id)
        if (round) message('请先结束未完成的质检，再开始单图复核。')
        else if (
          i?.quality &&
          params.has('focus') &&
          ['candidate', 'review', 'approved'].includes(i.status)
        ) {
          home()
          return editFocus(i)
        } else if (i?.quality && !params.has('focus')) return launch([i], 'review')
        else message('这张图暂不可检测。')
      }
    }
    draw()
  } catch (err) {
    if (!info) main.textContent = '加载失败，请点击右上角重新扫描。'
    message(err.message)
  } finally {
    pending = false
  }
}
$('#refresh').onclick = () => refresh()
refresh(true)
