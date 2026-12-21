import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { splitMora } from '../../src/phonetics.mjs'

import { audioIssues } from './inventory.mjs'
import { ensure } from './storage.mjs'

// Studio only uses versioned assets. Preview output is opt-in for the CLI.
export function renderLab(root) {
  return render(root)
}

function render(root, previewKeys) {
  root = realpathSync(root)
  function read(name) {
    const path = join(root, name)
    ensure(realpathSync(path) === path, '试听素材路径异常')
    return readFileSync(path)
  }
  const groups = JSON.parse(read('studio/samples/terms.json'))
  const official = JSON.parse(read('docs/pair-audit.json'))
  const folder = previewKeys ? 'preview/pronunciation' : 'studio/samples'
  const samples = JSON.parse(read(folder + '/audit.json'))
  const mark = 'data:image/svg+xml;base64,' + read('public/mark.svg').toString('base64')
  const seen = new Set()
  function term({ key, word, reading, zh, pair = false, spoken }) {
    const valid = pair === true ? /^[a-z]+(?:-[a-z]+)*-[12]$/ : /^[a-z]+$/
    ensure(
      typeof pair === 'boolean' && typeof key === 'string' && valid.test(key) && !seen.has(key),
      '试听条目标识无效',
    )
    seen.add(key)
    const usePair = pair && !previewKeys?.has(key)
    const entry = (usePair ? official : samples)[key]
    const bytes = read(`${usePair ? 'src/pairs' : folder}/${key}.mp3`)
    const item = { kind: 'pair', key, text: spoken ?? word, reading: spoken ?? reading }
    const issues = audioIssues(item, bytes, entry)
    ensure(!issues.length, `${key} · ${issues.join('、')}`)
    ensure(entry.speed === 0.88 && entry.semitones === 0, `${key} · 试听语速或音高不符`)
    return {
      word,
      zh,
      beats: splitMora(reading),
      src: 'data:audio/mpeg;base64,' + bytes.toString('base64'),
    }
  }
  ensure(groups.length === 5, '试听组数不符')
  const pairs = groups.map(({ tip, terms }) => {
    ensure(terms.length === 2, '缺少对照样音')
    const [a, b] = terms.map(term)
    const extra = b.beats.findIndex((beat, j) => beat !== a.beats[j])
    if (
      extra < 0 ||
      b.beats.length !== a.beats.length + 1 ||
      b.beats.filter((_, j) => j !== extra).join('') !== a.beats.join('')
    )
      throw Error(`Unexpected mora contrast for ${a.word} / ${b.word}`)
    return { a, b, extra, tip, type: b.beats[extra] === 'っ' ? '促音' : '长音' }
  })
  return template(mark, pairs)
}

// This function is embedded verbatim. No network requests, even under file://.
function listeningLab(pairs) {
  const $ = (id) => document.getElementById(id)
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const listen = $('listen'),
    quiz = $('quiz'),
    speed = $('speed')
  const playIcon =
    '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4l13 8-13 8z"/></svg>'
  const stopIcon =
    '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/></svg>'
  let player = null,
    owner = null,
    gap
  function stop() {
    clearTimeout(gap)
    player?.pause()
    player = null
    if (owner) {
      owner.classList.remove('playing')
      owner.querySelector('svg').outerHTML = playIcon
      owner = null
    }
  }
  function play(button, queue, onDone) {
    const toggle = owner === button
    stop()
    if (toggle) return
    $('error').textContent = ''
    owner = button
    owner.classList.add('playing')
    owner.querySelector('svg').outerHTML = stopIcon
    function next() {
      const audio = new Audio(queue.shift().src)
      player = audio
      audio.preservesPitch = true
      audio.playbackRate = Number(speed.value)
      audio.onended = () => {
        if (player !== audio) return
        if (queue.length) gap = setTimeout(next, 350)
        else {
          stop()
          onDone?.()
        }
      }
      audio.onerror = () => {
        if (player !== audio) return
        stop()
        $('error').textContent = '播放失败，请检查浏览器的音频权限后重试。'
      }
      audio.play().catch(audio.onerror)
    }
    next()
  }
  speed.onchange = () => {
    if (player) player.playbackRate = Number(speed.value)
  }
  window.addEventListener('pagehide', stop)
  function termCard(term, label, extra = -1) {
    const button = document.createElement('button')
    button.className = 'term'
    const beats = term.beats
      .map((m, i) => `<span class="${i === extra ? 'extra' : ''}">${m}</span>`)
      .join('')
    button.innerHTML = `<span class="label">${label}</span><strong lang="ja">${escape(term.word)}</strong>
   <span class="meaning">${escape(term.zh)}</span><span class="beats" lang="ja">${beats}</span>
   <span class="count">${term.beats.length} 拍</span>${playIcon}`
    button.onclick = () => play(button, [term])
    return button
  }
  function card(pair) {
    const section = document.createElement('section')
    section.innerHTML = `<div class="line"><h2><span class="tag">${pair.type}</span> ${escape(pair.tip)}</h2>
   <button class="both">${playIcon}依次听 A 和 B</button></div><div class="terms"></div>`
    const both = section.querySelector('.both')
    both.onclick = () => play(both, [pair.a, pair.b])
    section.querySelector('.terms').append(termCard(pair.a, 'A'), termCard(pair.b, 'B', pair.extra))
    return section
  }
  listen.append(...pairs.map(card))

  let order = [],
    index = 0,
    right = 0
  function start() {
    order = [...pairs]
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    index = right = 0
    question()
  }
  function question() {
    stop()
    const pair = order[index]
    const target = Math.random() < 0.5 ? pair.a : pair.b
    let answered = false
    quiz.innerHTML = `<section><div class="line"><h2>第 ${index + 1} / ${order.length} 题</h2><span class="tag" id="score">答对 ${right} 题</span></div>
   <div class="prompt"><h3>你听到了哪个词？</h3><button class="primary" id="replay">${playIcon}播放题音</button><button class="both" id="review" hidden>${playIcon}依次听 A 和 B</button></div>
   <div class="terms"></div><div class="line"><span role="status" id="result">听完后，选择 A 或 B。</span><button class="primary" id="next" hidden></button></div></section>`
    const choices = [pair.a, pair.b].map((term, i) => {
      const choice = termCard(term, i ? 'B' : 'A', i ? pair.extra : -1)
      choice.disabled = true
      choice.querySelector('svg').remove()
      choice.onclick = () => {
        if (answered) return play(choice, [term])
        answered = true
        stop()
        if (target === term) right++
        $('score').textContent = `答对 ${right} 题`
        $('result').textContent =
          `${target === term ? '答对了！' : '再听听看。'}听到的是「${target.word}」。${pair.tip}`
        choices.forEach((b) => {
          b.insertAdjacentHTML('beforeend', playIcon)
        })
        choices[target === pair.a ? 0 : 1].classList.add('correct')
        if (target !== term) choice.classList.add('miss')
        const last = index + 1 === order.length
        const next = $('next')
        next.textContent = last ? '再来一轮' : '下一题'
        next.hidden = false
        next.onclick = () => {
          if (last) start()
          else {
            index++
            question()
          }
          $('replay').focus()
        }
        if (last) $('score').textContent = `本轮答对 ${right} / ${order.length} 题`
        const review = $('review')
        review.hidden = false
        review.onclick = () => play(review, [pair.a, pair.b])
        next.focus()
      }
      return choice
    })
    quiz.querySelector('.terms').append(...choices)
    const replay = $('replay')
    replay.onclick = () =>
      play(replay, [target], () => {
        if (!answered)
          choices.forEach((b) => {
            b.disabled = false
          })
        replay.lastChild.textContent = '再听一遍'
      })
  }
  function mode(isQuiz) {
    stop()
    $('error').textContent = ''
    listen.hidden = isQuiz
    quiz.hidden = !isQuiz
    $('compare').setAttribute('aria-pressed', !isQuiz)
    $('challenge').setAttribute('aria-pressed', isQuiz)
    if (isQuiz && !order.length) start()
  }
  $('compare').onclick = () => mode(false)
  $('challenge').onclick = () => mode(true)
}

function template(mark, pairs) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>长短音与促音试听 · 言景町</title><link rel="icon" href="${mark}">
<style>
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;font:15px/1.6 'Segoe UI','Microsoft YaHei',sans-serif;background:#f7f7f1;color:#213d34;--green:#175c4e;--edge:#dce4d9}
main,header,footer{width:min(940px,94%);margin:auto}
header,.line,.controls,h2,button,.beats,header b,label{display:flex;align-items:center;gap:10px}
header,.line,.controls{justify-content:space-between}
header{padding:22px 0;border-bottom:1px solid var(--edge)}
header b{font-size:19px}
header small,footer,.meaning,.count,label,p{color:#566b61}
h1{margin:24px 0 4px;font-size:clamp(25px,5vw,34px);letter-spacing:.03em}
p{margin:0}
.controls{margin:22px 0 16px}
nav{display:flex;gap:3px;background:#e4ece2;padding:4px;border-radius:14px}
button,select{border:1px solid transparent;border-radius:10px;padding:9px 16px;cursor:pointer;background:transparent;color:var(--green);font:inherit;font-size:14px;font-weight:600;justify-content:center}
select{border-color:#c7d6c8;background:#fffefa;padding:9px}
button:focus-visible,select:focus-visible{outline:3px solid #c57839;outline-offset:3px}
button:hover:enabled{background:#edf5ec}
[aria-pressed=true],.primary,[aria-pressed=true]:hover:enabled,.primary:hover:enabled{background:var(--green);color:white}
section{background:#fffefa;border:1px solid var(--edge);padding:16px 20px 20px;margin:0 0 14px;border-radius:20px;box-shadow:0 3px 10px #14352905}
h2{font-size:15px;margin:0;font-weight:500}
.tag,.label{font-weight:650;color:var(--green);background:#e3eee3;border-radius:9px;padding:3px 10px;font-size:13px;white-space:nowrap}
.both{padding:7px 10px;white-space:nowrap;gap:4px}
.terms{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:10px}
.term{position:relative;display:grid;grid-template-columns:auto auto 1fr auto;justify-items:start;gap:8px 12px;padding:14px 16px;border-radius:14px;border-color:var(--edge);background:#f9faf5;color:inherit;text-align:left;font-weight:400}
.label{grid-row:span 2;padding:3px 9px}
strong{font:700 clamp(20px,3vw,25px)/1.4 "Yu Mincho","Hiragino Mincho ProN",serif}
.term svg{grid-row:1/3;grid-column:4;background:#e3eee3;border-radius:50%;padding:8px;width:34px;height:34px;color:var(--green)}
.beats{grid-column:2;gap:3px}
.beats span{display:grid;place-items:center;height:25px;width:25px;border-radius:5px;background:#e8eee5;font-size:14px}
.beats .extra{background:#ffdec0;color:#923c18;font-weight:bold}
.count{font-size:13px;white-space:nowrap}
.playing,.correct,.correct:hover:enabled{border-color:#2d8771;background:#e2f2e6}
.playing svg{background:var(--green);color:white}
.prompt{text-align:center;padding:16px 0}
h3{font-size:24px;margin:0 0 14px}
.prompt button{display:inline-flex;vertical-align:middle;min-width:126px}
#quiz .terms+.line{margin-top:20px}
#quiz .term:disabled{cursor:default}
#quiz .term:disabled{opacity:.72}
#next{white-space:nowrap}
.miss,.miss:hover:enabled,#error{background:#ffefe0;border-color:#e09b72;color:#8b360f}
#error:not(:empty){padding:12px;margin-bottom:12px;border-radius:10px}
footer{margin-top:26px;padding-bottom:30px;font-size:13px;overflow-wrap:anywhere}
a{color:var(--green)}
@media(max-width:870px){
.term{gap:6px 8px;padding:12px;grid-template-columns:auto 1fr auto}
.term svg{grid-column:3}
.meaning{grid-column:2;grid-row:2}
.beats{grid-column:2;grid-row:3}
.count{grid-column:3;grid-row:3}
.label{grid-row:span 3}
}
@media(max-width:630px){
body{font-size:14px}
header{padding:16px 0}
header b{font-size:17px}
h1{margin-top:15px}
section{padding:12px}
.controls{margin:14px 0}
nav button,select{font-size:13px;padding:8px 10px}
label span{display:none}
h2{font-size:14px;flex-wrap:wrap;gap:6px}
.line{flex-wrap:wrap;gap:5px}
.both{padding-left:0}
.terms{grid-template-columns:1fr;gap:8px}
.term{grid-template-columns:auto auto 1fr auto}
.term svg{grid-column:4}
.label{grid-row:span 2}
.beats,.count{grid-row:2}
.meaning{grid-column:3;grid-row:1;font-size:13px}
}
@media(max-width:380px){
.term{gap:6px;padding:8px}
.label{padding:3px 6px}
.term svg{padding:5px;width:25px;height:25px}
.beats span{width:21px;height:22px}
nav button,select{padding:8px 6px}
}
</style></head><body>
<header><b><img width="36" height="36" src="${mark}" alt="">言景町</b><small>发音工作室 · 离线试听</small></header>
<main><h1>长短音与促音</h1>
<p>每格一拍，橙色标出多出的一拍。这里的 ${pairs.length} 组试听样本不计入正式词库。</p>
<div class="controls"><nav aria-label="试听模式">
<button id="compare" aria-pressed="true">对照试听</button><button id="challenge" aria-pressed="false">随机听辨</button>
</nav><label><span>播放速度</span><select id="speed" aria-label="播放速度"><option value="1">原速 1×</option><option value=".75">慢听 0.75×</option></select></label></div>
<div id="error" role="alert"></div><div id="listen"></div><div id="quiz" hidden></div>
</main>
<footer>
<p>单词合成速度为 0.88 倍，保留原音高。由 KotobaScape contributors 使用 Open JTalk 合成和转码。</p>
<p lang="en">HTS Voice “Mei” (Normal), MMDAgent Project Team, © 2009–2013 Nagoya Institute of Technology.
<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a> · <a href="https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice" lang="zh" target="_blank" rel="noreferrer">声库声明</a></p>
<p>东京外国语大学发音教材 · <a href="https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/01-10-01.php" target="_blank" rel="noreferrer">音拍</a> · <a href="https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-02-01.php" target="_blank" rel="noreferrer">长音</a> · <a href="https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-01-01.php" target="_blank" rel="noreferrer">促音</a></p>
</footer>
<script>(${listeningLab.toString()})(${JSON.stringify(pairs).replaceAll('<', '\\u003c')})</script>
</body></html>`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const vendor = join(root, 'preview', 'vendor')
  const env = { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }
  if (existsSync(vendor)) env.PYTHONPATH = [vendor, env.PYTHONPATH].filter(Boolean).join(delimiter)
  const python = env.KOTOBA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
  const previewKeys = JSON.parse(
    execFileSync(python, ['-B', 'scripts/listening_lab.py'], {
      cwd: root,
      env,
      windowsHide: true,
      encoding: 'utf8',
    }),
  )
  const output = join(root, 'preview', 'pronunciation', 'KotobaScape-listening.html')
  writeFileSync(output, render(root, new Set(previewKeys)))
  console.log(`Generated ${output} and comparison.mp3`)
}
