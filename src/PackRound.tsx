import { useEffect, useState, useRef } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  CircleCheck,
  CircleX,
  Eye,
  RotateCcw,
  BookOpen,
} from 'lucide-react'
import type { Dispatch, SetStateAction } from 'react'
import type { Progress } from './memory'
import { newRoundId, firstExposure, recordExposure, recordTask, taskState } from './packProgress'
import { labels, type Kind, type Step } from './packTasks'
import { shuffled } from './quiz'
import { byId } from './content'

type Evaluation = { step: Step; answer: number | null; first: boolean }
type Props = {
  kind: Kind
  steps: Step[]
  p: Progress
  update: Dispatch<SetStateAction<Progress>>
  exit: () => void
  afterGuide: () => void
  guideLabel: string
  revisit: (step: Step) => void
  retry: (steps: Step[]) => void
  drill: () => void
}

export function PackRound({
  kind,
  steps,
  p,
  update,
  exit,
  afterGuide,
  guideLabel,
  revisit,
  retry,
  drill,
}: Props) {
  const [round] = useState(newRoundId)
  const [items] = useState(() =>
    steps.map((step) => ({ step, order: shuffled(step.question.choices.map((_, i) => i)) })),
  )
  const [n, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Evaluation[]>([])
  const answered = useRef(-1)
  const current = items[n]
  const q = current?.step.question
  const result = answers[n]
  const practice = q && firstExposure(p, q.id) != null && firstExposure(p, q.id) !== round
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
    if (q) update((prev) => recordExposure(prev, q.id, round))
  }, [q, round, update])

  function answer(value: number | null) {
    if (!q || answered.current === n || result) return
    answered.current = n
    const now = Date.now()
    const route = value == null ? undefined : q.routeParts?.[value]
    update((prev) =>
      recordTask(prev, q.id, value == null ? null : value === q.correct, round, now, {
        revision: q.revision,
        materialId: q.materialId,
        ...(route ? { route } : {}),
      }),
    )
    setAnswers((old) => [
      ...old,
      { step: current.step, answer: value, first: !practice && value != null },
    ])
  }
  if (!q) {
    const correct = answers.filter((r) => r.answer === r.step.question.correct).length
    const first = answers.filter((r) => r.first)
    const missed = answers.filter((r) => r.answer !== r.step.question.correct)
    const peeks = answers.filter((r) => r.answer === null).length
    return (
      <section className="pk-quiz pk-results panel">
        <CircleCheck aria-hidden="true" />
        <h1 tabIndex={-1} ref={heading}>
          {labels[kind]}完成
        </h1>
        <p>
          本轮答对 {correct} / {answers.length - peeks}　·　直接看解析 {peeks}
        </p>
        <p className="muted">
          {first.length
            ? '首次无提示答对 ' +
              first.filter((r) => r.answer === r.step.question.correct).length +
              ' / ' +
              first.length
            : '本轮没有新增首次无提示成绩'}
        </p>
        <div className="pk-report">
          {answers.map(({ step, answer }) => {
            const w = byId.get(step.entry.wordId)!
            return (
              <button key={step.entry.id} onClick={() => revisit(step)}>
                <b lang="ja">{w.word}</b>
                <span>
                  {answer === null
                    ? '看过解析'
                    : answer === step.question.correct
                      ? '答对'
                      : '再练一次'}
                </span>
                <small>回看词卡</small>
                <BookOpen />
              </button>
            )
          })}
        </div>
        {kind === 'check' && (
          <p className="muted">每个词首次交卷或查看解析 24 小时后，目录会开放一道不同的新题。</p>
        )}
        <div className="actions">
          <button className="secondary" onClick={exit}>
            回到目录
          </button>
          {missed.length > 0 ? (
            <button className="primary" onClick={() => retry(missed.map((a) => a.step))}>
              <RotateCcw />
              重练未答对的题
            </button>
          ) : (
            <button className="primary" onClick={drill}>
              词卡专项练习
              <ArrowRight />
            </button>
          )}
        </div>
      </section>
    )
  }
  const good = result?.answer === q.correct
  const peek = result?.answer === null
  const route = result?.answer == null ? undefined : q.routeParts?.[result.answer]
  return (
    <section className="pk-quiz">
      <div className="row heading">
        <button className="inline" onClick={exit}>
          <ChevronLeft />
          {kind === 'guide' ? '返回词卡' : '结束本轮'}
        </button>
        <span>
          {labels[kind]}　{n + 1} / {items.length}
        </span>
      </div>
      <article className="panel pk-question">
        <progress value={n + Number(!!result)} max={items.length} aria-label="本轮进度" />
        <div className="pk-kicker">
          {practice
            ? '复练 · 首次结果已保留'
            : kind === 'guide'
              ? '跟着词卡试一试'
              : '独立阅读 · 首次无提示作答'}
        </div>
        <h1 ref={heading} tabIndex={-1} lang="ja">
          {q.text}
        </h1>
        <p>{q.prompt}</p>
        <div className="pk-choice">
          {current.order.map((i, index) => (
            <button
              key={i}
              disabled={!!result}
              className={
                result ? (i === q.correct ? 'right' : result.answer === i ? 'wrong' : '') : ''
              }
              onClick={() => answer(i)}
            >
              <span>{String.fromCharCode(65 + index)}</span>
              {q.choices[i]}
              {result &&
                (i === q.correct ? <CircleCheck /> : result.answer === i ? <CircleX /> : null)}
            </button>
          ))}
        </div>
        {result ? (
          <div role="status" className={'pk-feedback ' + (!good && !peek ? 'missed' : '')}>
            <strong>
              {peek
                ? practice
                  ? '已查看解析 · 首次结果保留'
                  : '已查看解析 · 不计首次成绩'
                : good
                  ? '答对了'
                  : '再看一下关键线索'}
            </strong>
            {route && (
              <p>
                换乘站{route.station ? '正确' : '有误'}　·　换乘后的交通工具
                {route.vehicle ? '正确' : '有误'}
              </p>
            )}
            <p>{q.explanation}</p>
            <div className="row">
              <small>
                {practice
                  ? '复练不改变首次结果'
                  : kind === 'guide'
                    ? '随词练习与情境检验分开记录'
                    : taskState(p, q.id)?.first == null
                      ? '本题不计首次成绩'
                      : '已记录本题的首次结果'}
              </small>
              <button
                className="primary"
                onClick={() => (kind === 'guide' ? afterGuide() : setIndex(n + 1))}
              >
                {kind === 'guide' ? guideLabel : n + 1 === items.length ? '查看结果' : '下一题'}
                <ArrowRight />
              </button>
            </div>
          </div>
        ) : (
          <div className="pk-reveal">
            <button className="inline" onClick={() => answer(null)}>
              <Eye />
              直接看解析
            </button>
            <small>
              {practice ? '复练不改变首次结果' : '看解析后不计首次成绩，离开再进入按复练处理。'}
            </small>
          </div>
        )}
      </article>
    </section>
  )
}
