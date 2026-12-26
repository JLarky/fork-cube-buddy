// Replay recorded lessons, with and without following the learner's own turns.
// All screens but the last must go exactly the same way. A recording may end
// in the middle of a deviation: give the turns made since the last screen's cube
// began, and the replay goes on by showing the sides Live asks for.
//   node scripts/own-replay.mjs log.json "4Rw U2 4Rw'" [log.json "turns" ...]
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { runnerImport } from 'vite'
import { camera, faces, see } from '../tests/cube-view.mjs'
const load = async path => (await runnerImport(`./src/${path}.ts`, { configFile: false })).module
const { BigFollow } = await load('learn/big-follow')
const { centerOf, steady } = await load('learn/big-visibility')
const { turnBig } = await load('big-moves')

for (let a = 2; a < process.argv.length; a += 2) {
  const { log: { n, frames, palette, began } } = JSON.parse(readFileSync(process.argv[a]))
  const last = frames.at(-1).id
  let before, after, id, previous, sides, planned = 0, changes = 0, got = 0
  const time = at => ((at - began) / 1000).toFixed(2)
  const say = (at, read) => {
    const words = read.own ? 'knows the cube: ' + read.own.moves.join(' ')
      : read.unknown ? 'unknown' : read.show ? 'show ' + read.show + (read.beside ? ' with ' + read.beside : '') : read.status
    if (words !== previous) console.log(`${n}x${n}`, time(at), words)
    previous = words
  }
  const step = frame => {
    const read = after.read(frame)
    while (after.think(1000));
    say(frame.at, read)
    // They made the planned turn first: the lesson goes on to the next.
    if (read.advance) {
      const { state, move, nextMoves = [] } = after.screen, done = [move, ...nextMoves].slice(0, read.advance)
      const [now, ...rest] = nextMoves.slice(read.advance - 1)
      console.log('  made', ...done, 'and now waits for', now)
      after = new BigFollow({ ...after.screen, state: turnBig(state, ...done), move: now, nextMoves: rest }, palette, sides)
    }
    return read
  }
  for (const frame of frames) {
    if (frame.id !== id) {
      id = frame.id
      before = new BigFollow(frame.screen, palette)
      after = new BigFollow({ ...frame.screen, recover: true }, palette, sides = new Map())
    }
    if (id === last) { step(frame); continue }
    const old = before.read(frame), next = after.read(frame)
    while (after.think(1000));
    planned++
    if (next.advance) got++
    if (!isDeepStrictEqual(old, next)) {
      changes++
      console.log('different', id, time(frame.at), old, next)
    }
  }
  if (changes) process.exitCode = 1
  console.log({ n, planned, changes, got })

  // From here on nobody recorded it: the sides asked for, as they would look.
  const { state } = frames.at(-1).screen
  const cube = steady(turnBig(state, ...process.argv[a + 1].split(' ')), state)
  const paints = Object.fromEntries([...faces].map((f, i) => [f, palette[i]]))
  let at = frames.at(-1).at, shown = frames.findLast(f => f.full.length).full, read
  console.log('  the recording ends here')
  for (let sides = 0; sides < 6 && !read?.own; sides++) {
    for (let i = 0; i < 25 && !read?.own; i++) {
      read = step({ at: at += 100, full: shown })
      if (i > 3 && read.show) break
    }
    if (read.own || !read.show) break
    const place = color => [...faces].find(f => centerOf(cube, f) === color)
    const visible = [read.show, read.beside].filter(Boolean).map(place), view = camera(Object.fromEntries(visible.map(f => [f, 1])), 0)
    shown = visible.map(f => see(view, cube, f, paints))
    at += 400
  }
  console.log(read?.own?.state === cube ? '  right' : '  not found')
  if (read?.own?.state !== cube) process.exitCode = 1
}
