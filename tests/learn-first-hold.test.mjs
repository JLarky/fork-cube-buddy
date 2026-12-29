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
const { address, now } = await load('learn/store')
const { byCenter } = await load('learn/method')
const { history } = await load('learn/track')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

let seed = 2024
const pick = (a) => a[(seed = (seed * 16807) % 2147483647) % a.length]
const random = () => engine.apply(solved, Array.from({ length: 25 }, () => pick(faces) + pick(['', "'", '2'])).join(' '))
const undo = (turns) => turns.split(' ').reverse().map((m) => m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'").join(' ')
const open = (path) => {
  const lesson = new Learn(engine, { redraw() {}, changed() {}, speak() {}, restarted() {} })
  lesson.open(path)
  return lesson
}
const begin = (start) => open(learnCube(engine, start))
const turning = (lesson) => 'held' in lesson.lesson
// The buttons of the screen. Turns to undo on the real cube come first.
const back = (lesson) => lesson.action((lesson.correction ?? lesson.lesson).back)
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

test('300 cubes: never two whole-cube turns in a row, and all are solved', () => {
  let total = 0
  const fronts = {}
  for (let i = 0; i < 300; i++) {
    const start = random(), grips = solve(begin(start))
    assert.deepEqual(inARow(grips), [], start)
    assert.equal(grips[0].from, 'UF')
    fronts[grips[0].to] = (fronts[grips[0].to] ?? 0) + 1
    total += grips.length
  }
  console.log({ perSolve: total / 300, fronts })
  assert.deepEqual(Object.keys(fronts).sort(), ['DB', 'DF', 'DL', 'DR'])
})

test('the first screen names the front, and the first turns are made in that hold', () => {
  const names = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
  for (let i = 0; i < 100; i++) {
    const lesson = begin(random()), { target } = lesson.lesson
    assert.match(lesson.lesson.step().title, new RegExp(`yellow is on top and ${names[target[1]]} is in front`))
    forward(lesson)
    assert.equal(lesson.cube.hold, target)
    assert.match(lesson.lesson.step().title, new RegExp(`Yellow on top, ${names[target[1]]} in front`))
    forward(lesson)
    assert.ok(lesson.lesson.scene, 'no other turn of the whole cube')
    assert.equal(lesson.cube.hold, target)
  }
})

test('a reload keeps every screen, and going back leads to the start again', () => {
  for (let i = 0; i < 12; i++) {
    const lesson = begin(random()), first = address(lesson.cube)
    for (let k = 0; !lesson.lesson.scene?.solved; k++) {
      const { hold, step, made } = lesson.cube
      const again = open(address(lesson.cube))
      assert.deepEqual([again.cube.hold, again.cube.step, again.cube.made], [hold, step, made])
      assert.equal(again.lesson.constructor.name, lesson.lesson.constructor.name)
      if (k < 12) {
        const again = open(address(lesson.cube))
        let left = 60
        while (address(again.cube) !== first && left--) back(again)
        assert.ok(left > 0, `back from ${address(lesson.cube)}`)
      }
      forward(lesson)
    }
  }
})

test('restart, and the step for the start, use the same first hold', () => {
  for (let i = 0; i < 40; i++) {
    const lesson = begin(random()), { target } = lesson.lesson
    for (let k = 0; k < 9; k++) forward(lesson)
    lesson.action('learn-restart')
    assert.equal(lesson.cube.hold, target)
    assert.ok(lesson.lesson.scene)
    lesson.action('learn-step-yellow')
    assert.equal(lesson.cube.hold, 'UF')
    assert.equal(lesson.lesson.target, target)
    assert.deepEqual(inARow(solve(lesson)), [])
  }
})

test('a cube that needs no cross starts with the first turn that it does need', () => {
  const local = (turns) => turns.split(' ').map((m) => byCenter('DF', m)).join(' ')
  for (const [name, turns] of Object.entries({
    pair: "R U R' U2 L' U' L",
    'yellow cross': "F R U R' U' F'",
    'yellow edges': "R U R' U R U2 R'",
    'yellow corners': "U R U' L' U R' U' L",
  })) for (const twist of ['', ' U', ' U2', " U'"]) {
    const lesson = begin(engine.apply(solved, local(undo(turns) + twist)))
    assert.ok(turning(lesson), name)
    assert.deepEqual(inARow(solve(lesson)), [], name)
  }
})

test('with only corners left to twist, the cube stays white up', () => {
  const trick = "R' D' R D", twice = `${trick} ${trick}`
  const turns = `${twice} U ${twice} ${twice} U'`.split(' ').map((m) => byCenter('DF', m)).join(' ')
  const start = engine.apply(solved, turns)
  const lesson = begin(start)
  assert.equal(lesson.cube.step, 'find-twist-corners')
  assert.ok(solve(lesson).every((g) => g.to[0] === 'U'))
  const again = begin(start)
  back(again)
  back(again)
  assert.equal(again.cube.step, 'yellow')
  assert.equal(again.cube.hold, 'UF')
  solve(again)
})

test('links from before still replay from yellow on top and green in front', () => {
  for (let i = 0; i < 60; i++) {
    const start = random(), link = `cube/UF/${start}/-/yellow`
    assert.equal(history(engine, { start, before: [], made: [] })[0].hold, 'DF')
    const lesson = open(link)
    assert.equal(lesson.cube.startHold, undefined)
    assert.equal(address(lesson.cube), link)
    assert.equal(lesson.lesson.target, history(engine, lesson.cube)[0].active.plan.hold)
    assert.deepEqual(inARow(solve(lesson)), [])
  }
})

test('Live goes on from the hold that was asked for, and finds another cube with one turn at most', () => {
  const rested = (lesson) => { // the button waits a moment after Live goes on
    lesson.automaticAt = -Infinity
    return lesson
  }
  for (let i = 0; i < 40; i++) {
    const lesson = begin(random()), { target } = lesson.lesson
    lesson.observed({ status: 'got', confirm: true })
    assert.equal(lesson.cube.hold, target)
    lesson.observed({ status: 'got', confirm: true })
    assert.ok(lesson.lesson.scene)
    assert.equal(lesson.cube.hold, target)

    // Still white up: another cube starts in the hold that it needs.
    const other = begin(random()), state = random()
    other.observed({ status: 'got', state })
    assert.equal(other.cube.start, state)
    assert.ok(other.lesson.scene)
    assert.deepEqual(inARow(solve(rested(other))), [])

    // Already yellow up: its first plan starts from the hold in their hands.
    lesson.observed({ status: 'got', state })
    assert.equal(lesson.cube.startHold, target)
    assert.deepEqual(inARow(solve(rested(lesson))), [])
  }
})
