import { createServer } from 'node:http'
import { readFileSync, realpathSync } from 'node:fs'
import { join, relative, isAbsolute } from 'node:path'
import { action, render, snapshot, csv } from './workflow.mjs'
import { ensure, exclusive, loadBlob, digest } from './storage.mjs'
import { renderLab } from './listening-lab.mjs'
import { pronunciationCSV } from './pronunciation.mjs'
import { qualityCSV } from './quality.mjs'
import { isAudio } from './materials.mjs'

const staticFiles = new Map([
  ['/', ['studio/index.html', 'text/html; charset=utf-8']],
  ['/studio.js', ['studio/studio.js', 'text/javascript; charset=utf-8']],
  ['/studio.css', ['studio/studio.css', 'text/css; charset=utf-8']],
  ['/pronunciation', ['studio/pronunciation.html', 'text/html; charset=utf-8']],
  ['/pronunciation.js', ['studio/pronunciation.js', 'text/javascript; charset=utf-8']],
  ['/pronunciation.css', ['studio/pronunciation.css', 'text/css; charset=utf-8']],
  ['/acoustics.mjs', ['studio/acoustics.mjs', 'text/javascript; charset=utf-8']],
  ['/phonetics.mjs', ['src/phonetics.mjs', 'text/javascript; charset=utf-8']],
  ['/contrasts.json', ['src/contrasts.json', 'application/json; charset=utf-8']],
  ['/accent-reference.json', ['src/accent-reference.json', 'application/json; charset=utf-8']],
  ['/quality', ['studio/quality.html', 'text/html; charset=utf-8']],
  ['/quality.js', ['studio/quality.js', 'text/javascript; charset=utf-8']],
  ['/quality.css', ['studio/quality.css', 'text/css; charset=utf-8']],
  ['/art-guide.json', ['studio/art-guide.json', 'application/json; charset=utf-8']],
  ['/mark.svg', ['public/mark.svg', 'image/svg+xml']],
])
function readInside(root, path) {
  const file = realpathSync(join(root, path))
  const rel = relative(realpathSync(root), file)
  ensure(!rel.startsWith('..') && !isAbsolute(rel), '路径异常')
  return readFileSync(file)
}
// Browsers need byte ranges to seek without restarting a streaming MP3.
function sendAudio(req, res, send, bytes) {
  const size = bytes.length
  const type = 'audio/mpeg'
  res.setHeader('Accept-Ranges', 'bytes')
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (!range || req.headers['if-range'] || (!range[1] && !range[2])) {
    res.setHeader('Content-Length', size)
    return send(bytes, type)
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
  const end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  if (start > end) {
    res.setHeader('Content-Range', 'bytes */' + size)
    return send('', type, 416)
  }
  res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  res.setHeader('Content-Length', end - start + 1)
  return send(bytes.subarray(start, end + 1), type, 206)
}
async function body(req) {
  ensure(req.headers['content-type'] === 'application/json', '仅接受 JSON')
  const bytes = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    ensure(length <= 9 * 1024 * 1024, '请求过大')
    bytes.push(chunk)
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'))
}

export function studioServer(root) {
  exclusive(root, () => {})
  let rows = new Map()
  function refresh() {
    const info = snapshot(root)
    rows = new Map(info.items.map((i) => [i.id, i]))
    return info
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-KotobaScape', 'studio')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'",
    )
    function send(value, type = 'application/json; charset=utf-8', status = 200) {
      res.writeHead(status, { 'Content-Type': type })
      res.end(Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value))
    }
    try {
      const host = '127.0.0.1:' + server.address().port
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        return send({ error: '仅允许本机工作台访问' }, undefined, 403)
      const { pathname, searchParams } = new URL(req.url, 'http://' + host)
      if (req.method === 'POST' && pathname === '/api/action') {
        ensure(
          req.headers.origin === 'http://' + host && req.headers['x-studio'] === '1',
          '请从工作台提交',
        )
        const data = await body(req)
        if (data.action === 'render') await render(root, data)
        else action(root, data)
        return send(refresh())
      }
      if (req.method !== 'GET') return send({ error: '不支持此请求' }, undefined, 405)
      if (staticFiles.has(pathname)) {
        const [file, type] = staticFiles.get(pathname)
        return send(readInside(root, file), type)
      }
      if (pathname === '/lab') {
        // The standalone exercise runs without access to Studio data.
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; img-src data:; media-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        )
        try {
          return send(renderLab(root), 'text/html; charset=utf-8')
        } catch {
          return send(
            '试听样音校验未通过。请检查 studio/samples 和 src/pairs 文件及其审计记录，详见 docs/AUDIO.md。',
            'text/plain; charset=utf-8',
            500,
          )
        }
      }
      if (pathname === '/api/state') return send(refresh())
      if (pathname === '/api/quality-image') {
        const version = searchParams.get('v')
        const row = [...rows.values()].find((i) => i.quality && i.quality.version === version)
        ensure(row, '词图版本已变化，请刷新')
        const bytes = row.quality.draft
          ? loadBlob(root, row.draft.hash)
          : readInside(root, row.file)
        ensure(
          digest(bytes) === (row.quality.draft ? row.draft.hash : row.sha256),
          '图片已变化，请刷新',
        )
        res.setHeader('Cache-Control', 'private, max-age=3600, immutable')
        return send(bytes, 'image/png')
      }
      if (pathname === '/api/file') {
        const row = rows.get(searchParams.get('id'))
        const draft = searchParams.has('draft')
        ensure(row && (draft ? row.draft : row.available), '素材不可用，请刷新')
        const hash = draft ? row.draft.hash : row.sha256
        const bytes = draft ? loadBlob(root, hash) : readInside(root, row.file)
        ensure(hash === searchParams.get('v') && digest(bytes) === hash, '预览版本已变化，请刷新')
        res.setHeader('Cache-Control', 'private, max-age=3600, immutable')
        return isAudio(row) ? sendAudio(req, res, send, bytes) : send(bytes, 'image/png')
      }
      if (pathname === '/api/export') {
        const { items, ...summary } = refresh()
        const format = searchParams.get('format')
        if (format === 'pronunciation') {
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="kotobascape-pronunciation.csv"',
          )
          return send(
            pronunciationCSV(items, { pronunciation: summary.pronunciationHistory }),
            'text/csv; charset=utf-8',
          )
        }
        if (format === 'quality') {
          res.setHeader('Content-Disposition', 'attachment; filename="kotobascape-quality.csv"')
          return send(
            qualityCSV(items, { quality: summary.qualityHistory }),
            'text/csv; charset=utf-8',
          )
        }
        const ext = format === 'csv' ? 'csv' : 'json'
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="kotobascape-' +
            (format === 'prompts' ? 'prompts' : 'media') +
            '.' +
            ext +
            '"',
        )
        if (format === 'prompts')
          return send(
            items
              .filter((i) => i.kind === 'art' && i.status === 'queued')
              .map(({ key, prompt, inputHash }) => ({
                key,
                prompt,
                inputHash,
                filename: key + '.png',
              })),
          )
        if (format === 'csv') return send(csv(items), 'text/csv; charset=utf-8')
        return send({ schema: 1, ...summary, items })
      }
      send({ error: '没有此资源' }, undefined, 404)
    } catch (e) {
      send({ error: e.message }, undefined, 400)
    }
  })
  return server
}
