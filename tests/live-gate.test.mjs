import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'

const {
  module: { LiveGate },
} = await runnerImport('./src/live-gate.ts', { configFile: false })
const view = (move, strong = true) => ({ move, strong, faces: strong ? 3 : 2 })
function hold(gate, move, at, frames, strong = true) {
  for (let i = 0; i < frames; i++) gate.read(view(move, strong), at + i * 100)
  return gate.phase
}

test('requires fresh consecutive evidence and latches exactly once', () => {
  const gate = new LiveGate('R', false, 500)
  assert.equal(hold(gate, 'R', 600, 5), 'start')
  assert.equal(hold(gate, '', 1200, 4, false), 'ready')
  assert.equal(hold(gate, 'R', 1600, 3), 'ready')
  assert.equal(hold(gate, null, 1900, 1), 'ready')
  assert.equal(hold(gate, 'R', 2000, 2), 'ready')
  assert.equal(hold(gate, 'R', 2500, 1), 'ready')
  assert.equal(hold(gate, 'R', 2200, 4), 'ready')
  assert.equal(hold(gate, 'R', 2600, 3, false), 'advance')
  assert.equal(gate.read(view('R'), 3000), false)
  const next = new LiveGate('R', false, 3000, true)
  assert.equal(hold(next, 'R', 2600, 5), 'ready')
  assert.equal(hold(next, '', 3100, 8), 'ready')
})

test('both quarters of a double are progress, not errors', () => {
  for (const move of ['U', "U'"]) {
    const gate = new LiveGate('U2', false, 0, true)
    assert.equal(hold(gate, move, 100, 6), 'ready')
    assert.equal(hold(gate, move, 700, 6), 'half')
    assert.equal(gate.observed, move)
    assert.equal(hold(gate, 'U2', 1300, 4), 'advance')
  }
})

test('corrections need a sustained strong view and a verified return before rearming', () => {
  const gate = new LiveGate('D', false, 0, true)
  assert.equal(hold(gate, "D'", 100, 20, false), 'ready')
  assert.equal(hold(gate, 'B', 2100, 10), 'ready')
  assert.equal(hold(gate, 'B', 3100, 2), 'undo')
  assert.equal(gate.observed, 'B')
  assert.equal(hold(gate, 'D', 3300, 8), 'undo')
  assert.equal(hold(gate, '', 4100, 6), 'ready')
  assert.equal(gate.observed, undefined)
  assert.equal(hold(gate, 'D', 4700, 4), 'advance')
})

test('after loss or on the last turn, uncorroborated weak matches never auto-advance', () => {
  for (const final of [true, false]) {
    const gate = new LiveGate('F', final, 0, true)
    if (!final) hold(gate, null, 100, 20)
    const time = final ? 100 : 2100
    assert.equal(hold(gate, 'F', time, 18, false), 'ready')
    assert.equal(hold(gate, 'F', time + 1800, 6), 'advance')
  }
})

test('brief blank frames do not count as evidence or lose an otherwise clear turn', () => {
  const gate = new LiveGate('R', false, 0)
  assert.equal(hold(gate, '', 100, 2, false), 'ready')
  hold(gate, 'R', 300, 2)
  assert.equal(gate.read({ move: null, strong: false, faces: 0 }, 500), false)
  assert.equal(hold(gate, 'R', 600, 1), 'ready')
  assert.equal(hold(gate, 'R', 700, 1), 'advance')
})

test('catch up on a missed start or a covered turn, only for the expected result', () => {
  const early = new LiveGate('R2', false, 0)
  assert.equal(hold(early, 'R', 100, 12), 'start')
  assert.equal(hold(early, 'L', 1300, 15), 'start')
  assert.equal(hold(early, 'R2', 2800, 5), 'start')
  assert.equal(hold(early, 'R2', 3300, 1), 'advance')
  for (const anchored of [false, true]) {
    const gate = new LiveGate('U', false, 0, anchored)
    const result = { move: 'U', faces: 2, strong: false, corroborated: true }
    for (let i = 0; i < 10; i++) gate.read({ ...result, faces: 1 }, 2000 + i * 100)
    assert.equal(gate.phase, anchored ? 'ready' : 'start')
    for (let i = 0; i < 6; i++) gate.read(result, 3000 + i * 100)
    assert.equal(gate.phase, 'advance')
  }
  const final = new LiveGate('U', true, 0)
  for (let i = 0; i < 15; i++)
    final.read({ move: 'U', faces: 2, strong: false, corroborated: true }, 100 + i * 100)
  assert.equal(final.phase, 'start')
})

test('a briefly weaker reading pauses a recovery check but is not a vote or a final confirmation', () => {
  for (const final of [false, true]) {
    const gate = new LiveGate('D', final, 0)
    hold(gate, 'D', 100, 1)
    assert.equal(gate.checking, false)
    hold(gate, 'D', 200, 2)
    assert.equal(gate.checking, true)
    const progress = gate.progress
    assert.equal(gate.read(view('D', false), 400), false)
    assert.equal(gate.checking, !final)
    assert.equal(gate.progress, progress)
    assert.equal(hold(gate, 'D', 500, 1), 'start')
    assert.equal(hold(gate, 'D', 600, 1), final ? 'start' : 'advance')
  }
})
