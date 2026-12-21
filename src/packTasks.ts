import type { Pack, PackEntry, PackQuestion } from './packs.ts'
import { lessons } from './packs.ts'
import { firstExposure, taskState, delayReady } from './packProgress.ts'
import type { Progress } from './memory.ts'

export type Kind = 'guide' | 'check' | 'delayed'
export type Step = { entry: PackEntry; question: PackQuestion }
export const labels = { guide: '随词练习', check: '情境检验', delayed: '延迟复测' }

export function stepsFor(pack: Pack, kind: Kind, p: Progress, now = Date.now()): Step[] {
  return pack.entries.flatMap((entry) => {
    const lesson = lessons[entry.wordId]
    if (kind === 'delayed' && !delayReady(p, lesson.check.id, now)) return []
    return [{ entry, question: lesson[kind] }]
  })
}
export function assessment(p: Progress, pack: Pack, kind: Kind, now = Date.now()) {
  const steps = stepsFor(pack, kind, p, now)
  const scored = steps.flatMap(({ question }) => {
    const state = taskState(p, question.id)
    return state?.first != null ? [state.first] : []
  })
  const missed = steps.filter((s) => taskState(p, s.question.id)?.last === false)
  const fresh = steps.filter((s) => !firstExposure(p, s.question.id))
  const nextTime =
    kind === 'delayed'
      ? pack.entries.reduce((nearest, entry) => {
          const state = taskState(p, lessons[entry.wordId].check.id)
          if (!state) return nearest
          const due = state.firstAt + 86400000
          return due > now ? Math.min(nearest, due) : nearest
        }, Infinity)
      : Infinity
  return {
    steps,
    missed,
    fresh,
    scored: scored.length,
    correct: scored.filter(Boolean).length,
    nextTime,
  }
}
export function resumeIndex(pack: Pack, id: string) {
  const n = pack.entries.findIndex((e) => e.id === id)
  return n < 0 ? 0 : n
}
