import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'
import { runnerImport } from 'vite'

const { module: big } = await runnerImport('./src/big-search.ts', { configFile: false })
const { module: cube } = await runnerImport('./src/engine.ts', { configFile: false })
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))

// 5x5 stickers the way the Rust code numbers them: turn rows and columns of
// plain points in space, so this checks the routes independently.
const normals = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] }
const spots = [...cube.faces].flatMap((face) =>
  Array.from({ length: 25 }, (_, i) => {
    const [r, c] = [2 - Math.floor(i / 5), (i % 5) - 2]
    const at = { U: [c, 2, -r], R: [2, r, -c], F: [c, r, 2], D: [c, -2, r], L: [-2, r, c], B: [-c, r, -2] }[face]
    return { at, normal: normals[face] }
  }),
)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const key = ({ at, normal }) => [...at, ...normal].map((x) => x + 0).join()
const index = new Map(spots.map((spot, i) => [key(spot), i]))
function apply(state, moves) {
  for (const move of moves) {
    const [, face, wide, times] = move.match(/^([URFDLB])(w?)(['2]?)$/)
    const axis = normals[face]
    // Clockwise about the axis, seen from outside.
    const turn = (v) => cross(v, axis).map((x, i) => x + axis[i] * dot(axis, v))
    for (let k = 0; k < { '': 1, 2: 2, "'": 3 }[times]; k++) {
      const next = [...state]
      spots.forEach(({ at, normal }, i) => {
        if (dot(at, axis) >= (wide ? 1 : 2)) next[index.get(key({ at: turn(at), normal: turn(normal) }))] = state[i]
      })
      state = next.join('')
    }
  }
  return state
}
const solved = [...cube.faces].map((face) => face.repeat(25)).join('')

// Run the real worker code in this thread, with a stand-in for the browser's
// Worker that counts what is left running.
let running = 0
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const scope = (globalThis.self = {})
await runnerImport('./src/big-search-worker.ts', { configFile: false })
globalThis.Worker = class {
  constructor() {
    running++
    this.live = true
  }
  postMessage(state) {
    scope.postMessage = (data) => setTimeout(() => this.live && this.onmessage({ data }))
    scope.onmessage({ data: state })
  }
  terminate() {
    if (this.live) running--
    this.live = false
  }
}
after(() => {
  globalThis.fetch = fetch
  delete globalThis.self
  delete globalThis.Worker
})

function search(state, n = 5) {
  return new Promise((resolve) => {
    const routes = []
    const progress = []
    big.searchBig(state, n, {
      progress: (p) => progress.push(p),
      found: (route, final) => {
        routes.push(route)
        if (final) resolve({ routes, progress })
      },
    })
  })
}

async function solve(state) {
  const { routes, progress } = await search(state)
  assert.equal(running, 0)
  assert.deepEqual(progress, [...progress].sort((a, b) => a - b))
  assert.ok(progress.every((p) => p >= 0 && p <= 1))
  const lengths = routes.map(({ stages }) => {
    const moves = stages.flatMap((stage) => stage.moves)
    assert.equal(apply(state, moves), solved)
    assert.deepEqual([...new Set(stages.map((s) => s.kind).slice(0, -1))], stages.length > 1 ? ['reduce'] : [])
    assert.equal(stages.at(-1).kind, 'finish')
    assert.ok(stages.at(-1).moves.every((move) => !move.includes('w')))
    return moves.length
  })
  assert.deepEqual(lengths, [...lengths].sort((a, b) => b - a), 'routes only get shorter')
  return lengths.at(-1)
}

test('a scramble', async () => {
  // A seeded generator keeps failures reproducible.
  let seed = 5
  const random = (n) => Math.floor((((seed = (seed * 16807) % 2147483647) - 1) / 2147483646) * n)
  const moves = Array.from({ length: 80 }, () => 'URFDLB'[random(6)] + ['', 'w'][random(2)] + ['', '2', "'"][random(3)])
  const length = await solve(apply(solved, moves))
  assert.ok(length < 76, `${length} turns`)
})

test('a real scanned cube', async () => {
  const state =
    'UFDDDUULLLRRUDRRRURLRRURDLUFDRUULDRDDRFFDDRLLDDRLLUULUFRRBBBLUFBBFFRBBFFRBBUUDRRDDDRRDDDUUDFUUUDFUUUFFBBBFFFDDLLLBFLLLBRLLLBRFFFLLFFFULURBFBBBBLBBBBDB'
  const length = await solve(state)
  assert.ok(length < 76, `${length} turns`)
})

test('cubes with little to do', async () => {
  assert.equal(await solve(solved), 0)
  assert.ok((await solve(apply(solved, ['Rw', 'U', "Fw'"]))) <= 3)
})

test('no route for a state that is no 5x5', async () => {
  const broken = `R${solved.slice(1)}`
  for (const [state, n] of [[broken, 5], ['?'.repeat(150), 5], ['U', 5], ['', 5], ['U'.repeat(294), 7]]) {
    assert.deepEqual((await search(state, n)).routes, [null])
    assert.equal(running, 0)
  }
  assert.ok(big.solvable(5) && big.solvable(7) && !big.solvable(6))
})

test('7x7 solutions replay with the player, including stripes and parity in each orbit', async () => {
  const { module: { turnBig } } = await runnerImport('./src/big-moves.ts', { configFile: false })
  const home = [...cube.faces].map(f => f.repeat(49)).join('')
  const check = async (state, exact) => {
    const { routes, progress } = await search(state, 7)
    assert.equal(running, 0)
    assert.deepEqual(progress, [...progress].sort((a, b) => a - b))
    assert.equal(progress.at(-1), 1)
    for (const { stages } of routes) {
      const turns = stages.flatMap(s => s.moves)
      assert.equal(turnBig(state, ...turns), home)
      if (exact !== undefined) assert.equal(turns.length, exact)
      assert.equal(stages.at(-1).kind, 'finish')
      assert.ok(stages.at(-1).moves.every(m => /^[URFDLB]['2]?$/.test(m)))
      assert.ok(stages.slice(0, -1).every(s => s.kind === 'reduce'))
    }
  }
  await check(home, 0)
  for (const m of ['U', 'Fw2', "3Bw'", '2R2', "3D'"]) await check(turnBig(home, m), 1)
  await check(turnBig(home, ..."3F' 5F' 3U 5U 2F2 6F2 2R' 4R' 6R' x".split(' ')))
  // Exchange two same-edge wings at both depths. Each pair looks flipped.
  const tiles = [...home]
  for (const x of [1, 2, 4, 5]) {
    tiles[42 + x] = 'F'
    tiles[98 + x] = 'U'
  }
  await check(tiles.join(''))
  // One swap in each oblique orbit. Equal-colour centres absorb odd parity.
  const centers = [...home]
  for (const i of [9, 11]) {
    centers[i] = 'R'
    centers[49 + i] = 'U'
  }
  await check(centers.join(''))
  centers[9] = 'U'
  assert.deepEqual((await search(centers.join(''), 7)).routes, [null])
})

test('a cancelled search stays silent', async () => {
  for (const [state, n] of [[apply(solved, ['Rw']), 5], ['U', 5]]) {
    const cancel = big.searchBig(state, n, { found: () => assert.fail('found'), progress: () => assert.fail('progress') })
    cancel()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.equal(running, 0)
  }
})
