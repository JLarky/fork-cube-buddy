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
const { randomTurns } = await load('./src/shuffle.ts')
const engine = await createEngine()
const paints = { U: [239, 239, 231], R: [211, 25, 31], F: [15, 168, 80], D: [246, 209, 29], L: [247, 105, 14], B: [19, 82, 219] }
const around = { U: 'BRFL', R: 'UBDF', F: 'URDL', D: 'FRBL', L: 'UFDB', B: 'ULDR' }
const seeded = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

function scan(state, seed, noise = 0) {
  const random = seeded(seed)
  const setup = new Setup(engine, {}, 'scan')
  const run = { setup }
  setup.render = () => {}
  setup.scanner = { update: (p) => (run.prompt = p) }
  run.show = (sides, snapshot = true) => {
    const cam = camera(Object.fromEntries([...sides].map((f) => [f, 1])), random() * 2 * Math.PI)
    const views = [...sides].map((f) => see(cam, state, f, paints, { outer: 1, noise, turns: Math.floor(random() * 4), random }))
    setup.observe(views, snapshot)
  }
  const left = [...faces]
  while (left.length) run.show(left.splice(Math.floor(random() * left.length), 1)[0])
  return run
}

test('a single turn needs a named pair of sides and cannot be reviewed as a guess', () => {
  const state = engine.apply(solved, 'R')
  const run = scan(state, 42)
  assert.equal(run.setup.mode, 'scan')
  assert.match(run.prompt.title, /two sides at once/)
  assert.match(run.prompt.hint, /the \w+ side and the side with the \w+ center/)
  assert.equal(run.prompt.both.length, 2)
  assert.ok(run.prompt.several)
  run.setup.action('review-scan')
  assert.equal(run.setup.mode, 'scan')
  run.show(run.prompt.both)
  assert.equal(run.setup.mode, 'review')
  assert.equal(run.setup.state, state)
})

const turns = [...faces].flatMap((f) => [f, f + "'", f + '2'])
const random = seeded(12345)
const mixed = Array.from({ length: 100 }, () => randomTurns(3, 25, random).join(' '))
const patterns = [
  'L2 R2', 'U2 D2', 'F2 B2', // stripes around each axis
  'R2 L2 U2 D2 F2 B2', // checkerboard
  'U2 R2 L2 U2 R2 L2', "U D' R L' F B' U D'", // plus/minus and spots
  'U2 R2 F2 U2 D2 F2 L2 U2', "L R F B U' D' L' R'", // Hi and Tetris
  "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2", // superflip
]

// Every ordered pair, including turns that combine or cancel. Repeat the
// same cubes with different orders, rolls and a little camera noise.
for (const [group, recipes, expected] of [
  ['random', mixed, [99, 1, 0, 0]],
  ['one turn', turns, [0, 18, 0, 0]],
  ['two turns', turns.flatMap((a) => turns.map((b) => a + ' ' + b)), [30, 294, 0, 0]],
  ['patterns', patterns, [2, 4, 2, 1]],
]) {
  test(`rotated single sides and requested edges recover every 3x3: ${group}`, (t) => {
    for (const noise of [0, 8]) {
      const counts = [0, 0, 0, 0]
      for (const [i, moves] of recipes.entries()) {
        const state = engine.apply(solved, moves)
        const run = scan(state, (i + 1) * 1021 + noise * 99991, noise)
        let extra = 0
        while (run.setup.mode === 'scan') {
          assert.ok(run.setup.draft, moves)
          const before = run.setup.draft.alternatives
          const { both } = run.prompt
          assert.equal(both?.length, 2, moves)
          assert.ok(before > 1 && run.prompt.several && !run.prompt.uncertain, moves)
          run.show(both)
          assert.ok((run.setup.draft?.alternatives ?? 1) < before, moves)
          extra++
        }
        assert.equal(run.setup.mode, 'review', moves)
        assert.equal(run.setup.state, state, moves)
        counts[extra]++
      }
      assert.deepEqual(counts, expected)
    }
    t.diagnostic(`Per pass: ${expected[0]} with no extra photo, ${expected[1]} with one, ${expected[2]} with two, ${expected[3]} with three`)
  })
}

test('no picture of two sides could settle these patterns alone, but one of three does', () => {
  for (const moves of patterns.slice(6, 8)) {
    const state = engine.apply(solved, moves)
    const run = scan(state, 77)
    const samples = [...faces].flatMap((f) => run.setup.samples[f])
    for (const a of faces)
      for (const b of around[a])
        for (const x of around[a])
          for (const y of around[b]) {
            const up = [...faces].map((f) => (f === a ? x : f === b ? y : '?')).join('')
            assert.notEqual(engine.assemble(samples, up).alternatives, 1, moves)
          }
    run.show('URF')
    assert.equal(run.setup.mode, 'review', moves)
    assert.equal(run.setup.state, state)
  }
})

test('one camera frame with the requested edge is enough, even during the scan cooldown', () => {
  const state = engine.apply(solved, 'L2 R2')
  const run = scan(state, 555)
  assert.equal(run.prompt.both, 'UF')
  run.show('R')
  assert.match(run.prompt.advice(false).text, /white and green/)
  run.setup.nextAttempt = Infinity
  run.show('UF', false)
  assert.equal(run.setup.mode, 'review')
  assert.equal(run.setup.state, state)
})

test('the ambiguous scramble really has two legal rolls, even on a retake', () => {
  const state = engine.apply(solved, mixed[18])
  const other = state.slice(0, 27) + [...state.slice(27, 36)].reverse().join('') + state.slice(36)
  assert.notEqual(other, state)
  assert.ok(engine.valid(other))
  const run = scan(state, 101)
  assert.equal(run.prompt.loose, 'D')
  run.show('FD')
  assert.equal(run.setup.state, state)
  run.setup.face = 'D'
  run.setup.action('retake')
  run.show('D')
  assert.equal(run.setup.mode, 'scan')
  assert.equal(run.prompt.asked, 'D')
  run.show('BD')
  assert.equal(run.setup.mode, 'review')
  assert.equal(run.setup.state, state)
})

test('a retaken side is matched to the cube on screen, even after a side was fixed by hand', () => {
  for (const [i, moves] of ['R', 'L2 R2', "F U'", ...mixed.slice(0, 40)].entries()) {
    const state = engine.apply(solved, moves)
    for (const [k, face] of [...faces].entries()) {
      const run = scan(state, i * 100 + k + 1)
      while (run.setup.mode === 'scan') run.show(run.prompt.both)
      // A picture that doesn't match its side: this one was painted over.
      const other = faces[(k + 1) % 6]
      run.setup.samples[other] = [...run.setup.samples[other]].reverse()
      run.setup.face = face
      run.setup.action('retake')
      // Misread how the side is turned, as a poor picture of two sides might.
      const { tracker } = run.setup
      const update = tracker.update.bind(tracker)
      const next = around[face]
      tracker.update = (...views) => {
        update(...views)
        tracker.up = [...faces].map((f) => (f === face ? next[i % 4] : '?')).join('')
      }
      run.show(face)
      tracker.update = update
      if (run.setup.mode === 'scan') run.show(face + next[0])
      assert.equal(run.setup.mode, 'review', moves)
      assert.equal(run.setup.state, state, moves)
      assert.ok(!run.setup.lowConfidence, moves)
    }
  }
})

test('leaving an undecided retake keeps the picture from before', () => {
  const state = engine.apply(solved, mixed[18])
  const run = scan(state, 101)
  run.show('FD')
  const samples = structuredClone(run.setup.samples)
  run.setup.face = 'D'
  run.setup.action('retake')
  for (let k = 0; k < 4; k++) run.show('D')
  assert.equal(run.setup.mode, 'scan')
  assert.deepEqual(run.setup.save().samples, samples)
  run.setup.action('cancel')
  assert.deepEqual(run.setup.samples, samples)
  assert.equal(run.setup.state, state)
})

test('a reload keeps asking for the same two sides', () => {
  const run = scan(engine.apply(solved, 'L2 R2'), 8)
  const saved = JSON.parse(JSON.stringify(run.setup.save()))
  const setup = new Setup(engine, {}, 'scan')
  let prompt
  setup.scanner = { update: (p) => (prompt = p) }
  setup.restore(saved)
  setup.assemble(true)
  assert.equal(prompt.both, run.prompt.both)
})

test('similar colors cannot make a wrong half-turn look symmetric, including on retake', () => {
  const state = 'UUUUUUUUURRRFRRRBRFFFDFDFFFDRDLDRDLDLLLBLLLFLBBBDBDBBB'
  const colors = { ...paints, R: [220, 20, 20], L: [220, 54, 20] }
  const setup = new Setup(engine, {}, 'scan')
  setup.render = () => {}
  let prompt
  setup.scanner = { update(p) { prompt = p } }
  const show = (sides, rotated = '') => {
    const cam = camera(Object.fromEntries([...sides].map(f => [f, 1])), 0)
    setup.observe([...sides].map(f => see(cam, state, f, colors, { outer: 1, turns: rotated.includes(f) ? 2 : 0 })), true)
  }
  for (const f of 'URBL') show(f)
  show('DF', 'D')
  assert.ok(setup.mode !== 'review' || setup.state === state || setup.lowConfidence)
  while (setup.mode === 'scan') {
    assert.ok(prompt.both)
    show(prompt.both)
  }
  assert.equal(setup.state, state)
  setup.action('retake')
  for (const f of 'URBL') show(f)
  show('DF', 'D')
  assert.ok(setup.mode !== 'review' || setup.state === state || setup.lowConfidence)
})
