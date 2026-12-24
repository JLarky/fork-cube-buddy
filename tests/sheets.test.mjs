import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (name) => (await runnerImport(`./src/${name}.ts`, { configFile: false })).module
const { chunks, recenter, sequence, trace, undo } = await load('moves')
const { ollCases, ollFamilies, ollFirst, ollFrames, ollStart, yellowSides } = await load('oll')
const { f2lCases, f2lFirst, f2lFrames, f2lStart, leftHanded, pair } = await load('f2l')
const { createEngine, faces, side, solved, startOf } = await load('engine')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = fetch))

const run = (state, moves) => trace(state, moves.split(' ')).at(-1)
const mixed = engine.apply(solved, "R U2 F' L D B' R2 U' F D2 L'")

test('slices, wide turns and rotations agree with the outer turns', () => {
  // The engine does the outer turns. Rotate independently by moving whole faces.
  const [u, r, f, d, l, b] = [...faces].map((face) => side(mixed, face))
  const cw = (s) => [...'630741852'].map((k) => s[k]).join('')
  const ccw = (s) => [...'258147036'].map((k) => s[k]).join('')
  const flip = (s) => [...s].reverse().join('')
  for (const face of faces)
    for (const suffix of ['', "'", '2'])
      assert.equal(run(mixed, face + suffix), engine.apply(mixed, face + suffix), face + suffix)
  assert.equal(run(mixed, 'x'), f + cw(r) + d + flip(b) + ccw(l) + flip(u))
  assert.equal(run(mixed, 'y'), cw(u) + b + r + ccw(d) + f + l)
  assert.equal(run(mixed, 'z'), cw(l) + cw(u) + cw(f) + cw(r) + cw(d) + ccw(b))
  const same = {
    M: "R L' x'",
    E: "U D' y'",
    S: "F' B z",
    r: 'L x',
    l: "R x'",
    u: 'D y',
    d: "U y'",
    f: 'B z',
    b: "F z'",
  }
  for (const [move, moves] of Object.entries(same)) {
    assert.equal(run(mixed, move), run(mixed, moves), move)
    assert.equal(run(mixed, `${move} ${move}'`), mixed, `${move}′`)
    assert.equal(run(mixed, `${move}2 ${move} ${move}`), mixed, `${move}2`)
  }
  assert.deepEqual(undo("r U2 x' S".split(' ')), ["S'", 'x', 'U2', "r'"])
})

test('sheet notation becomes chunks of plain moves', () => {
  assert.deepEqual(chunks("U' (R U2' R') [U2 R U' R']"), ["U'", "R U2 R'", "U2 R U' R'"])
  assert.deepEqual(chunks("(U R U' R')*3"), ["U R U' R'", "U R U' R'", "U R U' R'"])
  assert.deepEqual(chunks("F (R U R' U') F' | f (R U R' U') f'"), [
    'F',
    "R U R' U'",
    "F'",
    'f',
    "R U R' U'",
    "f'",
  ])
  assert.deepEqual(chunks("r U' (r2' U) (r2 U) r2' U' r"), ["r U'", 'r2 U', 'r2 U', "r2 U' r"])
  for (const c of [...ollCases, ...f2lCases])
    for (const move of sequence(c)) assert.match(move, /^[URFDLBurfdlbMESxyz]['2]?$/, `${c.id}: ${move}`)
})

// Two layers are done when every side shows its center's color below the top row.
const layersDone = (state) =>
  side(state, 'D') === state[startOf('D') + 4].repeat(9) &&
  [...'FRBL'].every((face) => side(state, face).slice(3) === state[startOf(face) + 4].repeat(6))
const turned = (state) => run(state, 'y')

test('every OLL starts from two solved layers and turns the top yellow', () => {
  assert.equal(ollCases.length, 60)
  assert.equal(new Set(ollCases.map((c) => c.id)).size, 60)
  assert.deepEqual(ollFirst, [
    'Line',
    'Hook',
    'Dot',
    'Sune',
    'AntiSune',
    'DoubleSune',
    'Pi',
    'Chameleon',
    'Kite',
    'Headlights',
  ])
  const shapes = new Set()
  for (const c of ollCases) {
    const start = ollStart(c)
    assert.ok(engine.valid(start), c.id)
    assert.ok(layersDone(start), c.id)
    assert.notEqual(side(start, 'U'), 'U'.repeat(9), c.id)
    const end = trace(start, sequence(c)).at(-1)
    assert.equal(recenter(end), solved, c.id)
    const frames = ollFrames(c)
    assert.equal(frames.length, sequence(c).length + 1)
    const edges = c.family === 0
    // Yellow stays where it is on the real cube. Corners are left open while only edges count.
    for (let i = 0; i < 9; i++) {
      const open = edges && i !== 4 && i % 2 === 0
      assert.equal(frames[0][i], open ? '-' : start[i] === 'U' ? 'U' : '?', `${c.id} ${i}`)
    }
    assert.match(side(frames.at(-1), 'U'), edges ? /^-U-UUU-U-$/ : /^U{9}$/, c.id)
    assert.ok(layersDone(frames.at(-1)), c.id)
    if (edges) continue
    let state = start
    const views = []
    for (let i = 0; i < 4; i++) {
      views.push(
        [...'UFRBL']
          .map((face) =>
            side(state, face)
              .slice(0, face === 'U' ? 9 : 3)
              .replace(/[^U]/g, '.'),
          )
          .join(' '),
      )
      state = turned(state)
    }
    shapes.add(views.sort()[0])
  }
  // The 57 cases of the full sheet all differ, however the top is turned.
  assert.equal(shapes.size, 57)
  assert.equal(ollFamilies.length, 15)
})

test('the first ten OLLs look the way their hints say', () => {
  const top = (id) => side(ollFrames(ollCases.find((c) => c.id === id))[0], 'U')
  const sides = (id) => yellowSides(ollCases.find((c) => c.id === id)) // front, right, back, left
  const strip = (id, face) => side(ollFrames(ollCases.find((c) => c.id === id))[0], face).slice(0, 3)
  // Edges: a flat line, a hook toward the front and right, or only the center.
  assert.equal(top('Line'), '-?-UUU-?-')
  assert.equal(top('Hook'), '-?-?UU-U-')
  assert.equal(top('Dot'), '-?-?U?-?-')
  // Fish: one yellow corner, front left for Sune and back right for Anti-Sune.
  assert.equal(top('Sune'), '?U?UUUUU?')
  assert.equal(strip('Sune', 'F'), '??U')
  assert.equal(top('AntiSune'), '?UUUUU?U?')
  assert.equal(strip('AntiSune', 'F'), 'U??')
  // No corner: headlights left and right, or only on the left.
  for (const id of ['DoubleSune', 'Pi']) assert.equal(top(id), '?U?UUU?U?')
  assert.equal(strip('DoubleSune', 'L') + strip('DoubleSune', 'R'), 'U?UU?U')
  assert.deepEqual(sides('DoubleSune'), [0, 2, 0, 2])
  assert.equal(strip('Pi', 'L'), 'U?U')
  assert.deepEqual(sides('Pi'), [1, 0, 1, 2])
  // Two corners: on the right, diagonal, or at the back.
  assert.equal(top('Chameleon'), '?UUUUU?UU')
  assert.deepEqual(sides('Chameleon'), [1, 0, 1, 0])
  assert.equal(top('Kite'), '?UUUUUUU?')
  assert.equal(strip('Kite', 'F'), '??U')
  assert.equal(top('Headlights'), 'UUUUUU?U?')
  assert.equal(strip('Headlights', 'F'), 'U?U')
  // Dot is Line followed by Hook, and Line is the lessons' line algorithm.
  const moves = (id) => sequence(ollCases.find((c) => c.id === id)).join(' ')
  assert.equal(moves('Dot'), `${moves('Line')} ${moves('Hook')}`)
  assert.equal(moves('Line'), "F R U R' U' F'")
  assert.equal(moves('Sune'), "R U R' U R U2 R'")
})

test('every F2L case breaks one front slot and its moves fill it', () => {
  assert.equal(f2lCases.length, 41)
  assert.deepEqual(f2lFirst, ['Easy1', 'Easy2', 'Easy3', 'Easy4'])
  const seen = new Set()
  for (const c of f2lCases) {
    const start = f2lStart(c)
    const left = leftHanded(c)
    assert.ok(engine.valid(start), c.id)
    assert.equal(recenter(trace(start, sequence(c)).at(-1)), solved, c.id)
    // Only the pair of the slot may be out of place below the top layer.
    const slot = left
      ? [
          ['F', 3],
          ['F', 6],
          ['L', 5],
          ['L', 8],
          ['D', 0],
        ]
      : [
          ['F', 5],
          ['F', 8],
          ['R', 3],
          ['R', 6],
          ['D', 2],
        ]
    for (const face of 'FRBLD')
      for (let i = face === 'D' ? 0 : 3; i < 9; i++)
        if (!slot.some(([f, n]) => f === face && n === i))
          assert.equal(start[startOf(face) + i], face, `${c.id} ${face}${i}`)
    assert.ok(
      slot.some(([f, n]) => start[startOf(f) + n] !== f),
      c.id,
    )
    // The painted cube shows the pair and nothing of the last layer.
    const [painted] = f2lFrames(c)
    assert.equal([...painted].filter((s) => s === '?').length, 20, c.id)
    assert.equal([...painted].filter((s) => s === 'U').length, 1, c.id)
    const p = pair(c)
    assert.equal(p.side, left ? 'L' : 'R')
    assert.match(p.corner, left ? /^[UD]FL$/ : /^[UD]FR$/, c.id)
    // On top, the edge always shows the front color: that decides the slot.
    if (p.edge[0] === 'U') assert.equal(p.edgeColors[0], 'F', c.id)
    seen.add(JSON.stringify(p))
    assert.ok(c.spot[0] && c.spot[1] && c.tip[0] && c.tip[1], c.id)
  }
  assert.equal(seen.size, 41)
  // The lessons' triggers are the plain inserts.
  const moves = (id) => sequence(f2lCases.find((c) => c.id === id)).join(' ')
  assert.equal(moves('Easy3'), "R U R'")
  assert.equal(moves('Easy4'), "L' U' L")
})

test('the tutorials’ promises about pairs, the cross and Sune hold', () => {
  const f2l = (id) => f2lCases.find((c) => c.id === id)
  const after = (id, chunks) =>
    f2lFrames(f2l(id))[f2l(id).groups.slice(0, chunks).join(' ').split(' ').length]
  const start = (id) => f2lFrames(f2l(id))[0]
  const at = (state, face, i) => state[startOf(face) + i]
  // Way in 1 starts apart with different colors on top, way in 2 joined with the same.
  assert.notEqual(at(start('Easy3'), 'U', 8), at(start('Easy3'), 'U', 1))
  assert.equal(at(start('Easy1'), 'U', 8) + at(start('Easy1'), 'U', 5), 'FF')
  assert.equal(at(start('Easy1'), 'R', 0) + at(start('Easy1'), 'R', 1), 'RR')
  // Setting up joins the pair at the back: both stickers match on top and behind.
  const joined = after('Apart1', 2)
  assert.equal(at(joined, 'U', 2) + at(joined, 'U', 1), 'FF')
  assert.equal(at(joined, 'B', 0) + at(joined, 'B', 1), 'RR')
  // Lifting stuck pieces out leads to cases from earlier chapters.
  assert.equal(after('Corner3', 1), start('Easy1'))
  assert.equal(after('Both1', 1), start('Apart1'))
  assert.equal(at(start('Corner3'), 'F', 8), 'D')
  // Cross edges: white up above its center, in the middle row, or facing the front.
  const before = (moves) => run(solved, undo(moves.split(' ')).join(' '))
  assert.equal(at(before('F2'), 'U', 7) + at(before('F2'), 'F', 1), 'DF')
  assert.equal(at(before("R'"), 'F', 5) + at(before("R'"), 'R', 3), 'DR')
  assert.equal(at(before("F R' F'"), 'F', 1) + at(before("F R' F'"), 'U', 7), 'DR')
  for (const moves of ['F2', "R'", "F R' F'"])
    for (const [face, i] of [
      ['D', 3],
      ['D', 7],
      ['L', 7],
      ['B', 7],
    ])
      assert.equal(at(before(moves), face, i), face, moves)
  // Anti-Sune is Sune backward.
  const moves = (id) => sequence(ollCases.find((c) => c.id === id))
  assert.deepEqual(moves('AntiSune'), undo(moves('Sune')))
})
