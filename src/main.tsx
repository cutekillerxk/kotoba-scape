import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  LibraryBig,
  Compass,
  Footprints,
  Bookmark,
  Settings2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Maximize2,
  ArrowRight,
  Check,
  Download,
  Upload,
  ChevronsRight,
  ExternalLink,
  PencilLine,
  NotebookText,
} from 'lucide-react'
import { useSound, hasAudio } from './sound'
import {
  byId,
  groupIds,
  pad,
  groups,
  groupWords,
  ids,
  scenes,
  sceneNo,
  skills,
  locateWord,
} from './content'
import {
  serialize,
  deserialize,
  getDue,
  toggleSeen,
  toggleStar,
  starred,
  record,
  recordContrast,
  skillState,
  type Skill,
} from './memory.ts'
import type { Word } from './quiz.ts'
import { Art, Speak, Sentence, Save, Dialog } from './ui'
import { wordArt } from './art'
import { Practice, type Scope } from './Practice'
import { Contrast } from './Contrast'
import { Pronunciation } from './Pronunciation'
import contrasts from './contrasts.json' with { type: 'json' }
import { Atlas, Records } from './Library'
import './styles.css'
import { PackPage } from './PackPage'
import { loadProgress, saveProgress } from './packProgress'
import type { Pack } from './packs'
import { publishedArt } from './decisions'

const prefKey = 'kotobascape.options.v1'
const tabs = [
  ['packs', '词包', LibraryBig],
  ['study', '词卡学习', BookOpen],
  ['atlas', '场景图鉴', Compass],
  ['practice', '练习', PencilLine],
  ['records', '学习足迹', Footprints],
] as const
type Page = (typeof tabs)[number][0] | 'favorites' | 'contrast'
type Popup = 'groups' | 'expand' | 'notes' | 'settings' | 'restore' | null
function prefs() {
  try {
    const { group, index, speed, ruby, wordId } = JSON.parse(localStorage.getItem(prefKey) ?? '{}')
    const g = Number.isInteger(group) && groups[group] ? Number(group) : 0
    const saved = typeof wordId === 'string' ? locateWord(wordId) : undefined
    return {
      group: saved?.group ?? g,
      index: saved?.index ?? (Number.isInteger(index) && groupWords(g)[index] ? Number(index) : 0),
      speed: [0.75, 1, 1.15].includes(speed) ? Number(speed) : 1,
      ruby: ruby !== false,
    }
  } catch {
    return { group: 0, index: 0, speed: 1, ruby: true }
  }
}
function App() {
  const [start] = useState(() => loadProgress(ids))
  const [p, update] = useState(start.p)
  const [locked, setLocked] = useState(start.protected)
  const [failure, fail] = useState(false)
  const [initial] = useState(prefs)
  const [group, select] = useState(initial.group)
  const [index, setIndex] = useState(initial.index)
  const [speed, setSpeed] = useState(initial.speed)
  const [ruby, showRuby] = useState(initial.ruby)
  const [page, setPage] = useState<Page>('packs')
  const [practicePack, setPracticePack] = useState<Pack>()
  const [shelfVersion, resetShelf] = useState(0)
  const [focusPair, focusOn] = useState<string>()
  const [scope, setScope] = useState<Scope>('group')
  const [popup, open] = useState<Popup>(null)
  const [message, notice] = useState('')
  const [pending, restore] = useState(start.p)
  const [clock, setClock] = useState(() => Date.now())
  const timer = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  function toast(text: string) {
    notice(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => notice(''), 3500)
  }
  const sound = useSound(speed, toast)
  const deck = groupWords(group),
    w = deck[index],
    due = getDue(p, clock).length
  const [scene, place, ja] = scenes[sceneNo(w.scene)]
  const artwork = wordArt.get(w.id)
  const related = contrasts.filter((pair) => pair.related.includes(w.id))
  const close = () => {
    open(null)
    notice('')
  }
  function to(value: Page) {
    setPage(value)
    sound.stop()
    close()
    window.scrollTo(0, 0)
  }
  function practice(range: Scope, pack?: Pack) {
    setPracticePack(pack)
    setScope(range)
    to('practice')
  }
  function compare(id?: string) {
    focusOn(id)
    to('contrast')
  }
  function visit(word: Word) {
    const location = locateWord(word.id)
    if (!location) return toast('这张词卡暂未收录在词组中。')
    select(location.group)
    setIndex(location.index)
    to('study')
  }
  function resetPackView() {
    resetShelf((v) => v + 1)
    to('packs')
  }
  function jump(g: number, i: number) {
    sound.stop()
    select(g)
    setIndex(i)
    close()
  }
  function next() {
    if (index < deck.length - 1) jump(group, index + 1)
    else practice('group')
  }
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (page === 'study') update((prev) => toggleSeen(prev, w.id))
  }, [page, w.id])
  useEffect(() => {
    if (locked) return
    try {
      saveProgress(p, ids)
      fail(false)
    } catch {
      fail(true)
    }
  }, [p, locked])
  useEffect(() => {
    try {
      localStorage.setItem(prefKey, JSON.stringify({ group, index, wordId: w.id, ruby, speed }))
    } catch {
      fail(true)
    }
  }, [group, index, ruby, speed])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (page !== 'study' || popup || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      if (e.key === 'ArrowLeft' && index > 0) jump(group, index - 1)
      if (e.key === 'ArrowRight' && index < deck.length - 1) jump(group, index + 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function download() {
    const blob = new Blob([serialize(p)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'kotoba-scape-' + new Date().toISOString().slice(0, 10) + '.backup.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1500)
  }
  async function importFile(file?: File) {
    if (!file) return
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('备份文件过大')
      const result = deserialize(await file.text(), ids)
      restore(result)
      open('restore')
    } catch {
      toast('文件无法识别，进度未更改。请选择本应用导出的备份。')
    }
  }
  const rubyButton = (
    <button
      onClick={() => showRuby(!ruby)}
      className={'ruby-toggle ' + (ruby ? 'enabled' : '')}
      aria-pressed={ruby}
      title={ruby ? '隐藏例句注音' : '显示例句注音'}
      aria-label="例句注音"
    >
      あ
    </button>
  )
  return (
    <>
      <header>
        <div className="shell top">
          <button className="brand" onClick={resetPackView}>
            <img src="./mark.svg" alt="" />
            <span>
              言景町<em>KotobaScape</em>
            </span>
          </button>
          <nav>
            {tabs.map(([key, label, Icon]) => (
              <button
                key={key}
                className={
                  page === key || (key === 'practice' && page === 'contrast') ? 'active' : ''
                }
                onClick={() =>
                  key === 'practice' && page !== 'practice'
                    ? practice('group')
                    : key === 'packs' && page === 'packs'
                      ? resetPackView()
                      : to(key)
                }
              >
                <Icon />
                {label}
                {key === 'practice' && !!due && <i />}
              </button>
            ))}
          </nav>
          <div className="tools">
            <button
              onClick={() => to('favorites')}
              className={'icon ' + (page === 'favorites' ? 'current' : '')}
              aria-label="我的收藏"
              title="我的收藏"
            >
              <Bookmark />
            </button>
            <span />
            <button
              onClick={() => open('settings')}
              className="icon"
              title="设置与备份"
              aria-label="设置与备份"
            >
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {(locked || failure) && (
          <p role="alert" className="alert">
            {locked
              ? '本地备份暂时无法读取，原数据已保留。请在设置中恢复有效备份。'
              : '浏览器无法保存进度，请及时导出备份。'}
          </p>
        )}
        {page === 'packs' && (
          <PackPage
            key={shelfVersion}
            p={p}
            update={update}
            sound={sound}
            ruby={ruby}
            rubyButton={rubyButton}
            practice={practice}
            clock={clock}
            modal={!!popup}
          />
        )}
        {page === 'study' && (
          <>
            <div className="row deck">
              <button className="title" onClick={() => open('groups')} title="切换词组">
                <span>第 {pad(group + 1)} 组</span>
                <h1>{groups[group]}</h1>
                <ChevronDown />
              </button>
              <div className="counter">
                <div>
                  {deck.map((x, n) => (
                    <i key={x.id} className={n <= index ? 'filled' : ''} />
                  ))}
                </div>
                <strong>{pad(index + 1)}</strong>
                <span>/</span>
                {pad(deck.length)}
              </div>
            </div>
            <article className="hero panel" aria-label="当前词卡">
              <button
                className="illustration"
                aria-label="放大场景插画"
                onClick={() => open('expand')}
              >
                <Art key={w.id} scene={scene} wordId={w.id} />
                <div className="location">
                  <MapPin />
                  {artwork?.location ?? place}
                </div>
                <div className="expand">
                  <Maximize2 />
                </div>
              </button>
              <div className="copy">
                <div className="row meta">
                  <div>
                    <span className="level">{w.level}</span>
                    <span className="pos">{w.pos}</span>
                  </div>
                  <Save checked={starred(p, w.id)} click={() => update(toggleStar(p, w.id))} />
                </div>
                <div className="wordbody" key={w.id} aria-live="polite">
                  <div className="wordhead">
                    <h2 className={w.word.length > 5 ? 'long' : ''} lang="ja">
                      {w.word}
                    </h2>
                    <Speak sound={sound} w={w} />
                  </div>
                  <div className="gloss">
                    <span lang="ja">{w.reading}</span>
                    <i />
                    {w.zh}
                  </div>
                  <div className="sentence">
                    <div className="row">
                      <h3>例句</h3>
                      <div className="row">
                        {rubyButton}
                        <Speak sound={sound} w={w} example />
                      </div>
                    </div>
                    <p>
                      <Sentence w={w} ruby={ruby} />
                    </p>
                    <div>{w.translation}</div>
                  </div>
                </div>
                <div className="card-actions">
                  <button
                    className="secondary prev"
                    onClick={() => jump(group, index - 1)}
                    disabled={index === 0}
                    aria-label="上一个"
                    title="上一个"
                  >
                    <ChevronLeft />
                  </button>
                  <button className="secondary" onClick={() => open('notes')}>
                    <NotebookText />
                    搭配与用法
                  </button>
                  <button className="primary" onClick={next}>
                    {index === deck.length - 1 ? '本组练习' : '下一个'}
                    <ArrowRight />
                  </button>
                </div>
              </div>
            </article>
            <div className="row below">
              <h2>本组词卡</h2>
              <button className="inline" onClick={() => practice('group')}>
                练习本组 <ArrowRight />
              </button>
            </div>
            <div className="rail">
              {deck.map((item, i) => (
                <button
                  key={item.id}
                  className={'tile ' + (index === i ? 'here' : '')}
                  aria-pressed={index === i}
                  onClick={() => jump(group, i)}
                >
                  <Art scene={item.scene} wordId={item.id} />
                  <span lang="ja">{item.word}</span>
                  {starred(p, item.id) && <Bookmark fill="currentColor" />}
                </button>
              ))}
            </div>
            <div className="row extra">
              <span>← → 切换词卡</span>
              <button
                className="inline"
                onClick={() => (group + 1 < groups.length ? jump(group + 1, 0) : open('groups'))}
              >
                {group + 1 < groups.length ? '下一组' : '选择词组'}
                <ChevronsRight />
              </button>
            </div>
          </>
        )}
        {(page === 'atlas' || page === 'favorites') && (
          <Atlas
            key={page}
            p={p}
            favorites={page === 'favorites'}
            visit={visit}
            practice={practice}
          />
        )}
        {page === 'practice' && (
          <Practice
            compare={() => compare()}
            p={p}
            scope={scope}
            group={practicePack ? practicePack.entries.map((e) => byId.get(e.wordId)!) : deck}
            groupName={practicePack?.title}
            speed={speed}
            sound={sound}
            visit={visit}
            grade={(v, s, correct) => update((prev) => record(prev, v.id, s, correct))}
            save={(key, ok) =>
              update((prev) => ({
                ...prev,
                transfer: { ...prev.transfer, [key]: prev.transfer?.[key] ?? ok },
              }))
            }
            back={() => to(practicePack ? 'packs' : 'study')}
          />
        )}
        {page === 'contrast' && (
          <Contrast
            p={p}
            sound={sound}
            initial={focusPair}
            close={() => to('practice')}
            visit={visit}
            save={(id, v) => update((prev) => recordContrast(prev, id, v))}
          />
        )}
        {page === 'records' && (
          <Records p={p} visit={visit} practice={practice} compare={() => compare()} />
        )}
      </main>
      {popup === 'groups' && (
        <Dialog title="切换词组" close={close} wide>
          <div className="group-list">
            {groups.map((g, n) => (
              <button
                className={group === n ? 'chosen' : ''}
                key={groupIds[n]}
                onClick={() => jump(n, 0)}
              >
                <small>{pad(n + 1)}</small>
                {g}
                <span>
                  {groupWords(n).filter((v) => p.seen.includes(v.id)).length}/{groupWords(n).length}
                </span>
                {n === group ? <Check /> : <ChevronRight />}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {popup === 'expand' && (
        <Dialog title={artwork ? w.word + ' · ' + w.zh : place + ' · ' + ja} close={close} wide>
          <div className="big-art">
            <Art scene={w.scene} wordId={w.id} />
          </div>
          {publishedArt(w.id) && (
            <p className="muted">插画制作已审 · 仅适用于当前图片与裁切，词义和用例另行审校。</p>
          )}
        </Dialog>
      )}
      {popup === 'notes' && (
        <Dialog title="搭配与用法" close={close}>
          <div className="row summary">
            <h2 lang="ja">{w.word}</h2>
            <span>
              {w.reading} · {w.zh}
            </span>
            <Speak w={w} sound={sound} />
          </div>
          <Pronunciation id={'word:' + w.id} word={w.word} reading={w.reading} />
          <h3>常用搭配</h3>
          <p className="jp" lang="ja">
            {w.phrase}
          </p>
          <p>{w.phraseZh}</p>
          <h3>用法提示</h3>
          <p>{w.note}</p>
          {related.length > 0 && (
            <>
              <h3>易混词辨析</h3>
              {related.map((pair) => (
                <button className="linked-pair row" key={pair.id} onClick={() => compare(pair.id)}>
                  <span lang="ja">{pair.items.map((entry) => entry.word).join(' ／ ')}</span>
                  <ArrowRight />
                </button>
              ))}
            </>
          )}
          <h3>答题表现</h3>
          <div className="row skills">
            {(Object.keys(skills) as Skill[]).map((skill) => {
              const s = skillState(p, w.id, skill)
              return (
                <b key={skill}>
                  {skills[skill]} <span>{s.attempts ? s.correct + ' / ' + s.attempts : '—'}</span>
                </b>
              )
            })}
          </div>
        </Dialog>
      )}
      {popup === 'settings' && (
        <Dialog title="设置与备份" close={close}>
          <div className="row setting">
            <label htmlFor="ruby">例句显示振假名</label>
            <input id="ruby" type="checkbox" checked={ruby} onChange={() => showRuby(!ruby)} />
          </div>
          <div className="row setting">
            <span>朗读速度</span>
            <div className="filters">
              {[0.75, 1, 1.15].map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    sound.stop()
                    setSpeed(s)
                  }}
                  className={speed === s ? 'chosen' : ''}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>
          <h3>本地学习数据</h3>
          <p>
            词包书签、收藏和练习记录保存在此浏览器。新版首次读取旧进度后独立保存，切换设备或版本前请先导出。
          </p>
          <div className="actions">
            <button className="secondary" onClick={download}>
              <Download />
              导出备份
            </button>
            <button className="secondary" onClick={() => input.current?.click()}>
              <Upload />
              恢复备份
            </button>
            <input
              hidden
              ref={input}
              type="file"
              accept=".json"
              onChange={(e) => {
                importFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
          <div className="about">
            <small>
              词汇等级为教学参考，内容仍在校订。插画由 OpenAI 生成。
              {hasAudio ? (
                <>
                  日语合成语音 · HTS Voice “Mei” · © 2009–2013 Nagoya Institute of Technology ·{' '}
                  <a
                    href="https://creativecommons.org/licenses/by/3.0/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC BY 3.0
                  </a>
                  。
                </>
              ) : (
                '使用本机日语合成语音。'
              )}
            </small>
            <a
              className="inline"
              href="https://github.com/cutekillerxk/kotoba-scape"
              target="_blank"
              rel="noreferrer"
            >
              KotobaScape · GitHub <ExternalLink />
            </a>
          </div>
          {message && (
            <p role="status" className="alert">
              {message}
            </p>
          )}
        </Dialog>
      )}
      {popup === 'restore' && (
        <Dialog title="确认恢复备份" close={close}>
          <p>
            备份中有 {pending.seen.length} 张浏览记录和 {pending.stars.length}{' '}
            个收藏。确认将替换当前设备的学习记录。
          </p>
          <div className="actions">
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => {
                try {
                  saveProgress(pending, ids)
                  update(pending)
                  setLocked(false)
                  resetPackView()
                  toast('已恢复备份')
                } catch {
                  close()
                  toast('无法保存备份，原进度已保留。')
                }
              }}
            >
              确认恢复
            </button>
          </div>
        </Dialog>
      )}
      {message && popup !== 'settings' && (
        <p className="toast" role="status">
          {message}
        </p>
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
