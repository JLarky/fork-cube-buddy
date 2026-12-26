// What the camera sees in the tests of Live, for cubes of all sizes.
import { Quaternion, Vector3 } from 'three'
import { runnerImport } from 'vite'
import { camera as eye, faces, see } from './cube-view.mjs'

const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { defaultPalette } = await load('palette')
const { camera, sides, standard } = await load('pose/geometry')

export const size = 480
const gray = [70, 70, 72], dark = [18, 18, 20]
// The 3x3 in the air, seen from across it: one ray for each pixel.
export function pose(state, hold) {
  const data = Buffer.alloc(size * size * 4)
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI).multiply(standard(hold))
  const { cx, cy, focal } = camera(size), back = q.invert(), from = new Vector3(0, 0, 7).applyQuaternion(back)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = gray
    const ray = new Vector3((x - cx) / focal, (cy - y) / focal, -1).applyQuaternion(back)
    for (const { face, out, right, up } of sides) {
      const toward = ray.dot(out)
      if (toward >= 0) continue
      const p = from.clone().addScaledVector(ray, (1 - from.dot(out)) / toward), u = p.dot(right), v = -p.dot(up)
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
      const [c, r] = [u, v].map((a) => Math.min(2, Math.floor((a + 1) * 1.5)))
      const off = Math.max(Math.abs((u + 1) * 1.5 - c - 0.5), Math.abs((v + 1) * 1.5 - r - 0.5))
      color = off > 0.45 ? dark : defaultPalette[faces.indexOf(state[face * 9 + r * 3 + c])]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return data
}
// Two sides of a big cube as it is held, straight on: its reader needs no more.
export function flat(state, n) {
  const data = Buffer.alloc(size * size * 4), outer = n === 7 ? 1.5 : 1, unit = 220 / (n - 2 + 2 * outer)
  const paints = Object.fromEntries([...faces].map((f, i) => [f, defaultPalette[i]]))
  const edges = Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? 220 : (i - 1 + outer) * unit))
  const grids = [...'UF'].map((f) => see(eye({ [f]: 1 }, 0), state, f, paints, { outer }).colors)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = [136, 136, 136]
    const k = y < 240 ? 0 : 1, u = x - 130, v = y - 18 - 222 * k
    if (u > -2 && u < 222 && v > -2 && v < 222) {
      const [c, r] = [u, v].map((a) => edges.findIndex((e, i) => a >= e + 1.5 && a < edges[i + 1] - 1.5))
      color = c < 0 || r < 0 ? [23, 23, 23] : grids[k][r * n + c]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return data
}
