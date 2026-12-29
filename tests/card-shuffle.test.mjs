import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { Euler, Quaternion } from 'three'
import { createServer, runnerImport } from 'vite'
import { across, pose } from './live-pictures.mjs'

// From the card on the start page to the end of a shuffle and into the lesson,
// with the camera alone.
globalThis.localStorage = { language: 'en' }
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { traceBig, turnBig } = await load('big-moves')
const { regrip } = await load('learn/grips')
const { fixed } = await load('shuffle-hold')
const { centerOf } = await load('learn/big-visibility')
const shots = process.env.SHOTS
let server, browser, url

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
})
after(async () => {
  await browser?.close()
  await server?.close()
})

for (const [n, viewport] of [[5, { width: 1280, height: 860 }], [7, { width: 390, height: 844 }]])
  test(`the ${n}x${n} card needs one click for a whole shuffle with Live`, async (t) => {
    const page = await browser.newPage({ viewport, locale: 'en-US' })
    t.after(() => page.close())
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    await page.addInitScript(() => {
      localStorage['cameraCheck:user'] = '1'
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      const pen = canvas.getContext('2d')
      setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
      navigator.mediaDevices.enumerateDevices = async () => []
      // Whatever the page needs besides the camera would be here.
      window.pressed = []
      for (const type of ['click', 'keydown']) document.addEventListener(type, (e) => window.pressed.push(type), true)
    })
    const corner = (state, n) => pose(state, 'UF', n, new Quaternion().setFromEuler(new Euler(.5, Math.PI - .66, 0)), 5.5)
    const show = (state, setup = false) => page.evaluate((d) => {
      window.picture = new ImageData(Uint8ClampedArray.from(atob(d), (c) => c.charCodeAt(0)), 480)
    }, (setup ? corner : across)(state, n).toString('base64'))
    const steps = () => page.locator('.lesson-steps').innerText()
    const turn = (i) => page.waitForFunction((words) => document.querySelector('.lesson-steps')?.textContent.includes(words), `turn ${i} of`)
    await page.goto(url + `#${n}x${n}`)
    await page.locator('[data-action=shuffle-solved]').click()
    await turn(1)
    assert.equal(await page.locator('.shuffle h2').innerText(), 'White on top, green in front')
    assert.equal(await page.locator('.live-panel').count(), 1)
    const solved = [...'URFDLB'].map((f) => f.repeat(n * n)).join('')
    // Whole sides confirm the hold even from above.
    await show(solved)
    await page.locator('.getting-set-up').waitFor({ state: 'detached' })
    await turn(1)
    if (shots) await page.screenshot({ path: `${shots}/card-${n}.png` })
    // A short way to the end: the page keeps its turns to itself until the first is made.
    const total = Number((await steps()).match(/\d+$/)[0])
    const letters = async () => (await page.locator('.turn-letters').innerText()).replace('′', "'")
    let held = solved
    const made = 6
    for (let i = 1; i <= made; i++) {
      held = turnBig(held, await letters())
      await show(held)
      await turn(i + 1)
    }
    if (shots) await page.screenshot({ path: `${shots}/card-${n}-later.png` })
    assert.deepEqual(await page.evaluate(() => window.pressed), ['click'], 'only the card')

    // Go on after a reload, near the end: no Ready there either.
    const progress = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.progress)
      saved.index = saved.route.moves.split(' ').length - 2
      localStorage.progress = JSON.stringify(saved)
      return saved
    })
    await page.reload()
    await turn(total - 1)
    assert.match(await page.locator('.shuffle h2 + p').innerText(), /Look at the centers/)
    const states = traceBig(solved, progress.route.moves.split(' ').map((m) => fixed(n, m)))
    const words = await page.locator('.shuffle h2 + p').innerText()
    const color = { white: 'U', red: 'R', green: 'F', yellow: 'D', orange: 'L', blue: 'B' }
    const [, top, front] = words.match(/Keep (\w+) on top and (\w+) in front/)
    held = turnBig(states[total - 2], ...regrip(states[total - 2], color[top], color[front]))
    assert.equal(centerOf(held, 'U'), color[top])
    await show(held)
    await page.waitForTimeout(700)
    for (let i = total - 1; i <= total; i++) {
      held = turnBig(held, await letters())
      await show(held)
      if (i < total) await turn(i + 1)
    }
    await page.locator('h2', { hasText: 'Shuffled!' }).waitFor()
    assert.deepEqual(await page.evaluate(() => window.pressed), [], 'nothing at all')
    if (shots) await page.screenshot({ path: `${shots}/card-${n}-end.png` })
    for (const action of ['fast', 'learn-mixed', 'shuffle']) assert.equal(await page.locator(`[data-action=${action}]`).count(), 1)

    // The lesson: its hold passes by itself, too.
    await page.locator('[data-action=learn-mixed]').click()
    await page.waitForFunction(() => /#learn\/.*\/(hold|\d+)$/.test(location.hash), undefined, { timeout: 60000 })
    await page.locator('.live-panel').waitFor()
    const first = await page.evaluate(() => location.hash)
    if (first.endsWith('/hold')) {
      const hold = first.split('/')[2]
      await show(turnBig(held, ...regrip(held, hold[0], hold[1])), true)
      await page.waitForFunction(() => !location.hash.endsWith('/hold'))
    }
    t.diagnostic(`the lesson began at ${first.split('/').at(-1)}`)
    assert.deepEqual(await page.evaluate(() => window.pressed), ['click'])
    assert.deepEqual(errors, [])
  })
