import references from './accent-reference.json' with { type: 'json' }
import {
  accentPattern,
  moraKind,
  referenceFor,
  splitMora,
  type ReferenceEntry,
} from './phonetics.mjs'
import './pronunciation.css'

const entries: Record<string, ReferenceEntry> = references.entries
type Props = { id: string; word: string; reading: string }

export function Pronunciation({ id, word, reading }: Props) {
  const units = splitMora(reading)
  if (!units.length) return null
  const accent = referenceFor(entries[id], word, reading)
  const pattern = accentPattern(units.length, accent)

  return (
    <div className="pronunciation" data-accent={accent ?? 'unknown'}>
      <div className="pitch-title">
        <strong>
          {units.length} 拍{pattern && ' · ' + pattern.type + ' ' + accent}
        </strong>
        <span>{pattern?.hint ?? '音调待核验'}</span>
      </div>
      <div
        className="mora-strip"
        role="group"
        aria-label={pattern ? '每拍音高，' + pattern.levels.join('、') : '分拍假名'}
      >
        {units.map((unit, i) => {
          const level = pattern?.levels[i]
          const kind = moraKind(unit)
          return (
            <span
              key={i}
              className="mora"
              data-level={level}
              data-rise={level === '低' && pattern?.levels[i + 1] === '高' ? '' : undefined}
              data-drop={accent === i + 1 ? '' : undefined}
            >
              <span lang="ja">{unit}</span>
              {kind && <small>{kind}</small>}
            </span>
          )
        })}
      </div>
      <details>
        <summary>{pattern ? '机器参考 · 待核验' : '仅显示分拍'}　读图说明</summary>
        <div>
          每格一拍。「しゃ」合读一拍，「っ」「ん」「ー」各占一拍。「おじいさん」中的「い」把「じ」拉长一拍。
        </div>
        {pattern ? (
          <div>
            绿线表示东京式音调的相对高低，橙点标出音高在哪一拍后下降。0 表示没有下降点。
            平板型和尾高型单读时很难区分，接助词「が」时，尾高型通常会降下来。
            图示由机器推断，未测量录音的音高或时长。
          </div>
        ) : (
          <div>这个读音暂缺可靠的整词音调参考。可用上方的播放键听读音，跟着分拍练习。</div>
        )}
      </details>
    </div>
  )
}
