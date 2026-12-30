import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const element = () => ({ setAttribute() {}, append() {}, appendChild() {}, style: {}, getContext: () => ({}) })
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: element, createElement: element, documentElement: {} }
globalThis.window = { addEventListener() {} }
globalThis.fetch = async () => ({ arrayBuffer: () => readFile('src/engine.wasm') })
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { createEngine, solved } = await load('./src/engine.ts')
const { Setup } = await load('./src/setup.ts')
const engine = await createEngine()
const paints = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
const seeded = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

function scan(state, seed) {
  const random = seeded(seed)
  const setup = new Setup(engine, {}, 'scan')
  const run = { setup }
  setup.render = () => {}
  setup.scanner = { update: (p) => (run.prompt = p) }
  run.show = (sides, snapshot = true) => {
    const cam = camera(Object.fromEntries([...sides].map((f) => [f, 1])), random() * 2 * Math.PI)
    const views = [...sides].map((f) => see(cam, state, f, paints, { outer: 1, turns: Math.floor(random() * 4), random }))
    setup.observe(views, snapshot)
  }
  const left = [...faces]
  while (left.length) run.show(left.splice(Math.floor(random() * left.length), 1)[0])
  return run
}

test('an ambiguous 3x3 waits for a pair of sides before review', () => {
  const state = engine.apply(solved, 'R')
  const run = scan(state, 42)
  assert.equal(run.setup.mode, 'scan')
  assert.equal(run.prompt.both.length, 2)
  assert.ok(run.prompt.several)
  run.setup.action('review-scan')
  assert.equal(run.setup.mode, 'scan')
  run.show(run.prompt.both)
  assert.equal(run.setup.mode, 'review')
  assert.equal(run.setup.state, state)
})

test('one camera frame with the requested edge is enough, even during the scan cooldown', () => {
  const state = engine.apply(solved, 'L2 R2')
  const run = scan(state, 555)
  assert.equal(run.prompt.both, 'UF')
  run.setup.nextAttempt = Infinity
  run.show('UF', false)
  assert.equal(run.setup.mode, 'review')
  assert.equal(run.setup.state, state)
})
