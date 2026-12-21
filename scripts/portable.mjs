// Build a portable, self-contained demo. No CDN, browser API key or server.
import { build } from 'vite'
import { checkDecisions } from './media/decisions.mjs'
import { validWordId } from '../src/catalog-index.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const dataURI = async (path, mime) =>
  'data:' + mime + ';base64,' + (await readFile(path)).toString('base64')
checkDecisions(process.cwd())
const result = await build({
  base: './',
  build: {
    write: false,
    assetsInlineLimit: 8 * 1024 * 1024,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const out = result.output
const js = out.find((r) => r.type === 'chunk' && r.isEntry).code
const css = out.find((r) => r.fileName.endsWith('.css')).source
const mark = await dataURI('public/mark.svg', 'image/svg+xml')
const scenes = await dataURI('public/scenes.png', 'image/png')
// Vite inlines word sheets referenced by relative URLs. A larger sheet might
// exceed assetsInlineLimit and leave an external dependency in the portable file.
const catalog = JSON.parse(await readFile('src/art/catalog.json', 'utf8'))
for (const { sheet } of catalog) {
  if (!css.includes(await dataURI('src/art/' + sheet + '.png', 'image/png'))) {
    throw new Error('Missing embedded word illustrations: ' + sheet)
  }
}
// Single-word overrides are URL imports in the JS chunk, not CSS sprites.
const singles = JSON.parse(await readFile('src/art/singles.json', 'utf8'))
for (const id of Object.keys(singles)) {
  if (
    !validWordId(id) ||
    !js.includes(await dataURI('src/art/singles/' + id + '.png', 'image/png'))
  ) {
    throw new Error('Missing embedded single-word illustration: ' + id)
  }
}
// Check every embedded headword, including reused clips and separate contrast readings.
const contrasts = JSON.parse(await readFile('src/contrasts.json', 'utf8'))
for (const pair of contrasts) {
  for (const [i, item] of pair.items.entries()) {
    const clip = item.wordId ? 'audio/' + item.wordId : 'pairs/' + pair.id + '-' + (i + 1)
    if (
      !/^(audio|pairs)\/[a-z0-9-]+$/.test(clip) ||
      !js.includes(await dataURI('src/' + clip + '.mp3', 'audio/mpeg'))
    ) {
      throw new Error('Missing embedded contrast audio: ' + clip)
    }
  }
}
const notes = (
  await Promise.all(
    ['LICENSE', 'CONTENT_LICENSE.md', 'docs/AUDIO.md', 'THIRD_PARTY_NOTICES.txt'].map((f) =>
      readFile(f, 'utf8'),
    ),
  )
).join('\n\n')
const html = (await readFile('index.html', 'utf8'))
  .replace(
    '</body>',
    () =>
      '<template id="licenses">' +
      notes.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template></body>',
  )
  .replace(
    '</head>',
    () =>
      '<style>' +
      css.replace(/url\([^)]*scenes\.png[^)]*\)/g, () => 'url(' + scenes + ')') +
      '</style></head>',
  )
  .replace(
    /<script type="module" src="[^"]+"><\/script>/,
    () => '<script type="module">' + js.replaceAll('</script', '<\\/script') + '</script>',
  )
  .replaceAll('./mark.svg', mark)
if (
  !html.includes(scenes) ||
  !html.includes('data:audio/mpeg') ||
  html.includes('src="/src/main.tsx"')
) {
  throw new Error('Incomplete offline demo')
}
await mkdir('dist', { recursive: true })
await writeFile('dist/KotobaScape.html', html)
console.log('Portable build: dist/KotobaScape.html')
