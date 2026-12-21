import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

// How many turns the centers and edges of a big cube take, with the real search,
// and what that says about cubes whose colors look well mixed.
globalThis.localStorage = { language: 'en' }
globalThis.document = { createElementNS: () => ({ setAttribute() {}, append() {}, appendChild() {} }) }
const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { countBig } = await load('./src/big-search.ts')
const { gradeBig } = await load('./src/big-grade.ts')
const { traceBig, turnBig, isSolved } = await load('./src/big-moves.ts')
const { mixBig, randomTurns, limitsBig } = await load('./src/shuffle.ts')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const solved = (n) => [...'URFDLB'].map((f) => f.repeat(n * n)).join('')

// The real worker code in this thread, one worker after another. Terminated
// ones stop at their next message.
globalThis.fetch = async () => new Response(wasm)
const scope = (globalThis.self = {})
await load('./src/big-search-worker.ts')
const alive = new Set()
let queue = Promise.resolve()
let silent = false
globalThis.Worker = class {
  constructor() {
    alive.add(this)
  }
  postMessage(state) {
    if (silent) return
    queue = queue.then(async () => {
      scope.postMessage = (data) => {
        if (!alive.has(this)) throw Error('terminated')
        this.onmessage({ data })
      }
      if (alive.has(this)) await scope.onmessage({ data: state }).catch(() => {})
    })
  }
  terminate() {
    alive.delete(this)
  }
}
const count = (state) => new Promise((done) => countBig(state, Math.sqrt(state.length / 6), (turns, route) => done({ turns, route })))

// A real 7x7, ten turns of layers from solved.
const real =
  'DLDLLULBUBUBFBDLDLLULBUBUBFBDLDLLULBUBUBFBDLDLLULBRBRBRBURURURUBRBRBRBURURURUBRBRBRBURURURUBRBRBRBLULUURUBFBFFDFLULUURUBFBFFDFLULUURUBFBFFDFLULUURUURURRDRFDFDFBFURURRDRFDFDFBFURURRDRFDFDFBFURURRDRFDFDFDFLLLLLLLFDFDFDFLLLLLLLFDFDFDFLLLLLLLFDFDFDFDLDDRDRBUBBFBFDLDDRDRBUBBFBFDLDDRDRBUBBFBFDLDDRDR'

test('a striped 7x7 is only a few turns from solved', async () => {
  const { turns } = await count(real)
  assert.ok(turns <= 5, `${turns} turns`)
  assert.equal(gradeBig(real, 7).grade, 'almost')
  assert.equal(mixBig(real, 7).grade, 'almost')
  const { grade, details } = mixBig(real, 7, turns)
  assert.equal(grade, 'poor')
  assert.match(details.at(-1), /^Turns for centers and edges: <b>about \d<\/b> \(40 or more\)$/)
  assert.equal(alive.size, 0)
})

for (const [n, moves] of [[5, '2R 4R 2F2 4F2 2U2 4U2'], [7, "3F' 5F' 3U 5U 2F2 6F2 2R' 4R' 6R' x"]])
  test(`stripes on a ${n}x${n} can fool the colors, but not the count`, async () => {
    const state = turnBig(solved(n), ...moves.split(' '))
    assert.equal(gradeBig(state, n).grade, 'well')
    const { turns } = await count(state)
    assert.ok(turns < limitsBig.well / 2, `${turns} turns`)
    assert.equal(mixBig(state, n, turns).grade, 'poor')
  })

test('a random 5x5 is well scrambled, and the count has a way to solve it', async () => {
  let seed = 11
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const state = turnBig(solved(5), ...randomTurns(5, 60, random))
  const { turns, route } = await count(state)
  assert.ok(turns >= limitsBig.well, `${turns} turns`)
  assert.equal(mixBig(state, 5, turns).grade, 'well')
  assert.ok(isSolved(traceBig(state, route.stages.flatMap((stage) => stage.moves)).at(-1)))
  assert.equal(route.stages.filter((s) => s.kind === 'reduce').flatMap((s) => s.moves).length, turns)
})

test('a count that fails, takes too long or is cancelled never keeps us waiting', async (t) => {
  assert.equal((await count('U'.repeat(150))).turns, null)
  assert.equal((await count('U'.repeat(294))).turns, null)
  assert.equal(alive.size, 0)
  silent = true
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const found = []
  countBig(real, 7, (turns) => found.push(turns))
  assert.equal(alive.size, 2)
  t.mock.timers.tick(60_000)
  assert.deepEqual(found, [null])
  assert.equal(alive.size, 0)
  const cancel = countBig(real, 7, (turns) => found.push(turns))
  cancel()
  assert.equal(alive.size, 0)
  t.mock.timers.tick(600_000)
  assert.equal(found.length, 1)
})

test('the grade waits for the count, unless the colors rule it out', () => {
  const start = turnBig(solved(5), ...'2R 4R 2F2 4F2 2U2 4U2'.split(' '))
  const waiting = mixBig(start, 5)
  assert.equal(waiting.grade, undefined)
  assert.equal(waiting.details.length, 4)
  assert.equal(waiting.details.at(-1), 'Turns for centers and edges: …')
  // Without a count the colors decide, and the line is left out.
  assert.equal(mixBig(start, 5, null).grade, 'well')
  assert.equal(mixBig(start, 5, null).details.length, 3)
  assert.equal(mixBig(start, 5, 30).grade, 'almost')
  // A count never makes a grade better.
  assert.equal(mixBig(turnBig(solved(5), 'Rw'), 5, 50).grade, gradeBig(turnBig(solved(5), 'Rw'), 5).grade)
  assert.equal(mixBig(solved(5), 5).grade, 'solved')
  assert.equal(mixBig(solved(5), 5).details.length, 3)
})
