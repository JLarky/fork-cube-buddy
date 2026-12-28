import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

// The camera sees only the top after a turn that the top can't settle. The big
// cube then says and shows which side is missing.
globalThis.localStorage = { language: 'en' }
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { traceBig, turnBig } = await load('big-moves')
const { centers } = await load('learn/centers')
const { BigFollow } = await load('learn/big-follow')
const { randomTurns } = await load('shuffle')
const { defaultPalette } = await load('palette')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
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

const flat = (state, face) => {
  const n = Math.sqrt(state.length / 6)
  return see(camera({ [face]: 1 }, Math.PI), state, face, paints, { outer: n === 7 ? 1.5 : 1 })
}
// What Live says after three seconds of the top alone.
const tip = (state, move, nextMoves) => {
  const coach = new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves }, defaultPalette)
  for (let at = 0; at < 3000; at += 100) if (coach.read({ at, full: [flat(turnBig(state, move), 'U')], opposite: true }).advance) return
  return coach.current.tip
}
let seed = 3
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647

function lesson(n) {
  const solved = [...faces].map((f) => f.repeat(n * n)).join('')
  for (;;) {
    const start = turnBig(solved, ...randomTurns(n, 60, random)), { hold, moves, states, steps } = centers(start, n)
    const turn = (i) => moves[i] && steps[i].goal !== 'grip'
    const i = moves.findIndex((m, i) => i && turn(i) && moves[i - 1] && turn(i + 1) && tip(states[i], m, [moves[i + 1]])?.fits)
    if (i > 0) return { hash: `#learn/${n}x${n}/${hold}/${start}/hold`, at: String(i), state: states[i], move: moves[i] }
  }
}
function shuffle(n, learn) {
  const solved = [...faces].map((f) => f.repeat(n * n)).join('')
  for (;;) {
    const state = turnBig(solved, ...randomTurns(n, 40, random)), moves = ['Rw', 'U', 'R']
    // Let the second column look the same on top after R and after Rw.
    const tiles = [...state]
    for (let r = 0; r < n; r++) tiles[2 * n * n + r * n + n - 2] = tiles[r * n + n - 2]
    const start = tiles.join('')
    if (!tip(start, moves[0], [moves[1]])?.fits) continue
    const route = { moves: moves.join(' '), target: traceBig(start, moves).at(-1), shuffle: true, ...learn ? { learn: '', hold: 'UF' } : {} }
    return { progress: { start, practice: false, index: 0, route }, state: start, move: moves[0] }
  }
}

for (const [name, n, viewport, make, locale] of [
  ['5x5 lesson, desktop', 5, { width: 1280, height: 800 }, lesson],
  ['5x5 lesson, phone', 5, { width: 390, height: 844 }, lesson, 'de-DE'],
  ['5x5 shuffle, desktop', 5, { width: 1280, height: 900 }, shuffle],
  ['7x7 shuffle, phone', 7, { width: 390, height: 844 }, shuffle],
  ['5x5 shuffle from the lesson, phone', 5, { width: 390, height: 844 }, (n) => shuffle(n, true)],
]) test(`Live says and shows which side it needs: ${name}`, async (t) => {
  const { hash = `#${n}x${n}`, at, state, move, progress } = await make(n)
  const page = await browser.newPage({ viewport, locale: locale ?? 'en-US' })
  t.after(() => page.close())
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(({ n, progress, start }) => {
    localStorage.size = String(n)
    localStorage['cameraCheck:user'] = '1'
    if (progress) localStorage.progress ??= JSON.stringify(progress)
    else localStorage['live:learn' + n] = start
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
    const pen = canvas.getContext('2d')
    setInterval(() => window.picture && pen.drawImage(window.picture, 0, 0), 45)
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { n, progress, start: hash.split('/')[3] })
  const show = (state, face) => page.evaluate(({ colors, n, outer }) => {
    const pen = (window.picture ??= Object.assign(document.createElement('canvas'), { width: 480, height: 480 })).getContext('2d')
    pen.fillStyle = '#888'
    pen.fillRect(0, 0, 480, 480)
    pen.fillStyle = '#171717'
    pen.fillRect(108, 108, 264, 264)
    const unit = 260 / (n - 2 + 2 * outer), edge = (i) => (i === 0 ? 0 : i === n ? 260 : (i - 1 + outer) * unit)
    colors.forEach((rgb, i) => {
      const [x, y] = [i % n, Math.floor(i / n)]
      pen.fillStyle = `rgb(${rgb.join(',')})`
      pen.beginPath()
      pen.roundRect(110 + edge(x) + 1.5, 110 + edge(y) + 1.5, edge(x + 1) - edge(x) - 3, edge(y + 1) - edge(y) - 3, 4)
      pen.fill()
    })
  }, { colors: flat(state, face).colors, n, outer: n === 7 ? 1.5 : 1 })
  const place = () => page.evaluate(() => document.querySelector('.progress + small, .lesson-steps [aria-current], .lesson-steps')?.textContent + document.querySelector('h2').textContent + location.hash)
  const layout = () => page.evaluate(() => ['.stage', '.primary', '.live-panel', 'h2'].flatMap((s) => {
    const { x, y, width, height } = document.querySelector(s).getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  }))
  const open = async () => {
    await page.goto(url + hash)
    if (progress) {
      await page.locator('[data-action=resume]').click()
      if (!await page.locator('.live-panel').count()) await page.locator('[data-action=live]').click()
      await page.locator('.live-panel').waitFor()
      if (/ready/i.test(await page.locator('.primary').innerText())) await page.keyboard.press('Space') // from the hold to the first turn
    }
    await page.waitForSelector('.live-panel video')
    for (let i = 0; at && i < 200 && new URL(page.url()).hash.split('/').at(-1) !== at; i++) {
      await page.keyboard.press('Space')
      await page.waitForTimeout(60)
    }
    await page.waitForTimeout(500)
    await show(state, 'U')
    await page.waitForTimeout(1200)
  }
  await open()
  const start = await place(), steady = await layout()
  const hint = page.locator('.stage .side-hint'), made = turnBig(state, move)
  assert.equal(await hint.count(), 0)
  await show(made, 'U')
  await page.waitForTimeout(1200)
  assert.equal(await hint.count(), 0, 'not yet')
  await hint.waitFor()
  assert.match(await hint.innerText(), locale ? /^Sieht richtig aus! .+, damit ich .+ sehe\.$/ : /^Looks right! Tip the top .+ so I can see the .+\.$/)
  assert.equal(await page.locator('.live-status').innerText(), await hint.innerText())
  assert.deepEqual(await layout(), steady, 'nothing jumps')
  const box = await hint.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= viewport.width)
  for (const [k, wait] of [0, 1500, 2000].entries()) {
    await page.waitForTimeout(wait)
    if (shots) await page.screenshot({ path: `${shots}/${name.replace(/\W+/g, '-')}-${k}.png` })
    assert.equal(await hint.count(), 1, 'it stays')
  }
  const wanted = (await hint.innerText()).match(/see the (back|right|left|front)|damit ich die (Rück|recht|link|Vorder)/)
  await show(made, 'BRLF'[['back', 'right', 'left', 'front'].indexOf(wanted[1]) + 1 ? ['back', 'right', 'left', 'front'].indexOf(wanted[1]) : ['Rück', 'recht', 'link', 'Vorder'].indexOf(wanted[2])])
  await page.locator('.side-hint.seen').waitFor()
  if (shots) await page.screenshot({ path: `${shots}/${name.replace(/\W+/g, '-')}-seen.png` })
  await page.waitForFunction((was) => document.querySelector('.progress + small, .lesson-steps [aria-current], .lesson-steps')?.textContent + document.querySelector('h2').textContent + location.hash !== was, start)
  await hint.waitFor({ state: 'detached' })

  // Space goes on and the arrow goes back while it is there.
  await show(state, 'B')
  await page.waitForTimeout(200)
  await page.keyboard.press('ArrowLeft')
  // A shuffle first asks to turn it back, and sees that.
  for (let i = 0; i < 40 && await place() !== start; i++) await page.waitForTimeout(100)
  assert.equal(await place(), start)
  await page.waitForTimeout(1200)
  await show(made, 'U')
  await hint.waitFor()
  await page.keyboard.press('Space')
  await page.waitForTimeout(400)
  assert.notEqual(await place(), start)
  assert.equal(await hint.count(), 0)
  assert.deepEqual(errors, [])
})
