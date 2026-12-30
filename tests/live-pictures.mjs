// What the camera sees in the tests of Live, for cubes of all sizes.
import { Euler, Quaternion, Vector3 } from 'three'
import { runnerImport } from 'vite'
import { faces } from './cube-view.mjs'

const load = async (file) => (await runnerImport(`./src/${file}.ts`, { configFile: false })).module
const { defaultPalette } = await load('palette')
const { camera, sides } = await load('pose/geometry')

const size = 480
const gray = [70, 70, 72], dark = [18, 18, 20]
// Where the lines between the rows are, from 0 to 1. A 7x7 has wider outer rows.
const lines = (n) => {
  const outer = n === 7 ? 1.5 : 1, all = n - 2 + 2 * outer
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? 0 : i === n ? 1 : (i - 1 + outer) / all))
}
// A front camera across from the learner sees the back and top.
export function across(state, n) {
  const q = new Quaternion().setFromEuler(new Euler(0.75, Math.PI, 0)), far = 4.6
  const data = Buffer.alloc(size * size * 4), edges = lines(n), seam = 0.05 / n
  const { cx, cy, focal } = camera(size), back = q.clone().invert(), from = new Vector3(0, 0, far).applyQuaternion(back)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let color = gray
    const ray = new Vector3((x - cx) / focal, (cy - y) / focal, -1).applyQuaternion(back)
    for (const { face, out, right, up } of sides) {
      const toward = ray.dot(out)
      if (toward >= 0) continue
      const p = from.clone().addScaledVector(ray, (1 - from.dot(out)) / toward), u = p.dot(right), v = -p.dot(up)
      if (Math.abs(u) > 1 || Math.abs(v) > 1) continue
      const [c, r] = [u, v].map((a) => edges.findIndex((e, i) => (a + 1) / 2 >= e + seam && (a + 1) / 2 < edges[i + 1] - seam))
      color = c < 0 || r < 0 ? dark : defaultPalette[faces.indexOf(state[(face * n + r) * n + c])]
    }
    data.set([...color, 255], 4 * (y * size + x))
  }
  return data
}
