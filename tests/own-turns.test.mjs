import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const load = async (file) => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { recognize } = await load('learn/own-turns')
const { turnBig } = await load('big-moves')
const { grids, steady } = await load('learn/big-visibility')

function match(state, readings) {
  const search = recognize(state, readings)
  for (;;) {
    const result = search.next()
    if (result.done) return result.value
  }
}

for (const n of [5, 7]) {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const k = n * n
  function readings(target, sides = 'URFDLB') {
    return [...sides].flatMap((f) => {
      const offset = 'URFDLB'.indexOf(f) * k
      const rolls = grids([...target.slice(offset, offset + k)])
      return [0, 100].map((at, i) => ({ at, colors: rolls[i] }))
    })
  }
  const trick = n === 7 ? ['4Rw', 'U2', "4Rw'"] : ["Rw'", 'F2', 'Rw']
  for (const moves of [trick, ["Dw'", ...trick], ['F'], ['F', 'Dw'], ['U', 'Rw', n === 7 ? '4Uw' : 'Uw', "Rw'"]]) {
    test(`${n}x${n} recognizes ${moves.join(' ')} despite a bad side`, () => {
      const target = steady(turnBig(state, ...moves), state)
      const views = readings(target)
      views[0].colors[0] = '?'
      const result = match(state, [...views, { at: 200, colors: 'B'.repeat(k) }])
      assert.equal(result?.state, target)
      assert.equal(steady(turnBig(state, ...result.moves), state), target)
    })
  }
  test(`${n}x${n} needs independent pictures and visible differences`, () => {
    const target = turnBig(state, 'R')
    assert.equal(
      match(
        state,
        readings(target).filter((r) => !r.at),
      ),
      undefined,
    )
    assert.equal(match(state, readings(target, 'R')), undefined)
    assert.equal(match(state, readings(state)), undefined)
    assert.equal(
      match(
        state,
        readings(target).map((r) => ({ ...r, at: r.at * 10 })),
      ),
      undefined,
    )
  })
  if (n === 7)
    test('a hidden fourth turn can leave the same top', () => {
      const target = turnBig(state, ...trick)
      const other = steady(turnBig(state, '3Lw', 'F2', "4Rw'", 'F2'), state)
      assert.notEqual(other, target)
      assert.ok(grids([...other.slice(0, k)]).some((g) => g.join('') === target.slice(0, k)))
      assert.equal(match(state, readings(target, 'U')), undefined)
    })
}
