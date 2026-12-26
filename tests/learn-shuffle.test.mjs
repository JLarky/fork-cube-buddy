import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { Quaternion, Vector3 } from 'three'
import { createServer, runnerImport } from 'vite'
import { camera as eye, faces, see } from './cube-view.mjs'

// A shuffle started from Learn v2 goes through the same Live on every cube.
// The same story for all three sizes: one that behaves differently fails.
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
globalThis.localStorage = { language: 'en' }
const { traceBig, turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const { camera, sides, standard } = await load('pose/geometry')
const { inHold } = await load('learn/in-hold')
const shots = process.env.SHOTS
const sizes = process.env.SIZES?.split(',').map(Number) ?? [3, 5, 7]
// Held as the next lesson begins, which is not how we usually show a cube.
const hold = 'UB'
// The third turn is a half turn, the fifth one gets a wrong one first.
const shuffles = { 3: "R F' D2 B U L2 F", 5: "Rw F' Dw2 B U Lw2 F", 7: "3Rw F' Dw2 B U 3Lw2 F" }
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

const size = 480
const gray = [70, 70, 72], dark = [18, 18, 20]
// The 3x3 in the air, seen from across it: one ray for each pixel.
function pose(state) {
  const data = Buffer.alloc(size * size * 4)
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI).multiply(standard(hold))
  const { cx, cy, focal } = camera(size), back = q.invert(), from = new Vector3(0, 0, 7).applyQuaternion(back)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = gray
    const ray = new Vector3((x - cx) / focal, (cy - y) / focal, -1).applyQuaternion(back)
    for (const { face, out, right, up } of sides) {
      const toward = ray.dot(out)
      if (toward >= 0) continue
      const p = from.clone().addScaledVector(ray, (1 - from.dot(out)) / toward), u = p.dot(right), v = -p.dot(up)
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
      const [c, r] = [u, v].map((a) => Math.min(2, Math.floor((a + 1) * 1.5)))
      const off = Math.max(Math.abs((u + 1) * 1.5 - c - 0.5), Math.abs((v + 1) * 1.5 - r - 0.5))
      color = off > 0.45 ? dark : defaultPalette[faces.indexOf(state[face * 9 + r * 3 + c])]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return data
}
// Two sides of a big cube, straight on: its reader needs no more.
function flat(cube, n) {
  const state = inHold(cube, hold)
  const data = Buffer.alloc(size * size * 4), outer = n === 7 ? 1.5 : 1, unit = 220 / (n - 2 + 2 * outer)
  const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
  const edges = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? 220 : (i - 1 + outer) * unit))
  const grids = [...'UF'].map((f) => see(eye({ [f]: 1 }, 0), state, f, paints, { outer }).colors)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = [136, 136, 136]
    const k = y < 240 ? 0 : 1, u = x - 130, v = y - 18 - 222 * k
    if (u > -2 && u < 222 && v > -2 && v < 222) {
      const [c, r] = [u, v].map((a) => edges.findIndex((e, i) => a >= e + 1.5 && a < edges[i + 1] - 1.5))
      color = c < 0 || r < 0 ? [23, 23, 23] : grids[k][r * n + c]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return data
}

for (const n of sizes)
  test(`a ${n}x${n} shuffle from Learn v2 looks and follows like the others`, async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 }, locale: 'en-US' })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    const start = [...faces].map((f) => f.repeat(n * n)).join('')
    const moves = shuffles[n].split(' '), states = traceBig(start, moves)
    await page.addInitScript(({ progress, n }) => {
      localStorage.size = String(n)
      localStorage.progress ??= JSON.stringify(progress)
      localStorage['cameraCheck:user'] = '1'
      const canvas = Object.assign(document.createElement('canvas'), { width: 480, height: 480 })
      const pen = canvas.getContext('2d')
      window.cameras = 0
      setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => (window.cameras++, canvas.captureStream(20))
      navigator.mediaDevices.enumerateDevices = async () => []
    }, { n, progress: { start, practice: false, index: 0, route: { moves: moves.join(' '), target: states.at(-1), shuffle: true, learn: '', hold, ask: true } } })
    const show = (state) => page.evaluate((d) => {
      window.picture = new ImageData(Uint8ClampedArray.from(atob(d), (c) => c.charCodeAt(0)), 480)
    }, (n === 3 ? pose(state) : flat(state, n)).toString('base64'))
    const at = (i) => page.waitForFunction((words) => document.querySelector('.shuffle .lesson-steps')?.textContent.includes(words) && !document.querySelector('.shuffle > p'), `turn ${i} of ${moves.length}`)
    const says = (words) => page.waitForFunction((words) => document.querySelector('.shuffle > p')?.textContent.includes(words), words)
    const shot = async (name) => shots && page.screenshot({ path: `${shots}/learn-shuffle-${n}-${name}.png` })
    const settle = () => page.waitForTimeout(500)

    await page.goto(url + (n === 3 ? '#solve' : `#${n}x${n}/solve`))
    await page.waitForSelector('.shuffle')
    // No screen just for the hold: a word with the first turn.
    assert.match(await page.locator('.lesson-steps').innerText(), /turn 1 of/)
    await says('Keep white on top and blue in front')
    // The same page and panel, with the same buttons.
    const buttons = () => page.locator('.shuffle button:visible').evaluateAll((all) => all.map((b) => b.dataset.action))
    if (!await page.locator('.live-panel').count()) await page.locator('.learn-live [data-action=live]').click()
    await page.locator('.live-panel').waitFor()
    if (n > 3) assert.match(await page.locator('.hands').innerText(), /In your hands/)
    assert.deepEqual((await buttons()).filter((b) => b && b !== 'learn-letters').sort(), [
      'advance', 'learn-flip', 'learn-log', 'learn-record', 'learn-rescan', 'live', 'mirror', 'prev'].sort())
    await show(start)
    await shot('turn')
    assert.equal(await page.locator('.dock button').innerText().then((s) => s.trim().toLowerCase()), 'i did it!')
    await settle()

    await show(states[1])
    await at(2)
    await settle()
    // Two turns at once, the second of them a half turn.
    await show(states[3])
    await at(4)
    await settle()
    await show(states[4])
    await at(5)
    await settle()

    // The wrong way, then all the way back.
    await show(turnBig(states[4], "U'"))
    await says('Turn it back')
    assert.equal(await page.locator('.dock button').innerText().then((s) => s.trim().toLowerCase()), 'turned back')
    await shot('wrong')
    await settle()
    await show(states[4])
    await at(5)
    await settle()
    // The wrong way, back and right in one go.
    await show(turnBig(states[4], "U'"))
    await says('Turn it back')
    await settle()
    await show(states[5])
    await at(6)
    await settle()

    // Back: undo it on the cube, and do it again.
    await page.keyboard.press('ArrowLeft')
    await says('Undo this turn')
    await settle()
    await show(states[4])
    await at(5)
    await settle()
    await show(states[5])
    await at(6)
    // Reload: the same turn.
    await page.reload()
    await page.waitForSelector('.shuffle')
    await show(states[5])
    await at(6)
    await settle()
    await show(states[6])
    await at(7)
    await settle()
    // The last turn with a key, once it no longer counts as meant for this one.
    await settle()
    await page.keyboard.press('Space')
    await page.waitForFunction(() => /Well mixed!|Shuffled!/.test(document.querySelector('main h2')?.textContent))
    assert.deepEqual(errors, [])
    await page.close()
  })
