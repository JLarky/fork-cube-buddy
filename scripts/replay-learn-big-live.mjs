// node scripts/replay-learn-big-live.mjs path/to/learn-big-live.json
// Accept both Save log and the JSON downloaded beside a recording.
import { readFile } from 'node:fs/promises'
import { runnerImport } from 'vite'

const { BigFollow, Viewpoint } = (await runnerImport('./src/learn/big-follow.ts', { configFile: false })).module
const recording = JSON.parse(await readFile(process.argv[2], 'utf8'))
const { palette, frames } = recording.log ?? recording
// As in Live, remember on every screen when each side was last seen.
const sides = new Map()
let viewpoint = new Viewpoint()
let coach, id, last, stranger, differences = 0
// A recording can start in the middle of a vote.
for (const frame of [...(recording.earlier?.frames ?? []), ...frames]) {
  if (frame.afterScan) {
    sides.clear()
    viewpoint = new Viewpoint()
  }
  if (id !== frame.id) {
    id = frame.id
    coach = new BigFollow(frame.screen, frame.palette === null ? undefined : frame.palette ?? palette, sides, viewpoint)
    console.log('Screen', id, frame.screen.phase, frame.screen.hold, frame.screen.move ?? '')
    last = ''
    stranger = false
  }
  if (frame.stranger && !stranger) coach.interrupt()
  stranger = frame.stranger
  if (!stranger && !frame.busy) while (coach.think(1000));
  const result = stranger ? { status: 'lost', different: true } : coach.read(frame)
  const changed = JSON.stringify(result) !== JSON.stringify(frame.decision)
  if (changed) differences++
  if (changed || last !== result.status || result.advance)
    console.log(Math.round(frame.at), result, changed ? ['recorded', frame.decision] : '')
  last = result.status
}
console.log({ frames: frames.length, differences })
