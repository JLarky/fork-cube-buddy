import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { module: two } = await runnerImport('./src/two.ts', { configFile: false })
const { module: cube } = await runnerImport('./src/engine.ts', { configFile: false })
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await cube.createEngine().finally(() => (globalThis.fetch = fetch))
const { placements, views, assemble } = two

// A seeded generator keeps failures reproducible.
let seed = 1
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const pick = (list) => list[Math.floor(random() * list.length)]
// Camera colors under warm light, one exposure per face.
const camera = {
  U: [236, 232, 214],
  R: [176, 34, 30],
  F: [98, 196, 74],
  D: [238, 214, 52],
  L: [236, 118, 34],
  B: [44, 112, 206],
}

function corner(state, placement, covered = 0) {
  const map = placements[placement]
  const faces = [0, 1, 2].map((k) => {
    const shade = 0.55 + 0.45 * random()
    const colors = [0, 1, 2, 3].map((i) => {
      if (random() < covered) return [0, 0, 0]
      return camera[state[map[4 * k + i]]].map((c) => Math.min(255, Math.round(c * shade + 8 * random())))
    })
    // Screen positions only matter to find the top face.
    const points = [0, 1, 2, 3].map(() => [0, k === 0 ? 10 : 100])
    return { colors, points }
  })
  return { faces, vertex: [0, 0], confidence: 1 }
}

const sides = (p) => new Set(placements[p].map((i) => i >> 2))
const shares = (a, b) => [...sides(a)].filter((f) => sides(b).has(f)).length >= 2

test('placements cover each way to hold the cube once', () => {
  assert.equal(placements.length, 24)
  for (const map of placements) assert.equal(new Set(map).size, 12)
  const views = placements.map((map) => map.join(','))
  assert.equal(new Set(views).size, 24)
  // The model's default view: URF nearest, U on top, R then F clockwise.
  assert.deepEqual(
    placements[0].map((i) => cube.solved2[i]),
    [...'UUUURRRRFFFF'],
  )
})

test('a free-form walk around the cube assembles it as first held', () => {
  for (let round = 0; round < 40; round++) {
    const moves = Array.from({ length: 12 }, () => pick(['U', 'R', 'F', "U'", "R'", 'F2', 'D', 'L', 'B'])).join(' ')
    const state = engine.apply(cube.solved2, moves)
    // Neighbouring views share two sides, like a slowly turning cube.
    const path = [Math.floor(random() * 24)]
    // Keep turning until every sticker was seen, as the scanner does.
    const corners = [corner(state, path[0], 0.15)]
    let result = '?'
    while (result.includes('?') && path.length < 30) {
      const next = pick([...placements.keys()].filter((p) => p !== path.at(-1) && shares(p, path.at(-1))))
      path.push(next)
      corners.push(corner(state, next, 0.15))
      result = assemble(views(corners).views).state
    }
    assert.ok(!result.includes('?'), `${moves}: ${result}`)
    assert.ok(engine.rotations(state).includes(result), `${moves}: ${result}`)
    assert.ok(engine.valid(result))
  }
})

test('the collector holds the result like the latest view, past a misread start', () => {
  const { Collector, holding } = two
  for (let round = 0; round < 20; round++) {
    const moves = Array.from({ length: 12 }, () => pick(['U', 'R', 'F', "U'", "R'", 'F2', 'D', 'L', 'B'])).join(' ')
    const state = engine.apply(cube.solved2, moves)
    const collector = new Collector()
    let now = 0
    // A glimpse of something else first: colors from another cube.
    if (round % 2) collector.add([corner(engine.apply(cube.solved2, 'R U2 F'), 5)], (now += 500))
    const path = [Math.floor(random() * 24)]
    collector.add([corner(state, path[0], 0.1)], (now += 500))
    let result = collector.result(engine)
    while (!result.valid && path.length < 40) {
      const next = pick([...placements.keys()].filter((p) => p !== path.at(-1) && shares(p, path.at(-1))))
      path.push(next)
      assert.ok(collector.add([corner(state, next, 0.1)], (now += 500)))
      result = collector.result(engine)
    }
    assert.ok(result.valid, moves)
    const from = placements[path.at(-1)]
    const to = placements[holding(0)]
    for (let i = 0; i < 12; i++) assert.equal(result.state[to[i]], state[from[i]], `${moves} ${i}`)
    assert.ok(engine.rotations(state).includes(result.state), moves)
  }
})
