import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport(file, { configFile: false })).module
const { whiteLine } = await load('./src/learn/white-line.ts')
const { checkable, rivals, steady } = await load('./src/learn/big-visibility.ts')
const { randomTurns } = await load('./src/shuffle.ts')
const { turnBig } = await load('./src/big-moves.ts')

for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const middle = (n * n - 1) / 2
  const column = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + (n >> 1))

  test(`first white line on 1,000 random ${n}x${n} cubes`, t => {
    let seed = 73
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    let total = 0, max = 0, ms = 0, cold = 0, worst = 0
    for (let k = 0; k < 1000; k++) {
      const state = turnBig(solved, ...randomTurns(n, n === 5 ? 60 : 100, random))
      const before = performance.now()
      const { states, moves, marks, focus, hold, result } = whiteLine(state, n)
      const time = performance.now() - before
      if (!k) cold = time
      else worst = Math.max(worst, time)
      ms += time
      total += moves.length
      max = Math.max(max, moves.length)
      assert.equal(hold, 'U' + states[0][2 * n * n + middle])
      assert.ok(moves.every(m => /^(y|3?[RL]w|[RLUF]|[3-6]?Uw)['2]?$/.test(m)), moves.join(' '))
      for (const [i, at] of states.entries()) {
        assert.ok(marks[i].every(s => at[s] === 'U'))
        assert.equal(at[middle], 'U')
        if (i) {
          assert.equal(at, turnBig(states[i - 1], moves[i - 1]))
          if (moves[i - 1][0] === 'y') continue
          const others = rivals(n, states[i - 1], moves[i - 1])
          assert.ok(['U', 'F'].some(face => checkable(face, states[i - 1], steady(at, states[i - 1]), others)),
            `cube ${k}, turn ${i} needs a hidden side`)
          const onTop = s => s < n * n
          if (n === 5) assert.ok(marks[i].filter(onTop).length >= marks[i - 1].filter(onTop).length)
          assert.ok(focus[i - 1].length && focus[i - 1].every(s => marks[i - 1].includes(s)))
        }
      }
      assert.ok(column.every(s => states.at(-1)[s] === 'U'))
      const grip = { F: [], R: ['y'], B: ['y2'], L: ["y'"] }[hold[1]]
      assert.equal(states[0], turnBig(state, ...grip))
      assert.equal(states.at(-1), turnBig(result, ...grip, ...moves.filter(m => m[0] === 'y')))
    }
    t.diagnostic(`${total / 1000} mean, ${max} max turns. ${cold.toFixed(2)} ms cold, ${(ms / 1000).toFixed(3)} ms mean, ${worst.toFixed(2)} ms worst warm.`)
  })

  test(`a completed row or column on the ${n}x${n} counts immediately`, () => {
    for (const m of ['Rw', 'Fw']) {
      const state = turnBig(solved, m)
      const plan = whiteLine(state, n)
      assert.deepEqual(plan.moves, [])
      assert.equal(plan.result, state)
      assert.ok(column.every(s => plan.states[0][s] === 'U'))
    }
  })
}
