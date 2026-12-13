import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { module: live } = await runnerImport('./src/live-match.ts', { configFile: false })
const { module: cube } = await runnerImport('./src/engine.ts', { configFile: false })
const { LiveMatcher } = live
const { createEngine, faces, solved, side } = cube
// Load the same engine as the app, without a server or camera.
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = fetch))
const scrambled = engine.apply(solved, "R U2 L F' D2 R' B2 U F L2 D B' R2 U' L D2 F2")
// Deliberately nonstandard colors. The camera sees the cube in shade.
const palette = [
  [43, 149, 249],
  [239, 37, 64],
  [221, 193, 21],
  [247, 140, 32],
  [26, 217, 115],
  [242, 240, 233],
]

// Project the F/R/U corner, then independently re-index each lattice by a
// quarter turn to simulate the detector snapping to the nearest screen axis.
const planes = {
  F: [
    [50, 90],
    [20, 10],
    [0, 24],
  ],
  R: [
    [110, 120],
    [20, -10],
    [0, 24],
  ],
  U: [
    [110, 60],
    [20, 10],
    [-20, 10],
  ],
}
function frame(state, visible = 'FRU', roll = 0, swatches = palette) {
  return [...visible].map((face, index) => {
    const [origin, right, down] = planes[face]
    let colors = [...side(state, face)].map((c) => swatches[faces.indexOf(c)].map((x) => Math.round(x * 0.6)))
    let points = colors.map((_, i) =>
      origin.map((x, j) => x + ((i % 3) + 0.5) * right[j] + (Math.floor(i / 3) + 0.5) * down[j]),
    )
    const turn = (grid) => [6, 3, 0, 7, 4, 1, 8, 5, 2].map((i) => grid[i])
    for (let k = 0; k < (roll + index) % 4; k++) {
      colors = turn(colors)
      points = turn(points)
    }
    return { colors, points, confidence: 0.97 }
  })
}

test('anchored corner recognizes no-op and all 18 individual moves in any roll', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  for (const move of ['', ...[...faces].flatMap((f) => [f, f + "'", f + '2'])]) {
    const state = engine.apply(scrambled, move)
    for (let roll = 0; roll < 4; roll++) {
      const read = matcher.read(frame(state, 'UFR', roll))
      assert.equal(read.faces, 3)
      assert.equal(read.move, move)
      assert.equal(read.strong, true)
    }
  }
})

test('two faces can verify a turn, but not from a single changed sticker', () => {
  const matcher = new LiveMatcher(engine, solved, palette)
  const pair = frame(engine.apply(solved, 'L'), 'FR')
  assert.equal(matcher.read(pair).move, 'L')
  pair[0].colors[0] = [0, 0, 0]
  assert.equal(matcher.read(pair).move, 'L')
  pair[0].colors[3] = [0, 0, 0]
  assert.equal(matcher.read(pair).move, null)
  assert.equal(matcher.read(pair).strong, false)
})

test('a close second-turn rival needs another angle for a strong match', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const after = engine.apply(scrambled, 'U')
  const pair = matcher.read(frame(after, 'FR'))
  assert.equal(pair.move, 'U')
  assert.equal(pair.strong, false)
  assert.equal(matcher.read(frame(after)).strong, true)
})

test('a hidden extra B2 vetoes an otherwise unique D2 on F/R', () => {
  const state = 'BURUUUBLDLRULRFUDRUBFFFDBDLLBFBDRDDBDLLFLURRDFBRRBLUFF'
  const matcher = new LiveMatcher(engine, state, palette)
  const one = engine.apply(state, 'D2')
  const two = engine.apply(one, 'B2')
  assert.deepEqual(frame(one, 'FR'), frame(two, 'FR'))
  assert.equal(matcher.read(frame(one, 'FR')).move, null)
  assert.equal(matcher.read(frame(one)).move, 'D2')
  assert.equal(matcher.read(frame(two)).move, null)
})

test('reject missing centers, weak grids, impossible geometry and confident wrong samples', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  assert.deepEqual(matcher.read([]), { faces: 0, move: null, strong: false })
  const [front, right] = frame(scrambled, 'FR')
  assert.equal(matcher.read([front]).move, null)
  assert.equal(matcher.read([front, { ...right, confidence: 0.5 }]).faces, 1)
  assert.equal(matcher.read([front, front]).move, null)
  const detached = right.points.map(([x, y]) => [x + 80, y])
  assert.equal(matcher.read([front, { ...right, points: detached }]).move, null)
  const ambiguous = new LiveMatcher(engine, solved, palette.with(4, palette[1]))
  assert.equal(ambiguous.read(frame(solved, 'FR')).faces, 1)
  right.colors[4] = [3, 3, 3]
  assert.equal(matcher.read([front, right]).faces, 1)
  const corner = frame(scrambled)
  corner[0].colors[0] = palette[4]
  assert.equal(matcher.read(corner).move, null)
})

test('a single glimpse before the turn can guide the row but cannot confirm it', async () => {
  const {
    module: { movingRow },
  } = await runnerImport('./src/live-ink.ts', { configFile: false })
  const target = engine.apply(scrambled, 'R')
  for (let roll = 0; roll < 4; roll++) {
    const matcher = new LiveMatcher(engine, scrambled, palette)
    const before = frame(scrambled, 'F', roll)
    assert.equal(matcher.track(before, 'R', 100).move, '')
    const [view] = matcher.views
    const row = movingRow(view, 'R', target)
    const reverse = movingRow(view, "R'", target)
    assert.deepEqual(row.start, reverse.end)
    assert.ok(row.end[1] < row.start[1])
    assert.equal(row.vertical, roll % 2 === 0)
    const colors = [2, 5, 8].map((i) => side(target, 'F')[i])
    assert.deepEqual(row.colors, roll === 1 || roll === 2 ? colors.reverse() : colors)
    for (let at = 200; at < 1500; at += 100) {
      const single = matcher.track(frame(target, 'F', roll), 'R', at)
      assert.equal(single.move, null)
      assert.ok(single.partial)
    }
  }
})

test('a complete strip changing in place can confirm an anchored intermediate turn', async () => {
  const {
    module: { LiveGate },
  } = await runnerImport('./src/live-gate.ts', { configFile: false })
  const start = engine.apply(solved, "F' D' R2 L' B D2 U' F2 R'")
  const result = engine.apply(start, 'U')
  function observe({
    final = false,
    before = true,
    gap = 200,
    moved = false,
    covered = false,
    after = result,
  } = {}) {
    const matcher = new LiveMatcher(engine, start, palette)
    const gate = new LiveGate('U', final, 0, true)
    if (before) {
      for (const at of [100, 200, 300]) gate.read(matcher.track(frame(start, 'F'), 'U', at), at)
    }
    for (let i = 0; i < 8; i++) {
      const at = 400 + gap + i * 100
      // Detector rolls don't move the physical stickers in the image.
      const grid = frame(after, 'F', i % 4)
      if (moved) grid[0].points = grid[0].points.map(([x, y]) => [x + 65, y])
      if (covered) grid[0].colors[0] = [0, 0, 0]
      gate.read(matcher.track(grid, 'U', at), at)
      if (i < 4) assert.notEqual(gate.phase, 'advance')
    }
    return gate.phase
  }
  assert.equal(observe(), 'advance')
  for (const trial of [
    { final: true },
    { before: false },
    { gap: 1200 },
    { moved: true },
    { covered: true },
    { after: start },
    { after: engine.apply(start, "U'") },
    { after: engine.apply(start, 'U2') },
  ])
    assert.equal(observe(trial), 'ready')
})

test('track a changing cube across pauses, regrips, occlusions and independently rolled faces', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = engine.apply(scrambled, 'U')
  const look = (face, at) => matcher.track(frame(target, face, (at / 100) % 4), 'U', at)
  assert.equal(look('F', 100).move, null)
  assert.ok(look('F', 200).tracking)
  assert.equal(matcher.track([], 'U', 1000).move, null)
  assert.equal(look('R', 2300).move, null)
  const combined = look('R', 2400)
  assert.equal(combined.move, 'U')
  assert.equal(combined.strong, false)
  assert.ok(!combined.corroborated, 'old F sighting cannot recover a missed start')
  look('F', 2500)
  assert.ok(look('F', 2600).corroborated)
  // U in isolation is indistinguishable from a whole-cube roll. It still
  // helps separate the inferred state from its closest two-turn rivals.
  look('U', 2700)
  const confirmed = look('U', 2800)
  assert.deepEqual(confirmed, { move: 'U', faces: 3, strong: true })
  matcher.track(frame(scrambled, 'F'), 'U', 3000)
  assert.equal(look('R', 3100).move, null)
  assert.equal(look('R', 3200).move, null)
  assert.equal(look('F', 8100).move, null)
  assert.equal(look('F', 8200).move, null)
})

test('use three partial views even when no individual view has seven stickers', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = engine.apply(scrambled, 'U')
  let at = 0
  for (const face of 'FRU') {
    const grid = frame(target, face)
    for (const i of [0, 6, 8]) grid[0].colors[i] = [0, 0, 0]
    for (let i = 0; i < 3; i++) {
      const match = matcher.track(grid, 'U', (at += 100))
      assert.equal(match.move, face === 'U' && i >= 1 ? 'U' : null)
    }
  }
})

test('temporary errors, an extra hidden turn and repeated stale frames cannot force a match', () => {
  const state = 'BURUUUBLDLRULRFUDRUBFFFDBDLLBFBDRDDBDLLFLURRDFBRRBLUFF'
  const matcher = new LiveMatcher(engine, state, palette)
  const moved = engine.apply(state, 'D2 B2')
  let at = 0
  for (const f of 'FFRRFRFRFR') {
    assert.equal(matcher.track(frame(moved, f), 'D2', (at += 100)).move, null)
  }
  const one = engine.apply(state, 'D2')
  for (let i = 0; i < 10; i++) assert.equal(matcher.track(frame(one, 'U'), 'D2', at).move, null)
  assert.equal(matcher.track(frame(one, 'U'), 'D2', (at += 100)).move, null)
  for (const f of 'UUFFRR') assert.notEqual(matcher.track(frame(moved, f), 'D2', (at += 100)).move, 'D2')
})

test('mask a hand, read a partial neighbor and handle real-world greens, blues and dim white', () => {
  const matcher = new LiveMatcher(engine, scrambled)
  const paints = [
    [161, 150, 149],
    [255, 109, 96],
    [35, 150, 62],
    [218, 169, 55],
    [255, 130, 73],
    [16, 93, 140],
  ]
  const pair = frame(scrambled, 'FR', 0, paints)
  pair[1].colors.fill([221, 155, 138], 0, 3)
  const match = matcher.track(pair, 'U', 100)
  assert.equal(match.faces, 2)
  assert.equal(match.move, '')
  assert.equal(matcher.views[0].colors.join(''), side(scrambled, 'F'))
  assert.deepEqual(matcher.views[1].colors.slice(0, 3), ['', '', ''])
})

test('follow a uniform face when its neighbor slips out of view, but forget its roll after a gap', () => {
  const matcher = new LiveMatcher(engine, solved, palette)
  const start = matcher.track(frame(solved, 'FR'), 'U', 100)
  assert.equal(start.move, '')
  assert.equal(matcher.views[0].turns, 0)
  matcher.track(frame(solved, 'F', 1), 'U', 200)
  assert.equal(matcher.views[0].turns, 3)
  matcher.track(frame(solved, 'F', 1), 'U', 1000)
  assert.equal(matcher.views[0].turns, undefined)
})

test('last L: solved adjacent sides can confirm across a regrip, not one solid side or an old glimpse', async () => {
  const {
    module: { LiveGate },
  } = await runnerImport('./src/live-gate.ts', { configFile: false })
  const start = engine.apply(solved, "L'")
  const matcher = new LiveMatcher(engine, start, palette)
  const gate = new LiveGate('L', true, 0)
  let at = 0
  const look = (state, face, count) => {
    for (let i = 0; i < count; i++) {
      at += 100
      gate.read(matcher.track(frame(state, face, i % 4), 'L', at), at)
    }
    return gate.phase
  }
  // The right side was already solved even before the last move.
  assert.equal(look(start, 'R', 8), 'start')
  assert.equal(look(start, 'U', 6), 'ready')
  assert.equal(look(solved, 'U', 10), 'ready')
  at += 1800
  assert.equal(look(solved, 'R', 9), 'ready')
  assert.equal(look(solved, 'U', 9), 'advance')
})

test('choose a plausible scale even with two grids, without favoring the expected turn', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = frame(engine.apply(scrambled, 'U'))
  const wrong = frame(engine.apply(scrambled, 'L'))
  const bad = frame(scrambled)
  bad[0].colors[0] = palette[4]
  assert.equal(matcher.track(bad, 'U', 100, target).move, 'U')
  assert.equal(matcher.track(bad, 'U', 200, wrong).move, 'L')
  assert.equal(matcher.track(target, 'U', 300, wrong).move, null)
  assert.equal(matcher.views.length, 0)
  // The detail crop is not a second sighting of the same side.
  const front = target.slice(0, 1)
  assert.ok(!matcher.track(front, 'U', 400, front).tracking)
  assert.ok(matcher.track(front, 'U', 500, front).tracking)
})

test('impossible grids briefly interrupt a regrip, sustained contradictions discard the old side', () => {
  const target = engine.apply(scrambled, 'U')
  const bad = frame(target, 'FR')
  bad[1].colors.fill(palette[0])
  for (const duration of [300, 800]) {
    const matcher = new LiveMatcher(engine, scrambled, palette)
    for (const at of [100, 200]) matcher.track(frame(target, 'F'), 'U', at)
    for (let at = 300; at <= 200 + duration; at += 100) {
      const match = matcher.track(bad, 'U', at)
      assert.deepEqual(match, { move: null, strong: false, faces: 0 })
    }
    matcher.track(frame(target, 'R'), 'U', duration + 300)
    const match = matcher.track(frame(target, 'R'), 'U', duration + 400)
    assert.equal(match.move, duration === 300 ? 'U' : null)
  }
})

test('mask desaturated warm samples without masking the calibrated red and orange', () => {
  const matcher = new LiveMatcher(engine, solved, palette)
  const pair = frame(solved, 'FR')
  pair[1].colors[0] = [230, 129, 117]
  pair[1].colors[1] = [220, 147, 90]
  matcher.track(pair, 'U', 100)
  assert.deepEqual(matcher.views[1].colors.slice(0, 3), ['', '', 'R'])
  const orange = frame(solved, 'F', 0, palette.with(2, palette[3]))
  const calibrated = new LiveMatcher(engine, solved, palette.with(2, palette[3]).with(3, palette[2]))
  calibrated.track(orange, 'U', 100)
  assert.equal(calibrated.views[0].colors.join(''), 'FFFFFFFFF')
})

test('briefly covered stickers keep two recent votes, not a single surviving vote', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = engine.apply(scrambled, 'U')
  let at = 0
  for (const face of 'FFRR') matcher.track(frame(target, face), 'U', (at += 100))
  const covered = frame(target, 'F')
  for (const i of [0, 3]) covered[0].colors[i] = [0, 0, 0]
  assert.ok(matcher.track(covered, 'U', (at += 100)).corroborated)
  assert.ok(matcher.track(covered, 'U', (at += 100)).corroborated)
  assert.ok(!matcher.track(covered, 'U', (at += 100)).corroborated)
})
