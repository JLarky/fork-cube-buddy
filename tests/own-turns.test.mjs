import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const { candidates, match } = (await runnerImport('./src/learn/own-turns.ts', { configFile: false })).module
const { turnBig } = (await runnerImport('./src/big-moves.ts', { configFile: false })).module
const faces = 'URFDLB'
function randomState(n) {
  let seed = 1234567
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  return Array.from({ length: 6 * n * n }, () => faces[Math.floor(random() * 6)]).join('')
}
function readings(state, n) {
  return [0, 1, 2, 3, 4, 5].map((face, i) => {
    const colors = [...state.slice(face * n * n, (face + 1) * n * n)]
    for (let k = 0; k < Math.floor(colors.length * .05); k++) colors[k] = faces[(faces.indexOf(colors[k]) + 1) % 6]
    return { at: i * 100, colors }
  })
}
for (const [n, moves] of [[7, ['4Rw', 'U2', "4Rw'"]], [5, ["Rw'", 'F2', 'Rw']]]) {
  test(`${n}x${n} recognizes an open-turn-close`, () => {
    const state = randomState(n), target = turnBig(state, ...moves)
    const options = candidates(n, state)
    assert.ok(options.some(c => c.state === target))
    const result = match(options, [...readings(target, n), { at: 650, colors: '?'.repeat(n * n) }])
    assert.equal(result?.state, target)
  })
}
test('indistinguishable sides do not select a state', () => {
  const n = 5, state = 'U'.repeat(6 * n * n)
  assert.equal(match([{ moves: ['R'], state }, { moves: ['U'], state: 'U'.repeat(5 * n * n) + 'R'.repeat(n * n) }], readings(state, n)), undefined)
})
