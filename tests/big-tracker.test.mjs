import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see, striped } from './cube-view.mjs'

// Scanning a 7x7 from what a camera would find in each picture, up to the
// review: which cubes one side at a time is enough for, and what to ask then.
const element = () => ({ setAttribute() {}, append() {}, appendChild() {}, style: {}, getContext: () => ({}) })
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: element, createElement: element, documentElement: {} }
globalThis.window = { addEventListener() {} }
globalThis.fetch = async () => ({ arrayBuffer: () => readFile('src/engine.wasm') })
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { createEngine } = await load('./src/engine.ts')
const { BigSetup } = await load('./src/big.ts')
const { traceBig } = await load('./src/big-moves.ts')
const { randomTurns } = await load('./src/shuffle.ts')
const { daylight, difference } = await load('./src/palette.ts')
const engine = await createEngine()

const day = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
const lamp = Object.fromEntries(Object.entries(day).map(([f, c]) => [f, c.map((v, i) => Math.round(v * [0.85, 0.71, 0.57][i]))]))
const solved = [...faces].map((f) => f.repeat(49)).join('')

function scan(state, seed = 7) {
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const nothing = () => {}
  const setup = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, 7)
  const run = { setup, prompt: undefined, random }
  setup.render = nothing
  setup.scanner = { update: (p) => (run.prompt = p), dispose: nothing }
  // One picture of these sides, turned any way and in changing light.
  run.show = (sides) => {
    const cam = camera(Object.fromEntries([...sides].map((f) => [f, 0.8 + 0.4 * random()])), random() * 6.28)
    const views = [...sides].map((f) =>
      see(cam, state, f, random() < 0.5 ? day : lamp, { turns: Math.floor(random() * 4), noise: 24, random }))
    setup.nextAttempt = 0
    if (setup.mode === 'scan') setup.observe(views, false)
  }
  run.round = () => [...'FRBLUD'].forEach((f) => [1, 2, 3].forEach(() => run.show(f)))
  return run
}

test('a mixed 7x7 needs only one side at a time', () => {
  for (const seed of [1, 2, 3]) {
    const run = scan('')
    const state = traceBig(solved, randomTurns(7, 60, run.random)).at(-1)
    const real = scan(state, seed)
    real.round()
    assert.equal(real.setup.mode, 'review')
    assert.equal(real.setup.state, state)
  }
})

test('stripes seen one side at a time ask for two sides, and never finish', () => {
  const run = scan(striped)
  for (let i = 0; i < 6; i++) {
    run.round()
    assert.equal(run.setup.mode, 'scan')
    assert.match(run.prompt.title, /two sides at once/)
    assert.match(run.prompt.hint, /The colors are fine.* find the \w+ and the \w+ center/)
    assert.equal(run.prompt.uncertain, '')
    assert.ok(run.prompt.both && run.prompt.several && run.prompt.loose.length > 2)
  }
  run.setup.action('review-scan')
  assert.equal(run.setup.mode, 'scan')
})

test('the edges asked for lead to the right cube', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const run = scan(striped, seed * 1000)
    run.round()
    const asked = []
    for (let i = 0; i < 30 && run.setup.mode === 'scan'; i++) {
      const { seam } = run.setup.draft
      assert.equal(seam.length, 2)
      if (asked.at(-1) !== seam) asked.push(seam)
      run.show(seam)
    }
    assert.equal(run.setup.mode, 'review', `seed ${seed}: ${asked}`)
    assert.equal(run.setup.state, striped)
    // Each edge once, then the next.
    assert.equal(new Set(asked).size, asked.length)
    assert.ok(asked.length > 1)
  }
})

test('any two sides at a time finish with the right cube, too', () => {
  const pairs = [...faces].flatMap((a, i) => [...faces].filter((b, j) => j > i && j % 3 !== i % 3).map((b) => a + b))
  for (let seed = 1; seed <= 12; seed++) {
    const run = scan(striped, seed * 77)
    for (let i = 0; i < 60 && run.setup.mode === 'scan'; i++) run.show(pairs[(i * 5) % 12])
    assert.equal(run.setup.mode, 'review')
    assert.equal(run.setup.state, striped)
  }
})

test('lamp light gives the same colors as daylight', () => {
  const side = [...'URUFULUDUB']
  const [a, b] = [day, lamp].map((paint) => daylight(side.map((c) => paint[c])))
  a.forEach((c, i) => assert.ok(difference(c, b[i]) < 6, `${side[i]}: ${c} ${b[i]}`))
  // Not without white: orange and yellow stay as they are.
  const warm = [...'LDLDLDLRF'].map((c) => day[c])
  assert.deepEqual(daylight(warm), warm)
})
