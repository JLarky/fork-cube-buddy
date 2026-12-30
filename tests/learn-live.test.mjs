import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { faces, solved, side, createEngine } = await load('engine')
const { rotate, ring } = await load('tracker')
const { FollowCamera } = await load('learn/follow-camera')
const { byCenter } = await load('learn/method')
const { defaultPalette } = await load('palette')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

// Project three adjoining grids, yellow up. The widest side may be either
// the learner's front (phone) or the opposite side (webcam).
function frame(state, front, palette = defaultPalette) {
  const hold = 'D' + front
  const planes = {
    F: [[50, 90], [32, 10], [0, 24]],
    R: [[146, 120], [16, -10], [0, 24]],
    U: [[98, 60], [32, 10], [-16, 10]],
  }
  return Object.entries(planes).map(([local, [origin, right, down]]) => {
    const face = byCenter(hold, local)
    const up = byCenter(hold, ring[local][0])
    const colors = rotate([...side(state, face)], (4 - ring[face].indexOf(up)) % 4)
      .map((c) => palette[faces.indexOf(c)])
    const points = colors.map((_, i) =>
      origin.map((x, j) => x + ((i % 3) + 0.5) * right[j] + (Math.floor(i / 3) + 0.5) * down[j]))
    return { colors, points, confidence: 0.96 }
  })
}

let seed = 571
const pick = (a) => a[(seed = (seed * 16807) % 2147483647) % a.length]
const random = () => engine.apply(solved, Array.from({ length: 22 }, () => pick(faces) + pick(['', "'", '2'])).join(' '))
function feed(coach, full, count, start = 0) {
  let d
  for (let i = 0; i < count; i++) {
    d = coach.read({ at: start + i * 100, full })
    if (d.moves || d.confirm) return d
  }
  return d
}

test('conflicting scales, isolated misreads and a long look at the wrong side never count as turns', () => {
  const state = random()
  const screen = { state, phase: 'turn', hold: 'DF', move: 'L' }
  const coach = new FollowCamera(engine, screen, undefined, 'B')
  assert.equal(feed(coach, frame(state, 'F'), 15).status, 'hold')
  const full = frame(engine.apply(state, 'L'), 'B')
  const detail = frame(engine.apply(state, 'R'), 'B')
  for (let at = 1500; at < 3400; at += 100) assert(!coach.read({ at, full, detail }).moves)
  const noise = frame(state, 'B')
  noise[1].colors[3] = defaultPalette.find((rgb) => rgb !== noise[1].colors[3])
  assert(!feed(coach, noise, 20, 3500).moves)
  assert.deepEqual(feed(coach, full, 15, 5500).moves, ['L'])
})

test('a slow scan can recover from separately seen faces, never from just one', () => {
  const state = engine.apply(solved, "L F U2 D R2 F' U")
  const coach = new FollowCamera(engine, { state, phase: 'turn', hold: 'DF', move: 'B' })
  feed(coach, [], 15)
  const grids = frame(engine.apply(state, 'U R F'), 'F')
  assert.equal(feed(coach, [grids[0]], 15, 1500).status, 'lost')
  const d = feed(coach, [grids[1]], 15, 3000)
  assert.deepEqual(d.moves, ['U', 'R', 'F'])
})
test('fresh pose stickers anchor the cube and recognize turns independently of grid votes', () => {
  const state = engine.apply(solved, "F R2 B' U F2 L D")
  const screen = { state, phase: 'turn', hold: 'DF', move: 'D2', nextMoves: ["R'"], anchor: true }
  const coach = new FollowCamera(engine, screen, defaultPalette)
  const sample = (cube) => coach.classify([...cube.slice(0, 27)].map((c, i) => [i, defaultPalette[faces.indexOf(c)]]))
  assert.equal(coach.read({ at: 0, full: [] }).status, 'baseline')
  assert.equal(coach.read({ at: 50, pose: sample(state) }).status, 'watching')
  assert.equal(coach.read({ at: 100, full: [] }).status, 'watching')
  const half = sample(engine.apply(state, 'D'))
  for (const at of [200, 300, 400]) assert(!coach.read({ at, pose: half }).moves)
  const after = engine.apply(state, "D2 R'")
  const pose = sample(after)
  const full = frame(after, 'F', defaultPalette)
  for (const at of [500, 600]) {
    assert(!coach.read({ at, pose }).moves)
    assert(!coach.read({ at, full }).moves)
  }
  assert.deepEqual(coach.read({ at: 700, pose }).moves, ['D2', "R'"])
  assert(!coach.read({ at: 710, full }).moves)

  const paused = new FollowCamera(engine, screen)
  for (const at of [0, 100, 200, 500]) assert(!paused.read({ at, pose: half.slice(0, 9).padEnd(54, '?') }).moves)
  for (const at of [600, 750, 900]) assert(!paused.read({ at, pose: half }).moves)
  assert.deepEqual(paused.read({ at: 1100, pose: half }).moves, ['D'])
})

const { uniqueCube } = await load('learn/rebuild')
const different = engine.apply(solved, "U R F2 D' L B U2 R' F D")
const visibleSides = (cube, sides) => [...cube].map((c, i) => sides.includes(faces[Math.floor(i / 9)]) ? c : '?').join('')

function scanViews(coach, views) {
  let at = 0
  for (const pose of views) {
    const decision = coach.read({ at: at += 100, pose })
    if (decision.state || decision.moves) return decision
  }
}
const showSides = (cube, ...views) => views.flatMap(sides => Array(7).fill(visibleSides(cube, sides)))

test('a different cube can replace a missing baseline despite one white thumb reading', () => {
  const coach = new FollowCamera(engine, { phase: 'turn', hold: 'DF', state: solved, move: 'R', anchor: true })
  const views = showSides(different, 'UF', 'FR', 'RB', 'BL', 'LD')
  views[0] = 'UU' + views[0].slice(2)
  assert.equal(scanViews(coach, views)?.state, different)
})

test('re-scan ignores the expected turn and waits for matching centers', () => {
  const coach = new FollowCamera(engine, { phase: 'turn', state: solved, hold: 'DF', move: 'R', rescan: true })
  const turned = engine.apply(solved, 'R')
  assert.equal(scanViews(coach, [...Array(8).fill(turned.slice(0,4) + 'F' + turned.slice(5)),
    ...showSides(turned, 'UF', 'FR', 'RB', 'BL', 'LD')])?.state, turned)
})

test('a turn while scanning invalidates the previous sides', () => {
  const coach = new FollowCamera(engine, { phase: 'done', state: solved, hold: 'DF', rescan: true })
  const turned = engine.apply(different, 'R')
  const views = [...showSides(different, 'UF', 'FR'), ...showSides(turned, 'UFR', 'RB', 'BL', 'LD')]
  assert.equal(scanViews(coach, views)?.state, turned)
})

test('two possible cubes leave the scan open', () => {
  const other = engine.apply(different, 'R')
  const shared = [...different].map((c, i) => c === other[i] ? c : '?').join('')
  assert.equal(uniqueCube(engine, shared), undefined)
  const coach = new FollowCamera(engine, { phase: 'done', state: different, hold: 'DF', rescan: true })
  assert.equal(scanViews(coach, Array(50).fill(shared)), undefined)
})
test('Live recognizes four or six turns of the wide trick and rejects a wrong turn midway', () => {
  const state = engine.apply(solved, "L B D B' D' L'")
  const moves = "L D B D' B' L'".split(' ')
  const coach = () => new FollowCamera(engine, {
    phase: 'turn', hold: 'DR', state, move: moves[0], nextMoves: moves.slice(1),
  }, defaultPalette)
  for (const count of [4, 6]) {
    const expected = moves.slice(0, count)
    const after = engine.apply(state, expected.join(' '))
    assert.deepEqual(feed(coach(), frame(after, 'R'), 3).moves, expected)
    assert.deepEqual(scanViews(coach(), Array(3).fill(visibleSides(after, 'DRF')))?.moves, expected)
  }
  const wrong = engine.apply(state, "L D B R")
  assert.equal(feed(coach(), frame(wrong, 'R'), 3).moves, undefined)
  assert.equal(scanViews(coach(), Array(3).fill(visibleSides(wrong, 'DRF'))), undefined)
  const fourth = engine.apply(state, "L D B D'")
  const fifth = engine.apply(fourth, "B'")
  const shared = [...fourth].map((c, i) => c === fifth[i] ? c : '?').join('')
  assert.equal(scanViews(coach(), Array(6).fill(shared)), undefined)
})

test('Live gives the middle layer time to catch up during a wide front turn', () => {
  const state = engine.apply(solved, "L B D B' D' L'")
  const coach = new FollowCamera(engine, { phase: 'turn', hold: 'DR', state, move: 'L', wideTurn: true })
  const pose = visibleSides(engine.apply(state, 'R'), 'UFL')
  for (let at = 0; at < 900; at += 100) assert.equal(coach.read({ at, pose }).moves, undefined)
  assert.deepEqual(coach.read({ at: 1000, pose }).moves, ['R'])
})

test('a single convincing 3x3 frame does not complete a turn', () => {
  const state = engine.apply(solved, "F R2 B' U F2 L D")
  const coach = new FollowCamera(engine, { state, hold: 'DF', phase: 'turn', move: 'L' })
  const picture = frame(engine.apply(state, 'L'), 'F')
  assert.equal(feed(coach, picture, 2).moves, undefined)
  assert.deepEqual(feed(coach, picture, 1, 200).moves, ['L'])
})

test('a glimpse halfway through the last double does not advance a Find screen', () => {
  const state = engine.apply(solved, "F R2 B' U F2 L D")
  const coach = new FollowCamera(engine, {
    state, hold: 'DF', phase: 'turn', find: true, move: 'L', nextMoves: ['D2'], halves: ['D', "D'"],
  })
  assert.equal(feed(coach, frame(engine.apply(state, 'L D'), 'F'), 5).moves, undefined)
  assert.deepEqual(feed(coach, frame(engine.apply(state, 'L D2'), 'F'), 5, 500).moves, ['L', 'D2'])
})

test('3x3 Live reports the actual wrong turn instead of the requested turn', () => {
  const state = engine.apply(solved, "F R2 B' U F2 L D")
  const coach = new FollowCamera(engine, { state, hold: 'DF', phase: 'turn', move: 'L' })
  assert.equal(feed(coach, frame(state, 'F'), 3).moves, undefined)
  assert.deepEqual(feed(coach, frame(engine.apply(state, "L'"), 'F'), 10, 300).moves, ["L'"])
})
