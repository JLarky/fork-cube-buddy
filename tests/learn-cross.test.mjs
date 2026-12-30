import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

// When does an edge go straight to the opposite side, with U2?
const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { createEngine } = await load('engine')
const { local } = await load('learn/method')
const { history, expected } = await load('learn/track')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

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
