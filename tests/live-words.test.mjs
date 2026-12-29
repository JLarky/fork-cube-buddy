import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

globalThis.localStorage = { language: 'en' }
globalThis.document ??= { documentElement: {} }
const { module: { liveWords } } = await runnerImport('./src/learn/live-words.ts', { configFile: false })
const solved = n => [...'URFDLB'].map(f => f.repeat(n * n)).join('')
const say = (facts, n = 3) => liveWords({ failed: false, goal: 'UF', screen: { state: solved(n), hold: 'UF', phase: 'turn', move: 'R' }, ...facts })

test('every size has the same words for the same status', () => {
  for (const status of ['camera', 'tilt', 'watching', 'checking', 'got', 'lost', 'baseline', 'hold', 'confirm', 'done', 'back']) {
    assert.ok(say({ status }))
    assert.equal(say({ status }, 5), say({ status }))
    assert.equal(say({ status }, 7), say({ status }))
  }
  assert.equal(say({ status: 'hold' }), 'Turn the whole cube: white on top, green facing you.')
})

test('the more important message comes first', () => {
  const all = { status: 'watching', failed: true, notice: 'Cube updated.', unknown: true, needsHold: true, trouble: 'Lay it flat.', help: 'Hold it still.' }
  const order = [[/No camera/], [/Cube updated/, 'failed'], [/don’t match/, 'notice'], [/White on top, green in front/, 'unknown'],
    [/Lay it flat/, 'needsHold'], [/Hold it still/, 'trouble'], [/Watching/, 'help']]
  for (const [words, gone] of order) {
    if (gone) delete all[gone]
    assert.match(say(all), words)
  }
  assert.equal(say({ status: 'lost', help: 'Hold it still.', trouble: 'Lay it flat.' }), 'Hold it still.')
})

test('done says what is done', () => {
  assert.match(say({ status: 'done' }), /solved the cube/)
  const [a, ...rest] = solved(5)
  assert.equal(say({ status: 'done', screen: { state: rest.join('') + a, hold: 'UF', phase: 'done' } }), 'All done!')
})
