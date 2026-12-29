import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { countLayerTurns, isLayerTurn } = await load('learn/turns-left')
const { centers } = await load('learn/centers')
const { isGrip } = await load('learn/center-words')
const { randomTurns } = await load('shuffle')
const { turnBig } = await load('big-moves')

const plain = n => [...'URFDLB'].map(f => f.repeat(n * n)).join('')
const generator = seed => () => (seed = (seed * 48271) % 2147483647) / 2147483647

test('counts only layer turns and skips Find and whole-cube rotations', () => {
  const moves = ['', 'x', 'y2', "z'", 'U2', '3Rw', "Lw'", '', 'x y', 'F', '']
  assert.deepEqual(moves.map(isLayerTurn), [false, false, false, false, true, true, true, false, false, true, false])
  assert.equal(countLayerTurns(moves), 4)
  assert.equal(countLayerTurns(moves, 4), 4)
  assert.equal(countLayerTurns(moves, 5), 3)
  assert.equal(countLayerTurns(moves, 6), 2)
  assert.equal(countLayerTurns(moves, 9), 1)
  assert.equal(countLayerTurns(moves, 10), 0)
  // Skipping by predicate also excludes labeled grip steps.
  assert.equal(countLayerTurns(['U', 'R', 'F'], 0, i => i === 1), 2)
})

test('wording in English and German', async () => {
  globalThis.localStorage = { language: 'en' }
  const en = (await load('learn/turns-left')).turnsLeftText
  assert.equal(en(74, false), '74 turns')
  assert.equal(en(1, false), '1 turn')
  assert.equal(en(62, true), '62 turns left')
  assert.equal(en(1, true), '1 turn left')
  assert.equal(en(0, false), '')
  assert.equal(en(0, true), '')
  globalThis.localStorage = { language: 'de' }
  const de = (await load('learn/turns-left')).turnsLeftText
  assert.equal(de(74, false), '74 Züge')
  assert.equal(de(1, false), '1 Zug')
  assert.equal(de(62, true), 'noch 62 Züge')
  assert.equal(de(1, true), 'noch 1 Zug')
  assert.equal(de(0, false), '')
  assert.equal(de(0, true), '')
  globalThis.localStorage = { language: 'en' }
})

for (const n of [5, 7]) {
  test(`${n}x${n} turns left drops by exactly 1 per layer turn and reaches 0 at the end`, () => {
    const random = generator(123 + n)
    for (let k = 0; k < 5; k++) {
      const start = turnBig(plain(n), ...randomTurns(n, n === 5 ? 40 : 60, random))
      const { moves, steps } = centers(start, n)
      const skip = i => isGrip(steps[i])
      const total = countLayerTurns(moves, 0, skip)
      assert.ok(total > 0)
      let prev = total
      for (let i = 0; i < moves.length; i++) {
        const left = countLayerTurns(moves, i, skip)
        assert.equal(left, prev, `index ${i} changed before turning`)
        const after = countLayerTurns(moves, i + 1, skip)
        const layer = !isGrip(steps[i]) && isLayerTurn(moves[i])
        assert.equal(after, prev - (layer ? 1 : 0), `index ${i} move ${moves[i]}`)
        prev = after
      }
      assert.equal(prev, 0)
    }
  })
}
