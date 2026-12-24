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

  test(`${n}x${n} joins short runs on the front before lifting the whole line`, () => {
    const start = turnBig(solved, "Rw'", ...(n === 5 ? ['Dw'] : ['Dw', '3Dw']))
    const { steps, states } = whiteCenter(start, n)
    assert.deepEqual(steps.map(s => s.goal), [...(n === 5 ? [] : ['extend']), 'finish', 'insert'])
    assert.deepEqual(steps.map(s => s.focus.length), [...(n === 5 ? [] : [n - 3]), n - 2, n - 2])
    const front = columns.at(-1).map(s => s + 2 * n * n)
    if (n === 7) assert.equal(front.filter(white(states[1])).length, n - 3)
    assert.ok(front.every(white(states.at(-2))))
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
        const top = marks => marks.filter(s => s < n * n).length
        const delta = top(first.marks[i + 1]) - top(first.marks[i])
        const words = purpose(first, i)
        if (delta < 0) assert.match(words, /away from the top/)
        if (delta > 0) assert.doesNotMatch(words, /away from the top/)
      }
      lengths.push(moves.length)
      assert.equal(steps.length, moves.length)
      assert.ok(columns.flat().every(white(result)))
      assert.equal(turnBig(result, ...first.rotation), states.at(-1))
      const made = state => Math.max(...[columns, rows].map(set => set.filter(line => line.every(white(state))).length))
      let done = 1
      for (const [i, { column, target, focus, goal, side }] of steps.entries()) {
        assert.doesNotMatch(moves[i], /^\d[URFDLB](?!w)/, `cube ${k}, an inner layer alone`)
        assert.doesNotMatch(moves[i], /B/, `cube ${k}, a turn at the back`)
        const before = states[i], after = states[i + 1]
        assert.equal(after, turnBig(before, moves[i]))
        assert.ok(focus.length && focus.every(white(before)))
        if (goal === 'first') continue
        assert.ok(made(after) >= done, `cube ${k}, broke a line on turn ${i}`)
        assert.ok(target.every(s => s < n * n) && target.length === n - 2)
        if (['pair', 'gap', 'extend', 'finish'].includes(goal)) joins.push('FR'.includes('URFDLB'[side]))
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
    t.diagnostic(`${joins.length} joins, ${(seen * 100).toFixed(2)}% in front or on the right. ${hidden} of ${inserts} lines go up from a hidden side`)
    lengths.sort((a, b) => a - b)
    t.diagnostic(`Turns (one step each): mean ${lengths.reduce((a, b) => a + b) / lengths.length}, p95 ${lengths[949]}, max ${lengths.at(-1)}`)
  })
}


test('first line explains pieces leaving the top', () => {
  const n = 7
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const state = turnBig(solved, ..."B F2 Uw' Lw Fw U' L2 3Rw Fw' L Fw' Uw' 3Rw2".split(' '))
  const { first } = whiteCenter(state, n)
  assert.equal(first.moves[0], "3Fw'")
  assert.match(purpose(first, 0), /away from the top/)
})
