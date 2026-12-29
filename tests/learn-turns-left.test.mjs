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
const load = async file => (await runnerImport('./src/' + file + '.ts', {
  configFile: false,
  plugins: [{
    name: 'skip-styles', enforce: 'pre',
    resolveId(id) { if (id.endsWith('.css')) return 'virtual:empty' },
    load(id) { if (id === 'virtual:empty') return 'export {}' },
  }],
})).module
const { countLayerTurns, isLayerTurn, withTurnsLeft } = await load('learn/turns-left')
const { centers } = await load('learn/centers')
const { isGrip } = await load('learn/center-words')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')
const { faces, solved, createEngine } = await load('engine')
const { Learn, learnCube } = await load('learn/learn')
const { history, turnsAhead } = await load('learn/track')
const { now } = await load('learn/store')

const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

const plain = n => [...'URFDLB'].map(f => f.repeat(n * n)).join('')
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

test('counts only layer turns and skips Find and whole-cube rotations', () => {
  const moves = ['', 'x', 'y2', "z'", 'U2', '3Rw', "Lw'", '', 'x y', 'F', '']
  assert.deepEqual(moves.map(isLayerTurn), [false, false, false, false, true, true, true, false, false, true, false])
  assert.equal(countLayerTurns(moves), 4)
  assert.equal(countLayerTurns(moves, 4), 4)
  assert.equal(countLayerTurns(moves, 5), 3)
  assert.equal(countLayerTurns(moves, 6), 2)
  assert.equal(countLayerTurns(moves, 9), 1)
  assert.equal(countLayerTurns(moves, 10), 0)
  // Skipping by predicate also excludes labeled grip steps.
  assert.equal(countLayerTurns(['U', 'R', 'F'], 0, i => i === 1), 2)
})

test('wording in English and German', async () => {
  globalThis.localStorage = { language: 'en' }
  const en = (await load('learn/turns-left')).turnsLeftText
  assert.equal(en(74, false), '74 turns')
  assert.equal(en(1, false), '1 turn')
  assert.equal(en(62, true), '62 turns left')
  assert.equal(en(1, true), '1 turn left')
  assert.equal(en(0, false), '')
  assert.equal(en(0, true), '')
  globalThis.localStorage = { language: 'de' }
  const de = (await load('learn/turns-left')).turnsLeftText
  assert.equal(de(74, false), '74 Züge')
  assert.equal(de(1, false), '1 Zug')
  assert.equal(de(62, true), 'noch 62 Züge')
  assert.equal(de(1, true), 'noch 1 Zug')
  assert.equal(de(0, false), '')
  assert.equal(de(0, true), '')
  globalThis.localStorage = { language: 'en' }
})

test('withTurnsLeft appends to existing plan line or adds one', () => {
  assert.equal(
    withTurnsLeft('<p class="plan">green-red pair · <span aria-current="step">Put the pair in.</span></p><h2>Turn</h2>', 42, true),
    '<p class="plan">green-red pair · <span aria-current="step">Put the pair in.</span> · <span class="turns-left">42 turns left</span></p><h2>Turn</h2>',
  )
  assert.equal(
    withTurnsLeft('<h2>Turn your whole cube</h2>', 74, false),
    '<p class="plan"><span class="turns-left">74 turns</span></p><h2>Turn your whole cube</h2>',
  )
  assert.equal(withTurnsLeft('<h2>Done</h2>', 0, true), '<h2>Done</h2>')
  assert.equal(withTurnsLeft('<h2>Done</h2>', undefined, true), '<h2>Done</h2>')
})

test('3x3 turns left drops by exactly 1 per layer turn and reaches 0 at solved', () => {
  const random = generator(2024)
  const randomCube = () => engine.apply(solved, Array.from({ length: 25 }, () => {
    const face = faces[Math.floor(random() * faces.length)]
    const suffix = ['', "'", '2'][Math.floor(random() * 3)]
    return face + suffix
  }).join(' '))
  const open = (path) => {
    const lesson = new Learn(engine, { redraw() {}, changed() {}, speak() {}, restarted() {} })
    lesson.open(path)
    return lesson
  }
  for (let k = 0; k < 25; k++) {
    const start = randomCube()
    const lesson = open(learnCube(engine, start))
    const initial = turnsAhead(history(engine, lesson.cube).at(-1))
    assert.ok(Number.isInteger(initial) && initial > 0)
    assert.equal(turnsAhead(history(engine, lesson.cube).at(-1), 2), undefined, 'returns undefined when limit is hit')
    let prev = initial
    let layerTurns = 0
    for (let step = 0; !lesson.lesson.scene?.solved; step++) {
      assert.ok(step < 500, 'lesson ended')
      const before = lesson.cube.made.length
      const current = turnsAhead(history(engine, lesson.cube).at(-1))
      assert.equal(current, prev)
      const screen = lesson.lesson
      const kind = 'held' in screen ? (screen.held ? 'hold-next' : 'hold-done')
        : screen.back === 'grasp-back' ? 'grasp-done' : screen.scene.move ? 'edge-did' : 'edge-next'
      lesson.action(kind)
      const delta = lesson.cube.made.length - before
      const after = turnsAhead(history(engine, lesson.cube).at(-1))
      assert.equal(after, prev - delta, `cube ${k} step ${step} action ${kind}`)
      layerTurns += delta
      prev = after
    }
    assert.equal(now(engine, lesson.cube), solved)
    assert.equal(prev, 0)
    assert.equal(layerTurns, initial)
  }
})

for (const n of [5, 7]) {
  test(`${n}x${n} turns left drops by exactly 1 per layer turn and reaches 0 at the end`, () => {
    const random = generator(123 + n)
    for (let k = 0; k < 5; k++) {
      const start = turnBig(plain(n), ...randomTurns(n, n === 5 ? 40 : 60, random))
      const { moves, steps } = centers(start, n)
      const skip = i => isGrip(steps[i])
      const total = countLayerTurns(moves, 0, skip)
      assert.ok(total > 0)
      let prev = total
      for (let i = 0; i < moves.length; i++) {
        const left = countLayerTurns(moves, i, skip)
        assert.equal(left, prev, `index ${i} changed before turning`)
        const after = countLayerTurns(moves, i + 1, skip)
        const layer = !isGrip(steps[i]) && isLayerTurn(moves[i])
        assert.equal(after, prev - (layer ? 1 : 0), `index ${i} move ${moves[i]}`)
        prev = after
      }
      assert.equal(prev, 0)
    }
  })
}
