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
  assert.match(matcher.read(pair).hint, /^[UD]$/)
})

test('a close second-turn rival needs another angle for a strong match', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const after = engine.apply(scrambled, 'U')
  const pair = matcher.read(frame(after, 'FR'))
  assert.equal(pair.move, 'U')
  assert.equal(pair.strong, false)
  assert.match(pair.hint, /^[UD]$/)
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

test('one face can guide the row but never confirm a turn by itself', async () => {
  const {
    module: { movingRow },
  } = await runnerImport('./src/live-ink.ts', { configFile: false })
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = engine.apply(scrambled, 'R')
  for (let roll = 0; roll < 4; roll++) {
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

test('fresh matching views of different sides work across a regrip, but never count as strong', () => {
  const matcher = new LiveMatcher(engine, scrambled, palette)
  const target = engine.apply(scrambled, 'U')
  const look = (face, at) => matcher.track(frame(target, face, Math.floor(at / 100) % 4), 'U', at)
  assert.equal(look('F', 100).move, null)
  assert.equal(look('F', 200).move, null)
  assert.equal(look('R', 2100).move, null)
  assert.equal(look('R', 2200).move, null)
  const combined = look('F', 2400)
  assert.equal(combined.move, 'U')
  assert.equal(combined.strong, false)
  matcher.track(frame(scrambled, 'F'), 'U', 2600)
  assert.equal(look('F', 2700).move, null)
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
