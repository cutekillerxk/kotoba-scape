import { useState, useRef } from 'react'
import { ArrowRight, ChevronLeft, Volume2 } from 'lucide-react'
import reading from './read.json' with { type: 'json' }
import listening from './listen.json' with { type: 'json' }
import { rate, byId } from './content'
import type { Word } from './quiz.ts'
import type { Progress } from './memory.ts'
import { parseRuby } from './answers.ts'

const clips = import.meta.glob('./transfer/*.mp3', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
export type Format = 'read' | 'listen'
export const transferCounts = { read: reading.length, listen: listening.length }
const labels = { read: '情境阅读', listen: '无字幕听力' }
type Props = {
  kind: Format
  p: Progress
  save: (key: string, ok: boolean) => void
  close: () => void
  visit: (w: Word) => void
  speed: number
}
function shuffle<T>(items: T[]) {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export function Transfer({ kind, p, save, close, visit, speed }: Props) {
  const [queue] = useState(() =>
    shuffle(kind === 'read' ? reading : listening)
      .map((x) => ({ ...x, options: shuffle(x.choices), key: kind + ':' + x.id }))
      .sort((a, b) => Number(a.key in (p.transfer ?? {})) - Number(b.key in (p.transfer ?? {}))),
  )
  const [i, setIndex] = useState(0)
  const [choice, set] = useState('')
  const [can, setCan] = useState(false)
  const [error, setError] = useState(false)
  const [answers, log] = useState<boolean[]>([])
  const audio = useRef<HTMLAudioElement>(null)
  const q = queue[i]
  const next = () => {
    audio.current?.pause()
    setIndex(i + 1)
    set('')
    setCan(false)
    setError(false)
  }
  if (!q)
    return (
      <section className="page">
        <div className="panel result">
          <h1>{labels[kind]}完成</h1>
          <p>
            本轮答对 {answers.filter(Boolean).length} / {answers.length} 题　跳过{' '}
            {queue.length - answers.length} 题
          </p>
          <p>首次作答正确率 {baseline(p, kind)}，重复作答只用于练习。</p>
          <div className="actions">
            <button className="primary" onClick={close}>
              返回练习
            </button>
          </div>
        </div>
      </section>
    )
  const focus = byId.get(q.focus)!
  const right = q.choices[0]
  const repeat = q.key in (p.transfer ?? {})
  return (
    <section className="page quiz">
      <div className="row heading">
        <button className="inline" onClick={close}>
          <ChevronLeft />
          结束本轮
        </button>
        <b>
          {labels[kind]}　{i + 1} / {queue.length}
        </b>
      </div>
      <div className="panel task" key={q.key}>
        <progress value={i + Number(!!choice)} max={queue.length} />
        {kind === 'listen' ? (
          <>
            <audio
              ref={audio}
              src={clips['./transfer/' + q.id + '.mp3']}
              onPlaying={() => setCan(true)}
              onError={() => setError(true)}
            />
            <button
              aria-label="播放情境录音"
              className="listen"
              onClick={() => {
                const el = audio.current!
                el.currentTime = 0
                el.playbackRate = speed
                setError(false)
                el.play().catch(() => {
                  if (audio.current === el) setError(true)
                })
              }}
            >
              <Volume2 />
            </button>
            {error && <p>音频无法播放，请重试或跳过本题。</p>}
          </>
        ) : (
          <p className="passage" lang="ja">
            {q.text}
          </p>
        )}
        <p>
          <strong>{q.question}</strong>
        </p>
        <div className="choices">
          {q.options.map((v, n) => (
            <button
              key={v}
              disabled={!!choice || (!can && kind === 'listen')}
              className={choice && v === right ? 'yes' : choice === v ? 'no' : ''}
              onClick={() => {
                if (choice) return
                set(v)
                log([...answers, v === right])
                if (!repeat) save(q.key, v === right)
              }}
            >
              <small>{n + 1}</small>
              {v}
            </button>
          ))}
        </div>
        {choice ? (
          <div className="feedback" aria-live="polite">
            <h3 className={choice === right ? '' : 'bad'}>
              {choice === right ? '回答正确' : '正确答案 · ' + right}
            </h3>
            <p className="passage" lang="ja">
              {parseRuby(q.ruby).map((r, j) =>
                r.reading ? (
                  <ruby key={j}>
                    {r.text}
                    <rt>{r.reading}</rt>
                  </ruby>
                ) : (
                  r.text
                ),
              )}
            </p>
            <p>{q.translation}</p>
            <p>{q.explanation}</p>
            <div className="row">
              <button className="inline" onClick={() => visit(focus)}>
                查看「{focus.word}」
              </button>
              <button className="primary" style={{ margin: 0 }} onClick={next}>
                {i === queue.length - 1 ? '查看结果' : '下一题'}
                <ArrowRight />
              </button>
            </div>
          </div>
        ) : (
          <div className="row strip">
            <small>{repeat ? '已经答过 · 本次不计分' : '首次作答计入情境表现'}</small>
            <button className="inline" onClick={next}>
              跳过，不计分
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
export function baseline(p: Progress, kind: Format) {
  const scores = Object.entries(p.transfer ?? {}).filter(([k]) => k.startsWith(kind + ':'))
  return rate(scores.filter(([, v]) => v).length, scores.length)
}
