import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { studioServer } from './server.mjs'
import { pronunciationCSV } from './pronunciation.mjs'
import { qualityCSV } from './quality.mjs'
import { scan } from './inventory.mjs'
import { snapshot, csv, render } from './workflow.mjs'
import { isAudio } from './materials.mjs'
import { atomic, encoded, exclusive, work } from './storage.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const cmd = process.argv[2]
if (cmd === 'check') {
  const { items, errors } = scan(root)
  const problems = [...errors, ...items.flatMap((i) => i.issues.map((s) => i.id + ' ' + s))]
  console.log(
    items.length +
      ' 项，已有 ' +
      items.filter((i) => i.available).length +
      '，待配图 ' +
      items.filter((i) => i.kind === 'art' && !i.available).length +
      '，异常 ' +
      problems.length,
  )
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  }
} else if (cmd === 'studio') {
  const port = Number(process.env.KOTOBA_STUDIO_PORT || 4186)
  const url = 'http://127.0.0.1:' + port
  const open = () => {
    if (process.platform === 'win32' && process.argv.includes('--open'))
      spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' }).unref()
  }
  const server = studioServer(root)
  server.on('error', async (e) => {
    if (e.code === 'EADDRINUSE' && process.argv.includes('--open')) {
      try {
        const res = await fetch(url + '/api/state', {
          signal: AbortSignal.timeout(2500),
          redirect: 'error',
        })
        if (res.headers.get('x-kotobascape') === 'studio') {
          open()
          return
        }
      } catch {
        /* Another local service is already using this port. */
      }
    }
    if (e.code === 'EADDRINUSE')
      console.error('端口已占用。如果已启动工作台，请访问 ' + url + ' 或换用 KOTOBA_STUDIO_PORT。')
    else console.error(e.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    console.log('言景町 · 素材工作台  ' + url + '  按 Ctrl+C 停止')
    open()
  })
} else if (cmd === 'report' || cmd === 'resume') {
  exclusive(root, () => {})
  if (cmd === 'resume') {
    const jobs = snapshot(root).items.filter(
      (i) => isAudio(i) && ['queued', 'failed'].includes(i.status),
    )
    for (const { id, fingerprint } of jobs) {
      console.log('合成候选', id)
      await render(root, { revision: snapshot(root).revision, items: [{ id, fingerprint }] })
    }
    console.log('本次完成 ' + jobs.length + ' 条候选。请在工作台试听后应用。')
  }
  const data = snapshot(root)
  atomic(join(work(root), 'media.json'), encoded({ schema: 1, ...data }))
  atomic(join(work(root), 'media.csv'), csv(data.items))
  atomic(join(work(root), 'quality.csv'), qualityCSV(data.items, { quality: data.qualityHistory }))
  atomic(
    join(work(root), 'pronunciation.csv'),
    pronunciationCSV(data.items, { pronunciation: data.pronunciationHistory }),
  )
  console.log(data.summary, '预览与历史保存于 preview/studio')
} else throw new Error('Expected studio, check, report or resume')
