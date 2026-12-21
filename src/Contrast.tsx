import { useState } from 'react'
import {
  ArrowRight,
  ArrowLeftRight,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Volume2,
} from 'lucide-react'
import contrasts from './contrasts.json' with { type: 'json' }
import { byId, rate } from './content'
import { contrastStats, type Progress } from './memory.ts'
import { shuffled, type Word } from './quiz.ts'
import type { Sound } from './sound'
import { Art } from './ui'
import { Pronunciation } from './Pronunciation'

type Pair = (typeof contrasts)[number]
type Props = {
  p: Progress
  initial?: string
  sound: Sound
  save: (id: string, answer: boolean | null) => void
  visit: (word: Word) => void
  close: () => void
}

const categories = ['全部', ...new Set(contrasts.map((c) => c.category)), '错题']
function questions(items: Pair[]) {
  return items.map((pair) => ({ pair, order: shuffled([0, 1]) }))
}

export function Contrast({ p, initial, sound, save, visit, close }: Props) {
  const [filter, setFilter] = useState('全部')
  const [round, setRound] = useState(() => questions(contrasts.filter((c) => c.id === initial)))
  const [index, setIndex] = useState(0)
  const [choice, choose] = useState<number | null>()
  const [results, setResults] = useState<(boolean | null | undefined)[]>([])
  const stats = contrastStats(p)
  const wrong = (pair: Pair) => p.contrasts?.[pair.id]?.last === false
  function reset() {
    choose(undefined)
    sound.stop()
    window.scrollTo(0, 0)
  }
  function start(items: Pair[]) {
    reset()
    setIndex(0)
    setResults([])
    setRound(questions(items))
  }
  const back = (
    <button className="inline" onClick={() => start([])}>
      <ChevronLeft />
      辨析列表
    </button>
  )

  if (!round.length) {
    const visible = contrasts.filter(
      (c) => filter === '全部' || (filter === '错题' ? wrong(c) : c.category === filter),
    )
    const fresh = visible.filter((c) => !p.contrasts?.[c.id])
    const pool = fresh.length ? fresh : visible
    return (
      <section className="page">
        <div className="row heading">
          <h1>易混词辨析</h1>
          <button className="inline" onClick={close}>
            <ChevronLeft />
            返回练习
          </button>
        </div>
        <div className="panel setup compare-launch pair-summary">
          <div>
            <h3>
              首次答对 {stats.scored ? stats.correct + ' / ' + stats.scored : '—'}　·　未看{' '}
              {stats.unseen} 组
            </h3>
            <p>先读新句子，选出合适的词。提前看解析的题目不计入首次成绩。</p>
          </div>
          <button
            className="primary"
            disabled={!pool.length}
            onClick={() => start((fresh.length ? pool : shuffled(pool)).slice(0, 6))}
          >
            {filter === '错题' ? '重练错题' : fresh.length ? '开始辨析' : '再练一次'} ·{' '}
            {Math.min(pool.length, 6)} 组<ArrowRight />
          </button>
        </div>
        <div className="filters pair-filters">
          {categories.map((k) => (
            <button
              key={k}
              aria-pressed={filter === k}
              className={filter === k ? 'chosen' : ''}
              onClick={() => setFilter(k)}
            >
              {k}
              {k === '错题' ? ' · ' + stats.missed : ''}
            </button>
          ))}
        </div>
        {!visible.length && <p className="empty muted">这里还没有需要重练的词组。</p>}
        <div className="pair-list">
          {visible.map((pair) => {
            const record = p.contrasts?.[pair.id]
            return (
              <button className="panel pair-link" key={pair.id} onClick={() => start([pair])}>
                <Art scene={pair.scene} wordId={pair.related[0]} />
                <span>
                  <small className={wrong(pair) ? 'wrong' : 'muted'}>
                    {pair.category}
                    {record &&
                      ' · ' + (wrong(pair) ? '待重练' : record.last ? '已答对' : '已看解析')}
                  </small>
                  <b lang="ja">{pair.items.map((i) => i.word).join(' ／ ')}</b>
                </span>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  const question = round[index]
  if (!question) {
    const right = results.filter((r) => r === true).length
    const missed = round.filter((_, i) => results[i] === false).map((q) => q.pair)
    const scored = right + missed.length
    return (
      <section className="page">
        <div className="panel result">
          <ArrowLeftRight />
          <h1>本轮辨析完成</h1>
          <p>
            {scored
              ? '答对 ' + right + ' / ' + scored + ' 题（' + rate(right, scored) + '）'
              : '本轮没有计分题'}
          </p>
          <p className="muted">
            看解析 {results.filter((r) => r === null).length} 题　跳过{' '}
            {results.filter((r) => r === undefined).length} 题
          </p>
          <div className="actions">
            {back}
            {missed.length > 0 && (
              <button className="primary" onClick={() => start(missed)}>
                重练错题 · {missed.length} 组<ArrowRight />
              </button>
            )}
          </div>
        </div>
      </section>
    )
  }
  const { pair, order } = question
  const { challenge } = pair
  const revealed = choice !== undefined
  const [before, after] = challenge.sentence.split('＿')
  const correct = choice === challenge.correct
  function answer(n: number | null) {
    if (revealed) return
    choose(n)
    const value = n === null ? null : n === challenge.correct
    save(pair.id, value)
  }
  function next() {
    setResults((prev) => [
      ...prev,
      choice === undefined ? undefined : choice === null ? null : correct,
    ])
    reset()
    setIndex((i) => i + 1)
  }
  return (
    <section className="page pair-quiz">
      <div className="row heading">
        <h1>易混词辨析</h1>
        {back}
      </div>
      <article className="panel pair-task">
        <div className="row muted">
          <span>{pair.category} · 选择合适的词</span>
          <span>
            {index + 1} / {round.length}
          </span>
        </div>
        <p lang="ja" className="pair-question">
          {before}
          <strong>{revealed ? challenge.choices[challenge.correct] : '　　'}</strong>
          {after}
        </p>
        <div className="choices">
          {order.map((n, i) => (
            <button
              key={n}
              disabled={revealed}
              onClick={() => answer(n)}
              className={revealed && n === challenge.correct ? 'yes' : choice === n ? 'no' : ''}
            >
              <small>{i ? 'B' : 'A'}</small>
              <b lang="ja">{challenge.choices[n]}</b>
              {revealed &&
                (n === challenge.correct ? <CircleCheck /> : choice === n ? <CircleX /> : null)}
            </button>
          ))}
        </div>
        {!revealed ? (
          <div className="row pair-skip">
            <button className="inline" onClick={() => answer(null)}>
              直接看解析（不计分）
            </button>
            <button className="inline" onClick={next}>
              跳过
              <ChevronRight />
            </button>
          </div>
        ) : (
          <div className="pair-feedback" role="status">
            <p className={choice !== null && !correct ? 'wrong' : ''}>
              <b>{choice === null ? '解析' : correct ? '答对了' : '再想一想'}</b>　
              {challenge.explanation}
            </p>
            <p className="muted">{challenge.translation}</p>
          </div>
        )}
      </article>
      {revealed && (
        <>
          <div className="pair-note">
            <h2>{pair.title}</h2>
            <p>{pair.tip}</p>
          </div>
          <div className="pair-detail">
            {pair.items.map((item, i) => {
              const key = pair.id + '-' + (i + 1)
              const playing = sound.playing === (item.wordId ?? key)
              return (
                <article key={key} className="panel">
                  <div className="row">
                    <div lang="ja">
                      <h2>{item.word}</h2>
                      <span>{item.reading}</span>
                    </div>
                    <button
                      className={'speak ' + (playing ? 'playing' : '')}
                      aria-label={'朗读' + item.word}
                      aria-pressed={playing}
                      onClick={() =>
                        playing ? sound.stop() : sound.pair(key, item.reading, item.wordId)
                      }
                    >
                      {playing ? <AudioLines /> : <Volume2 />}
                    </button>
                  </div>
                  <b>{item.zh}</b>
                  <Pronunciation
                    id={item.wordId ? 'word:' + item.wordId : 'pair:' + key}
                    word={item.word}
                    reading={item.reading}
                  />
                  <p lang="ja">{item.example}</p>
                  <p className="muted">{item.translation}</p>
                </article>
              )
            })}
          </div>
          <div className="row pair-next">
            <div className="filters">
              {pair.related.map((id) => {
                const word = byId.get(id)
                return (
                  word && (
                    <button key={id} onClick={() => visit(word)}>
                      词卡 · <span lang="ja">{word.word}</span>
                    </button>
                  )
                )
              })}
            </div>
            <button className="primary" onClick={next}>
              {index + 1 === round.length ? '查看结果' : '下一题'}
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </section>
  )
}
