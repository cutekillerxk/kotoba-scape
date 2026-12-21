// Optional browser check, kept out of the regular build.
// npm install --no-save --package-lock=false playwright
// npx playwright install chromium
// npm run portable
// node scripts/verify-packs.mjs   (add --chrome to use an installed Chrome)
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import data from '../src/packs.json' with { type: 'json' }

const file = new URL('../dist/KotobaScape.html', import.meta.url)
assert.ok(existsSync(file), 'Run npm run portable first.')
const require = createRequire(import.meta.url)

function engine() {
  for (const name of ['playwright', 'playwright-core']) {
    try {
      return require(name).chromium
    } catch (e) {
      if (e.code !== 'MODULE_NOT_FOUND') throw e
    }
  }
  throw Error('Optional dependency missing. See the first lines of scripts/verify-packs.mjs.')
}

// Detached audio elements never bubble playback events to the document.
// Observe native playback through to completion without replacing the player.
function observePlayback() {
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function (...args) {
    window.playback = {}
    this.addEventListener('playing', () => (window.playback.src = this.currentSrc), { once: true })
    this.addEventListener('ended', () => (window.playback.ended = this.currentTime), { once: true })
    return Reflect.apply(play, this, args)
  }
}

const unit = data.packs.find((p) => p.id === 'n4-verbs').entries
const start = Date.UTC(2026, 0, 1, 12)
const afterDay = start + 24 * 60 * 60 * 1000

async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN' })
  const errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  await page.context().setOffline(true)
  await page.clock.setFixedTime(start)
  await page.addInitScript(observePlayback)
  const el = (selector) => page.locator(selector)
  const click = (selector) => el(selector).click()
  const book = (key) => click(`[data-book="${key}"]`)
  const delayButton = el('.pk-exam').last().locator('button.secondary')

  async function listen(selector, id) {
    await click(selector)
    await page.waitForFunction(() => window.playback?.ended > 0)
    const src = await page.evaluate(() => window.playback.src)
    const mp3 = readFileSync(new URL(`../src/audio/${id}.mp3`, import.meta.url))
    assert.ok(src === 'data:audio/mpeg;base64,' + mp3.toString('base64'), 'Wrong clip: ' + id)
  }

  // Both prompts and answers are shuffled. Identify them by displayed content.
  async function answer(questions, wrong, peek) {
    const pending = new Map(questions.map((q) => [q.text, q]))
    for (const _ of questions) {
      const text = await el('.pk-question h1').textContent()
      const q = pending.get(text)
      assert.ok(q, 'Unexpected or repeated item: ' + text)
      pending.delete(text)
      assert.equal(await el('.pk-question .right, .pk-feedback, .pk-question .art').count(), 0)
      if (q === peek) await click('.pk-reveal button')
      else {
        const value = q.choices[q === wrong ? (q.correct + 1) % q.choices.length : q.correct]
        await el('.pk-choice button').filter({ hasText: value }).click()
      }
      assert.ok((await el('.pk-feedback').innerText()).includes(q.explanation), q.id)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await click('.pk-feedback button')
    }
  }

  await page.goto(file.href)
  await book('n4-verbs')
  assert.ok(await delayButton.isDisabled())
  await click('.pk-dir-head .primary')
  for (const { wordId } of unit) {
    assert.equal(await el('.pk-reader [data-word]').getAttribute('data-word'), wordId)
    await listen('.wordhead .speak', wordId)
    await listen('.sentence .speak', wordId + '-ex')
    await click('.pk-scene')
    await el('dialog .pk-links button').first().click()
    await el('dialog .pk-relative').waitFor()
    await click('dialog .actions .primary')
    await click('.card-actions .secondary:not(.prev)')
    await answer([data.lessons[wordId].guide])
  }

  const checks = unit.map(({ wordId }) => data.lessons[wordId].check)
  const [, peek, wrong] = checks
  await answer(checks, wrong, peek)
  assert.match(await el('.pk-results').innerText(), /首次无提示答对 1 \/ 2/)
  await click('.pk-results .actions .primary')
  await answer([peek, wrong])
  assert.match(await el('.pk-results').innerText(), /没有新增首次无提示成绩/)
  await click('.pk-results .actions .secondary')
  assert.match(await el('.pk-exams').innerText(), /首次无提示答对 1 \/ 2/)
  await book('transit')
  assert.match(await el('.pk-exams').innerText(), /首次无提示答对 1 \/ 1/)
  await click('[data-entry="bus-transfer"] .pk-open')
  await page.clock.setFixedTime(afterDay - 1)
  await page.reload()
  assert.equal(await el('.pk-cover[aria-pressed=true]').getAttribute('data-book'), 'transit')
  await click('.pk-dir-head .primary')
  assert.equal(await el('[data-word]').getAttribute('data-word'), 'train-05')
  await click('.pk-reader .heading button:last-child')
  await book('n4-verbs')
  assert.match(await el('.pk-dir-head').innerText(), /上次读到「集まる」/)
  assert.ok(await delayButton.isDisabled())

  await page.clock.setFixedTime(afterDay)
  await page.reload()
  await book('n4-verbs')
  await delayButton.click()
  await answer(unit.map(({ wordId }) => data.lessons[wordId].delayed))
  assert.match(await el('.pk-results').innerText(), /首次无提示答对 3 \/ 3/)
  await click('.pk-results .actions .secondary')
  await book('transit')
  assert.match(await el('.pk-exam').last().innerText(), /首次无提示答对 1 \/ 1/)
  assert.deepEqual(errors, [])
  await page.close()
  console.log(
    `PASS ${width}px offline: six real clips, guided practice, independent answers, retries, shared records, bookmarks and 24h retest`,
  )
}

const browser = await engine().launch(
  process.argv.includes('--chrome') ? { channel: 'chrome' } : {},
)
try {
  for (const width of [1280, 360]) await verify(browser, width)
} finally {
  await browser.close()
}
