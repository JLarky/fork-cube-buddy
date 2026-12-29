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

test('any other turn, and one too many, can be turned back', () => {
  for (const move of ['Fw2', "R'", '2D']) {
    const back = turnBig(Array.from({ length: 150 }, (_, i) => String.fromCharCode(i)).join(''), move)
    for (const [kind, first] of [['other', 'different turn'], ['after', 'one turn too many']]) {
      const text = slipWords({ kind, move }, 5, 'U2')
      assert.match(text, new RegExp(first))
      assert.equal(/step again/.test(text), kind === 'other')
      assert.equal(turnBig(back, text.match(/\((.*)\)/)[1]), Array.from({ length: 150 }, (_, i) => String.fromCharCode(i)).join(''))
    }
  }
})

test('middle-slice undo names the right layer in both languages', async () => {
  localStorage.language = 'de'
  const { slipWords: german } = await load('learn/slip-words')
  localStorage.language = 'en'
  for (const [n, depth, en, de] of [[5, 3, 'third', 'dritte'], [7, 4, 'fourth', 'vierte']]) {
    const slip = { kind: 'after', move: depth + 'R' }
    assert.ok(slipWords(slip, n, 'U2').includes(`the ${en} layer from the right back (${depth}R')`))
    assert.ok(german(slip, n, 'U2').includes(`die ${de} Ebene von rechts zurück (${depth}R')`))
  }
})
