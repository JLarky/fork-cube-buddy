import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'
globalThis.localStorage = { language: 'en' }
const load = async name => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { slipWords } = await load('learn/slip-words')
const { slips } = await load('learn/big-slips')
const { turnBig } = await load('big-moves')

test('every correction reaches the requested state or restarts the step', () => {
  for (const n of [5, 7]) {
    const state = Array.from({length: 6*n*n}, (_, i) => String.fromCharCode(i)).join('')
    for (const face of 'URFDLB') for (const width of ['', 'w', ...(n === 7 ? ['3'] : [])]) for (const tail of ['', "'", '2']) {
      const expected = width === '3' ? '3' + face + 'w' + tail : face + width + tail
      for (const slip of slips(n, expected)) {
        const text = slipWords(slip, n, expected)
        const correction = text.match(/\(([0-9]*[URFDLB]w?['2]?)\)/)?.[1]
        assert.ok(correction, `${expected} ${slip.move}: ${text}`)
        const result = turnBig(state, slip.move, correction)
        assert.equal(result, /step again/.test(text) ? state : turnBig(state, expected), `${expected} ${slip.move}: ${text}`)
      }
    }
  }
})
