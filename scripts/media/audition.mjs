import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'
const keys = ['cafe-03-ex', 'train-07-ex']
const panels = [
  { mode: 'A', label: '现有语音' },
  { mode: 'B', label: '原音高', speed: 1, semitones: 0 },
  { mode: 'C', label: '较低音高', speed: 1, semitones: -3 },
]
const root = fileURLToPath(new URL('../../', import.meta.url))
const vendor = join(root, 'preview', 'vendor')
const out = join(root, 'preview', 'voicepilot')
const env = { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }
if (existsSync(vendor)) env.PYTHONPATH = [vendor, env.PYTHONPATH].filter(Boolean).join(delimiter)
const words = JSON.parse(readFileSync(join(root, 'src', 'words.json'), 'utf8'))
const uri = (file) => 'data:audio/mpeg;base64,' + readFileSync(file).toString('base64')
for (const p of panels) {
  if (p.mode === 'A') {
    p.folder = join(root, 'src', 'audio')
    p.audit = join(root, 'docs', 'audio-audit.json')
  } else {
    p.folder = join(out, p.mode)
    p.audit = join(p.folder, 'audit.json')
    execFileSync(
      process.env.KOTOBA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      [
        'scripts/generate.py',
        'src/words.json',
        p.folder,
        '--audit',
        p.audit,
        '--speed',
        String(p.speed),
        '--semitones',
        String(p.semitones),
        '--resume',
        ...keys.flatMap((k) => ['--only', k]),
      ],
      { cwd: root, env, windowsHide: true, stdio: 'inherit' },
    )
  }
  p.entries = JSON.parse(readFileSync(p.audit, 'utf8'))
}
const mark =
  'data:image/svg+xml;base64,' + readFileSync(join(root, 'public', 'mark.svg')).toString('base64')
const escapeText = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const cards = keys
  .map((key, index) => {
    const w = words.find((x) => x.id + '-ex' === key)
    return `<section><div class="row"><span>0${index + 1}　${escapeText(w.zh)}</span><button class="all">▶　依次试听</button></div>
    <h2 lang="ja">${escapeText(w.example)}</h2><p>${escapeText(w.translation)}</p><div class="options">
    ${panels
      .map(({ mode, label, entries, folder }) => {
        const a = entries[key]
        return `<button class="play" data-label="${mode}" aria-label="试听 ${mode} ${escapeText(w.word)}"><b>${mode}</b><span>${label}<small>${Number(a.speed ?? 0.92).toFixed(2)} 倍 · ${(a.semitones ?? 0) === 0 ? '原调' : Number(a.semitones) + ' 半音'}</small></span><i>▶</i><audio preload="none" src="${uri(join(folder, key + '.mp3'))}"></audio></button>`
      })
      .join('')}</div></section>`
  })
  .join('\n')
writeFileSync(
  join(out, 'KotobaScape-voices.html'),
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>言景町 · 语音试听</title><style>
*{box-sizing:border-box}body{font:15px/1.6 system-ui,"Microsoft YaHei",sans-serif;background:#f7f7f1;color:#163d33;margin:0}main{width:min(890px,93%);margin:28px auto}header,.row,button{display:flex;align-items:center;gap:12px}.row{justify-content:space-between;color:#5c7169;font-size:14px}header{font-size:19px;font-weight:700}img{width:42px}h1{font-size:30px;margin:27px 0 0}p{margin:4px 0;color:#586f67}section{padding:23px 30px;background:#fffefa;border:1px solid #dee4dc;border-radius:19px;margin:20px 0;box-shadow:0 4px 10px #29493607}h2{font:600 clamp(21px,4vw,30px)/1.4 "Yu Mincho",SimSun,serif;margin:12px 0 5px}.options{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:20px}button{font:inherit;font-weight:600;color:#115645;background:#edf4ed;border:none;cursor:pointer;border-radius:11px;padding:8px 15px}button:hover{background:#dcf0e5}button.play{text-align:left;padding:15px;border:1px solid #d7e3db;background:white}b{font-size:22px;padding-right:5px}small{display:block;font-weight:400;font-size:12px;opacity:.84}i{margin-left:auto;font-style:normal}.play.on,.play:hover{background:#155b49;color:white}footer{font-size:12px;color:#62746b}a{color:inherit}@media(max-width:675px){.options{grid-template-columns:1fr;gap:6px}button.play{padding:8px 12px}small{display:inline;margin-left:12px}section{padding:16px}b{font-size:18px}}
</style></head><body><main><header><img src="${mark}" alt="">言景町 · KotobaScape</header><h1>同一句日语，三种听感</h1><p>对照 A 和 B 的语速，再听 B 和 C 的音高。六段录音均以原速播放。</p>${cards}
<footer>试听不会更改正式语音。两句分别检查「あきます」和「ごふん」。<br>由 KotobaScape contributors 使用 Open JTalk 合成和转码。HTS Voice “Mei” (Normal), MMDAgent Project Team, © 2009–2013 Nagoya Institute of Technology. <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a> · <a href="https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master/pyopenjtalk/htsvoice/LICENSE_mei_normal.htsvoice">声库声明</a></footer>
<p id="message" aria-live="polite"></p></main><script>
let active,sequence,timer
function clearAudio(){
 clearTimeout(timer)
 if(active){const audio=active.querySelector('audio');audio.onended=null;audio.pause();audio.currentTime=0;active.classList.remove('on');active.querySelector('i').textContent='▶';active=null}
}
function stop(){clearAudio();if(sequence)sequence.textContent='▶　依次试听';sequence=null}
function play(list,n){
 clearAudio()
 if(!list[n]){stop();return}
 active=list[n];active.classList.add('on');active.querySelector('i').textContent='■'
 const a=active.querySelector('audio')
 a.onended=()=>{clearAudio();if(n+1<list.length)timer=setTimeout(()=>play(list,n+1),370);else stop()}
 a.play().catch(e=>{if(e.name!=='AbortError'){stop();document.querySelector('#message').textContent='当前浏览器无法播放 MP3。'}})
}
document.querySelectorAll('.play').forEach(b=>b.onclick=()=>{const same=b===active;stop();if(!same)play([b],0)})
document.querySelectorAll('.all').forEach(b=>b.onclick=()=>{const same=sequence===b;stop();if(!same){sequence=b;b.textContent='■　停止试听';play(b.closest('section').querySelectorAll('.play'),0)}})
</script></body></html>`,
)
console.log('Open preview/voicepilot/KotobaScape-voices.html')
