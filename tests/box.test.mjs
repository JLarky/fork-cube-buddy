import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { camera, faces, axes, middles } from './cube-view.mjs'

globalThis.localStorage = { language: 'en' }
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }) } }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BoxReader } = await load('pose/box-reader')
const { paint } = await load('pose/box-colors')
const { BoxTiles } = await load('learn/box-turns')
const { BigFollow } = await load('learn/big-follow')
const { lineTurns, steady } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')
const { randomTurns } = await load('shuffle')
const { traceBig } = await load('big-moves')
const palette = [[215, 214, 205], [205, 50, 52], [20, 150, 85], [215, 195, 45], [240, 110, 40], [25, 95, 185]]
let seed = 7
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)

// A simple picture: colored tiles, dark lines and darker holes between them.
function draw(state, sides, { roll = Math.PI, focal = 1.05, outer, move = 0 } = {}) {
  const n = Math.sqrt(state.length / 6), w = 480, far = 6.5, data = new Uint8ClampedArray(w * w * 4).fill(40)
  const cam = camera({ U: 1.1 + move, B: .9, R: .6 }, roll, w * focal / far, far), at = middles(n, outer), points = []
  for (const f of sides) {
    const { out, right, down } = axes(f)
    if (f === 'U') for (let i = 0; i < n * n; i++) {
      const p = out.map((v, k) => v + right[k] * at[i % n] + down[k] * at[Math.floor(i / n)]), z = far - dot(p, cam.to) / far
      points.push([240 + dot(p, cam.x) * cam.scale / z, 240 + dot(p, cam.y) * cam.scale / z])
    }
    const ray = axis => [dot(cam.to, axis), dot(cam.x, axis) / cam.scale, dot(cam.y, axis) / cam.scale]
    const [z, zx, zy] = ray(out), [r, rx, ry] = ray(right), [d, dx, dy] = ray(down), half = (n - 2 + 2 * outer) / 2
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const a = x - 240, b = y - 240, t = (1 - z) / (-z / far + a * zx + b * zy)
      const u = r + t * (-r / far + a * rx + b * ry), v = d + t * (-d / far + a * dx + b * dy)
      if (Math.abs(u) >= 1 || Math.abs(v) >= 1) continue
      const l = u * half + n / 2, m = v * half + n / 2, near = q => Math.abs(q - Math.max(1, Math.min(n - 1, Math.round(q))))
      const [sx, sy] = [near(l), near(m)], light = sx + sy < .16 ? .2 : Math.min(sx, sy) < .05 ? .7 : 1
      const [i, j] = [l, m].map(q => Math.max(0, Math.min(n - 1, Math.floor(q))))
      const c = palette[faces.indexOf(state[faces.indexOf(f) * n * n + j * n + i])]
      for (let k = 0; k < 3; k++) data[4 * (y * w + x) + k] = c[k] * light
    }
  }
  return { image: new ImageData(data, w, w), top: { points, colors: points.map(() => [0, 0, 0]), confidence: 1, outer } }
}
const spell = (view, n) => {
  const letters = Array(6 * n * n).fill('.')
  for (const t of view.tiles) letters[t.i] = paint(t, palette) || '.'
  return letters.join('')
}
const solved = n => [...faces].map(f => f.repeat(n * n)).join('')

for (const n of [5, 7]) test(`${n}x${n} reads the sides next to the one the scanner found, and goes on without it`, () => {
  const state = turnBig(solved(n), ...randomTurns(n, 40, random)), outer = n === 5 ? 1.2 : 1.5, reader = new BoxReader(n)
  for (let i = 0; i < 4; i++) {
    const { image, top } = draw(state, 'UBR', { outer, move: i * .01 })
    const view = reader.read(image, i ? [] : [top], {}, i * 100, 1e9)
    assert.ok(view, `picture ${i}`)
    const tiles = new BoxTiles([...spell(view, n)].flatMap((c, i) => c === '.' ? [] : { i, c }))
    assert.ok(tiles.count > 1.7 * n * n, `${tiles.count} tiles`)
    assert.equal(tiles.misses(state), 0)
    assert.equal(view.sides.length, 3)
  }
  // Nothing there: say nothing.
  const empty = new ImageData(new Uint8ClampedArray(480 * 480 * 4).fill(90), 480, 480)
  assert.equal(reader.read(empty, [], {}, 400, 1e9), undefined)
})

test('white needs the tint of the scanned white: not skin, nor glare on blue', () => {
  const read = rgb => paint({ rgb, stable: 1 }, palette)
  assert.equal(read([210, 209, 200]), 'U')
  assert.equal(read([222, 184, 160]), '')
  assert.equal(read([150, 175, 215]), '')
  assert.equal(paint({ rgb: palette[5], stable: .7 }, palette), '')
  palette.slice(1).forEach((c, i) => assert.equal(read(c), faces[i + 1]))
})

for (const n of [5, 7]) test(`${n}x${n} takes a turn from single tiles of two sides, and no other turn for it`, () => {
  const all = [...solved(n)].map((_, i) => i), count = n * n
  // The top and the first rows of the back, as `rows` of it stay uncovered.
  const text = (state, rows) => all.map(i => {
    const back = i >= 5 * count
    return i < count || back && i - 5 * count < rows * n ? state[i] : '.'
  }).join('')
  const play = (state, move, box, more) => {
    const c = new BigFollow({ state, hold: 'UF', phase: 'turn', move, nextMoves: [], ...more }, palette)
    for (let at = 0; at <= 3000; at += 100) if (c.read({ at, full: [], opposite: true, box }).advance) return at
    return c
  }
  for (let k = 0; k < 3; k++) {
    const state = turnBig(solved(n), ...randomTurns(n, 40, random)), after = turnBig(state, 'U2')
    // With its first row alone it could be the whole cube, turned over.
    assert.ok(play(state, 'U2', text(after, 1)) instanceof BigFollow)
    assert.equal(play(state, 'U2', text(after, 3)), 200)
    assert.ok(play(state, 'U2', text(turnBig(state, 'y2'), 3)) instanceof BigFollow)
    for (const move of lineTurns(n)) if (steady(turnBig(state, move), state) !== steady(after, state))
      assert.ok(play(state, 'U2', text(turnBig(state, move), 3)) instanceof BigFollow, move)
    // It names a wrong turn, and one made before they went back.
    const slip = play(state, 'Uw', text(turnBig(state, 'U'), 3))
    assert.equal(slip.current.slip?.move, 'U')
    assert.equal(play(state, 'U2', text(after, 3), { rewound: true }).current.status, 'back')
  }
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) test(`Live draws what it sees, ${viewport.width} wide`, async t => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
  t.after(() => server.close())
  await server.listen()
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'],
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport }), errors = []
  page.setDefaultTimeout(9000)
  page.on('pageerror', e => errors.push(e))
  const start = turnBig(solved(5), ...randomTurns(5, 40, random)), moves = ["U2", "Rw", "U", "F"]
  await page.addInitScript(progress => {
    localStorage.size = '5'
    localStorage['cameraCheck:user'] = '1'
    localStorage.progress ??= JSON.stringify(progress)
    const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 }), pen = canvas.getContext('2d')
    setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
    navigator.mediaDevices.enumerateDevices = async () => []
  }, { start, practice: false, index: 0, palette, route: { moves: moves.join(' '), target: traceBig(start, moves).at(-1), shuffle: true } })
  const show = async state => {
    const { image, top } = draw(state, 'UBR', { outer: 1.2 })
    await page.evaluate(async data => {
      const all = new Uint8ClampedArray(await (await fetch('data:;base64,' + data)).arrayBuffer())
      for (let i = 3; i < all.length; i += 4) all[i] = 255
      window.picture = new ImageData(all, 480, 480)
    }, Buffer.from(image.data).toString('base64'))
    return top.points[12]
  }
  const turn = k => page.waitForFunction(text => document.querySelector('.lesson-steps')?.textContent.includes(text), `Shuffle · turn ${k} of 4`)
  const count = selector => page.locator(selector).count()
  const layout = () => page.evaluate(() => ['.stage', '.primary', '.live-panel', '.live-tools', 'h2'].flatMap(s => {
    const { x, y, width, height } = document.querySelector(s).getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  }))
  await page.goto(server.resolvedUrls.local[0] + '#5x5')
  await page.locator('[data-action=resume]').click()
  if (!await count('.live-panel')) await page.locator('[data-action=live]').click()
  await page.locator('.live-panel video').waitFor()
  if (/ready/i.test(await page.locator('.primary').innerText())) await page.keyboard.press('Space')
  await turn(1)
  await page.waitForTimeout(500)
  const steady = await layout(), middle = await show(start)
  // How far the nearest dot is from the middle of the top, in tiles or so.
  const off = () => page.evaluate(([x, y]) => {
    const video = document.querySelector('.live-panel video'), { left, top, width, height } = video.getBoundingClientRect()
    const flipped = !!video.closest('.mirrored') || video.matches('.mirrored')
    const side = Math[getComputedStyle(video).objectFit === 'cover' ? 'max' : 'min'](width, height)
    const at = [left + width / 2 + (flipped ? 240 - x : x - 240) / 480 * side, top + height / 2 + (y - 240) / 480 * side]
    return Math.min(...[...document.querySelectorAll('.live-outline circle')].map(c => {
      const r = c.getBoundingClientRect()
      return Math.hypot(r.x + r.width / 2 - at[0], r.y + r.height / 2 - at[1])
    })) / side * 20
  }, middle)
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  assert.equal(await count('.live-outline polygon'), 3)
  assert.ok(await off() < .3, 'on its tile')
  await page.locator('[data-action=mirror]').click()
  await page.waitForTimeout(400)
  assert.ok(await off() < .3, 'mirrored as well')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/outline-${viewport.width}.png` })
  assert.deepEqual(await layout(), steady, 'nothing jumps')

  // Off and on again. Space still belongs to the lesson.
  const button = page.locator('.outline-switch')
  await button.click()
  await page.waitForTimeout(500)
  assert.equal(await count('.live-outline *'), 0)
  assert.equal(await button.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(await layout(), steady, 'nothing jumps')
  await turn(1)
  await page.keyboard.press('Space')
  await turn(2)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(1200)
  await button.click()
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  await turn(1)
  await show(turnBig(start, 'U2'))
  await turn(2)
  // A phone that can't keep up goes on without it.
  await page.waitForFunction(() => document.querySelectorAll('.live-outline circle').length > 35)
  await page.evaluate(async () => {
    const { liveBudget } = await import('/src/learn/live-budget.ts')
    Object.defineProperty(liveBudget, 'slow', { get: () => true })
  })
  await page.waitForTimeout(2500)
  assert.equal(await count('.live-outline *'), 0)
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
})
