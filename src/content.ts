import source from './words.json'
import type { Word } from './quiz.ts'
import type { Skill } from './memory.ts'

export const scenes = [
  ['train', '海边车站', '海辺の駅'],
  ['cafe', '街角咖啡馆', '街角の喫茶店'],
  ['rain', '雨中小巷', '雨の路地'],
  ['books', '午后图书馆', '午後の図書館'],
  ['food', '暖帘拉面店', 'ラーメン屋'],
  ['night', '夏夜花火', '夏の花火'],
] as const
export const words: Word[] = source
export const byId = new Map(words.map((w) => [w.id, w]))
export const ids = words.map((w) => w.id)
export const skills: Record<Skill, string> = { meaning: '认义', reading: '读音', listening: '听辨' }
export const groups = [
  '初遇小镇',
  '沿街漫步',
  '日常片段',
  '小镇拾趣',
  '出门之前',
  '相约街角',
  '片刻停留',
  '窗外风景',
  '熟悉的街道',
  '旅途见闻',
  '生活切片',
  '四季物语',
  '城市脉动',
  '观察与发现',
  '时光流转',
  '印象小镇',
]
export const groupWords = (n: number) => scenes.map(([s]) => byId.get(s + '-' + pad(n + 1))!)
export const sceneWords = (s: string) => words.filter((w) => w.scene === s)
export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function sceneNo(s: string) {
  return scenes.findIndex((a) => a[0] === s)
}
export function rate(correct: number, total: number) {
  return total ? Math.round((correct * 100) / total) + '%' : '—'
}
