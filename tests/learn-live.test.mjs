// npm run wasm && node --test tests/learn-live.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { faces, solved, side, createEngine } = await load('engine')
const { rotate, ring } = await load('tracker')
const { FollowCamera } = await load('learn/follow-camera')
const { byCenter, plan, turn, sides } = await load('learn/method')
const { pieceLocation } = await load('cube')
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

test('whole crosses with noise, gaps and brief tilts, mirrored and rear views', () => {
  let turns = 0, grasps = 0, wrong = 0, missed = 0
  for (const camera of ['F', 'B']) for (let trial = 0; trial < 40; trial++) {
    let state = random(), hold = 'DF', place
    const palette = trial % 2 ? defaultPalette.slice(2).concat(defaultPalette.slice(0, 2)) : undefined
    const see = (s, h = hold) => frame(s, byCenter(h, camera), palette)
    const at = Object.fromEntries(sides.map((c) => [c, pieceLocation(state, 'U' + c)]))
    let p
    while ((p = plan(at, hold))) {
      if (p.hold !== hold) {
        const coach = new FollowCamera(engine, { state, hold, target: p.hold, phase: 'grasp' }, palette, place)
        assert(!feed(coach, see(state, p.hold), 6).confirm)
        assert(!feed(coach, see(state), 5, 600).confirm)
        if (!place) {
          assert(!feed(coach, see(state, p.hold), 6, 1100).confirm)
          place = coach.teach(p.hold, 1600)
        }
        else assert(feed(coach, see(state, p.hold), 12, 1100).confirm)
        assert.equal(place, camera)
        hold = p.hold
        grasps++
      }
      for (const { move } of p.steps) {
        const coach = new FollowCamera(engine, { state, hold, move, phase: 'turn' }, palette, place)
        assert(!feed(coach, see(state), 4).moves)
        const bad = see(state)
        bad[0].colors[1] = bad[0].colors[3]
        assert(!feed(coach, bad, 2, 400).moves)
        assert(!feed(coach, [], 2, 600).moves)
        state = engine.apply(state, move)
        const d = feed(coach, see(state), 18, 800)
        if (!d.moves) missed++
        else if (d.moves.join(' ') !== move) wrong++
        place = coach.place
        for (const c of sides) at[c] = turn(at[c], move)
        turns++
      }
    }
  }
  console.log({ turns, grasps, wrong, missed })
  assert.equal(wrong, 0)
  assert.equal(missed, 0)
})

test('off-plan moves, split half turns and covered sequences', () => {
  let wrong = 0, held = 0, accepted = 0
  for (const front of ['F', 'B']) for (let i = 0; i < 24; i++) {
    const state = random()
    for (const moves of ["D'", "B", "R U", "F L' D", "D R F2 L"]) {
      const coach = new FollowCamera(engine, { state, hold: 'DF', move: 'D2', phase: 'turn' })
      feed(coach, frame(state, front), 4)
      const covered = moves.includes(' ')
      if (covered) assert.equal(feed(coach, [], 13, 400).status, 'lost')
      const after = engine.apply(state, moves)
      const d = feed(coach, frame(after, front), 20, covered ? 1700 : 400)
      if (!d.moves) held++
      else if (d.moves.join(' ') !== moves) wrong++
      else accepted++
    }
    const tied = new FollowCamera(engine, { state, hold: 'DF', move: 'U', phase: 'turn' })
    feed(tied, [], 15)
    assert(!feed(tied, frame(engine.apply(state, 'F B'), front), 15, 1500).moves)
  }
  console.log({ wrong, held, accepted })
  assert.equal(wrong, 0)
  assert.equal(held, 0)
})
