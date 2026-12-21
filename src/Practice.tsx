import { useState, useRef } from 'react'
import {
  ArrowRight,
  Volume2,
  CircleCheck,
  CircleX,
  BookOpen,
  Headphones,
  PencilLine,
  Shuffle,
  ChevronLeft,
  ArrowLeftRight,
} from 'lucide-react'
import contrasts from './contrasts.json' with { type: 'json' }
import { normalizeAnswer } from './answers.ts'
import { getDue, contrastStats, type Skill, type Progress } from './memory.ts'
import { makeQuiz, type Question, type Word } from './quiz.ts'
import { skills, words, rate } from './content'
import type { Sound } from './sound'
import { Speak } from './ui'
import { Transfer, baseline, transferCounts, type Format } from './Transfer'

export type Scope = 'group' | 'all' | 'stars' | 'due'
const modes = [
  ['mixed', '混合训练', '交替练习各项能力', Shuffle],
  ['meaning', '看词认义', '看日语，选中文', BookOpen],
  ['reading', '假名拼写', '看汉字，输入读音', PencilLine],
  ['listening', '听音辨义', '听发音，选中文', Headphones],
] as const
type Props = {
  p: Progress
  sound: Sound
  scope: Scope
  group: Word[]
  groupName?: string
  grade: (w: Word, s: Skill, ok: boolean) => void
  visit: (w: Word) => void
  back: () => void
  compare: () => void
}
type Round = {
  items: Question[]
  index: number
  missed: Question[]
  scored: number
  good: number
  review: boolean
}

export function Practice({
  p,
  sound,
  scope,
  group,
  groupName,
  grade,
  visit,
  back,
  compare,
  save,
  speed,
}: Props & { save: (key: string, ok: boolean) => void; speed: number }) {
  const [format, choose] = useState<Format | null>(null)
  const [source, setSource] = useState(scope)
  const [mode, setMode] = useState<Skill | 'mixed'>('mixed')
  const [round, setRound] = useState<Round | null>(null)
  const [answer, setAnswer] = useState<string | null>(null)
  const [kana, setKana] = useState('')
  const [listened, setListened] = useState(false)
  const [error, setError] = useState('')
  const composing = useRef(false)
  const busy = useRef(false)
  const current = useRef(0)
  const due = getDue(p)
  const stats = contrastStats(p)
  const pools = {
    group,
    all: words,
    stars: words.filter((w) => p.stars.includes(w.id)),
    due: words.filter((w) => due.some((d) => w.id === d.id)),
  }
  const backLabel = scope === 'group' && groupName ? '回到词包' : '回到词卡'
  const names = {
    group: groupName ?? '本组词卡',
    all: '全部词汇',
    stars: '我的收藏',
    due: '到期复习',
  }
  const q = round?.items[round.index]
  function clear() {
    current.current++
    busy.current = false
    sound.stop()
    setAnswer(null)
    setListened(false)
    setKana('')
    setError('')
  }
  function start(missed?: Question[]) {
    const qs =
      missed ??
      makeQuiz(pools[source], words, mode, 12, sound.available, source === 'due' ? due : undefined)
    if (!qs.length) {
      setError('当前范围没有符合条件的题目，请切换词组或题型。')
      return
    }
    clear()
    setRound({ items: qs, index: 0, scored: 0, good: 0, missed: [], review: !!missed })
  }
  function leave() {
    clear()
    setRound(null)
  }
  function check(v: string) {
    if (!round || !q || busy.current || answer !== null || composing.current) return
    if (q.skill === 'listening' && !listened) return
    busy.current = true
    const right = normalizeAnswer(q.answer) === normalizeAnswer(v)
    setAnswer(v)
    if (!round.review) grade(q.word, q.skill, right)
    setRound({
      ...round,
      scored: round.scored + 1,
      good: round.good + Number(right),
      missed: right ? round.missed : [...round.missed, q],
    })
  }
  function next() {
    if (round) {
      clear()
      setRound({ ...round, index: round.index + 1 })
    }
  }
  if (format)
    return (
      <Transfer
        kind={format}
        save={save}
        p={p}
        close={() => choose(null)}
        visit={visit}
        speed={speed}
      />
    )
  if (!round)
    return (
      <section className="page">
        <div className="row heading">
          <h1>专项练习</h1>
          <button className="inline" onClick={back}>
            <ChevronLeft />
            {backLabel}
          </button>
        </div>
        <div className="panel setup">
          <h3>练习范围</h3>
          <div className="filters">
            {(Object.keys(names) as Scope[]).map((key) => (
              <button
                key={key}
                onClick={() => {
                  setSource(key)
                  setError('')
                }}
                className={source === key ? 'chosen' : ''}
              >
                {names[key]} · {pools[key].length}
              </button>
            ))}
          </div>
          <h3>选择题型</h3>
          <div className="modes">
            {modes.map(([id, name, sub, Icon]) => (
              <button
                key={id}
                disabled={id === 'listening' && !sound.available}
                onClick={() => {
                  setMode(id)
                  setError('')
                }}
                className={mode === id ? 'chosen' : ''}
              >
                <Icon />
                <b>{name}</b>
                <small>{sub}</small>
              </button>
            ))}
          </div>
          <p className="muted">
            {!pools[source].length
              ? source === 'due'
                ? '还没有到期的复习题。'
                : '这里还没有收藏的词卡。'
              : error || '每轮最多 12 词。各项能力分别安排复习，纯假名词不出拼写题。'}
          </p>
          {!sound.available && <p>当前无日语音源，已关闭听辨题。</p>}
          <button className="primary" disabled={!pools[source].length} onClick={() => start()}>
            开始练习
            <ArrowRight />
          </button>
        </div>
        <div className="panel setup compare-launch">
          <div>
            <h3>
              <ArrowLeftRight /> 易混词辨析
            </h3>
            <p>用新句子辨别「借りる」和「貸す」等 {contrasts.length} 组词。答完对照读音与例句。</p>
          </div>
          <button className="secondary" onClick={compare}>
            进入辨析{stats.missed > 0 ? ' · ' + stats.missed + ' 组待复习' : ''}
            <ArrowRight />
          </button>
        </div>
        <div className="panel setup transfer">
          <h3>换个场景试试</h3>
          <p className="muted">
            撤去插画，在新通知和对话中找出关键信息。阅读 {transferCounts.read} 题，听力{' '}
            {transferCounts.listen} 题，单独记录首次表现。
          </p>
          <div className="actions">
            <button className="secondary" onClick={() => choose('read')}>
              <BookOpen />
              情境阅读 · {baseline(p, 'read')}
            </button>
            <button className="secondary" onClick={() => choose('listen')}>
              <Headphones />
              无字幕听力 · {baseline(p, 'listen')}
            </button>
          </div>
        </div>
      </section>
    )
  if (!q)
    return (
      <section className="page">
        <div className="panel result">
          <CircleCheck size={46} />
          <h1>{round.review ? '错题回顾完成' : '本轮完成'}</h1>
          <p>
            答对 {round.good} / {round.scored} 题　正确率 {rate(round.good, round.scored)}　跳过{' '}
            {round.items.length - round.scored} 题
          </p>
          {round.missed.map((m) => (
            <button key={m.word.id} className="wordrow" onClick={() => visit(m.word)}>
              <b lang="ja">{m.word.word}</b>
              <span>{m.word.reading}</span>
              <span>{m.word.zh}</span>
              <small>{skills[m.skill]}</small>
            </button>
          ))}
          <div className="actions">
            <button className="secondary" onClick={leave}>
              返回练习
            </button>
            {round.missed.length > 0 ? (
              <button className="primary" onClick={() => start(round.missed)}>
                重练错题 · 不计分
              </button>
            ) : (
              <button className="primary" onClick={back}>
                {backLabel}
              </button>
            )}
          </div>
        </div>
      </section>
    )
  const w = q.word,
    got = answer !== null,
    correct = got && normalizeAnswer(answer) === normalizeAnswer(q.answer)
  return (
    <section className="page quiz">
      <div className="row heading">
        <button className="inline" onClick={leave}>
          <ChevronLeft />
          结束本轮
        </button>
        <b>
          {round.review ? '错题回顾 · ' : ''}
          {skills[q.skill]}　{round.index + 1} / {round.items.length}
        </b>
      </div>
      <div className="panel task" key={round.index}>
        <progress value={round.index + Number(got)} max={round.items.length} />
        <p>
          {q.skill === 'reading'
            ? '输入这个词的假名读音'
            : q.skill === 'listening'
              ? '点击播放，选择听到的词义'
              : '选择与这个词对应的中文意思'}
        </p>
        {q.skill === 'listening' ? (
          <button
            aria-label="播放题目"
            className="listen"
            onClick={async () => {
              const token = current.current
              const ok = await sound.play(w)
              if (token === current.current && ok) setListened(true)
            }}
          >
            <Volume2 />
          </button>
        ) : (
          <h1 lang="ja">{w.word}</h1>
        )}
        {q.skill === 'reading' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (kana.trim()) check(kana)
            }}
          >
            <input
              autoComplete="off"
              autoFocus
              lang="ja"
              value={kana}
              disabled={got}
              placeholder="输入平假名或片假名"
              onChange={(e) => setKana(e.target.value)}
              onCompositionStart={() => (composing.current = true)}
              onCompositionEnd={() => (composing.current = false)}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
                )
                  e.preventDefault()
              }}
            />
            {!got && (
              <button className="primary" disabled={!kana.trim()}>
                提交
              </button>
            )}
          </form>
        ) : (
          <div className="choices">
            {q.options.map((opt, i) => (
              <button
                key={opt}
                onClick={() => check(opt)}
                disabled={got || (!listened && q.skill === 'listening')}
                className={got && opt === q.answer ? 'yes' : opt === answer ? 'no' : ''}
              >
                <small>{i + 1}</small>
                {opt}
              </button>
            ))}
          </div>
        )}
        {!got ? (
          <div className="actions">
            <button className="inline" onClick={next}>
              跳过，不计分
            </button>
            <button
              className="secondary"
              disabled={q.skill === 'listening' && !listened}
              onClick={() => check('')}
            >
              不认识
            </button>
          </div>
        ) : (
          <div aria-live="polite" className="feedback">
            <h3 className={correct ? '' : 'bad'}>
              {correct ? <CircleCheck /> : <CircleX />}
              {correct ? '回答正确' : '再记一次'}　{w.word} · {w.reading} · {w.zh}
              <Speak w={w} sound={sound} example={false} />
            </h3>
            <p>
              {w.example}　{w.translation}
            </p>
            <button autoFocus className="primary" onClick={next}>
              {round.index + 1 === round.items.length ? '查看结果' : '下一题'}
              <ArrowRight />
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
