import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer, runnerImport } from 'vite'
import { faces } from './cube-view.mjs'
import { across, flat, pose, size } from './live-pictures.mjs'

// What someone may do in a lesson with Live on, once for every size: turn the
// whole cube, make the turn, a half turn, or a wrong one and put it right.
const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
globalThis.localStorage = { language: 'en' }
const { traceBig, turnBig, inverseOf } = await load('big-moves')
const { centers } = await load('learn/centers')
const { createEngine } = await load('engine')
const { opening } = await load('learn/steps')
const { firstHold, history, turnHold } = await load('learn/track')
const sizes = process.env.SIZES?.split(',').map(Number) ?? [3, 5, 7]
const cases = ['the whole cube', 'planned turn', 'half turn', 'wrong turn, then undone', 'undone and right at once']
let server, browser, url, engine

before(async () => {
  const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url)), { fetch } = globalThis
  globalThis.fetch = async () => new Response(wasm)
  engine = await createEngine().finally(() => (globalThis.fetch = fetch))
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

// Everything the lesson asks for, with the cube and hold before and after it.
function small() {
  const solved = [...faces].map((f) => f.repeat(9)).join('')
  const start = traceBig(solved, "R U2 F' L D2 B R' U F2 L' B2 D".split(' ')).at(-1)
  const cube = { start, before: [], made: [], hold: 'UF', step: 'yellow' }
  Object.assign(cube, opening(engine, cube))
  const asked = []
  let hold = 'UF', state = start
  const made = []
  for (let i = 0; i < 40; i++) {
    const { active } = history(engine, { ...cube, made }).at(-1)
    if (!active) break
    const held = i ? turnHold(active) : firstHold(engine, cube)
    if (held !== hold) asked.push({ state, after: state, hold, then: (hold = held) })
    const move = active.plan.steps[active.step].move
    asked.push({ move, state, after: (state = turnBig(state, move)), hold, then: hold })
    made.push(move)
  }
  return { asked, page: `#learn/cube/UF/${start}/-/yellow/-/${cube.startHold}` }
}
async function large(n) {
  const start = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const { hold, moves, states, steps } = centers(start, n)
  // The expected front lies on top. Its upright grid alone is ambiguous.
  const asked = [{ state: turnBig(states[0], 'x'), after: states[0], place: 'hold' }]
  for (const [i, move] of moves.entries()) {
    if (move) asked.push({ move: steps[i].goal === 'grip' ? undefined : move, state: states[i], after: states[i + 1], place: String(i) })
  }
  return { asked, page: `#learn/${n}x${n}/${hold}/${start}/hold` }
}

for (const n of sizes)
  test(`the ${n}x${n} lesson follows whole-cube, half and wrong turns like the others`, async (t) => {
    const { asked, page: hash } = n === 3 ? small() : await large(n)
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
    t.after(() => page.close())
    const errors = []
    page.on('pageerror', (e) => errors.push(e))
    await page.addInitScript(({ n, start, size }) => {
      localStorage.size = String(n)
      localStorage['cameraCheck:user'] = '1'
      localStorage['live:learn' + (n === 3 ? '' : n)] = start
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
      const pen = canvas.getContext('2d')
      setInterval(() => window.picture && pen.putImageData(window.picture, 0, 0), 45)
      navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(20)
      navigator.mediaDevices.enumerateDevices = async () => []
    }, { n, start: hash.split('/')[3], size })
    const show = (state, hold, first) => page.evaluate(({ d, size }) => {
      window.picture = new ImageData(Uint8ClampedArray.from(atob(d), (c) => c.charCodeAt(0)), size)
    }, { d: (n === 3 ? pose(state, hold) : first ? across(state, n) : flat(state, n)).toString('base64'), size })

    // How far the lesson says they are: on a Find screen Live waits for what
    // comes after it, and on the 3x3 the address lists all the turns made.
    const place = async () => {
      const parts = (await page.evaluate(() => location.hash)).split('/')
      if (n > 3) {
        const at = parts.at(-1)
        const next = asked.findIndex((a) => a.place === 'hold' ? at === 'hold' : at !== 'hold' && Number(a.place) >= Number(at))
        return { next, wrong: await page.locator('.live-panel[data-phase=slip]').count() > 0 }
      }
      const made = parts[6]?.match(/[URFDLB]['2]?/g) ?? []
      const now = made.length ? turnBig(hash.split('/')[3], ...made) : hash.split('/')[3]
      const next = asked.findIndex((a) => a.state === now && a.hold === parts[2])
      return { next, wrong: next < 0 }
    }
    const until = async (words, ok) => {
      const end = performance.now() + 15000
      for (;;) {
        const now = await place()
        if (ok(now)) return
        if (performance.now() > end) assert.fail(`${words}, but the page is ${page.url()} (${JSON.stringify(now)}): ${await page.locator('main').innerText()}`)
        await page.waitForTimeout(60)
      }
    }
    const button = async () => (await page.locator('.dock .primary').innerText()).trim().toLowerCase()

    await page.goto(url + hash)
    await page.waitForSelector('.live-panel')
    const left = new Set(cases)
    for (const [i, { move, state, after, hold, then }] of asked.entries()) {
      if (!left.size) break
      await until(`step ${i} is next`, ({ next, wrong }) => next === i && !wrong)
      const first = !i // before that Live can't know where the camera is
      // Live only takes a hold as a camera across from them sees it.
      const far = first || n > 3 && !move
      await show(state, hold, far)
      await page.waitForTimeout(700)
      assert.equal((await place()).next, i, 'nothing happens by itself')
      const kind = !move ? cases[0] : move.endsWith('2') ? cases[2] : cases.slice(3).find((c) => left.has(c) && !left.has(cases[1])) ?? cases[1]
      left.delete(kind)
      if (cases.indexOf(kind) >= 3) {
        await show(turnBig(state, inverseOf(move)), hold)
        await until(`${move} the wrong way is seen`, ({ wrong }) => wrong)
        assert.equal(await button(), 'turned back')
        await page.waitForTimeout(700)
        if (kind === cases[3]) {
          await show(state, hold)
          await until('the turn is back', ({ next, wrong }) => next === i && !wrong)
          await page.waitForTimeout(500)
        }
      }
      await show(after, then, far)
      await until(`${kind}: ${move ?? 'hold'} is done`, ({ next, wrong }) => !wrong && next === i + 1)
    }
    assert.deepEqual([...left], [], 'the lesson had all cases')
    assert.deepEqual(errors, [])
  })
