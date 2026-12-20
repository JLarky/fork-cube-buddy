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
    let p, last
    while ((p = plan(at, hold, last))) {
      last = p.center
      if (p.hold !== hold) {
        const coach = new FollowCamera(engine, { state, hold, target: p.hold, phase: 'grasp' }, palette, place)
        assert(!feed(coach, see(state, p.hold), 6).confirm)
        assert(!feed(coach, see(state), 5, 600).confirm)
        if (!place) {
          assert(!feed(coach, see(state, p.hold), 6, 1100).confirm)
          place = coach.teach(p.hold, 1600)
        } else assert(feed(coach, see(state, p.hold), 12, 1100).confirm)
        assert.equal(place, camera)
        hold = p.hold
        grasps++
      }
      for (const { move } of p.steps) {
        const coach = new FollowCamera(engine, { state, hold, move, phase: 'turn' }, palette, place)
        assert(!feed(coach, see(state), 4).moves)
        const bad = see(state)
        bad[0].colors[1] = (palette ?? defaultPalette).find((rgb) => rgb !== bad[0].colors[1])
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

test('all 18 turns can override the instruction and teach the camera position', () => {
  const state = random()
  for (const front of ['F', 'B']) {
    for (const face of faces) for (const suffix of ['', "'", '2']) {
      const move = face + suffix
      const coach = new FollowCamera(engine, { state, hold: 'DF', move: face === 'D' ? 'B' : 'D', phase: 'turn' })
      const after = frame(engine.apply(state, move), front)
      const d = feed(coach, after, 10)
      assert.deepEqual(d.moves, [move])
      assert.equal(coach.place, front)
      assert(!feed(coach, after, 10, 1000).moves)
    }
  }
})

test('a quarter turn around blue cannot leave the live pair stuck on the wrong hold', async () => {
  const { Orientation } = await load('pose/orientation')
  const { camera, standard, sides, project, visible } = await load('pose/geometry')
  const { Quaternion, Vector3 } = await import('three')
  const state = engine.apply(solved, "L F U2 D R2 F' U B2 L2 R")
  const tracker = new Orientation(engine)
  const model = camera(480)
  const t = new Vector3(0, 0, -7)
  const actual = standard('DL') // yellow, orange and blue
  const wrong = actual.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2))
  const outline = { q: wrong, t }
  let at = 0

  // Paint only the sticker interiors. A finger covers the blue center.
  function picture(q, cube) {
    const data = new Uint8ClampedArray(480 * 480 * 4)
    for (const s of sides) {
      if (!visible({ q, t }, s)) continue
      for (let i = 0; i < 9; i++) {
        const color = defaultPalette[faces.indexOf(cube[9 * s.face + i])]
        const rgb = s.face === 5 && i === 4 ? [176, 108, 79] : [color[0] * 0.91, color[1] * 0.73, color[2] * 0.53]
        const u = (((i % 3) - 1) * 2) / 3
        const v = ((Math.floor(i / 3) - 1) * 2) / 3
        for (let a = -8; a <= 8; a++)
          for (let b = -8; b <= 8; b++) {
            const p = s.at(u + a / 40, v + b / 40)
            const [x, y] = project({ q, t }, p, model).map(Math.round)
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) data.set([...rgb, 255], 4 * ((y + dy) * 480 + x + dx))
          }
      }
    }
    return { width: 480, height: 480, data }
  }
  const see = (image, known) => tracker.update({ image, camera: model, n: 3, at: (at += 50) }, outline, known)
  const initial = picture(wrong, state)
  let result
  for (let i = 0; i < 8; i++) result = see(initial, state)
  assert(!result.dim && result.q.angleTo(wrong) < 0.01)
  // Same geometric outline and tracker. Only the sticker evidence changes.
  const corrected = picture(actual, state)
  for (let i = 0; i < 6; i++) result = see(corrected, state)
  assert(!result.dim && result.q.angleTo(actual) < 0.01)
  const turned = engine.apply(state, 'R')
  const after = picture(actual, turned)
  for (const [image, known] of [
    [after, state],
    [after, turned],
    [corrected, state],
  ]) {
    for (let i = 0; i < 8; i++) result = see(image, known)
    assert(!result.dim && result.q.angleTo(actual) < 0.01)
  }
  for (let i = 0; i < 10; i++) result = see(corrected, solved)
  assert(result.dim)
})

test('fresh pose stickers anchor the cube and recognize turns independently of grid votes', () => {
  const state = engine.apply(solved, "F R2 B' U F2 L D")
  const screen = { state, phase: 'turn', hold: 'DF', move: 'D2', nextMove: "R'", anchor: true }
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
