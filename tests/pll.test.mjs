import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { module: pll } = await runnerImport('./src/pll.ts', { configFile: false })
const { cases, diagram, frames, sequence, setup, vary, yellowUp } = pll
const { module: cube } = await runnerImport('./src/engine.ts', { configFile: false })
const { createEngine, faces, side, solved } = cube
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = fetch))

// Expected top rows in the illustrated grip, read face-on from F, R, B, L.
// Name colors by the centers, not the paint. This distinguishes e.g. Ja
// from Jb and catches a bad final adjustment even if setup undoes the alg.
const rows = {
  Ua: 'FFF RBR BLB LRL',
  Ub: 'FFF RLR BRB LBL',
  H: 'FBF RLR BFB LRL',
  Z: 'FRF RFR BLB LBL',
  Aa: 'FFB LRF RBR BLL',
  Ab: 'FFR BRB LBF RLL',
  E: 'LFR BRF RBL FLB',
  T: 'FFR BLF RBB LRL',
  F: 'FBR BRF RFB LLL',
  Ja: 'FFF RRB LLR BBL',
  Jb: 'FRR BFF RBB LLL',
  Ra: 'FFR BRF RLB LBL',
  Rb: 'FRF RFB LBR BLL',
  Y: 'FFB LRR BLF RBL',
  V: 'FFB LBR BRF RLL',
  Na: 'BFF RLL FBB LRR',
  Nb: 'FFB LLR BBF RRL',
  Ga: 'LFF RBL FLR BRB',
  Gb: 'RLB LRR BFL FBF',
  Gc: 'FFR BLB LRF RBL',
  Gd: 'LBF RRL FLR BFB',
}

test('all 21 PLLs start in the named grip with the lower two layers solved', () => {
  assert.deepEqual(cases.map((p) => p.id).sort(), Object.keys(rows).sort())
  for (const p of cases) {
    const start = frames(p)[0]
    const centers = [...faces].map((face) => side(start, face)[4])
    const state = [...start].map((c) => faces[centers.indexOf(c)]).join('')
    assert.ok(engine.valid(state), p.id)
    for (const face of 'UD') assert.equal(side(state, face), face.repeat(9), p.id)
    for (const face of 'FRBL') assert.equal(side(state, face).slice(3), face.repeat(6), p.id)
    assert.equal([...'FRBL'].map((face) => side(state, face).slice(0, 3)).join(' '), rows[p.id], p.id)
  }
})

// Cross-check the JS permutations independently. Let Rust do the outer
// turns; rotate by moving whole faces, and express M as x′ R L′.
function apply(state, move) {
  const [m, suffix] = move
  if (faces.includes(m)) return engine.apply(state, move)
  const count = suffix === '2' ? 2 : suffix === "'" ? 3 : 1
  for (let i = 0; i < count; i++) {
    const [u, r, f, d, l, b] = [...faces].map((face) => side(state, face))
    const cw = (s) => [...'630741852'].map((k) => s[k]).join('')
    const ccw = (s) => [...'258147036'].map((k) => s[k]).join('')
    const flip = (s) => [...s].reverse().join('')
    if (m === 'x') state = f + cw(r) + d + flip(b) + ccw(l) + flip(u)
    if (m === 'y') state = cw(u) + b + r + ccw(d) + f + l
    if (m === 'M') state = engine.apply(apply(state, "x'"), "R L'")
  }
  return state
}

test('every frame follows its move and physical setup retraces the frames', () => {
  for (const p of cases) {
    const states = frames(p)
    const moves = sequence(p)
    assert.equal(moves.join(' '), [...p.groups, p.auf].filter(Boolean).join(' '))
    assert.match(p.auf, /^(U['2]?)?$/)
    assert.equal(states.length, moves.length + 1)
    assert.equal(states.at(-1), solved)
    const undo = setup(p).split(' ').reverse()
    assert.equal(undo.length, moves.length)
    moves.forEach((move, i) => {
      assert.match(move, /^[URFDLBMxy]['2]?$/)
      assert.equal(apply(states[i], move), states[i + 1], `${p.id} ${i}: ${move}`)
      assert.equal(apply(states[i + 1], undo[i]), states[i], `${p.id} setup ${i}: ${undo[i]}`)
    })
  }
})

test('rotating and recoloring the quiz never makes two PLLs look alike', () => {
  const seen = new Map()
  for (const p of cases) {
    let state = frames(p)[0]
    for (let turn = 0; turn < 4; turn++) {
      for (let tint = 0; tint < 4; tint++) {
        const image = diagram(vary(state, tint))
        if (seen.has(image)) assert.equal(seen.get(image), p.id)
        seen.set(image, p.id)
      }
      state = engine.apply(state, 'U')
    }
  }
  // 4! corner orders × 4! edge orders, matching parity, minus 4 solved alignments.
  assert.equal(seen.size, (24 * 24) / 2 - 4)
})

test('diagrams and 3D use the same yellow-up grip', async () => {
  assert.equal(yellowUp(faces), 'DLFURB')
  const svg = diagram(solved)
  assert.doesNotMatch(svg, /\bid=/)
  const colors = [...svg.matchAll(/fill="(#[\da-f]+)"/g)].map((m) => m[1])
  // The four strips clockwise from the front: green, red, blue, orange.
  const { module: palette } = await runnerImport('./src/palette.ts', { configFile: false })
  const [, red, green, yellow, orange, blue] = palette.defaultPalette.map(palette.hex)
  assert.deepEqual(
    colors.slice(0, 12),
    [green, red, blue, orange].flatMap((c) => [c, c, c]),
  )
  assert.deepEqual(colors.slice(12), Array(9).fill(yellow))
})

test('fixed-center setup targets reproduce each exact illustrated grip and solve from there', () => {
  for (const p of cases) {
    const { state, hold } = pll.pllTarget(p)
    assert.ok(engine.valid(state), p.id)
    assert.equal([...faces].map((f) => side(state, f)[4]).join(''), faces)
    let held = apply(apply(state, 'x2'), 'y2')
    for (let i = 0; i < 3 && side(held, 'F')[4] !== hold[1]; i++) held = apply(held, 'y')
    assert.equal(side(held, 'U')[4], hold[0])
    assert.equal(held, yellowUp(frames(p)[0]), p.id)
    assert.equal(sequence(p).reduce(apply, held), yellowUp(solved), p.id)
  }
})
