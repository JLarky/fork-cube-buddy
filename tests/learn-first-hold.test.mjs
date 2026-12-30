// node --test tests/learn-first-hold.test.mjs
// The first turn of the whole cube goes straight to the hold that the first
// turns need, and no lesson ever asks for two such turns in a row.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const store = () => {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}
const set = (key, value) => Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
set('localStorage', Object.assign(store(), { language: 'en' }))
set('sessionStorage', store())
const element = () => ({ getContext: () => ({}), setAttribute() {}, appendChild() {}, outerHTML: '' })
set('document', { createElement: element, createElementNS: element })
set('window', { history: {} })
const load = async (name) => (await runnerImport('./src/' + name + '.ts', {
  configFile: false,
  plugins: [{
    name: 'skip-styles', enforce: 'pre',
    resolveId(id) { if (id.endsWith('.css')) return 'virtual:empty' },
    load(id) { if (id === 'virtual:empty') return 'export {}' },
  }],
})).module
const { faces, solved, createEngine } = await load('engine')
const { Learn, learnCube } = await load('learn/learn')
const { now } = await load('learn/store')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

let seed = 2024
const pick = (a) => a[(seed = (seed * 16807) % 2147483647) % a.length]
const random = () => engine.apply(solved, Array.from({ length: 25 }, () => pick(faces) + pick(['', "'", '2'])).join(' '))
const open = (path) => {
  const lesson = new Learn(engine, { redraw() {}, changed() {}, speak() {}, restarted() {} })
  lesson.open(path)
  return lesson
}
const begin = (start) => open(learnCube(engine, start))
const turning = (lesson) => 'held' in lesson.lesson
// The buttons of the screen. Turns to undo on the real cube come first.
const forward = (lesson) => {
  if (lesson.correction) return lesson.action('edge-did')
  const screen = lesson.lesson
  const kind = turning(lesson) ? (screen.held ? 'hold-next' : 'hold-done')
    : screen.back === 'grasp-back' ? 'grasp-done' : screen.scene.move ? 'edge-did' : 'edge-next'
  lesson.action(kind)
}
// Go on to the end. Every change of hold, and how many turns came before it.
function solve(lesson) {
  const grips = []
  for (let i = 0; !lesson.lesson.scene?.solved; i++) {
    assert.ok(i < 900, 'the lesson comes to an end')
    const { hold, made } = lesson.cube
    forward(lesson)
    // A wide turn changes the hold too, but that is a turn of layers.
    if (lesson.cube.hold !== hold && lesson.cube.made.length === made.length) grips.push({ from: hold, to: lesson.cube.hold, turns: lesson.cube.made.length })
  }
  assert.equal(now(engine, lesson.cube), solved)
  return grips
}
const inARow = (grips) => grips.filter((g, i) => i && g.turns === grips[i - 1].turns)

test('Learn v2 solves representative 3x3 cubes without consecutive regrips', () => {
  for (let i = 0; i < 12; i++) {
    const start = random(), grips = solve(begin(start))
    assert.deepEqual(inARow(grips), [], start)
    assert.equal(grips[0].from, 'UF')
  }
})
