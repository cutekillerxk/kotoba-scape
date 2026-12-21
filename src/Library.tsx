import { useState } from 'react'
import {
  Search,
  ArrowRight,
  Bookmark,
  ChevronRight,
  Check,
  ChevronLeft,
  BookOpen,
  Headphones,
  Languages,
} from 'lucide-react'
import { rate, scenes, sceneWords, words, skills, byId } from './content'
import { normalizeAnswer } from './answers.ts'
import type { Word } from './quiz.ts'
import {
  getDue,
  history,
  seen,
  starred,
  contrastStats,
  type Progress,
  type Skill,
} from './memory.ts'
import { Art } from './ui'
import type { Scope } from './Practice'

type Props = { p: Progress; visit: (w: Word) => void; practice: (scope: Scope) => void }
export function Atlas({ p, visit, practice, favorites }: { favorites: boolean } & Props) {
  const [scene, select] = useState('')
  const [query, setQuery] = useState('')
  const [level, choose] = useState('')
  const filters = ['', 'N5', 'N4', 'N3', 'N2']
  const matched = words.filter(
    (w) =>
      (!favorites || starred(p, w.id)) &&
      (!scene || w.scene === scene) &&
      (!level || w.level === level) &&
      normalizeAnswer(
        [w.word, w.reading, w.zh, w.phrase, w.phraseZh, w.example].join(' '),
      ).includes(normalizeAnswer(query)),
  )
  const title = scenes.find(([id]) => id === scene)?.[1]
  const list = favorites || query.trim() || scene || level
  return (
    <section className="page">
      <div className="row heading">
        <h1>{favorites ? '我的收藏' : '场景图鉴'}</h1>
        {favorites ? (
          <button className="inline" disabled={!p.stars.length} onClick={() => practice('stars')}>
            练习收藏 <ArrowRight />
          </button>
        ) : (
          <span className="muted">
            {scenes.length} 个场景 · {words.length} 张词卡
          </span>
        )}
      </div>
      <div className="row bar">
        <label className="query">
          <Search />
          <input
            type="search"
            aria-label="搜索词汇"
            placeholder="搜索日语、假名或中文"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="filters">
          {filters.map((f) => (
            <button key={f} className={level === f ? 'chosen' : ''} onClick={() => choose(f)}>
              {f || '全部'}
            </button>
          ))}
        </div>
      </div>
      {!list ? (
        <div className="gallery">
          {scenes.map(([id, cn, ja]) => (
            <button key={id} className="panel place" onClick={() => select(id)}>
              <Art scene={id} />
              <div className="row">
                <div>
                  <h3>{cn}</h3>
                  <small lang="ja">{ja}</small>
                </div>
                <span>
                  {sceneWords(id).filter((w) => seen(p, w.id)).length} / {sceneWords(id).length}{' '}
                  <ChevronRight />
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="row strip">
            {scene ? (
              <button className="inline" onClick={() => select('')}>
                <ChevronLeft />
                全部场景
              </button>
            ) : (
              <span />
            )}
            <span>
              {title}　共 {matched.length} 词
            </span>
          </div>
          <div className="panel listing">
            {matched.map((w) => (
              <button className="wordrow" key={w.id} onClick={() => visit(w)}>
                <b lang="ja">{w.word}</b>
                <span lang="ja">{w.reading}</span>
                <span>{w.zh}</span>
                <small>{w.level}</small>
                {starred(p, w.id) ? (
                  <Bookmark size={16} fill="currentColor" />
                ) : seen(p, w.id) ? (
                  <Check size={17} />
                ) : (
                  <ChevronRight size={16} />
                )}
              </button>
            ))}
            {!matched.length && (
              <p className="empty">
                {favorites && !p.stars.length
                  ? '在词卡上点击书签，就能在这里找到它。'
                  : '没有匹配的词条，试试其他关键词或等级。'}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}

export function Records({ p, practice, visit, compare }: Props & { compare: () => void }) {
  const contrast = contrastStats(p)
  const days = history(p),
    cards = Object.values(p.cards),
    due = getDue(p)
  const upcoming = cards
    .filter((c) => c.card.due > Date.now())
    .sort((a, b) => a.card.due - b.card.due)
  const weak = cards
    .filter((c) => c.card.reps > c.correct)
    .sort((a, b) => b.card.reps - b.correct - (a.card.reps - a.correct))
    .slice(0, 8)
  return (
    <section className="page">
      <div className="row heading">
        <h1>学习足迹</h1>
        <button className="primary" onClick={() => practice(due.length ? 'due' : 'all')}>
          {due.length ? '到期复习' : '开始练习'}
          <ArrowRight />
        </button>
      </div>
      <div className="metrics">
        {[
          ['浏览过的词卡', p.seen.length],
          ['收藏词卡', p.stars.length],
          ['累计答题', days.reduce((n, d) => n + d.attempts, 0)],
          ['待复习项', due.length],
        ].map(([label, count]) => (
          <div className="panel" key={label}>
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
      {p.contrasts && (
        <div className="panel setup compare-launch">
          <div>
            <h3>易混词辨析</h3>
            <p>
              首次答对 {contrast.scored ? contrast.correct + ' / ' + contrast.scored : '—'}　待重练{' '}
              {contrast.missed} 组。单独统计，不进入词卡排期。
            </p>
          </div>
          <button className="secondary" onClick={compare}>
            查看辨析
            <ChevronRight />
          </button>
        </div>
      )}
      <div className="report">
        <div className="panel">
          <h2>分项表现</h2>
          {(Object.keys(skills) as Skill[]).map((s) => {
            const subset = cards.filter((c) => c.skill === s),
              count = subset.reduce((n, c) => n + c.card.reps, 0),
              hits = subset.reduce((n, c) => n + c.correct, 0)
            const Icon = { meaning: BookOpen, reading: Languages, listening: Headphones }[s]
            return (
              <div className="score" key={s}>
                <div className="row">
                  <span>
                    <Icon />
                    {skills[s]}　{hits} / {count}
                  </span>
                  <b>{rate(hits, count)}</b>
                </div>
                <progress max={count || 1} value={hits} />
              </div>
            )
          })}
          <small>首次作答计分，跳过和错题回顾不计入。各项使用 FSRS 独立安排复习。</small>
        </div>
        <div className="panel">
          <h2>练习日历</h2>
          {!days.length ? (
            <p className="muted">完成第一道练习后，这里会出现答题记录。</p>
          ) : (
            days
              .slice(-7)
              .reverse()
              .map((d) => (
                <div className="row strip" key={d.day}>
                  <span>{d.day}</span>
                  <span>{d.attempts} 题</span>
                  <b>{rate(d.correct, d.attempts)}</b>
                </div>
              ))
          )}
          {upcoming[0] && (
            <small>下次新增复习项 · {new Date(upcoming[0].card.due).toLocaleString('zh-CN')}</small>
          )}
        </div>
      </div>
      {weak.length > 0 && (
        <div className="panel listing">
          <h2>错题回看</h2>
          {weak.map((c) => {
            const w = byId.get(c.id)!
            return (
              <button className="wordrow" key={c.id + c.skill} onClick={() => visit(w)}>
                <b lang="ja">{w.word}</b>
                <span>{w.reading}</span>
                <span>{skills[c.skill]}</span>
                <small>错 {c.card.reps - c.correct} 次</small>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
