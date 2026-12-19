// node scripts/replay-pose.mjs pose-5-....webm [size] [fps] > readings.jsonl
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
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
  const pipeline = new Pipeline(engine)
  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      'fps=' + fps + ',scale=480:480:force_original_aspect_ratio=decrease,pad=480:480:(ow-iw)/2:(oh-ih)/2',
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
  let bytes = Buffer.alloc(0),
    index = 0
  const length = 480 * 480 * 4
  for await (const chunk of ffmpeg.stdout) {
    bytes = Buffer.concat([bytes, chunk])
    while (bytes.length >= length) {
      const data = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, length)
      const at = (1000 * index++) / fps
      console.log(JSON.stringify({ at, results: pipeline.run({ width: 480, height: 480, data }, n, at) }))
      bytes = bytes.subarray(length)
    }
  }
}
