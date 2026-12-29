import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { Euler, Quaternion, Vector3 } from 'three'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { facing } = await load('pose/box')
const { camera, project, sides, standard } = await load('pose/geometry')
const { readHold, HoldSetup, HoldTrouble, visibleHold } = await load('learn/hold-setup')

test('a clear learner view identifies an undo grip and a symmetric corner leaves it open', () => {
  for (const hold of ['UF', 'DR', 'BR']) assert.equal(visibleHold(standard(hold)), hold)
  assert.equal(visibleHold(new Quaternion().setFromEuler(new Euler(0, Math.PI / 4, 0))), undefined)
})

const rad = Math.PI / 180
function outline(pitch, yaw, depth = 6, x = 0) {
  const pose = { q: new Quaternion().setFromEuler(new Euler(pitch * rad, yaw * rad, 0)), t: new Vector3(x, 0, -depth) }
  return {
    score: .7,
    facing: sides.map(s => facing(pose, s.face)),
    sides: sides.filter(s => facing(pose, s.face) > .05).map(s =>
      [[-1,-1], [1,-1], [1,1], [-1,1]].map(([x, y]) => project(pose, s.at(x, y), camera(480)))),
  }
}

test('setup recognizes a corner from either side, including a top that has become F', () => {
  assert.equal(readHold(undefined, 7), undefined)
  assert.equal(readHold({ ...outline(24, 38), score: .2 }, 7), undefined)
  for (const n of [5, 7]) {
    for (const yaw of [-42, 38]) assert.equal(readHold(outline(26, yaw), n).help, 'good')
    assert.equal(readHold(outline(26, 19), n).help, 'corner')
    assert.equal(readHold(outline(52, 38), n).help, 'lower')
    assert.equal(readHold(outline(-27, 9), n).help, 'lower', 'D is below F when the top fills F')
    assert.equal(readHold(outline(26, 40, 15), n).help, 'closer')
    assert.equal(readHold(outline(26, 34, 6, 1.45), n).help, 'middle')
  }
  assert.equal(readHold(outline(26, 30), 5).help, 'good')
  assert.equal(readHold(outline(26, 30), 7).help, 'corner')
})

test('setup needs a second of good readings and resets after a gap or a poor hold', () => {
  const hold = new HoldSetup()
  for (const at of [0, 400, 800]) hold.read(at, 'good', true)
  assert.equal(hold.ready, false)
  hold.read(1000, 'good', true)
  assert.equal(hold.ready, true)
  hold.read(1100, 'lower', true)
  assert.equal(hold.ready, false)
  hold.read(1200, 'good', true)
  hold.read(2200, 'good', true)
  assert.equal(hold.ready, false)
})

test('colors come first and a steady correct hold can pass at a poor camera angle', () => {
  const hold = new HoldSetup()
  for (let at = 0; at <= 4500; at += 500) hold.read(at, 'good', false)
  assert.equal(hold.ready, false)
  for (let at = 5000; at < 9000; at += 500) hold.read(at, 'lower', true)
  assert.equal(hold.ready, false)
  hold.read(9000, 'lower', true)
  assert.equal(hold.ready, true)
})

test('camera height advice waits for several slow turns in a steep hold', () => {
  const trouble = new HoldTrouble()
  for (let at = 0; at <= 20000; at += 500) {
    trouble.read(at, at > 4000)
    if (at && at % 4000 === 0) trouble.turned(at, at - 4000)
    if (at < 16000) assert.equal(trouble.words, undefined)
  }
  assert.match(trouble.words, /Lower the camera/)
})
