// Timer sanity: remaining time decreases, pauses when the tab is hidden, and the board conceals letters while paused.
import { chromium } from 'playwright'
const base = process.argv[2] ?? 'http://localhost:3102'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
const page = await ctx.newPage()
await page.goto(`${base}/play?duration=60`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-testid=rack-tile]:not([disabled])')
const read = () => page.$eval('[data-testid=timer]', (e) => ({ text: e.textContent.trim(), ms: Number(e.getAttribute('data-remaining-ms')) }))
const a = await read()
await page.waitForTimeout(2200)
const b = await read()
console.log('ticking', a, b, b.ms < a.ms - 1500 ? 'OK' : 'FAIL')

// Simulate an app switch: visibilitychange → hidden.
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
})
await page.waitForTimeout(300)
const paused1 = await read()
await page.waitForTimeout(2000)
const paused2 = await read()
const overlay = await page.evaluate(() => document.body.innerText.includes('Paused'))
const focused = await page.evaluate(() => document.activeElement?.textContent?.trim())
console.log('auto-paused', paused1, paused2, paused1.ms === paused2.ms ? 'OK' : 'FAIL', { overlay, focused })
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  document.dispatchEvent(new Event('visibilitychange'))
})
// Typing while paused must do nothing.
await page.keyboard.type('abc')
const filled = await page.$$eval('[data-testid=entry-slot][data-letter]', (els) => els.length)
console.log('typing while paused ignored', filled === 0 ? 'OK' : 'FAIL')
await page.keyboard.press('Enter') // focus is on Resume → resumes
await page.waitForTimeout(1200)
const resumed = await read()
console.log('resumed', resumed, resumed.ms < paused2.ms ? 'OK' : 'FAIL', await page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
await browser.close()
