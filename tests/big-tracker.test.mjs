import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'
import { solidPicture } from './solid-picture.mjs'

const element = () => ({ setAttribute() {}, append() {}, appendChild() {}, style: {}, getContext: () => ({}) })
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: element, createElement: element, documentElement: {} }
globalThis.window = { addEventListener() {} }
globalThis.fetch = async () => ({ arrayBuffer: () => readFile('src/engine.wasm') })
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { createEngine } = await load('./src/engine.ts')
const { BigScan } = await load('./src/big-scan.ts')
const { BigSetup } = await load('./src/big.ts')
const { traceBig } = await load('./src/big-moves.ts')
const { randomTurns } = await load('./src/shuffle.ts')
const { difference } = await load('./src/palette.ts')
const engine = await createEngine()
const day = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
const lamp = Object.fromEntries(Object.entries(day).map(([f, c]) => [f, c.map((v, i) => Math.round(v * [0.85, 0.71, 0.57][i]))]))
const solved = [...faces].map((f) => f.repeat(49)).join('')

const seeded = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

test('a mixed 7x7 needs only one side at a time', () => {
  const state = traceBig(solved, randomTurns(7, 60, seeded(7))).at(-1)
  const random = seeded(1), lights = [day, lamp]
  const nothing = () => {}
  const setup = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, 7)
  setup.render = nothing
  setup.scanner = { update: nothing, dispose: nothing }
  for (const face of 'FRBLUD') {
    for (let i = 0; i < 3 && setup.mode === 'scan'; i++) {
      const cam = camera({ [face]: 0.8 + 0.4 * random() }, random() * 6.28)
      const paint = lights[Math.floor(random() * lights.length)]
      const grid = see(cam, state, face, paint, { turns: Math.floor(random() * 4), noise: 24, random })
      setup.collection.nextAttempt = 0
      setup.observe([grid], false)
    }
  }
  assert.equal(setup.mode, 'review')
  assert.equal(setup.state, state)
})

const { scanBig } = await load('./src/locate.ts')

// Isolate the fallback with dim intersections but no lines at all. The
// optional continuation puts the supposed right edge inside a second face.
function junctionImage(n, continued = false) {
  const width = 240, data = new Uint8ClampedArray(width ** 2 * 4)
  const step = 24, outer = n === 7 ? 36 : 24
  const half = step * (n - 2) / 2 + outer
  const inside = (i) => Math.abs(i) < half
  const hole = (i) => Math.abs(i) <= half - outer && Math.abs(i) % step === step / 2
  for (let y = -120; y < 120; y++)
    for (let x = -120; x < 120; x++) {
      if (!inside(y) || !(inside(x) || (continued && x > 0))) continue
      const wrong = x < outer - half && y < outer - half
      const c = hole(x) && hole(y) ? [10, 10, 10] : wrong ? day.L : day.F
      data.set(c, 4 * ((y + 120) * width + x + 120))
    }
  return { width, height: width, data }
}

for (const n of [5, 7])
  test(`junctions on a ${n}x${n} need four boundaries and a second matching picture`, () => {
    const missed = { detectBig: () => [], tileSize: () => 0 }
    const read = (image) => scanBig(missed, image, n, {}).full
    const picture = junctionImage(n)
    const [face] = read(picture)
    assert.ok(face.junction)
    assert.deepEqual(face.colors, [day.L, ...Array(n * n - 1).fill(day.F)])
    assert.deepEqual(read(junctionImage(n, true)), [])
    const hit = { ...face, junction: false }
    assert.deepEqual(scanBig({ detectBig: () => [hit] }, picture, n, {}).full, [hit])
    const setup = new BigSetup(engine, {}, n)
    setup.observe([face], false)
    setup.observe([face], true) // Capture repeats the last frame
    assert.deepEqual(setup.collection.samples, {})
    setup.observe([{ ...face, colors: Array(n * n).fill(day.F) }], true)
    setup.observe(read(picture), true)
    assert.deepEqual(setup.collection.samples, {})
    setup.observe(read(picture), false)
    assert.deepEqual(setup.collection.samples.F, face.colors)
  })
const { PairFitter } = await load('./src/pose/pair-fit.ts')
const n = 5
// One turn from solved: single sides fit two cubes, turned at the white or
// at the yellow layer.
const plain = [...faces].map((f) => f.repeat(n * n)).join('')
const start = traceBig(plain, 'U').at(-1)
const other = ['D', "D'"].map((m) => traceBig(plain, [m]).at(-1)).find((s) => s[2 * n * n - 1] === start[n * n])
const palette = [...faces].map((f) => day[f])
// `only`: the scanner finds nothing but the side with this center.
function look(state, weights, options, { fitter = new PairFitter(n), only, cubes = [start, other] } = {}) {
  const image = solidPicture(state, weights, day, options), area = options?.area
  let { full } = scanBig(engine, image, n, { area, pair: true })
  if (only) full = full.filter((d) => difference(d.colors[(n * n - 1) / 2], day[only]) < 14)
  let fit
  for (let i = 0; i < 2 && !fit; i++) fit = fitter.read(image, full, { area }, { cubes, palette }, 0)
  return { full, fit }
}
function almost(state = start) {
  const nothing = () => {}
  const s = new BigSetup(engine, { changed: nothing, speak: nothing, cancel: nothing, show: nothing }, n)
  s.render = nothing
  s.scanner = { update: (p) => (s.asked = p), dispose: nothing }
  for (const f of 'FRBLUD')
    for (const roll of [0.2, 0.25]) {
      s.collection.nextAttempt = 0
      s.observe(scanBig(engine, solidPicture(state, { [f]: 1 }, day, { roll }), n, {}).full, false)
    }
  assert.equal(s.mode, 'scan')
  assert.deepEqual([...s.asked.cubes].sort(), [start, other].sort())
  return s
}
const show = (s, { full, fit }) => s.observe(full, false, fit)
test(`white and red found in turns, never together, still settle an almost solved ${n}x${n}`, () => {
  for (const state of [start, other]) {
    const s = almost(state), fitter = new PairFitter(n)
    for (const [i, only] of [...'UR'].entries()) {
      const seen = look(state, { U: 1 - 0.03 * i, R: 0.85 }, { roll: 0.3 + 0.03 * i }, { fitter, only })
      assert.ok(seen.full.length < 2)
      assert.equal(s.mode, 'scan', 'one picture is not enough')
      show(s, seen)
    }
    assert.equal(s.mode, 'review')
    assert.equal(s.state, state)
    assert.equal(s.flagged, '')
  }
})

test(`a ${n}x${n} turned between two pictures settles nothing`, () => {
  const s = almost(), fitter = new PairFitter(n)
  for (const [i, state] of [start, other, start, other].entries()) {
    const seen = look(state, { U: 1, R: 0.8 }, { roll: 0.3 + 0.02 * i }, { fitter, only: 'UR'[i % 2] })
    assert.ok(seen.fit)
    s.observe([], false, seen.fit)
    assert.equal(s.mode, 'scan')
  }
  // Flat pictures of one side each say nothing about how they join.
  for (const f of 'URUR') show(s, look(start, { [f]: 1 }, { roll: 0.2 }, { fitter: new PairFitter(n) }))
  assert.equal(s.mode, 'scan')
})

test('a fallback photo goes into the scan only after another photo agrees', () => {
  const scan = new BigScan(engine, 5, false)
  const [green] = scanBig({ detectBig: () => [], tileSize: () => 0 }, junctionImage(5), 5, {}).full
  scan.observe([green], true, undefined, true)
  assert.deepEqual(scan.samples, {})
  const red = { ...green, colors: Array(25).fill(day.R) }
  scan.observe([red], true, undefined, true)
  assert.deepEqual(scan.samples, {})
  scan.observe([{ ...green }], true, undefined, true)
  assert.deepEqual(scan.samples.F, green.colors)
  assert.equal(scan.photoColors.length, 1)
})
