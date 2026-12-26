// Pass the recording paths explicitly. Compare the same reader with and
// without recovery on each original lesson screen, including empty frames.
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { runnerImport } from 'vite'
const { BigFollow } = (await runnerImport('./src/learn/big-follow.ts', { configFile: false })).module

for (const path of process.argv.slice(2)) {
  const {
    log: { n, frames, palette, began },
  } = JSON.parse(readFileSync(path))
  const last = frames.at(-1).id
  let before,
    after,
    id,
    previous,
    planned = 0,
    changes = 0,
    wrong = 0,
    got = 0
  for (const frame of frames) {
    if (frame.id !== id) {
      id = frame.id
      before = new BigFollow(frame.screen, palette)
      after = new BigFollow({ ...frame.screen, lineTarget: [] }, palette)
    }
    const old = before.read(frame),
      next = after.read(frame)
    if (id !== last) {
      planned++
      if (!isDeepStrictEqual(old, next)) {
        changes++
        console.log('different', id, ((frame.at - began) / 1000).toFixed(2), old.status, next.show, frame.full.length)
      }
      if (next.advance) got++
      if (next.own || next.advance !== old.advance) wrong++
    } else {
      const message =
        next.own?.moves.join(' ') ?? (next.unknown ? 'unknown' : next.show ? 'show ' + next.show : next.status)
      if (message !== previous) console.log(n, ((frame.at - began) / 1000).toFixed(3), message)
      previous = message
    }
  }
  if (changes || wrong) process.exitCode = 1
  console.log({ n, planned, changes, got, wrong })
}
