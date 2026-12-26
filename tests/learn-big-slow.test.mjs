import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runnerImport } from 'vite'
import { camera, faces, see } from './cube-view.mjs'

const load = async file => (await runnerImport('./src/' + file + '.ts', { configFile: false })).module
const { BigFollow, Viewpoint } = await load('learn/big-follow')
const { turnBig } = await load('big-moves')
const { defaultPalette } = await load('palette')
const { OwnTurns } = await load('learn/own-turns')
const { Zoom } = await load('locate')
const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
globalThis.localStorage = {}
globalThis.HTMLVideoElement = class {
  videoWidth = 1440
  videoHeight = 1920
  readyState = 4
  requestVideoFrameCallback(fn) { this.next = fn }
}
const video = new HTMLVideoElement()
const ctx = { fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8Array(4) }) }
globalThis.document = { createElement: tag => tag === 'video' ? video : { getContext: () => ctx } }
let worker
globalThis.Worker = class {
  constructor() { worker = this }
  postMessage() { this.pending = true }
}
const { Camera } = await load('camera')

for (const n of [5, 7]) for (const delay of [400, 800]) test(`${n}x${n} Live with a ${delay} ms worker`, async t => {
  const state = (await readFile(new URL(`./fixtures/big/${n}/state.txt`, import.meta.url), 'utf8')).trim()
  const viewpoint = new Viewpoint(), cam = camera({ U: 1, B: 2 }, Math.PI)
  const turn = { state, hold: 'UF', phase: 'turn', move: 'Rw', recover: true }
  const start = screen => new BigFollow(screen, defaultPalette, new Map(), viewpoint)
  let coach = start(turn), now = 100, frame = 0, timing, decision
  t.mock.method(performance, 'now', () => now)
  const reader = new Camera((full, _, at) => {
    assert.equal(at, now - delay)
    decision = coach.read({ full, at, slow: timing.age >= 350 })
  }, () => {}, assert.fail, () => coach, false, n)
  reader.timing = sample => timing = sample
  reader.capture(0, assert.fail)
  function send(cube, change) {
    decision = undefined
    video.next(now, { presentationTime: now, presentedFrames: ++frame })
    assert.ok(worker.pending)
    worker.pending = false
    const grid = see(cam, cube, 'B', paints, { outer: n === 7 ? 1.5 : 1 })
    grid.colors[0] = [0, 0, 0] // clear evidence, short of a perfect grid
    now += delay
    if (change) coach = start(turn)
    worker.onmessage({ data: { full: [grid], scan: delay - 10 } })
    assert.equal(timing.age, delay)
    assert.equal(timing.wait, 10)
    return decision
  }
  const after = turnBig(state, 'Rw'), wrong = turnBig(state, "Rw'")
  assert.equal(send(after, true), undefined)
  assert.equal(timing.dropped, 'screen')
  assert.equal(send(after).advance, undefined)
  assert.equal(send(wrong).advance, undefined)
  assert.equal(send(wrong).advance, undefined)
  assert.equal(send(wrong).status, 'slip')
  assert.equal(send(after).advance, undefined)
  assert.equal(send(after).advance, 1)
  const own = new OwnTurns([state])
  const cells = [...after.slice(0, n * n)]
  own.observe(now, [cells], [], true)
  own.observe(now + delay, [cells], [], true)
  assert.equal(own.sides, 1)
  const target = turnBig(after, 'y2')
  coach = start({ state: target, before: after, phase: 'grasp', hold: 'UF' })
  for (const cube of [after, after, turnBig(after, 'y'), target]) assert.equal(send(cube).advance, undefined)
  assert.equal(send(target).advance, 1)
})

test('Live retries only small cubes and returns to full after one miss', () => {
  const zoom = new Zoom(7, undefined, true)
  const miss = side => zoom.update({ full: [], area: { x: .5, y: .5, side }, tile: 0 }, 1440)
  miss(.36)
  assert.deepEqual(zoom.look, {})
  miss(.19)
  assert.ok(zoom.look.area)
  miss(.19)
  assert.deepEqual(zoom.look, {})
})

test('a slow side reader takes priority until the camera recovers', async () => {
  const { liveBudget } = await load('learn/live-budget')
  assert.equal(liveBudget.drawInterval, 0)
  liveBudget.sample(0, 400)
  assert.equal(liveBudget.trackerInterval(false), Infinity)
  assert.equal(liveBudget.trackerInterval(true), 250)
  assert.equal(liveBudget.searchTime, 1)
  assert.equal(liveBudget.drawInterval, 100)
  for (let at = 400; at < 2000; at += 100) liveBudget.sample(at, 30)
  assert.ok(liveBudget.trackerInterval(false) < Infinity)
  assert.equal(liveBudget.searchTime, 5)
  liveBudget.reset()
  assert.equal(liveBudget.drawInterval, 0)
})
