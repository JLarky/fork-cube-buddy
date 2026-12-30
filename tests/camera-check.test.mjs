// npm run wasm && CHROME_CHANNEL=chromium node --test tests/camera-check.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'

const load = async (name) => (await runnerImport(`./src/${name}.ts`, { configFile: false })).module
const { lookAt, lookAtBig, Recent } = await load('learn/camera-look')
const { centers } = await load('learn/centers')
const { defaultPalette, hex } = await load('palette')

// A 3x3 side whose edge has this many pixels.
const side = (pixels) => ({
  points: Array.from({ length: 9 }, (_, i) => [((i % 3) * pixels) / 3, (Math.floor(i / 3) * pixels) / 3]),
})

test('one picture: is the cube there, large enough, and two of its sides readable', () => {
  assert.deepEqual(lookAt([], [], 0.75), { found: false, near: false, sides: false })
  // 480 wide means 360 high: a fifth of that is 72.
  assert.deepEqual(lookAt([side(72)], [], 0.75), { found: true, near: true, sides: false })
  assert.deepEqual(lookAt([side(50)], [], 0.75), { found: true, near: false, sides: false })
  // The close-up shows everything twice as large.
  assert.deepEqual(lookAt([], [side(100), side(90)], 0.75), { found: true, near: false, sides: true })
  // One clear side of a big cube is enough.
  assert.deepEqual(lookAtBig([side(90)]), { found: true, near: true, sides: true })
  assert.deepEqual(lookAtBig([], 'far'), { found: true, near: false, sides: false })
  assert.deepEqual(lookAtBig([], 'near'), { found: true, near: true, sides: false })
})

test('turning hands may hide a side for a moment, but two sides must be readable often', () => {
  const see = (every, step = 100) => {
    const recent = new Recent()
    for (let i = 0; i < 20; i++) recent.see(i * step, { found: true, near: true, sides: i % every === 0 })
    return recent
  }
  assert.equal(see(2).missing, undefined)
  assert.equal(see(4).missing, 'sides')
  assert.ok(see(2, 700).ready, 'a slow phone')
  const recent = new Recent()
  recent.see(0, { found: true, near: true, sides: true })
  assert.ok(!recent.ready)
  for (let at = 100; at < 3000; at += 100) recent.see(at, { found: false, near: false, sides: false })
  assert.equal(recent.missing, 'found')
})

let server, browser
const errors = []
before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  await server.listen()
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
})
after(async () => {
  await browser?.close()
  await server?.close()
  assert.deepEqual(errors, [])
})

const start = (await readFile(new URL('./fixtures/big/5/state.txt', import.meta.url), 'utf8')).trim()
const { hold } = centers(start, 5)

// A phone whose camera sees nothing until `window.cube` is set, then one side.
async function open({ camera = true, locale = 'en-US', skipSetup = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale, hasTouch: true, isMobile: true })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => errors.push(error))
  // A side that fits no step of the lesson.
  const colors = Array.from({ length: 25 }, (_, i) => hex(defaultPalette[(i * 7 + (i >> 2)) % 6]))
  await page.addInitScript(({ camera, colors }) => {
    window.locks = []
    Object.defineProperty(navigator, 'wakeLock', { value: {
      request: async () => {
        const lock = { released: false, release: async () => { lock.released = true } }
        window.locks.push(lock)
        return lock
      },
    } })
    localStorage.facing = 'user'
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 480
    const pen = canvas.getContext('2d')
    setInterval(() => {
      pen.fillStyle = '#888'
      pen.fillRect(0, 0, 480, 480)
      if (!window.cube) return
      pen.fillStyle = '#171717'
      pen.fillRect(90, 90, 300, 300)
      colors.forEach((color, i) => {
        pen.fillStyle = color
        pen.fillRect(92 + (i % 5) * 60, 92 + Math.floor(i / 5) * 60, 56, 56)
      })
    }, 45)
    navigator.mediaDevices.getUserMedia = async ({ video }) => {
      if (!camera) throw new DOMException('Denied', 'NotAllowedError')
      const facingMode = video.facingMode?.ideal ?? video.deviceId.exact
      const stream = canvas.captureStream(20)
      stream.getVideoTracks()[0].getSettings = () => ({ deviceId: facingMode, facingMode })
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { camera, colors })
  await page.goto(server.resolvedUrls.local[0] + `#learn/5x5/${hold}/${start}/v5/hold`)
  await page.locator('[data-action=learn-live]').click()
  if (skipSetup) {
    await page.locator('.getting-set-up').waitFor()
    assert.ok(!(await page.locator('.camera-check').isVisible()))
    await page.keyboard.press('Space')
    await step(page, '0')
    await page.keyboard.press('ArrowLeft')
    await step(page, 'hold')
  }
  return page
}
const step = (page, name) => page.waitForFunction((s) => location.hash.endsWith('/' + s), name)

test('the camera check follows the camera in use, never blocks, and leaves once the cube is easy to see', async () => {
  const page = await open({ skipSetup: true })
  const card = page.locator('.camera-check'), hint = page.locator('.check-hint')
  const says = (text) => hint.filter({ hasText: text }).waitFor()
  await says('Show me your cube.')
  assert.equal(await card.locator('.check-drawing').getAttribute('data-facing'), 'front')
  assert.match(await card.locator('.check-extra').innerText(), /back camera/)
  assert.ok(!(await page.locator('.live-status').isVisible()), 'one message at a time')
  const bottom = await page.locator('.white-line .primary').evaluate((b) => b.getBoundingClientRect().bottom)
  assert.ok(bottom <= 844, 'the main button stays in view')

  await page.keyboard.press('Space')
  await step(page, '0')
  await card.waitFor()
  await page.keyboard.press('ArrowLeft')
  await step(page, 'hold')

  await page.locator('[data-action=learn-flip]').click()
  await page.locator('.check-drawing[data-facing=rear]').waitFor()
  assert.equal(await card.locator('.check-extra').innerText(), '')
  await page.evaluate(() => (window.cube = true))
  await says('Looks good!')
  assert.equal(await page.locator('.check-ticks .good').count(), 3)
  await card.waitFor({ state: 'hidden' })
  assert.ok(await page.locator('.live-status').isVisible())

  // Passed with this camera, but not yet with the other one.
  await page.locator('[data-action=learn-live]').click()
  await page.locator('[data-action=learn-live]').click()
  await page.waitForFunction(() => document.querySelector('.live-feed video')?.currentTime > 0.3)
  assert.ok(!(await card.isVisible()))
  await page.evaluate(() => (window.cube = false))
  await page.locator('[data-action=learn-flip]').click()
  await page.locator('.check-drawing[data-facing=front]').waitFor()

  // Close it, and open it again to read: now it stays.
  const opener = page.locator('.check-open')
  await opener.click()
  assert.ok(!(await card.isVisible()))
  await page.evaluate(() => (window.cube = true))
  await opener.click()
  await says('Looks good!')
  await page.waitForTimeout(1500)
  assert.ok(await card.isVisible())
  await opener.click()
  assert.ok(!(await card.isVisible()))
  await page.keyboard.press('Space')
  await step(page, '0')
  await page.close()
})

test('the screen stays on while Live runs, also after the page was hidden', async () => {
  const page = await open()
  const held = () => page.evaluate(() => window.locks.map((l) => !l.released))
  await page.waitForFunction(() => window.locks.length === 1)
  assert.deepEqual(await held(), [true])
  await page.evaluate(() => {
    const change = (hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    change(true)
    window.locks[0].released = true // as the browser does
    change(false)
  })
  await page.waitForFunction(() => window.locks.length === 2)
  assert.deepEqual(await held(), [false, true])
  await page.locator('[data-action=learn-live]').click()
  assert.deepEqual(await held(), [false, false])
  await page.close()
})

test('without a camera there is no check, and the lesson goes on by hand', async () => {
  const page = await open({ camera: false, locale: 'de-DE' })
  await page.locator('.live-panel[data-phase=failed]').waitFor()
  assert.ok(!(await page.locator('.camera-check').isVisible()))
  assert.match(await page.locator('.live-status').innerText(), /Keine Kamera/)
  await page.keyboard.press('Space')
  await step(page, '0')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => !location.hash.endsWith('/0'))
  await page.close()
})

test('a late wake lock request cannot outlive a second Live session', async () => {
  const page = await open()
  await page.waitForFunction(() => window.locks.length === 1)
  await page.evaluate(async () => {
    const change = (hidden) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    const request = navigator.wakeLock.request
    change(true)
    let resolve
    navigator.wakeLock.request = () => new Promise(done => { resolve = done })
    change(false)
    change(true)
    navigator.wakeLock.request = request
    change(false)
    resolve(await request())
  })
  await page.locator('[data-action=learn-live]').click()
  assert.ok(await page.evaluate(() => window.locks.every(lock => lock.released)))
  await page.close()
})

test('camera tips respect front and rear camera labels without facingMode', async () => {
  const page = await open()
  const result = await page.evaluate(async () => {
    const { isRear } = await import('/src/camera.ts')
    return ['Rückkamera', 'Front Camera'].map(label => isRear({ label, getSettings: () => ({}) }))
  })
  assert.deepEqual(result, [true, false])
  await page.close()
})

test('the camera check leaves room for the main action on a short phone', async () => {
  const page = await open({ locale: 'de-DE', skipSetup: true })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.locator('.camera-check').waitFor()
  for (const stepName of ['hold', '0', '1']) {
    await step(page, stepName)
    assert.ok(await page.locator('.white-line .primary').evaluate(async button => {
      await document.fonts.ready
      const { bottom, top, left, right } = button.getBoundingClientRect()
      return bottom <= innerHeight && button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
    }), stepName)
    await page.keyboard.press('Space')
  }
  await page.close()
})
