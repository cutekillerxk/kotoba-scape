import {
  useState,
  useEffect,
  useRef,
  type SetStateAction,
  type Dispatch,
  type ReactNode,
} from 'react'
import {
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  Headphones,
  Check,
  MapPin,
  CircleCheck,
  ArrowUpRight,
  Clock3,
  Languages,
  List,
  Volume2,
  Layers,
  PencilLine,
  RotateCcw,
} from 'lucide-react'
import {
  packs,
  packById,
  lessons,
  relatedWord,
  type Pack,
  type PackEntry,
  type Lesson,
  type RelatedWord,
} from './packs.ts'
import { byId, scenes, sceneNo, skills, pad } from './content'
import { packState, selectPack, taskState, visitEntry, newRoundId } from './packProgress'
import { getDue, skillState, starred, toggleStar, type Progress, type Skill } from './memory'
import { assessment, resumeIndex, type Kind, type Step } from './packTasks'
import { shuffled, type Word } from './quiz'
import { Dialog, Speak, Art, Sentence, Save } from './ui'
import { Pronunciation } from './Pronunciation'
import { PackRound } from './PackRound'
import type { Sound } from './sound'
import type { Scope } from './Practice'
import './packs.css'

type Props = {
  p: Progress
  update: Dispatch<SetStateAction<Progress>>
  clock: number
  sound: Sound
  ruby: boolean
  rubyButton: ReactNode
  modal: boolean
  practice: (scope: Scope, pack?: Pack) => void
}
type Round = { key: string; kind: Kind; steps: Step[] }
const card = (entry: PackEntry) => byId.get(entry.wordId)!
const place = (w: Word) => scenes[sceneNo(w.scene)][1]

function Related({ item, sound }: { item: RelatedWord; sound: Sound }) {
  const pair = item.id.startsWith('pair:')
  const key = pair ? item.id.slice(5) : item.id
  const on = sound.playing === key
  return (
    <div className="pk-relative">
      <div className="pk-miniword">
        <h3 lang="ja">{item.word}</h3>
        <span lang="ja">{item.reading}</span>
        <button
          className={'speak ' + (on ? 'playing' : '')}
          aria-label={'朗读' + item.word}
          onClick={() => (on ? sound.stop() : sound.pair(key, item.reading, pair ? null : key))}
        >
          <Volume2 />
        </button>
      </div>
      <p>{item.zh}</p>
      <p className="jp" lang="ja">
        {item.example}
      </p>
      <p>{item.translation}</p>
    </div>
  )
}

function Context({
  w,
  lesson,
  sound,
  close,
  initial,
}: {
  w: Word
  lesson: Lesson
  sound: Sound
  close: () => void
  initial?: string
}) {
  const [id, choose] = useState(initial)
  const lookup = id ? relatedWord(id) : undefined
  const detail = useRef<HTMLDivElement>(null)
  function show(value?: string) {
    sound.stop()
    choose(value)
    detail.current?.closest('dialog')?.scrollTo(0, 0)
  }
  return (
    <Dialog title={lookup ? '关联词 · ' + lookup.word : place(w) + ' · ' + w.word} close={close}>
      <div className="pk-context" ref={detail}>
        {lookup ? (
          <>
            <Related item={lookup} sound={sound} />
            <div className="pk-hint">{lesson.contrast}</div>
            <div className="actions">
              <button className="secondary" onClick={() => show()}>
                <ChevronLeft />
                回到场景
              </button>
              <button className="primary" onClick={close}>
                回到词卡
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{lesson.scene}</p>
            <h3>理解这句话</h3>
            <p>{lesson.tip}</p>
            <h3>活用</h3>
            <p>{lesson.forms}</p>
            <h3>放在一起看</h3>
            <p>{lesson.contrast}</p>
            <div className="pk-links">
              {lesson.related.map((k) => (
                <button key={k} onClick={() => show(k)}>
                  {relatedWord(k)?.word}
                  <ArrowUpRight />
                </button>
              ))}
            </div>
            {lesson.usages?.length ? (
              <div className="pk-usage">
                <h3>同形多义 · {lesson.usages[0].word}</h3>
                <small>用例待审，仅展示文字。不同读法不共用音频。</small>
                {lesson.usages.map((u) => (
                  <div key={u.id} data-sense={u.id}>
                    <strong lang="ja">
                      {u.word}（{u.reading}）
                    </strong>
                    　{u.zh}
                    <p lang="ja">{u.example}</p>
                    <small>{u.translation}</small>
                  </div>
                ))}
              </div>
            ) : null}
            <Pronunciation id={'word:' + w.id} reading={w.reading} word={w.word} />
            <button className="primary" onClick={close}>
              回到词卡
            </button>
          </>
        )}
      </div>
    </Dialog>
  )
}

function Assessment({
  pack,
  p,
  kind,
  clock,
  start,
}: {
  pack: Pack
  p: Progress
  kind: 'check' | 'delayed'
  clock: number
  start: (kind: Kind, steps: Step[]) => void
}) {
  const { steps, scored, correct, missed, fresh, nextTime } = assessment(p, pack, kind, clock)
  const delay = kind === 'delayed'
  const available = steps.length > 0
  const date = Number.isFinite(nextTime)
    ? new Date(nextTime).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
  const name = delay ? '延迟复测' : '情境检验'
  return (
    <div className="pk-exam">
      <div>
        <h3>
          {delay ? <Clock3 /> : <PencilLine />}
          {name}
        </h3>
        <p>
          {scored
            ? '首次无提示答对 ' + correct + ' / ' + scored
            : delay
              ? '每词检验后满 24 小时，换一道新题。'
              : '撤掉原图和注音，在新句子里检验理解。'}
        </p>
        {date && <small>下一题开放于 {date}</small>}
      </div>
      <div className="pk-exam-actions">
        {!!missed.length && (
          <button className="inline" onClick={() => start(kind, missed)}>
            <RotateCcw />
            重练 {missed.length} 道
          </button>
        )}
        <button
          className="secondary"
          disabled={!available}
          onClick={() => start(kind, fresh.length ? fresh : steps)}
        >
          {!available
            ? '尚未开放'
            : fresh.length
              ? '开始' + (delay ? '复测' : '检验') + ' · ' + fresh.length
              : '再次练习'}
          <ArrowRight />
        </button>
      </div>
    </div>
  )
}

export function PackPage({ p, update, clock, sound, ruby, rubyButton, modal, practice }: Props) {
  const pack = packById.get(p.packs?.active ?? '') ?? packs[0]
  const [current, setCurrent] = useState<PackEntry>()
  const [round, begin] = useState<Round>()
  const [context, showContext] = useState<{ id?: string }>()
  const state = packState(p, pack.id)
  const index = current ? pack.entries.indexOf(current) : -1
  const resume = resumeIndex(pack, state.bookmark)
  const canResume = pack.entries[resume].id === state.bookmark
  const visited = pack.entries.filter((e) => state.seen.includes(e.id)).length
  const due = getDue(p, clock).length
  const final = index === pack.entries.length - 1
  function stop() {
    sound.stop()
    showContext(undefined)
    window.scrollTo(0, 0)
  }
  function directory() {
    stop()
    begin(undefined)
    setCurrent(undefined)
  }
  function visit(entry: PackEntry) {
    if (!entry) return
    stop()
    begin(undefined)
    setCurrent(entry)
    update((prev) => visitEntry(prev, pack.id, entry.id, entry.wordId))
  }
  function launch(kind: Kind, steps: Step[]) {
    if (!steps.length) return
    stop()
    begin({ steps: shuffled(steps), kind, key: newRoundId() })
  }
  function check() {
    const { steps, fresh } = assessment(p, pack, 'check', clock)
    launch('check', fresh.length ? fresh : steps)
  }
  const advance = () => (final ? check() : visit(pack.entries[index + 1]))
  const drill = () => practice('group', pack)
  useEffect(() => {
    if (!current || modal || round || context) return
    function arrows(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return
      if (e.key === 'ArrowLeft' && index > 0) visit(pack.entries[index - 1])
      if (e.key === 'ArrowRight' && !final) visit(pack.entries[index + 1])
    }
    window.addEventListener('keydown', arrows)
    return () => window.removeEventListener('keydown', arrows)
  })
  if (round) {
    return (
      <PackRound
        key={round.key}
        kind={round.kind}
        steps={round.steps}
        p={p}
        update={update}
        drill={drill}
        exit={
          round.kind === 'guide'
            ? () => {
                stop()
                begin(undefined)
              }
            : directory
        }
        afterGuide={advance}
        guideLabel={final ? '进入情境检验' : '学习下一词'}
        revisit={(step) => visit(step.entry)}
        retry={(steps) => launch(round.kind, steps)}
      />
    )
  }
  if (current) {
    const w = card(current)
    const lesson = lessons[w.id]
    const guide = taskState(p, lesson.guide.id)
    const independent = taskState(p, lesson.check.id)
    function expand(id?: string) {
      sound.stop()
      showContext({ id })
    }
    return (
      <section className="pk-reader">
        <div className="row heading">
          <button className="inline" onClick={directory}>
            <ChevronLeft />
            {pack.title}
          </button>
          <button className="inline" onClick={directory}>
            <List />
            目录 · {index + 1} / {pack.entries.length}
          </button>
        </div>
        <article className="hero panel" aria-label="词包当前词卡" data-word={w.id}>
          <button
            className="illustration pk-scene"
            onClick={() => expand()}
            aria-label={'展开场景 · ' + place(w)}
          >
            <Art scene={w.scene} wordId={w.id} />
            <span className="location">
              <MapPin />
              {place(w)}
            </span>
            <span className="pk-explore">
              展开场景
              <ArrowUpRight />
            </span>
          </button>
          <div className="copy">
            <div className="row meta">
              <div>
                <span className="level">{w.level}</span>
                <span className="pos">{w.pos}</span>
              </div>
              <Save
                checked={starred(p, w.id)}
                click={() => update((prev) => toggleStar(prev, w.id))}
              />
            </div>
            <div className="wordbody" key={w.id} aria-live="polite">
              <div className="wordhead">
                <h2 lang="ja" className={w.word.length > 5 ? 'long' : ''}>
                  {w.word}
                </h2>
                <Speak w={w} sound={sound} />
              </div>
              <div className="gloss">
                <span lang="ja">{w.reading}</span>
                <i />
                {w.zh}
              </div>
              <div className="pk-phrase">
                <span lang="ja">{w.phrase}</span>　{w.phraseZh}
              </div>
              <div className="sentence">
                <div className="row">
                  <h3>例句</h3>
                  <div className="row">
                    {rubyButton}
                    <Speak w={w} example sound={sound} />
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
                disabled={!index}
                aria-label="上一个词"
                onClick={() => visit(pack.entries[index - 1])}
              >
                <ChevronLeft />
              </button>
              <button
                className="secondary"
                onClick={() => launch('guide', [{ entry: current, question: lesson.guide }])}
              >
                {guide ? '再练一次' : '随词练习'}
              </button>
              <button className="primary" onClick={advance}>
                {final ? '情境检验' : '下一词'}
                <ArrowRight />
              </button>
            </div>
          </div>
        </article>
        <div className="pk-under">
          <article className="panel">
            <div className="row">
              <h3>
                <Languages />
                理解与辨析
              </h3>
              <button className="inline" onClick={() => expand()}>
                场景与活用
                <ChevronRight />
              </button>
            </div>
            <p>{lesson.contrast}</p>
            <div className="pk-links">
              {lesson.related.map((id) => (
                <button key={id} onClick={() => expand(id)}>
                  <span lang="ja">{relatedWord(id)?.word}</span>
                  <ArrowUpRight />
                </button>
              ))}
              {lesson.usages?.length ? (
                <button onClick={() => expand()}>
                  「{lesson.usages[0].word}」的不同读法
                  <ArrowUpRight />
                </button>
              ) : null}
            </div>
          </article>
          <article className="panel">
            <div className="row">
              <h3>
                <Layers />
                本词记录
              </h3>
              <button className="inline" onClick={drill}>
                专项练习
                <ChevronRight />
              </button>
            </div>
            <div className="pk-skills">
              {(Object.keys(skills) as Skill[]).map((s) => {
                const score = skillState(p, w.id, s)
                return (
                  <div key={s}>
                    {skills[s]}
                    <strong>
                      {score.attempts ? score.correct + ' / ' + score.attempts : '未测'}
                    </strong>
                  </div>
                )
              })}
            </div>
            <small>
              跨词包共享　·　情境检验
              {independent
                ? independent.last === null
                  ? '已看解析'
                  : independent.last
                    ? '最近答对'
                    : '待重练'
                : '未作答'}
            </small>
          </article>
        </div>
        {context && (
          <Context
            lesson={lesson}
            w={w}
            sound={sound}
            initial={context.id}
            close={() => {
              sound.stop()
              showContext(undefined)
            }}
          />
        )}
      </section>
    )
  }

  return (
    <section className="pk-home">
      <div className="row heading">
        <h1>我的词包</h1>
        <button className="inline" onClick={() => practice('due')}>
          <Clock3 />
          到期复习 · {due}
          <ChevronRight />
        </button>
      </div>
      <div className="pk-covers" aria-label="选择词包">
        {packs.map((b, i) => {
          const cover = byId.get(b.coverId)!
          const chosen = b.id === pack.id
          const s = packState(p, b.id)
          const seen = b.entries.filter((e) => s.seen.includes(e.id)).length
          return (
            <button
              key={b.id}
              className="pk-cover"
              data-book={b.id}
              aria-pressed={chosen}
              onClick={() => {
                sound.stop()
                update((prev) => selectPack(prev, b.id))
              }}
            >
              <Art wordId={b.coverId} scene={cover.scene} />
              <span className="pk-spine">
                <span>VOL. {pad(i + 1)}</span>
                {b.entries.length} 词
              </span>
              {chosen && (
                <span className="pk-tick">
                  <Check />
                </span>
              )}
              <span className="pk-covertext">
                <strong>{b.title}</strong>
                <span>{b.subtitle}</span>
              </span>
              <span className="pk-cover-progress" aria-label={'已浏览 ' + seen + ' 词'}>
                <span style={{ width: (seen * 100) / b.entries.length + '%' }} />
              </span>
            </button>
          )
        })}
      </div>
      <div className="pk-contents panel" aria-label={pack.title + '目录'}>
        <div className="row pk-dir-head">
          <div>
            <h2>
              {pack.title}
              <small>示范包</small>
            </h2>
            <p>
              已浏览 {visited} / {pack.entries.length}　·　
              {canResume
                ? '上次读到「' + card(pack.entries[resume]).word + '」'
                : '点词卡开始，或先试听读音'}
            </p>
          </div>
          <div className="actions">
            <button className="secondary" onClick={drill}>
              <Headphones />
              专项练习
            </button>
            <button className="primary" onClick={() => visit(pack.entries[resume])}>
              {canResume ? '继续学习' : '开始学习'}
              <ArrowRight />
            </button>
          </div>
        </div>
        {pack.entries.map((e, i) => {
          const w = card(e)
          const read = state.seen.includes(e.id)
          const guide = taskState(p, lessons[w.id].guide.id)
          const label = guide
            ? guide.last === null
              ? '已看解析'
              : guide.last
                ? '随词练习答对'
                : '待重练'
            : read
              ? '已浏览'
              : p.seen.includes(w.id)
                ? '其他位置已见'
                : ''
          return (
            <div key={e.id}>
              {pack.entries[i - 1]?.section !== e.section && (
                <h3 className="pk-section">
                  <BookOpen />
                  {e.section}
                </h3>
              )}
              <div className="pk-line" data-entry={e.id}>
                <button className="pk-open" onClick={() => visit(e)}>
                  <span className="pk-no">{pad(i + 1)}</span>
                  <span className="pk-thumb">
                    <Art scene={w.scene} wordId={w.id} />
                  </span>
                  <span className="pk-word">
                    <b lang="ja">{w.word}</b>
                    <small lang="ja">{w.reading}</small>
                  </span>
                  <span className="pk-meaning">{w.zh}</span>
                  <span className="pk-place">
                    <MapPin />
                    {place(w)}
                  </span>
                  <span className="pk-visited">
                    {read && <CircleCheck />}
                    {label}
                  </span>
                  <ChevronRight />
                </button>
                <Speak w={w} sound={sound} />
              </div>
            </div>
          )
        })}
      </div>
      <div className="pk-exams">
        <Assessment pack={pack} p={p} clock={clock} kind="check" start={launch} />
        <Assessment pack={pack} p={p} clock={clock} kind="delayed" start={launch} />
      </div>
      <p className="pk-foot">
        示范内容待日语审校。词卡专项练习计入复习排期，情境检验与延迟复测单独记录。
      </p>
    </section>
  )
}
