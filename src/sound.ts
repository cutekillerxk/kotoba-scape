import { useEffect, useState } from 'react'
import type { Word } from './quiz.ts'

// No cloud calls. Generated clips have priority. An explicitly Japanese
// voice is required for the fallback, never the operating system default.
const localFiles = import.meta.glob(['./audio/*.mp3', './pairs/*.mp3'], {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>
export const hasAudio = Object.keys(localFiles).some((path) => path.startsWith('./audio/'))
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
  function play(word: Word, example = false) {
    const id = word.id + (example ? '-ex' : '')
    return speak(id, example ? word.example : word.reading, 'audio')
  }
  function pair(key: string, reading: string, wordId: string | null) {
    return speak(wordId ?? key, reading, wordId ? 'audio' : 'pairs')
  }
  async function speak(id: string, text: string, folder: 'audio' | 'pairs'): Promise<boolean> {
    stop()
    const nonce = control.nonce
    set(id)
    const finish = () => {
      if (nonce === control.nonce) set('')
    }
    const src = localFiles['./' + folder + '/' + id + '.mp3']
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
    const u = new SpeechSynthesisUtterance(text)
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
  return { play, pair, stop, playing, available: hasAudio || ready }
}
export type Sound = ReturnType<typeof useSound>
