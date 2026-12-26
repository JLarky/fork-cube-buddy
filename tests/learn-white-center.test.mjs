import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { whiteCenter } = await load('learn/white-center')
const { purpose } = await load('learn/white-purpose')
const { checkable, rivals, steady } = await load('learn/big-visibility')
const { randomTurns } = await load('shuffle')
const { turnBig, inverseOf } = await load('big-moves')

const layers = move => move.replace(/['2]$/, '')
for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const columns = inner.map(c => inner.map(r => r * n + c))
  const rows = inner.map(r => inner.map(c => r * n + c))
  const white = state => s => state[s] === 'U'

  test(`${n}x${n} keeps a finished center and inserts a ready line in one turn`, () => {
    assert.deepEqual(whiteCenter(solved, n).moves, [])
    for (const move of n === 5 ? ["Rw'", 'Lw'] : ["Rw'", 'Lw', "3Rw'", '3Lw']) {
      // The right hand can do all of them, if the cube is turned around first.
      const { moves, steps, result } = whiteCenter(turnBig(solved, move), n)
      assert.match(moves.join(' '), /^3?Rw'?$/)
      assert.ok(['insert', 'direct'].includes(steps[0].goal))
      assert.equal(result, solved)
    }
    // One turn also gets it from the back.
    const behind = whiteCenter(turnBig(solved, 'Rw'), n)
    assert.deepEqual(behind.moves, ["Rw'"])
    assert.ok(['insert', 'direct'].includes(behind.steps[0].goal))
    assert.equal(behind.result, solved)
    const sideways = whiteCenter(turnBig(solved, "Rw'", 'F'), n)
    assert.equal(sideways.moves.length, 2)
    assert.equal(sideways.result, solved)
  })

  test(`${n}x${n} slides loose pieces to the line before lifting it`, () => {
    // Pieces of a line in front went to the sides with the layers below.
    const start = turnBig(solved, "Rw'", `${n - 1}Uw`, `${n - 2}Uw'`)
    const { states, moves } = whiteCenter(start, n)
    // The slide, or only its first half if nothing on top minds.
    assert.ok(moves.length <= 3 && moves.slice(0, -1).every(m => /Uw/.test(m)), moves.join(' '))
    assert.match(moves.at(-1), /^Rw'?$/)
    assert.ok(columns.at(-1).every(white(states.at(-1))))
  })

  test(`whole white center on 1,000 random ${n}x${n} cubes`, t => {
    let seed = 73
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const lengths = [], grips = [], sides = { L: 0, R: 0 }
    let joins = 0, front = 0, undone = 0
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
      lengths.push(moves.filter(m => m[0] !== 'y').length)
      for (const m of moves) if (/^\d?[LR]/.test(m)) sides[m.includes('L') ? 'L' : 'R']++
      assert.equal(steps.length, moves.length)
      assert.ok(columns.flat().every(white(result)))
      assert.deepEqual([...'URFDLB'].map((_, f) => result[f * n * n + (n * n >> 1)]).join(''), 'URFDLB')
      grips.push(moves.filter(m => m[0] === 'y').length)
      assert.equal([...states.at(-1)].sort().join(''), [...result].sort().join(''))
      // Lines of the white side, wherever it is.
      const made = state => {
        const at = [...'URFDLB'].findIndex((_, f) => state[f * n * n + (n * n >> 1)] === 'U') * n * n
        return Math.max(...[columns, rows].map(set => set.filter(line => line.every(s => state[at + s] === 'U')).length))
      }
      let done = 1
      for (const [i, { column, target, focus, goal, side, slide, trick }] of steps.entries()) {
        if (goal === 'grip') {
          assert.match(moves[i], /^y['2]?$/)
          if (i > 1 && moves[i] === inverseOf(moves[i - 2])) undone++
          assert.notEqual(steps[i + 1].goal, 'grip', `cube ${k}, two whole-cube turns in a row`)
          assert.equal(states[i + 1], turnBig(states[i], ...moves[i].split(' ')))
          assert.equal(states[i + 1][n * n >> 1], 'U', 'white stays on top')
          continue
        }
        assert.match(moves[i], slide ? /^([3-6]?Uw|U)['2]?$/ : trick ? /^([34]?[RL]w|[UF])['2]?$/ : /^(3?[RL]w|[3-6]?Uw|[RLUF])['2]?$/, `cube ${k}, an awkward turn`)
        assert.doesNotMatch(moves[i], /^\d[URFDLB](?!w)/, `cube ${k}, an inner layer alone`)
        assert.doesNotMatch(moves[i], /[BD]/, `cube ${k}, a turn at the back or bottom`)
        const before = states[i], after = states[i + 1]
        // Turns of the same layers are one turn, with nothing left to join.
        if (i) assert.notEqual(layers(moves[i]), layers(moves[i - 1]), `cube ${k}, turn ${i}, ${moves[i - 1]} and ${moves[i]}`)
        assert.equal(after, turnBig(before, moves[i]))
        assert.ok(focus.length && focus.every(white(before)))
        if (goal === 'first') continue
        // A trick opens the finished lines and closes them again.
        if (trick === 1) {
          assert.deepEqual(steps.slice(i, i + 3).map(s => s.trick), [1, 2, 3])
          assert.equal(moves[i + 2], inverseOf(moves[i]))
          if (moves[i + 1][0] === 'F') assert.match(moves[i], /Rw'$|Lw$/, 'the top comes down to the front')
        }
        if (!trick || trick === 3) assert.ok(made(after) >= done, `cube ${k}, broke a line on turn ${i}`)
        assert.equal(target.length, n - 2)
        if (!trick && ['pair', 'gap', 'extend', 'finish'].includes(goal)) {
          joins++
          if (side === 2) front++
        }
        if (slide === 1) {
          assert.equal(steps[i + 1].slide, 2)
          const layer = s => Math.floor(s % (n * n) / n) + 1
          const [deep, keep] = moves.slice(i, i + 2).map(m => m[1] === 'w' ? 2 : Number(m[0]) || 1)
          assert.ok(focus.every(s => s >= n * n && layer(s) <= deep && layer(s) > keep), 'only marks pieces that slide')
        }
        if (slide === 2) assert.equal(after.slice(0, n * n), states[i - 1].slice(0, n * n), 'a slide leaves the top alone')
        if (trick ? trick === 3 && ['insert', 'finish'].includes(goal) && column.every(white(after)) : goal === 'insert') {
          assert.ok(column.every(white(after)))
          done++
        }
        if (goal === 'insert' && (!trick || trick === 1)) {
          const top = Math.min(...focus)
          // If a line happens to be at the bottom or the back, one turn gets it from there.
          if (trick) assert.equal(Math.floor(top / n / n), 2, 'lines go up from the front')
          else assert.equal(Math.floor(top / n / n), moves[i].endsWith('2') ? 3 : /Rw'|Lw$/.test(moves[i]) ? 5 : 2)
          assert.deepEqual(focus.toSorted((a, b) => a - b), inner.map(r => top + (r - 1) * n))
        }
        if (k < 10) {
          const others = rivals(n, before, moves[i])
          assert.ok([...'UFRLBD'].some(face => checkable(face, before, steady(after, before), others)))
        }
      }
    }
    // Two whites may still meet elsewhere while another one is on its way.
    assert.ok(front > .99 * joins)
    t.diagnostic(`${joins} joins, ${(100 * front / joins).toFixed(1)}% in front. Whole-cube turns: mean ${grips.reduce((a, b) => a + b) / 1000}, max ${Math.max(...grips)}, ${undone} undone after one turn`)
    assert.ok(sides.L < sides.R / 3, 'the right hand does most of it')
    if (n === 7) assert.ok(lengths.reduce((a, b) => a + b) / 1000 < 42)
    lengths.sort((a, b) => a - b)
    t.diagnostic(`Turns: mean ${lengths.reduce((a, b) => a + b) / lengths.length}, p95 ${lengths[949]}, max ${lengths.at(-1)}`)
  })
}

// From a real cube: these two lines used to take 10 and 17 turns, many of them left.
test('later lines of a 7x7 with the right hand', () => {
  const { moves, steps } = whiteCenter('DLRDBLFRLBLDDLUDLUBURBBLUUUUBDLLDFLFLULDFRBDUUUUFRDUFDBUFUURRFLDUUUFFDDUFRDRDDRDLBDFFULFUBFBRRBLDLULBLBBDDDLDBFUBUDDRRFBDBFRLBDLLBFRLDRBBBFLUBBLBBRBRLFLRDURBBFRFDFRRUDURURDDDLLLBFBFDRRLFUUFUULRFDBLURURDLDBFDRBRULLDFRDLLLLFFRURFBDBRBDBRDDLFUUFBFRLURRFFFULFBRUBFUURRFFFUBBFRDLLUURDFRLLFBBLDBRUFBR', 7)
  for (const [part, most] of [[3, 8], [5, 10]]) {
    const line = moves.filter((m, i) => steps[i].part === part && steps[i].goal !== 'grip')
    assert.ok(line.length <= most, line.join(' '))
  }
  assert.ok(moves.length <= 30, moves.join(' '))
  assert.ok(moves.filter(m => /L/.test(m)).length <= 4, moves.join(' '))
})
