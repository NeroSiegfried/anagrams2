// Keyboard-only solo round on v2 (ux workstream check, not part of the official harness).
//
//   node bench/.tmp/ux-solo-keyboard.mjs --base http://localhost:3102 [--device mobile|desktop] [--shots dir]
//
// 1. Opens /play (no clicks), waits until rack tiles are enabled.
// 2. Plays only with the keyboard: types answers taken from the puzzle response, Enter to submit, plus one invalid
//    word, a duplicate, Space (shuffle), Backspace and Escape.
// 3. Ends the round with the keyboard (Tab to "Finish" + Enter), checks focus lands on "Play again" and that
//    Enter starts the next round from the prefetched puzzle.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const base = opt('base', 'http://localhost:3102')
const device = opt('device', 'desktop')
const shots = opt('shots', null)
if (shots) mkdirSync(shots, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext(
  device === 'mobile'
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 860 } },
)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`))

const puzzles = []
page.on('response', async (r) => {
  if (r.url().includes('/api/puzzle?')) {
    try {
      puzzles.push(await r.json())
    } catch {}
  }
})

const result = { ok: true, steps: [] }
const step = (name, data = {}) => {
  result.steps.push({ name, ...data })
  console.log(`- ${name}`, Object.keys(data).length ? JSON.stringify(data) : '')
}
const fail = (msg) => {
  result.ok = false
  console.error(`FAIL: ${msg}`)
}

const t0 = Date.now()
await page.goto(`${base}/play`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 20000 })
step('rack enabled (no clicks)', { ms: Date.now() - t0 })

const puzzle = puzzles[0]
if (!puzzle) fail('no puzzle response captured')
const rackLetters = await page.$$eval('[data-testid=rack-tile]', (els) => els.map((e) => e.getAttribute('data-letter')))
step('rack', { letters: rackLetters.join(''), answers: puzzle?.answers.length })

const feedback = async () =>
  page.$eval('[data-testid=feedback]', (e) => ({ kind: e.getAttribute('data-kind'), nonce: e.getAttribute('data-nonce'), text: e.textContent?.trim() }))
const score = async () => Number(await page.$eval('[data-testid=score]', (e) => e.getAttribute('data-score')))

async function submitWord(word) {
  const before = (await feedback()).nonce
  await page.keyboard.type(word, { delay: 15 })
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    (prev) => document.querySelector('[data-testid=feedback]')?.getAttribute('data-nonce') !== prev,
    before,
    { timeout: 3000 },
  )
  return feedback()
}

// Valid words (shortest first so they're reachable), then a duplicate and a non-word.
const answers = [...(puzzle?.answers ?? [])].sort((a, b) => a.length - b.length)
const words = answers.slice(0, 5)
let expected = 0
for (const w of words) {
  const fb = await submitWord(w)
  if (fb.kind !== 'valid' && fb.kind !== 'pangram') fail(`${w} → ${fb.kind}`)
  expected += w.length === 3 ? 100 : w.length === 4 ? 300 : w.length === 5 ? 1200 : w.length === 6 ? 2000 : 2000 + 400 * (w.length - 6)
}
step('typed valid words', { words, score: await score(), expected })
if ((await score()) !== expected) fail('score mismatch')

const dup = await submitWord(words[0])
step('duplicate', dup)
if (dup.kind !== 'duplicate') fail('duplicate not detected')

// A non-word built from rack letters (an answer rotated by one letter, if that isn't itself an answer).
const rotate = (w) => w.slice(1) + w[0]
const candidate = answers.find((w) => w.length >= 4 && !answers.includes(rotate(w)))
if (candidate) {
  const nonWord = rotate(candidate)
  const fb = await submitWord(nonWord)
  step('non-word', fb)
  if (fb.kind !== 'not-a-word') fail('non-word not rejected')
}

const short = await submitWord(rackLetters.slice(0, 2).join(''))
step('too short', short)
if (short.kind !== 'too-short') fail('too-short not detected')

// Space shuffles (order changes), Backspace/Escape edit the entry.
const order1 = await page.$$eval('[data-testid=rack-tile]', (els) => els.map((e) => e.getAttribute('data-letter')).join(''))
await page.keyboard.press(' ')
await page.waitForTimeout(50)
const order2 = await page.$$eval('[data-testid=rack-tile]', (els) => els.map((e) => e.getAttribute('data-letter')).join(''))
step('space shuffles', { before: order1, after: order2 })
if (order1 === order2) fail('shuffle did not change order')

await page.keyboard.type(rackLetters.slice(0, 3).join(''))
await page.keyboard.press('Backspace')
const filled = await page.$$eval('[data-testid=entry-slot][data-letter]', (els) => els.length)
await page.keyboard.press('Escape')
const filledAfter = await page.$$eval('[data-testid=entry-slot][data-letter]', (els) => els.length)
step('backspace / escape', { afterBackspace: filled, afterEscape: filledAfter })
if (filled !== 2 || filledAfter !== 0) fail('backspace/escape')

if (shots) await page.screenshot({ path: join(shots, `ux-solo-keyboard-${device}.png`) })

// Finish with the keyboard: Shift+Tab from the board back to the header's Finish button.
let tabs = 0
for (; tabs < 40; tabs++) {
  const id = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
  if (id === 'end-round') break
  await page.keyboard.press('Shift+Tab')
}
step('shift-tabbed to Finish', { tabs })
await page.keyboard.press('Enter')
await page.waitForSelector('[data-testid=results]', { timeout: 5000 })
const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))
step('results shown', { focused })
if (focused !== 'play-again') fail('focus is not on Play again')
if (shots) await page.screenshot({ path: join(shots, `ux-solo-results-${device}.png`), fullPage: true })

// Enter on "Play again": next round from the prefetched puzzle.
await page.waitForTimeout(1800) // prefetch is scheduled 1.5 s into the round; make sure it had time
const p0 = Date.now()
const requestsBefore = puzzles.length
await page.keyboard.press('Enter')
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])', { timeout: 10000 })
step('play again → rack enabled', { ms: Date.now() - p0, fetchedDuringPlayAgain: puzzles.length - requestsBefore })
const focusedAfter = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
step('focus after play again', { focusedAfter })

result.errors = errors
console.log(JSON.stringify({ ok: result.ok && errors.length === 0, errors }, null, 2))
await browser.close()
process.exit(result.ok && errors.length === 0 ? 0 : 1)
