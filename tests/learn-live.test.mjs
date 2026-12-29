// npm run wasm && node --test tests/learn-live.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { faces, solved, side, createEngine } = await load('engine')
const { rotate, ring } = await load('tracker')
const { FollowCamera } = await load('learn/follow-camera')
const { byCenter, local, plan, turn, sides } = await load('learn/method')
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

test('white cross prefers the top-front red edge over the top-right green edge', () => {
  const at = { R: 'FD', F: 'DL', L: 'UL', B: 'UB' }
  const red = plan(at, 'DF')
  assert.equal(red.center, 'R')
  assert.equal(red.hold, 'DR')
  assert.deepEqual(red.steps.map(s => s.move), ["F'", 'R', 'F'])
  for (const { move } of red.steps) {
    for (const c of sides) at[c] = turn(at[c], move)
  }
  const green = plan(at, red.hold, red.center)
  assert.equal(green.center, 'F')
  assert.equal(green.hold, 'DR')
  assert.deepEqual(green.steps.map(s => local(green.hold, s.move)), ['U', 'R2'])
})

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

test('the first turn of the whole cube counts only once the front that was asked for is there', () => {
  const state = random()
  for (const target of ['DF', 'DR', 'DB', 'DL']) for (const other of ['DF', 'DR', 'DB', 'DL']) {
    if (other === target) continue
    const coach = new FollowCamera(engine, { state, hold: 'UF', target, phase: 'yellow' }, undefined, 'F')
    assert(!feed(coach, frame(state, other[1]), 25).confirm, `${other} is not ${target}`)
    assert(feed(coach, frame(state, target[1]), 25, 2500).confirm, `${other}, then ${target}`)
  }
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

test('automatic scanning stops when the expected cube comes back', () => {
  const coach = new FollowCamera(engine, { phase: 'turn', state: solved, hold: 'DF', anchor: true, move: 'F' })
  const pose = visibleSides(different, 'UF')
  for (let at = 0; at < 2500; at += 100) assert.equal(coach.read({ at, pose }).status, 'baseline')
  assert.equal(coach.read({ at: 2500, pose }).status, 'scan')
  assert.equal(coach.read({ at: 2600, pose: visibleSides(solved, 'UFR') }).status, 'watching')
})

test('a deliberate re-scan can confirm the current cube without a move', () => {
  const coach = new FollowCamera(engine, { phase: 'grasp', state: different, hold: 'DF', rescan: true })
  assert.equal(scanViews(coach, showSides(different, 'UF', 'FR', 'RB', 'BL', 'LD'))?.state, different)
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

test('with no corner in place, Live takes one trick, looks again and takes the second', async () => {
  const { history } = await load('learn/track')
  const setup = "U R U' L' U R' U' L U2 R U' L' U R' U' L U'"
  const start = engine.apply(solved, setup.split(' ').map(m => byCenter('DF', m)).join(' '))
  const cube = { start, before: [], made: [] }
  for (let i = 0; i < 2; i++) {
    const { find, active: { plan } } = history(engine, cube).at(-1)
    assert.ok(find && plan.center === 'yellow-corners')
    assert.equal(plan.shape === 'none', i === 0)
    const state = engine.apply(start, cube.made.join(' '))
    const moves = plan.steps.map(s => s.move)
    const coach = new FollowCamera(engine, {
      phase: 'turn', state, hold: plan.hold, move: moves[0], nextMoves: moves.slice(1),
    })
    const after = engine.apply(state, moves.join(' '))
    const read = scanViews(coach, Array(3).fill(after))
    assert.deepEqual(read?.moves, moves)
    cube.made.push(...read.moves)
  }
  assert.equal(history(engine, cube).at(-1).active, undefined)
})

test('Live follows both twists and the bottom turns without changing the white-up hold', async () => {
  const { history } = await load('learn/track')
  const setup = "R' D' R D R' D' R D U' R' D' R D R' D' R D R' D' R D R' D' R D U"
  const start = engine.apply(solved, setup.split(' ').map(m => byCenter('DF', m)).join(' '))
  const cube = { start, before: [], made: [] }
  assert.equal(history(engine, cube)[0].hold, 'DF')
  for (const count of [8, 1, 8, 1]) {
    const { plan, step } = history(engine, cube).at(-1).active
    assert.equal(plan.hold, 'UF')
    const moves = plan.steps.slice(step).map(s => s.move)
    const state = engine.apply(start, cube.made.join(' '))
    const coach = new FollowCamera(engine, {
      phase: 'turn', state, hold: plan.hold, move: moves[0], nextMoves: moves.slice(1),
    })
    if (count === 8) {
      const trick = plan.shape === 'right' ? "R U R' U'" : "U R U' R'"
      assert.equal(moves.join(' '), trick + ' ' + trick)
    }
    const expected = moves.slice(0, count)
    const after = engine.apply(state, expected.join(' '))
    assert.deepEqual(scanViews(coach, Array(3).fill(after))?.moves, expected)
    cube.made.push(...expected)
  }
  assert.equal(history(engine, cube).at(-1).active, undefined)
  assert.equal(engine.apply(start, cube.made.join(' ')), solved)
})

// Load a part of the lesson without starting a browser or camera.
async function page(name) {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { language: 'en' } })
    globalThis.document = { createElement: () => ({ getContext: () => ({}) }) }
    const { module } = await runnerImport(`./src/learn/${name}.ts`, {
      configFile: false,
      plugins: [{
        name: 'skip-styles', enforce: 'pre',
        resolveId(id) { if (id.endsWith('.css')) return 'virtual:empty' },
        load(id) { if (id === 'virtual:empty') return 'export {}' },
      }],
    })
    return module
  } finally {
    delete globalThis.document
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else delete globalThis.localStorage
  }
}
const inverse = (move) => move.endsWith('2') ? move : move.endsWith("'") ? move[0] : move + "'"
const twice = { right: "R U R' U' R U R' U'", front: "U R U' R' U R U' R'" }

test('one bottom turn goes from a twisted corner to the next, and either half of D2 leads on', async () => {
  const { history } = await load('learn/track')
  const { lessonScene } = await page('edge')
  for (const move of ["D'", 'D2', 'D']) {
    const turns = `${twice.right} ${move} ${twice.front} ${inverse(move)}`.split(' ')
    const cube = { start: engine.apply(solved, turns.map(inverse).reverse().join(' ')), before: [], made: [] }
    const bottom = []
    let last = ''
    for (let k = 0; k < 40; k++) {
      const { active } = history(engine, cube).at(-1)
      if (!active) break
      const { plan, step } = active
      const next = plan.steps[step].move
      if (plan.shape === 'bottom') {
        assert.equal(plan.steps.length, 1)
        assert(last[0] !== 'D', 'two bottom turns in a row')
        bottom.push(next)
        const { title, text } = lessonScene(history(engine, cube).at(-1), false, 'twist-corners')
        assert.equal(text.includes('ring finger'), next === "D'")
        assert.equal(text.includes('Either direction'), next === 'D2')
        assert.equal(title.includes('halfway around'), next === 'D2')
        if (next === 'D2') for (const half of ['D', "D'"]) {
          const on = history(engine, { ...cube, made: [...cube.made, half] }).at(-1)
          assert(!on.undo)
          assert.deepEqual(on.active.plan, plan)
          const scene = lessonScene(on, false, 'twist-corners')
          assert.equal(scene.move, half)
          assert.match(scene.text, /same direction/)
          const done = (moves) => history(engine, { ...cube, made: [...cube.made, ...moves] }).at(-1)
          assert.deepEqual(done([half, half]), done(['D2']))
        }
        // Addresses from before this change count the quarters as D'.
        const quarters = { "D'": 1, D2: 2, D: 3 }[next]
        for (let q = 1; q <= quarters; q++) {
          const old = history(engine, { ...cube, made: [...cube.made, ...Array(q).fill("D'")] }).at(-1)
          assert(!old.undo)
          if (q === quarters) assert.deepEqual(old, history(engine, { ...cube, made: [...cube.made, next] }).at(-1))
        }
      }
      cube.made.push(last = next)
    }
    assert.equal(engine.apply(cube.start, cube.made.join(' ')), solved)
    assert.deepEqual(bottom.sort(), [move, inverse(move)].sort())
  }
})

test('Live goes on when a wrong turn is undone and the right one made at once', async () => {
  const { addTurns, history } = await load('learn/track')
  const { lessonScene, PlaceEdge } = await page('edge')
  // The middle layer moves the way L, D and F do.
  const slices = { U: ['E', -1], D: ['E', 1], R: ['M', -1], L: ['M', 1], F: ['S', 1], B: ['S', -1] }
  let halves = 0, layers = 0
  for (let i = 0; i < 12; i++) {
    const cube = { start: random(), before: [], made: [], startHold: 'DF' }
    for (let k = 0; k < 5; k++) {
      const here = history(engine, cube).at(-1)
      if (!here.active || here.active.plan.part === 'last') break
      const planned = here.active.plan.steps[here.active.step].move
      const other = 'DURLFB'['UDLRBF'.indexOf(planned[0])] + planned.slice(1)
      const aside = 'RFDLBU'[faces.indexOf(planned[0])]
      for (const wrong of [other, aside]) {
        const off = { ...cube, made: [...cube.made, wrong] }
        const undoing = history(engine, off).at(-1)
        const scene = lessonScene(undoing, false, 'green')
        assert(scene.undo)
        assert.equal(scene.centerMove, inverse(wrong))
        // Two layers together look like a turn of the opposite side.
        assert.equal(!!scene.middle, wrong === other)
        const state = engine.apply(cube.start, off.made.join(' '))
        if (scene.middle) {
          layers++
          assert.equal(scene.title, 'Turn only the middle layer back')
          assert.match(scene.text, /two layers together/)
          const [letter, way] = slices[wrong[0]]
          assert.equal(scene.middle.move, letter + (way > 0 ? wrong : inverse(wrong)).slice(1))
          let did
          new PlaceEdge(scene, undoing.hold, { did: (...moves) => (did = moves) }).action('edge-did')
          assert.deepEqual(did, [inverse(wrong), planned])
        } else assert.match(scene.text, /different turn/)
        const ways = [[inverse(wrong)], [inverse(wrong), planned]]
        if (planned.endsWith('2')) {
          halves++
          ways.push([inverse(wrong), planned[0]], [inverse(wrong), planned[0] + "'"])
        }
        for (const moves of ways) {
          const coach = new FollowCamera(engine, {
            phase: 'turn', state, hold: undoing.hold, move: scene.centerMove, nextMoves: scene.nextMoves, halves: scene.halves,
          })
          const read = scanViews(coach, Array(12).fill(engine.apply(state, moves.join(' '))))
          assert.deepEqual(read?.moves, moves)
          const made = addTurns(engine, off, read.moves)
          assert.deepEqual(made, moves.length > 1 ? [...cube.made, moves[1]] : [...off.made, moves[0]])
          assert.equal(engine.apply(cube.start, made.join(' ')), engine.apply(state, moves.join(' ')))
          assert(!history(engine, { ...cube, made }).at(-1).undo)
        }
        // The cube as it is, still with the wrong turn, is none of these.
        const stranger = new FollowCamera(engine, { phase: 'turn', state, hold: undoing.hold, move: scene.centerMove, nextMoves: scene.nextMoves, halves: scene.halves })
        assert(!scanViews(stranger, Array(12).fill(state))?.moves)
      }
      cube.made.push(planned)
    }
  }
  assert(halves > 5 && layers > 20)
})

test('Continue restores the physical cube and lesson independently in each tab', async () => {
  const { save, load: resume } = await load('learn/store')
  const storage = () => {
    const data = new Map()
    return { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) }
  }
  const previous = ['sessionStorage', 'localStorage'].map(k => Object.getOwnPropertyDescriptor(globalThis, k))
  const tab = storage()
  try {
    for (const [key, value] of [['localStorage', storage()], ['sessionStorage', tab]])
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
    const cube = { start: solved, before: [], step: 'red', made: ['D'], real: ['D', 'R'], hold: 'DF', grip: 'DR', startHold: 'DB' }
    save(engine, { cube })
    globalThis.sessionStorage = storage()
    assert.deepEqual(JSON.parse(JSON.stringify(resume(engine).cube)), cube)
    save(engine, { cube: { ...cube, made: [] } })
    globalThis.sessionStorage = tab
    assert.deepEqual(JSON.parse(JSON.stringify(resume(engine).cube)), cube)
  } finally {
    for (const [i, key] of ['sessionStorage', 'localStorage'].entries())
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i])
      else delete globalThis[key]
  }
})

test('Back and Restart undo one real turn at a time, including wide and twist holds', async () => {
  const { correction } = await load('learn/store')
  for (const [grip, real] of [['DF', ["D'", 'R2']], ['BR', ['L', 'D', 'B']], ['UF', ['R', "U'", "R'"]]]) {
    const cube = { grip, real, made: [] }
    let state = engine.apply(solved, real.join(' '))
    for (let i = real.length; i; i--) {
      const fix = correction(cube)
      assert.equal(fix.hold, grip)
      state = engine.apply(state, fix.move)
      cube.real = fix.after
      assert.equal(state, engine.apply(solved, cube.real.join(' ')))
    }
    assert.equal(correction(cube), undefined)
    assert.equal(state, solved)
  }
})

async function lessonController(redraw) {
  const { Learn } = await page('learn')
  return new Learn(engine, { redraw })
}

test('a late press or held key cannot mark another turn after Live advances', async () => {
  const lesson = await lessonController()
  lesson.cube = { start: solved, hold: 'DF' }
  lesson.live = { leaving() {}, confirm() {}, dispose() {} }
  lesson.observed({ confirm: true })
  const at = lesson.automaticAt
  let actions = 0
  lesson.lesson = { action: () => actions++ }
  lesson.action('edge-did')
  assert.equal(actions, 0)
  assert(lesson.blockAdvance(false, at + 699))
  assert(!lesson.blockAdvance(false, at + 701)) // at + 700 - at can be a hair less than 700
  assert(lesson.blockAdvance(true, at + 900))
  // Without Live an edge goes on by itself, too. A held key may go on then.
  lesson.live = undefined
  lesson.action('edge-did')
  assert.equal(actions, 0)
  assert(!lesson.blockAdvance(true, at + 900))
  // Whoever switches Live off can press the button right away.
  lesson.stopLive()
  lesson.action('edge-did')
  assert.equal(actions, 1)
})

test('matching the real cube during undo restarts tracking on the same correction', async () => {
  const state = engine.apply(solved, 'R')
  let coach
  const lesson = await lessonController(() => {
    coach = new FollowCamera(engine, { phase: 'turn', hold: 'DF', state, move: "R'" })
  })
  lesson.cube = { start: solved, before: [], made: [], real: ['R'], hold: 'DF' }
  lesson.correction = {}
  lesson.observed({ state })
  assert.deepEqual(feed(coach, frame(solved, 'F'), 3).moves, ["R'"])
  assert.deepEqual(lesson.cube.real, ['R'])
})
