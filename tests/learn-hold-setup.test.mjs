import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { Euler, Quaternion, Vector3 } from 'three'
import { pose, size } from './live-pictures.mjs'

globalThis.localStorage = { language: 'en' }
const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { facing } = await load('pose/box')
const { camera, project, sides, standard } = await load('pose/geometry')
const { turnBig } = await load('big-moves')
const { nameFront, readHold, HoldSetup, HoldTrouble, visibleHold } = await load('learn/hold-setup')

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

test('the nearer side is the front, and near 45° either may be', () => {
  const letters = [...'URFDLB'].map(f => f.repeat(25)).join('')
  for (const yaw of [-30, -5, 0, 20, 36]) assert.deepEqual(nameFront(letters, outline(26, yaw)), { box: letters })
  for (const [yaw, turn] of [[-44, 'y'], [44, "y'"]])
    assert.deepEqual(nameFront(letters, outline(26, yaw)), { box: letters, corner: turn })
  for (const [yaw, turn] of [[-60, 'y'], [60, "y'"]])
    assert.deepEqual(nameFront(letters, outline(26, yaw)), { box: turnBig(letters, turn) })
  // The top may be called F, and then the front is D.
  const tilted = yaw => {
    const { facing: [u, r, f, d, l, b] } = outline(26, yaw)
    return { facing: [b, r, u, f, l, d] }
  }
  assert.deepEqual(nameFront(letters, tilted(-30)), { box: letters })
  for (const [yaw, turn] of [[-44, 'z'], [44, "z'"]]) assert.deepEqual(nameFront(letters, tilted(yaw)), { box: letters, corner: turn })
  for (const [yaw, turn] of [[-60, 'z'], [60, "z'"]]) assert.deepEqual(nameFront(letters, tilted(yaw)), { box: turnBig(letters, turn) })
})

test('a slow phone passes too, but not over a long gap', () => {
  const hold = new HoldSetup()
  for (const at of [0, 900]) hold.read(at, 'good', true, true)
  assert.equal(hold.ready, false)
  hold.read(1800, 'good', true, true)
  assert.equal(hold.ready, true)
  const gone = new HoldSetup()
  for (const at of [0, 3000]) gone.read(at, 'good', true, true)
  assert.equal(gone.ready, false)
})

test('setup needs a second of the right colors in a good hold, or four without', () => {
  const play = (help, held, times) => {
    const hold = new HoldSetup()
    for (const at of times) hold.read(at, help, held)
    return hold.ready
  }
  const until = end => Array.from({ length: end / 100 + 1 }, (_, i) => 100 * i)
  assert.equal(play('good', true, until(900)), false)
  assert.equal(play('good', true, until(1000)), true)
  for (const help of ['lower', 'corner', 'closer', 'middle']) {
    assert.equal(play(help, true, until(3900)), false)
    assert.equal(play(help, true, until(4000)), true)
  }
  assert.equal(play('good', false, until(20000)), false, 'the wrong colors never pass')
  assert.equal(play('good', true, [0, 400, 1200]), false, 'nothing was seen in between')
  const hold = new HoldSetup()
  for (const at of until(3900)) hold.read(at, 'lower', true)
  hold.read(4000, 'lower', false)
  hold.read(4100, 'lower', true)
  assert.equal(hold.ready, false, 'begins again after the wrong colors')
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

for (const n of [5, 7]) test(`${n}x${n} hold keeps its name in pictures of either corner`, async () => {
  const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
  globalThis.fetch = async () => ({ arrayBuffer: async () => wasm })
  const { createEngine } = await load('engine'), { scanBig } = await load('locate'), { paint } = await load('pose/box-colors')
  const { BoxReader } = await load('pose/box-reader'), { BoxTiles } = await load('learn/box-turns')
  const engine = await createEngine(), solved = [...'URFDLB'].map(f => f.repeat(n * n)).join('')
  for (const cube of [solved, turnBig(solved, 'Rw', 'U', 'Fw2')]) for (const yaw of [-.75, -.66, .66, .75]) for (const front of ['UL', 'UF']) {
    const held = front === 'UF' ? cube : turnBig(cube, "y'")
    const q = new Quaternion().setFromEuler(new Euler(.5, Math.PI - yaw, 0))
    const image = { data: new Uint8ClampedArray(pose(held, 'UF', n, q, 5.8)), width: size, height: size }
    const view = new BoxReader(n).read(image, scanBig(engine, image, n, {}).full, {}, 100, 1e9)
    assert.ok(view)
    const letters = Array(6 * n * n).fill('.')
    for (const tile of view.tiles) letters[tile.i] = paint(tile) || '.'
    const { box, corner } = nameFront(letters.join(''), view)
    const names = [box, ...corner ? [turnBig(box, corner)] : []].map(b => BoxTiles.from(b).playerHold(cube, true))
    assert.ok(names.includes(front), `${front} at ${yaw}: ${names}`)
    if (Math.abs(yaw) < .7) assert.deepEqual(names, [front])
  }
})
