// node --test tests/learn-cross.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

// When does an edge go straight to the opposite side, with U2?
const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { createEngine } = await load('engine')
const { local, plan, turn, sides, holds } = await load('learn/method')
const { history, expected } = await load('learn/track')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

const after = (at, moves) => Object.fromEntries(sides.map((c) => [c, moves.reduce(turn, at[c])]))
const isDirect = (p) => p.part === 'out' && p.steps[1].move === 'D2'
// The rule before: up, U or U', back, and only then U2.
const slow = (p) => p && isDirect(p) ? { ...p, steps: p.steps.map((s, i) => i === 1 ? { ...s, move: 'D' } : s) } : p
function cross(at, hold, choose = (p) => p) {
  const moves = []
  let last, p, regrasps = 0, direct = 0
  while ((p = choose(plan(at, hold, last)))) {
    assert.ok(moves.length < 60, 'the cross comes to an end')
    if (p.hold !== hold) regrasps++
    if (isDirect(p)) direct++
    const turns = p.steps.map((s) => s.move)
    moves.push(...turns)
    at = after(at, turns)
    hold = p.hold
    last = p.center
  }
  assert.ok(sides.every((c) => at[c] === 'U' + c), 'the cross is solved')
  return { turns: moves.length, regrasps, direct }
}

const cube = {
  start: 'URRFULRLRBDFDRRBUFUUDLFBDRLLFURDBLFRFDBFLBBDFDULBBLUUD', before: [], hold: 'DB', step: 'cross',
  made: "F2 F' F F L' F' R' B R D' F2".split(' '),
}
const follow = (made) => history(engine, { ...cube, made: [...cube.made, ...made] }).at(-1)
const next = (here) => local(here.hold, here.undo?.move ?? expected(here.active))

test("the owner's cube: L' U2 L, then R2", () => {
  const { active } = follow([])
  assert.equal(active.plan.hold, 'DB')
  const moves = active.plan.steps.map((s) => s.move)
  assert.deepEqual(moves.map((m) => local('DB', m)), ["L'", 'U2', 'L'])
  assert.equal(next(follow(moves)), 'R2')
})

test('a part once begun keeps its turns: after each turn, half a turn, and a wrong turn', () => {
  const [up, over, back] = follow([]).active.plan.steps.map((s) => s.move)
  assert.equal(next(follow([up])), 'U2')
  assert.equal(next(follow([up, over[0]])), 'U')
  assert.equal(next(follow([up, over[0], over[0]])), 'L')
  assert.equal(next(follow([up, 'F', "F'"])), 'U2')
  assert.equal(next(follow([up, over[0], 'F', "F'"])), 'U')
  assert.equal(next(follow([up, over, 'F', "F'"])), 'L')
  assert.equal(next(follow([up, over, back])), 'R2')
})

test('no U2 where the rest of the cross would get longer', () => {
  const at = { F: 'LD', R: 'DF', B: 'RF', L: 'BR' }
  assert.equal(cross(at, 'DB').turns, 9)
})

test('thousands of random crosses: all solved, none longer, no more regrasps', (t) => {
  let seed = 2024
  const pick = (a) => a[Math.floor((seed = (seed * 16807) % 2147483647) / 2147483647 * a.length)]
  const count = 5000
  let shorter = 0, direct = 0, turns = 0, before = 0, regrasps = 0, held = 0
  for (let i = 0; i < count; i++) {
    const scramble = Array.from({ length: 25 }, () => pick('URFDLB') + pick(['', "'", '2']))
    const at = after(Object.fromEntries(sides.map((c) => [c, 'U' + c])), scramble)
    const hold = pick(holds)
    const now = cross(at, hold), old = cross(at, hold, slow)
    assert.ok(now.turns <= old.turns, `${now.turns} > ${old.turns}: ${JSON.stringify(at)} from ${hold}`)
    assert.ok(now.regrasps <= old.regrasps, `more regrasps: ${JSON.stringify(at)} from ${hold}`)
    if (now.turns < old.turns) shorter++
    if (now.direct) direct++
    turns += now.turns; before += old.turns; regrasps += now.regrasps; held += old.regrasps
  }
  assert.ok(shorter > count / 10)
  t.diagnostic(`${shorter} of ${count} shorter (${direct} use U2); turns ${(before / count).toFixed(2)} -> ${(turns / count).toFixed(2)}, regrasps ${(held / count).toFixed(2)} -> ${(regrasps / count).toFixed(2)}`)
})
