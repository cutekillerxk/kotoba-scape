import { useEffect, useRef, type ReactNode } from 'react'
import { Volume2, X, Bookmark, AudioLines } from 'lucide-react'
import { sceneNo, scenes } from './content'
import { parseRuby } from './answers.ts'
import type { Word } from './quiz.ts'
import type { Sound } from './sound'

export function Art({ scene }: { scene: string }) {
  const pos = sceneNo(scene)
  return (
    <div className="art" role="img" aria-label={scenes[pos][1] + '插画'}>
      <div
        style={{ backgroundPosition: (pos % 3) * 50 + '% ' + Math.floor(pos / 3) * 100 + '%' }}
      />
    </div>
  )
}
export function Speak({ w, sound, example = false }: { w: Word; sound: Sound; example?: boolean }) {
  const on = sound.playing === w.id + (example ? '-ex' : '')
  const label = example ? '朗读例句' : '朗读单词'
  return (
    <button
      className={'speak ' + (on ? 'playing ' : '') + (example ? 'example' : '')}
      title={label}
      aria-label={label}
      onClick={() => (on ? sound.stop() : sound.play(w, example))}
    >
      {on ? <AudioLines /> : <Volume2 />}
    </button>
  )
}
export function Sentence({ w, ruby }: { w: Word; ruby: boolean }) {
  return (
    <span lang="ja">
      {ruby
        ? parseRuby(w.ruby).map((t, i) =>
            t.reading ? (
              <ruby key={i}>
                {t.text}
                <rt>{t.reading}</rt>
              </ruby>
            ) : (
              t.text
            ),
          )
        : w.example}
    </span>
  )
}
export function Save({ checked, click }: { checked: boolean; click: () => void }) {
  return (
    <button
      aria-label={checked ? '取消收藏' : '收藏单词'}
      aria-pressed={checked}
      className={'icon star ' + (checked ? 'selected' : '')}
      title={checked ? '取消收藏' : '收藏单词'}
      onClick={click}
    >
      <Bookmark fill={checked ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="inside">
        <div className="dialog-title row">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="关闭">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
