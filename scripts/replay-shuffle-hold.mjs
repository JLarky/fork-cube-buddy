// node scripts/replay-shuffle-hold.mjs path/to/the-recording.json
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runnerImport } from 'vite'

const { BigFollow, Viewpoint } = (await runnerImport('./src/learn/big-follow.ts', { configFile: false })).module
const { inverseOf } = (await runnerImport('./src/big-moves.ts', { configFile: false })).module
const recording = JSON.parse(await readFile(process.argv[2], 'utf8'))
const { palette, frames } = recording.log
const sides = new Map(), viewpoint = new Viewpoint()
const seconds = (at) => ((at - frames[0].at) / 1000).toFixed(3)
let coach, id, extra, stranger
const advances = []
for (const frame of [...recording.earlier.frames, ...frames]) {
  if (frame.id > 35) break
  if (id !== frame.id) {
    id = frame.id
    coach = new BigFollow({ ...frame.screen, shuffle: true }, palette, sides, viewpoint)
    stranger = false
  }
  if (frame.stranger && !stranger) coach.interrupt()
  stranger = frame.stranger
  const decision = stranger ? {} : coach.read(frame)
  if (id >= 2 && id <= 34) {
    assert.equal(decision.advance, frame.decision.advance, `screen ${id}, ${seconds(frame.at)} s`)
    if (decision.advance) advances.push(`${id}=${seconds(frame.at)}`)
  }
  if (id === 35 && decision.slip && !extra) {
    assert.deepEqual(decision.slip, { kind: 'after', move: '4Rw' })
    extra = `${seconds(frame.at)} s: ${decision.slip.move}, undo ${inverseOf(decision.slip.move)}`
  }
}
assert.equal(advances.length, 33)
assert.ok(extra)
console.log('Unchanged advance times (seconds)', advances.join(' '))
console.log(extra)

const following = frames.filter(frame => frame.id === 37)
for (const [label, after] of [['After the old undo', 198.5], ['After the turn from the other hold', 202]]) {
  const screen = { ...following[0].screen, shuffle: true, checkHold: after < 200 }
  const coach = new BigFollow(screen, palette)
  let fixed
  for (const frame of following.filter(frame => frame.at - frames[0].at >= after * 1000)) {
    const decision = coach.read(frame)
    assert.equal(decision.advance, undefined)
    if (decision.regrasp) {
      assert.equal(decision.regrasp, 'DR')
      if (after < 200) assert.equal(decision.slip, undefined)
      else assert.deepEqual(decision.slip, { kind: 'other', move: '4Fw2' })
      fixed = seconds(frame.at)
      break
    }
    assert.equal(decision.slip, undefined)
  }
  assert.ok(fixed, label)
  console.log(`${label} at ${fixed} s, saw yellow on top and red in front`)
}
