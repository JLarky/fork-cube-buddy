import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { whiteCenter } = await load('learn/white-center')
const { purpose } = await load('learn/white-purpose')
const { checkable, rivals } = await load('learn/big-visibility')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const columns = inner.map(c => inner.map(r => r * n + c))
  const rows = inner.map(r => inner.map(c => r * n + c))
  const white = state => s => state[s] === 'U'

  test(`${n}x${n} keeps a finished center and inserts a ready line in one turn`, () => {
    assert.deepEqual(whiteCenter(solved, n).moves, [])
    for (const move of n === 5 ? ['Rw', 'Lw'] : ['Rw', 'Lw', '3Rw', '3Lw']) {
      const { steps, result } = whiteCenter(turnBig(solved, move), n)
      assert.deepEqual(steps.map(s => s.goal), ['insert'])
      assert.equal(result, solved)
    }
    const sideways = whiteCenter(turnBig(solved, "Rw'", 'F'), n)
    assert.deepEqual(sideways.steps.map(s => s.goal), ['upright', 'insert'])
  })

  test(`${n}x${n} joins short runs where we see them before lifting the whole line`, () => {
    const start = turnBig(solved, "Rw'", ...(n === 5 ? ['Dw'] : ['Dw', '3Dw']))
    const { steps, states } = whiteCenter(start, n)
    // White starts on the right while the line grows on top, and then goes up.
    assert.deepEqual(steps.map(s => s.goal), [...(n === 5 ? [] : ['extend']), 'finish', 'grip', 'insert'])
    assert.equal(states[0][n * n + (n * n >> 1)], 'U')
    const layers = steps.filter(s => s.goal !== 'grip')
    assert.deepEqual(layers.map(s => s.focus.length), [...(n === 5 ? [] : [n - 3]), n - 2, n - 2])
    assert.ok(columns.at(-1).every(white(states.at(-1))))
  })

  test(`whole white center on 1,000 random ${n}x${n} cubes`, t => {
    let seed = 73
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const lengths = [], joins = []
    let hidden = 0, inserts = 0
    for (let k = 0; k < 1000; k++) {
      const start = turnBig(solved, ...randomTurns(n, n === 5 ? 60 : 100, random))
      const { states, moves, steps, result, first } = whiteCenter(start, n)
      for (let i = 0; i < first.moves.length; i++) {
        if (first.moves[i][0] === 'y') continue
        const top = marks => marks.filter(s => s < n * n).length
        const delta = top(first.marks[i + 1]) - top(first.marks[i])
        const words = purpose(first, i)
        if (delta < 0) assert.match(words, /away from the top/)
        if (delta > 0) assert.doesNotMatch(words, /away from the top/)
      }
      lengths.push(moves.length)
      assert.equal(steps.length, moves.length)
      assert.ok(columns.flat().every(white(result)))
      assert.equal([...states.at(-1)].sort().join(''), [...result].sort().join(''))
      // Lines of the white side, wherever it is.
      const made = state => {
        const at = [...'URFDLB'].findIndex((_, f) => state[f * n * n + (n * n >> 1)] === 'U') * n * n
        return Math.max(...[columns, rows].map(set => set.filter(line => line.every(s => state[at + s] === 'U')).length))
      }
      let done = 1
      for (const [i, { column, target, focus, goal, side }] of steps.entries()) {
        if (goal === 'grip') {
          assert.match(moves[i], /^[xyz]/)
          assert.notEqual(steps[i + 1].goal, 'grip', `cube ${k}, two whole-cube turns in a row`)
          assert.equal(states[i + 1], turnBig(states[i], ...moves[i].split(' ')))
          assert.ok([0, 1].some(f => states[i + 1][f * n * n + (n * n >> 1)] === 'U'), 'white stays in sight')
          continue
        }
        assert.match(moves[i], /^(3?[RL]w|[RLUF])['2]?$/, `cube ${k}, an awkward turn`)
        assert.doesNotMatch(moves[i], /^\d[URFDLB](?!w)/, `cube ${k}, an inner layer alone`)
        assert.doesNotMatch(moves[i], /B/, `cube ${k}, a turn at the back`)
        const before = states[i], after = states[i + 1]
        assert.equal(after, turnBig(before, moves[i]))
        assert.ok(focus.length && focus.every(white(before)))
        if (goal === 'first') continue
        assert.ok(made(after) >= done, `cube ${k}, broke a line on turn ${i}`)
        assert.equal(target.length, n - 2)
        if (['pair', 'gap', 'extend', 'finish'].includes(goal)) joins.push('UFR'.includes('URFDLB'[side]))
        if (goal === 'insert') {
          assert.ok(column.every(white(after)))
          done++
          inserts++
          if (focus[0] >= 3 * n * n) hidden++
          const top = Math.min(...focus)
          assert.ok(top >= n * n)
          assert.deepEqual(focus.toSorted((a, b) => a - b), inner.map(r => top + (r - 1) * (focus.includes(top + n) ? n : 1)))
        }
        if (k < 10) {
          const others = rivals(n, before, moves[i])
          assert.ok([...'UFRLBD'].some(face => checkable(face, before, after, others)))
        }
      }
    }
    const seen = joins.filter(Boolean).length / joins.length
    // Two whites may still meet out of sight while another one is on its way.
    assert.ok(seen > .995)
    t.diagnostic(`${joins.length} joins, ${(seen * 100).toFixed(2)}% where we see them. ${hidden} of ${inserts} lines go up from a hidden side`)
    lengths.sort((a, b) => a - b)
    t.diagnostic(`Turns (one step each): mean ${lengths.reduce((a, b) => a + b) / lengths.length}, p95 ${lengths[949]}, max ${lengths.at(-1)}`)
  })
}
