import { useEffect, useRef, type ReactNode } from 'react'
import { Volume2, X, Bookmark, AudioLines } from 'lucide-react'
import { sceneNo, scenes, sceneSlot } from './content'
import { panelPosition, sheetArt, wordArt } from './art'
import { parseRuby } from './answers.ts'
import type { Word } from './quiz.ts'
import type { Sound } from './sound'

const singleImages = import.meta.glob<string>('./art/singles/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

export function Art({ scene, wordId }: { scene: string; wordId?: string }) {
  const pos = sceneSlot(scene)
  const title = scenes[sceneNo(scene)]?.[1] ?? scene
  const entry = wordId ? wordArt.get(wordId) : undefined
  const image = entry?.slot === null ? singleImages[`./art/singles/${entry.id}.png`] : undefined
  const panel = entry?.slot === null && !image ? sheetArt.get(entry.id) : entry
  if (!panel && pos == null)
    return (
      <div
        className="art"
        data-art-id={scene}
        role="img"
        aria-label={title + '（暂无插画）'}
        style={{
          display: 'grid',
          placeItems: 'center',
          background: 'linear-gradient(135deg,#e1e9df,#f8f5e8)',
        }}
      >
        <span>{title}</span>
      </div>
    )
  // Anchor the same point on the square painting and the visible crop.
  const x = (panel?.focusX ?? 50) + '%'
  const y = (panel?.focusY ?? 50) + '%'
  return (
    <div
      className="art"
      role="img"
      aria-label={panel?.alt ?? title + '插画'}
      data-art-id={panel?.id ?? scene}
      data-sheet={panel?.sheet}
    >
      <div
        style={{
          backgroundImage: image ? `url("${image}")` : undefined,
          backgroundSize: image ? '100% 100%' : undefined,
          backgroundPosition: image ? 'center' : panelPosition(panel?.slot ?? pos ?? 0),
          left: x,
          top: y,
          // A symmetric bleed hides the seams even when focus is near an edge.
          transform: `translate(-${x}, -${y}) scale(1.012)`,
        }}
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
