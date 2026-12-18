import { useEffect, useState } from 'react'
import type { Word } from './quiz.ts'

// No cloud calls. Generated clips have priority. An explicitly Japanese
// voice is required for the fallback, never the operating system default.
const localFiles = import.meta.glob('./audio/*.mp3', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
export const hasAudio = Object.keys(localFiles).length > 0
function japanese() {
  return window.speechSynthesis
    ?.getVoices()
    .find((v) => /^ja(-|_|$)/i.test(v.lang) && v.localService)
}
export function useSound(speed: number, notify: (s: string) => void) {
  const [ready, setReady] = useState(!!japanese())
  const [playing, set] = useState('')
  const [control] = useState(() => ({ nonce: 0, clip: new Audio() }))
  function stop() {
    ++control.nonce
    control.clip.pause()
    window.speechSynthesis?.cancel()
    set('')
  }
  useEffect(() => {
    const update = () => setReady(!!japanese())
    update()
    window.speechSynthesis?.addEventListener('voiceschanged', update)
    return () => {
      window.speechSynthesis?.removeEventListener('voiceschanged', update)
      stop()
    }
  }, [])
  async function play(word: Word, example = false): Promise<boolean> {
    stop()
    const id = word.id + (example ? '-ex' : '')
    const nonce = control.nonce
    set(id)
    const finish = () => {
      if (nonce === control.nonce) set('')
    }
    const src = localFiles['./audio/' + id + '.mp3']
    if (src) {
      const audio = control.clip
      audio.src = src
      audio.playbackRate = speed
      audio.onended = finish
      try {
        await audio.play()
        return control.nonce === nonce
      } catch {
        if (control.nonce !== nonce) return false
      }
    }
    const voice = japanese()
    if (!voice) {
      finish()
      notify('暂时无法播放，请检查音频文件或安装设备日语语音包。')
      return false
    }
    const u = new SpeechSynthesisUtterance(example ? word.example : word.reading)
    u.voice = voice
    u.lang = 'ja-JP'
    u.rate = speed
    return new Promise((resolve) => {
      u.onstart = () => resolve(true)
      u.onend = () => {
        finish()
        resolve(true)
      }
      u.onerror = () => {
        if (nonce === control.nonce) notify('播放失败，请重试或跳过。')
        finish()
        resolve(false)
      }
      window.speechSynthesis.speak(u)
    })
  }
  return { play, stop, playing, available: hasAudio || ready }
}
export type Sound = ReturnType<typeof useSound>
