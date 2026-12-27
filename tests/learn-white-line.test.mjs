import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { centers } = await load('learn/centers')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

// Both directions count. A completed outer line doesn't make the
// adjacent lines optional, even if they have fewer pieces in place.
for (const n of [5, 7]) {
  const solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  const h = n >> 1, inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const column = inner.map(r => r * n + h), row = inner.map(c => h * n + c)
  const distance = line => Math.min(...line.map(s => Math.abs(s % n - h) + Math.abs(Math.floor(s % (n * n) / n) - h)))

  test(n + 'x' + n + ' starts with the middle, then fills both sides from the inside out', () => {
    let seed = 21
    const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
    for (let k = 0; k < 14; k++) {
      const start = turnBig(solved, ...randomTurns(n, 60, random))
      const { steps, states } = centers(start, n)
      const first = steps.find(s => s.goal === 'find')
      assert.equal(first.center, 'U')
      if (![row, column].some(line => line.every(s => states[0][s] === 'U'))) {
        assert.ok(first.middle)
        assert.equal(first.focus.length, n - 3)
        assert.ok(!first.focus.includes(n * n >> 1))
      }
      for (const [i, step] of steps.entries()) {
        if (!step.finished || step.partner) continue
        const dist = distance(step.target)
        assert.equal(step.middle, dist === 0)
        const vertical = Math.abs(step.target[1] - step.target[0]) === n
        const line = vertical ? column : row, offset = step.front ? 2 * n * n : 0
        for (let d = 1 - dist; d < dist; d++) {
          assert.ok(line.every(s => states[i + 1][offset + s + d * (vertical ? 1 : n)] === step.center))
        }
      }
    }
  })

  test(n + 'x' + n + ' counts a completed row or column straight away', () => {
    for (const turn of ['Rw', 'Fw']) {
      const start = turnBig(solved, turn, 'U', 'Uw', 'F', "Uw'", 'R', 'Uw')
      const { steps } = centers(start, n)
      const first = steps.find(s => s.goal === 'find')
      assert.ok(first && first.part > 1)
      assert.equal(first.middle, false)
    }
  })
}
