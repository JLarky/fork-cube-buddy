import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (file) => (await runnerImport(file, { configFile: false })).module
const { turnBig, traceBig, parse, inverseOf, isSolved } = await load('./src/big-moves.ts')
const { createEngine, faces } = await load('./src/engine.ts')
const small = await load('./src/moves.ts')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const fetch = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = fetch))

const solved = (n) => [...faces].map((f) => f.repeat(n * n)).join('')
// Every sticker gets a letter of its own, so a wrong one can't hide behind
// another of the same color. ASCII only: the engine works on bytes, so a
// state is sent as base-64 digits, one place at a time.
const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
const places = [(i) => digits[i % 64], (i) => digits[i >> 6]]
const all = (n) =>
  [...faces].flatMap((f) => {
    const layers = Array.from({ length: n }, (_, k) => k + 1)
    return [f, f + 'w', ...layers.flatMap((k) => [`${k}${f}`, `${k}${f}w`])]
  })

for (const n of [3, 4, 5, 7])
  test(`every ${n}x${n} turn matches the engine, sticker by sticker`, () => {
    for (const base of [...all(n), 'x', 'y', 'z'])
      for (const tail of ['', "'", '2'])
        for (const digit of places) {
          const state = Array.from({ length: 6 * n * n }, (_, i) => digit(i)).join('')
          assert.equal(turnBig(state, base + tail), engine.bigApply(state, base + tail), base + tail)
        }
  })

test('long mixes match the engine and undo', () => {
  for (const n of [5, 7]) {
    const moves = "Rw U 3Fw' L2 Dw B' 2R x y' 3U2 Bw2 z Lw' D 3R' F2 Uw".split(' ')
    const states = traceBig(solved(n), moves)
    assert.equal(states.length, moves.length + 1)
    assert.equal(states.at(-1), engine.bigApply(solved(n), moves.join(' ')))
    assert.ok(!isSolved(states.at(-1)))
    assert.equal(traceBig(states.at(-1), moves.map(inverseOf).reverse()).at(-1), solved(n))
  }
  assert.ok(isSolved(turnBig(solved(5), 'x')), 'solved in any grip')
})

test('a 3x3 turns like the 3x3 code', () => {
  const state = small.trace(solved(3), ['R', 'U2', "F'"]).at(-1)
  for (const [big, letter] of [['R', 'R'], ["Rw'", "r'"], ['Uw2', 'u2'], ['2L', 'M'], ['2D', 'E'], ['2F', 'S'], ['x', 'x'], ["z'", "z'"]])
    assert.equal(turnBig(state, big), small.trace(state, [letter]).at(-1), big)
})

test('moves a cube does not have are refused', () => {
  assert.deepEqual(parse("3Rw'", 5), { face: 'R', depths: [0, 1, 2], quarters: 3 })
  for (const move of ['', 'r', 'M', 'R3', '0R', '6R', '6Rw', '2x', 'xw', 'R w']) assert.equal(parse(move, 5), undefined, move)
  assert.throws(() => turnBig(solved(5), '6R'))
  assert.equal(engine.bigApply('UUU', 'R'), null)
})
