import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers, whole } = await load('learn/centers')
const { slideWords } = await load('learn/center-words')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')
const { goes } = await load('learn/grips')

for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  test(n + 'x' + n + ' skips solved centers and inserts a ready line in one turn', () => {
    assert.deepEqual(centers(solved, n).moves, [])
    for (const move of n === 5 ? ["Rw'", 'Lw', 'Rw'] : ["Rw'", 'Lw', 'Rw', "3Rw'", '3Lw']) {
      const { moves, steps, result } = centers(turnBig(solved, move), n)
      assert.equal(moves.length, 1)
      assert.equal(steps[0].goal, 'direct')
      assert.equal(result, solved)
    }
    const sideways = centers(turnBig(solved, "Rw'", 'F'), n)
    assert.equal(sideways.moves.length, 2)
    assert.equal(sideways.result, solved)
  })

  test(n + 'x' + n + ' keeps white on top between rounds and protects it through yellow', () => {
    let seed = 57, slides = 0, left = 0, right = 0
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
    for (let k = 0; k < 16; k++) {
      const plan = centers(turnBig(solved, ...randomTurns(n, 65, random)), n)
      const { moves, steps, states, white } = plan
      assert.equal(plan.hold[0], 'U')
      assert.ok(whole(states[white]).includes('U'))
      assert.equal(steps[white].center, 'D')
      for (const [i, step] of steps.entries()) {
        if (!'UD'.includes(step.center)) break
        if (step.first && step.goal !== 'grip') {
          assert.equal(states[i][n * n >> 1], step.center)
          if (i > white) {
            assert.equal(states[i][3 * n * n + (n * n >> 1)], 'U')
            assert.ok(whole(states[i]).includes('U'))
          }
        }
        if (i < white) {
          if (moves[i].includes('L')) left++
          if (moves[i].includes('R')) right++
          if (step.goal === 'grip') assert.match(moves[i], /^y/)
        }
        if (step.slide !== 1) continue
        slides++
        assert.equal(steps[i + 1].slide, 2)
        assert.equal(slideWords(plan, i).title, slideWords(plan, i + 1).title)
        const map = goes(n, moves[i], moves[i + 1])
        assert.ok(step.focus.every(s => map[s] !== s))
        assert.equal(states[i].slice(0, n * n), states[i + 2].slice(0, n * n))
      }
    }
    assert.ok(slides)
    assert.ok(left * 3 < right)
  })
}
