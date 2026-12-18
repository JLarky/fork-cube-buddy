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
  assert.ok(big.solvable(5) && !big.solvable(7))
})

test('a cancelled search stays silent', async () => {
  for (const [state, n] of [[apply(solved, ['Rw']), 5], ['U', 5]]) {
    const cancel = big.searchBig(state, n, { found: () => assert.fail('found'), progress: () => assert.fail('progress') })
    cancel()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    assert.equal(running, 0)
  }
})
