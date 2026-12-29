import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const solved = [...'URFDLB'].map(face => face.repeat(9)).join('')
const scramble = 'URRFULRLRBDFDRRBUFUUDLFBDRLLFURDBLFRFDBFLBBDFDULBBLUUD'
let server, browser, url
// Calls into the page have no limit of their own: a stalled browser must fail, not hang.
const limit = { timeout: 90000 }

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', hmr: false, port: 0 }, logLevel: 'error' })
  await server.listen()
  url = server.resolvedUrls.local[0]
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'] })
})
after(async () => {
  await browser?.close()
  await server?.close()
}, limit)

async function open(t, kind, options = {}) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 844 } })
  t.after(() => page.close())
  page.setDefaultTimeout(6500)
  await page.addInitScript(() => {
    localStorage['cameraCheck:user'] = '1'
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
    const pen = canvas.getContext('2d')
    setInterval(() => pen.fillRect(0, 0, 480, 480), 100) // a camera goes on sending pictures
    window.cameraOpens = 0
    navigator.mediaDevices.getUserMedia = async () => (window.cameraOpens++, canvas.captureStream())
    navigator.mediaDevices.enumerateDevices = async () => []
  })
  await page.goto(url)
  const hash = await page.evaluate(async ({ kind, options, solved, scramble }) => {
    const [{ Live }, { createEngine }, { learnCube, lessonHold }, { Cube }] = await Promise.all([
      import('/src/learn/live.ts'), import('/src/engine.ts'), import('/src/learn/learn.ts'), import('/src/cube.ts'),
    ])
    const show = Live.prototype.show
    Live.prototype.show = function (...args) {
      window.coach = this
      return show.apply(this, args)
    }
    const draw = Cube.prototype.show
    Cube.prototype.show = function (state, options) {
      window.drawnMove = options.move
      return draw.call(this, state, options)
    }
    const engine = await createEngine()
    if (kind === 'lesson') {
      const state = options.layer ? engine.apply(solved, options.layer) : scramble
      const hold = options.layer ? lessonHold(engine, state) : undefined
      const path = learnCube(engine, state, undefined, undefined, hold)
      localStorage['live:learn'] = state
      return '#learn/' + path
    }
    const moves = options.moves ?? "R U F2 B'",
      start = options.start ?? scramble, index = options.index ?? 1
    const target = engine.apply(start, moves)
    localStorage.progress = JSON.stringify({ start, index, practice: false, route: { moves, target, shuffle: true, learn: '', hold: options.hold } })
    localStorage['live:solve'] = start
    return '#solve'
  }, { kind, options, solved, scramble })
  await page.evaluate(hash => { location.hash = hash }, hash)
  const panel = page.locator('.live-panel')
  const live = page.locator('.learn-live button[data-action$=live]')
  await live.waitFor()
  if (await live.getAttribute('aria-pressed') !== 'true') await live.click()
  await panel.waitFor()
  await page.waitForFunction(() => !!window.coach?.reader.coach)
  return page
}

const decide = (page, decision) => page.evaluate(decision => {
  const live = window.coach, reader = live.reader.coach, read = reader.read
  reader.read = () => decision
  live.observe({ at: performance.now() })
  reader.read = read
}, decision)

test('only a requested 3x3 re-scan intercepts lesson and shuffle navigation', limit, async t => {
  for (const kind of ['lesson', 'shuffle']) {
    for (const action of ['Space', 'ArrowRight', 'ArrowLeft', 'main button', 'Back button']) {
      const page = await open(t, kind, { layer: 'F2' })
      const position = () => kind === 'lesson' ? page.evaluate(() => location.hash) : page.locator('.lesson-steps').innerText()
      const main = page.locator('.dock .primary')
      if (kind === 'lesson' && await page.locator('.getting-set-up').count()) await main.click()
      const before = await position()
      await decide(page, { status: 'scan' })
      assert.match(await page.locator('.live-status').innerText(), /isn't the cube I expect/)
      if (action === 'main button') await main.click()
      else if (action === 'Back button') await page.locator('main .back').first().click()
      else await page.keyboard.press(action)
      assert.notEqual(await position(), before, kind + ' ' + action)
      await page.close()
    }
    const page = await open(t, kind)
    const position = await page.evaluate(() => location.hash + document.querySelector('.lesson-steps').innerText)
    await page.locator('[data-action=learn-rescan]').click()
    await page.locator('.live-panel[data-phase=rescan]').waitFor()
    await page.keyboard.press('ArrowRight')
    await page.locator('.dock .primary').click()
    assert.equal(await page.locator('.live-panel').getAttribute('data-phase'), 'rescan')
    await page.locator('main .back').first().click()
    assert.equal(await page.evaluate(() => location.hash + document.querySelector('.lesson-steps').innerText), position)
    await page.locator('.live-panel[data-phase=rescan]').waitFor({ state: 'hidden' })
    await page.close()
  }
})
test('a solved cube scanned late into a 3x3 shuffle gets a full new shuffle', limit, async t => {
  const page = await open(t, 'shuffle', { index: 16, moves: "R U L F R U L F R U L F R U L F U B'" })
  await page.locator('[data-action=learn-rescan]').click()
  await decide(page, { status: 'got', state: solved })
  await page.waitForFunction(state => JSON.parse(localStorage.progress).start === state, solved, { timeout: 30000 })
  const saved = await page.evaluate(() => JSON.parse(localStorage.progress))
  assert.equal(saved.index, 0)
  assert.ok(saved.route.moves.split(' ').filter(move => !/^[xyz]/.test(move)).length >= 16, saved.route.moves)
})

test('the 3x3 lesson sets up before showing or counting its first layer turn', limit, async t => {
  const page = await open(t, 'lesson', { layer: 'F2' })
  const setup = page.locator('.getting-set-up')
  await setup.waitFor()
  const primary = page.locator('.dock .primary')
  assert.equal(await primary.getAttribute('data-action'), 'edge-did', 'the underlying screen is a layer turn')
  assert.match(await page.locator('main h2').innerText(), /on top, .* in front/)
  assert.match(await primary.innerText(), /^Ready$/i)
  assert.equal(await page.locator('main .find-action, main h2 ~ p, main h2 ~ small').count(), 0)
  assert.equal(await page.evaluate(() => window.drawnMove), undefined)
  const hash = await page.evaluate(() => location.hash)
  await primary.click()
  assert.equal(await page.evaluate(() => location.hash), hash)
  await setup.waitFor({ state: 'detached' })
  assert.match(await primary.innerText(), /I did it!/i)
  assert.ok(await page.evaluate(() => window.drawnMove))
  await primary.click()
  assert.notEqual(await page.evaluate(() => location.hash), hash)
})

test('Ready on the 3x3 start screen leads to a Find screen, not past it', limit, async t => {
  const page = await open(t, 'lesson', { layer: "F D F'" })
  await page.locator('.getting-set-up').waitFor()
  const hash = await page.evaluate(() => location.hash)
  assert.match(hash, /\/find-/)
  await page.locator('.dock .primary').click()
  await page.locator('.getting-set-up').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => location.hash), hash)
  assert.equal(await page.locator('.find-action').count(), 1)
  await page.locator('.dock .primary').click()
  assert.notEqual(await page.evaluate(() => location.hash), hash)
})

test('switching cameras keeps a requested 3x3 re-scan open', limit, async t => {
  const page = await open(t, 'shuffle')
  await page.locator('[data-action=learn-rescan]').click()
  await page.locator('.live-panel[data-phase=rescan]').waitFor()
  await page.waitForFunction(() => window.cameraOpens > 0)
  const before = await page.evaluate(() => {
    window.requestedScan = window.coach.reader.coach
    return window.cameraOpens
  })
  await page.locator('[data-action=learn-flip]').click()
  await page.waitForFunction(before => window.cameraOpens > before, before)
  assert.equal(await page.evaluate(() => window.requestedScan === window.coach.reader.coach), true)
  assert.equal(await page.locator('.live-panel').getAttribute('data-phase'), 'rescan')
  assert.equal(await page.locator('.getting-set-up').count(), 0)
})

test('a quarter of a 3x3 double turn in a tipped hold continues the double turn', limit, async t => {
  const page = await open(t, 'shuffle', { index: 0, moves: 'R2 U' })
  await page.evaluate(() => { Object.defineProperty(window.coach.hands, 'otherHold', { value: 'FD' }) })
  await decide(page, { status: 'got', moves: ["R'"] })
  assert.match(await page.locator('.shuffle h2 + p').innerText(), /One more quarter turn in the same direction/)
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.progress))).index, 0)
})

test('the tracker following the turned layer is not another hold', limit, async t => {
  for (const [seen, words] of [['UR', /That was a different turn/], ['UL', /Undo this turn/]]) {
    const page = await open(t, 'shuffle', { index: 0, moves: 'R F', hold: 'UB' })
    await page.evaluate(seen => { Object.defineProperty(window.coach.hands, 'otherHold', { value: seen }) }, seen)
    await decide(page, { status: 'got', moves: ["U'"] })
    assert.match(await page.locator('.shuffle h2 + p').innerText(), words, seen)
    await page.close()
  }
})
