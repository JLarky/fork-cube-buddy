// From the repo root: node scripts/replay-learn-live.mjs path/to/learn-live.json
import { readFile } from 'node:fs/promises'
import { runnerImport } from 'vite'

const recording = JSON.parse(await readFile(process.argv[2], 'utf8'))
const { palette, frames } = recording.log ?? recording
const load = async (path) => (await runnerImport(path, { configFile: false })).module
const { createEngine } = await load('./src/engine.ts')
const { FollowCamera } = await load('./src/learn/follow-camera.ts')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

let coach, id, last, differences = 0
for (const frame of frames) {
  if (id !== frame.id) {
    id = frame.id
    const { screen } = frame
    if (screen.nextMove) screen.nextMoves = [screen.nextMove] // older recordings
    coach = new FollowCamera(engine, screen, palette, frame.place)
    console.log('Screen', id, frame.screen)
    last = ''
  }
  const result = coach.read(frame)
  const changed = JSON.stringify(result) !== JSON.stringify(frame.decision)
  if (changed) differences++
  if (changed || last !== result.status || result.moves || result.confirm)
    console.log(Math.round(frame.at), result, changed ? ['recorded', frame.decision] : '')
  last = result.status
}
console.log({ frames: frames.length, differences })
