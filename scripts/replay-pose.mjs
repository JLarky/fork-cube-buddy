// node scripts/replay-pose.mjs pose-5-....webm [size] [fps] > readings.jsonl
import { readFile } from 'node:fs/promises'
import { spawn, execFileSync } from 'node:child_process'
import { runnerImport } from 'vite'
import { pathToFileURL } from 'node:url'

export const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { createEngine } = await load('engine')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
export const engine = await createEngine().finally(() => (globalThis.fetch = original))
export const { Pipeline, names } = await load('pose/pipeline')

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2],
    n = Number(process.argv[3] ?? file?.match(/pose-([357])-/)?.[1]),
    fps = Number(process.argv[4] ?? 30)
  if (![3, 5, 7].includes(n) || !(fps > 0)) throw Error('Pass a recording, size (3,5,7) and optional frame rate')
  const { Focus } = await load('pose/focus')
  const focus = new Focus()
  const pipeline = new Pipeline(engine)
  const metadata = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height:frame=best_effort_timestamp_time',
      '-of',
      'json',
      file,
    ]),
  )
  const { width, height } = metadata.streams[0]
  const times = metadata.frames.map((f) => Number(f.best_effort_timestamp_time))
  let sourceIndex = 0
  const size = Math.max(width, height)
  // Decode at native resolution so the worker's moving crop is reproducible.
  const buffer = new Uint8ClampedArray(480 * 480 * 4)
  function crop(source, { cx, cy, focal } = focus.model, pixels = buffer) {
    const scale = (size * 1.1) / focal
    for (let y = 0, j = 0; y < 480; y++) {
      const row = Math.floor(size / 2 + (y + 0.5 - cy) * scale)
      for (let x = 0; x < 480; x++, j += 4) {
        const col = Math.floor(size / 2 + (x + 0.5 - cx) * scale)
        if (row < 0 || col < 0 || row >= size || col >= size) {
          pixels.fill(0, j, j + 4)
          continue
        }
        const i = 4 * (row * size + col)
        pixels[j] = source[i]
        pixels[j + 1] = source[i + 1]
        pixels[j + 2] = source[i + 2]
        pixels[j + 3] = source[i + 3]
      }
    }
    return { width: 480, height: 480, data: pixels }
  }
  const fullBuffer = buffer.slice()
  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      'fps=' + fps + ',pad=' + size + ':' + size + ':(ow-iw)/2:(oh-ih)/2',
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      '-',
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  )
  ffmpeg.on('exit', (code) => {
    if (code) process.exitCode = code
  })
  let filled = 0,
    index = 0
  const length = size * size * 4
  const data = new Uint8ClampedArray(length)
  for await (const chunk of ffmpeg.stdout) {
    let from = 0
    while (from < chunk.length) {
      const take = Math.min(chunk.length - from, length - filled)
      data.set(chunk.subarray(from, from + take), filled)
      filled += take
      from += take
      if (filled < length) continue
      filled = 0
      // ffmpeg's fps filter selects the last input rounded to each output slot.
      while (sourceIndex + 1 < times.length && Math.round(times[sourceIndex + 1] * fps) <= index) sourceIndex++
      const at = times[sourceIndex] * 1000 || (1000 * index) / fps
      index++
      const full = focus.model.focal === 528 ? undefined : crop(data, { cx: 240, cy: 240, focal: 528 }, fullBuffer)
      const results = pipeline.run(crop(data), n, at, undefined, focus.model, full)
      focus.update(results, size)
      console.log(JSON.stringify({ at, sourceIndex, results }))
    }
  }
}
