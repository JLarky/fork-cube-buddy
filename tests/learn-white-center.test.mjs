import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { whiteCenter } = await load('learn/white-center')
const { checkable, rivals } = await load('learn/big-visibility')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const columns = inner.map(c => inner.map(r => r * n + c))
  const white = state => s => state[s] === 'U'

  test(`${n}x${n} keeps a finished center and inserts a ready line in one turn`, () => {
    assert.deepEqual(whiteCenter(solved, n).moves, [])
    for (const move of n === 5 ? ['Rw', 'Lw'] : ['Rw', 'Lw', '3R', '3L']) {
      const { steps, result } = whiteCenter(turnBig(solved, move), n)
      assert.deepEqual(steps.map(s => s.goal), ['insert'])
      assert.equal(result, solved)
    }
    const sideways = whiteCenter(turnBig(solved, "Rw'", 'F'), n)
    assert.deepEqual(sideways.steps.map(s => s.goal), ['upright', 'insert'])
  })

  test(`${n}x${n} joins short runs on the front before lifting the whole line`, () => {
    const start = turnBig(solved, "Rw'", '2U', n === 5 ? 'Dw' : '3Dw')
    const { steps, states } = whiteCenter(start, n)
    assert.deepEqual(steps.map(s => s.goal), [n === 5 ? 'pair' : 'extend', 'finish', 'insert'])
    assert.deepEqual(steps.map(s => s.focus.length), [n - 3, n - 2, n - 2])
    const front = columns.at(-1).map(s => s + 2 * n * n)
    assert.equal(front.filter(white(states[1])).length, n - 3)
    assert.ok(front.every(white(states[2])))
    assert.ok(columns.at(-1).every(white(states[3])))
  })

  test(`whole white center on 1,000 random ${n}x${n} cubes`, t => {
    let seed = 73
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const lengths = []
    for (let k = 0; k < 1000; k++) {
      const start = turnBig(solved, ...randomTurns(n, n === 5 ? 60 : 100, random))
      const { states, moves, steps, result, first } = whiteCenter(start, n)
      lengths.push(moves.length)
      assert.equal(steps.length, moves.length)
      assert.ok(columns.flat().every(white(result)))
      assert.equal(turnBig(result, ...first.rotation), states.at(-1))
      for (const [i, { column, focus, goal }] of steps.entries()) {
        const before = states[i], after = states[i + 1]
        assert.equal(after, turnBig(before, moves[i]))
        assert.ok(focus.length && focus.every(white(before)))
        if (goal === 'first') continue
        for (const line of columns) {
          if (line.every(white(before))) assert.ok(line.every(white(after)), `cube ${k}, broke a line on turn ${i}`)
        }
        if (goal === 'insert') {
          assert.ok(column.every(white(after)))
          const top = Math.min(...focus)
          assert.ok(top >= n * n)
          assert.deepEqual(focus.toSorted((a, b) => a - b), inner.map(r => top + (r - 1) * n))
        }
        if (k < 10) {
          const others = rivals(n, before, moves[i])
          assert.ok([...'UFRLBD'].some(face => checkable(face, before, after, others)))
        }
      }
    }
    lengths.sort((a, b) => a - b)
    t.diagnostic(`Turns (one step each): mean ${lengths.reduce((a, b) => a + b) / lengths.length}, p95 ${lengths[949]}, max ${lengths.at(-1)}`)
  })
}
