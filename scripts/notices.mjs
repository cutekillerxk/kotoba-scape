import { readFile, writeFile } from 'node:fs/promises'
const parts = await Promise.all(
  ['LICENSE', 'CONTENT_LICENSE.md', 'docs/AUDIO.md', 'THIRD_PARTY_NOTICES.txt'].map((f) =>
    readFile(f, 'utf8'),
  ),
)
const notes = parts.join('\n\n')
const path = 'dist/index.html'
const body = await readFile(path, 'utf8')
await writeFile(
  path,
  body.replace(
    '</body>',
    () =>
      '<template id="licenses">' +
      notes.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template></body>',
  ),
)
await writeFile('dist/NOTICES.txt', notes)
