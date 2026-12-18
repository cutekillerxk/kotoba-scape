// Export UTF-8 study files without touching personal progress or a cloud service.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const read = async (name) => JSON.parse(await readFile(name, 'utf8'))
const cards = await read('src/words.json')
const meta = await read('package.json')
const out = 'dist/words-' + meta.version + '/'
await mkdir(out, { recursive: true })
const escapeCsv = (s) => {
  if (/^[=+@\-\t\r]/.test(s)) throw new Error('Unsafe spreadsheet value')
  return '"' + s.replaceAll('"', '""') + '"'
}
const columns = Object.keys(cards[0])
const csv = [columns, ...cards.map((w) => columns.map((c) => w[c]))]
  .map((row) => row.map(escapeCsv).join(','))
  .join('\r\n')
await writeFile(out + 'words.csv', '\uFEFF' + csv + '\r\n')
await copyFile('src/words.json', out + 'words.json')
const tags = ['#separator:Tab', '#html:false', '#tags column:3']
for (const w of cards) {
  const line = [
    w.word,
    w.reading + ' · ' + w.zh + '　' + w.example + '　' + w.translation,
    'KotobaScape ' + w.level + ' ' + w.scene,
  ]
  if (line.some((s) => /[\t\r\n]/.test(s))) throw new Error('Multiline field in ' + w.id)
  tags.push(line.join('\t'))
}
await writeFile(out + 'anki.txt', tags.join('\n') + '\n')
const sha256 = {}
for (const file of ['words.csv', 'words.json', 'anki.txt']) {
  const bytes = await readFile(out + file)
  sha256[file] = createHash('sha256').update(bytes).digest('hex')
}
const origin = 'https://github.com/cutekillerxk/kotoba-scape'
const license = 'https://creativecommons.org/licenses/by/4.0/'
await writeFile(
  out + 'manifest.json',
  JSON.stringify(
    { version: meta.version, origin, license, entries: cards.length, sha256 },
    null,
    2,
  ) + '\n',
)
await writeFile(
  out + 'README.txt',
  [
    '言景町 · KotobaScape v' + meta.version + ' · ' + cards.length + ' 词',
    'KotobaScape contributors · CC BY 4.0',
    origin,
    license,
    '首批场景词汇，AI 辅助编写，难度为编辑参考，未经过系统性母语者审校。',
    '词库仅含文字。再发布请保留署名和许可并注明修改。字段说明见仓库 docs/DATA.md。',
    '在 Anki 中导入 anki.txt，使用基础笔记类型。三列依次为正面、背面、标签。预览确认后再导入。',
    '版本变化：首版提供六个场景、日中释义、注音例句、搭配和辨析。',
  ].join('\n') + '\n',
)
console.log('Exported', cards.length, 'entries to', out)
