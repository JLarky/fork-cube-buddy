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
