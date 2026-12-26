// The hands tracker on drawn pictures: node --test tests/pose-memory.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { runnerImport } from 'vite'

const load = async (name) => (await runnerImport('./src/' + name + '.ts', { configFile: false })).module
const { faces, solved, createEngine } = await load('engine')
const { Pipeline } = await load('pose/pipeline')
const { camera, sides, standard } = await load('pose/geometry')
const { defaultPalette } = await load('palette')
const wasm = await readFile(new URL('../src/engine.wasm', import.meta.url))
const original = globalThis.fetch
globalThis.fetch = async () => new Response(wasm)
const engine = await createEngine().finally(() => (globalThis.fetch = original))

const size = 480
const pose = { q: standard('UF'), t: new Vector3(0, 0, -7) }

// A cube with rounded stickers on gray, one ray for each pixel.
function draw(state) {
  const data = new Uint8ClampedArray(size * size * 4)
  const { cx, cy, focal } = camera(size)
  const back = pose.q.clone().invert()
  const eye = pose.t.clone().negate().applyQuaternion(back)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = [70, 70, 72]
    const ray = new Vector3((x - cx) / focal, (cy - y) / focal, -1).applyQuaternion(back)
    for (const { face, out, right, up } of state ? sides : []) {
      const toward = ray.dot(out)
      if (toward >= 0) continue
      const p = eye.clone().addScaledVector(ray, (1 - eye.dot(out)) / toward)
      const u = p.dot(right), v = -p.dot(up)
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
      const column = Math.min(2, Math.floor((u + 1) * 1.5)), row = Math.min(2, Math.floor((v + 1) * 1.5))
      const off = Math.max(Math.abs((u + 1) * 1.5 - column - 0.5), Math.abs((v + 1) * 1.5 - row - 0.5))
      color = off > 0.45 ? [18, 18, 20] : defaultPalette[faces.indexOf(state[face * 9 + row * 3 + column])]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return { data, width: size, height: size }
}

test('after turns nobody saw, the tracker finds the cube again and keeps it', () => {
  const tracker = new Pipeline(engine, ['Combined'])
  const before = engine.apply(solved, "R U2 F' L D B2 R' U F2 L'")
  const after = engine.apply(before, "F R2 U' B L2 D' F' R B")
  const pictures = { before: draw(before), nothing: draw(), after: draw(after) }
  let at = 0
  const see = (picture, state, count) => Array.from({ length: count }, () =>
    tracker.run(pictures[picture], 3, (at += 33), defaultPalette, undefined, undefined, state)[0])
  assert(see('before', before, 40).at(-1).q)
  assert(see('nothing', before, 3).every((r) => !r.q))
  const rows = see('after', after, 90)
  const found = rows.findIndex((r) => r.q)
  assert(found >= 0 && found < 40, 'found again after ' + found)
  // It used to be lost in the very next picture, over and over.
  assert(rows.slice(found).every((r) => r.q))
  const { q, dim } = rows.at(-1)
  assert(!dim)
  assert(new Quaternion().fromArray(q).angleTo(pose.q) < 0.1)
})

test('the tracker finds a solved cube, whose sides have no edges inside', () => {
  const tracker = new Pipeline(engine, ['Combined']), picture = draw(solved)
  const rows = Array.from({ length: 20 }, (_, i) => tracker.run(picture, 3, 33 * (i + 1), defaultPalette, undefined, undefined, solved)[0])
  assert(rows.slice(5).every((r) => r.q && !r.dim))
  assert(new Quaternion().fromArray(rows.at(-1).q).angleTo(pose.q) < 0.1)
})
