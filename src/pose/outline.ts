import { Euler, Quaternion, Vector3 } from 'three'
import { defaultPalette, difference } from '../palette'
import { basis, fit, normal, project, sides, visible, type Frame, type Pixel, type Pose } from './geometry'

const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new Vector3(x, y, z))))
export const turns = normal.flatMap((up) => normal.filter((r) => !r.dot(up)).map((r) => basis(r, up)))
const directions: Pixel[] = Array.from({ length: 48 }, (_, i) => [
  Math.cos((i * Math.PI) / 24),
  Math.sin((i * Math.PI) / 24),
])

// For merged tiles on a plain background use the silhouette. Measure
// the support function of the foreground, then fit the extreme cube
// vertices to the observed tangent lines. No internal seams required.
export function outline(frame: Frame, previous?: Pose, restart = false) {
  const {
    image: { width: w, data },
    camera,
    palette = defaultPalette,
  } = frame
  const ends: Pixel[] = []
  for (let y = 1; y < w - 1; y += 2) {
    let left = w,
      right = 0
    for (let x = 1, j = 4 * (y * w + 1); x < w - 1; x += 2, j += 8) {
      const r = data[j],
        g = data[j + 1],
        b = data[j + 2]
      const hi = Math.max(r, g, b)
      if (hi > 85 && (hi - Math.min(r, g, b) > hi * 0.4 || Math.min(r, g, b) > 150)) {
        left = Math.min(left, x)
        right = x
      }
    }
    if (right - left > 8) ends.push([left, y], [right, y])
  }
  if (ends.length < 60) return
  const candidate = fitHull(frame, ends, previous, restart)[0]
  if (!candidate || candidate.error > 13 || candidate.pose.t.z >= -2) return
  const best = candidate.pose
  const likely = sides.filter(
    (s) => visible(best!, s) && -s.out.clone().applyQuaternion(best.q).dot(best.t) > 1 - 0.18 * best.t.z,
  )
  const centers = likely.map((s) => {
    const [x, y] = project(best!, s.out, camera).map(Math.round)
    const j = 4 * (y * w + x)
    const costs = palette.map((c) => difference(c, [data[j], data[j + 1], data[j + 2]]))
    return costs.indexOf(Math.min(...costs))
  })
  if (!centers.length) return
  // The silhouette is unchanged by all 24 symmetries.
  const options = turns
    .filter((r) => likely.every((s, i) => normal[centers[i]].clone().applyQuaternion(r).dot(s.out) > 0.99))
    .map((r) => best.q.clone().multiply(r))
  const ref = previous?.q ?? new Quaternion().setFromEuler(new Euler(0.44, -0.58, 0))
  options.sort((a, b) => ref.angleTo(a) - ref.angleTo(b))
  if (!options.length || (previous && ref.angleTo(options[0]) > 0.52 && (!restart || centers.length < 2))) return
  return { q: options[0], t: best.t, confidence: 0.55 }
}

export function fitHull(
  { image: { width: w }, camera }: Frame,
  ends: Pixel[],
  previous?: Pose,
  restart = false,
  roll = 0,
) {
  const bounds = directions.map(([a, b]) => {
    let max = -Infinity
    for (const [x, y] of ends) max = Math.max(max, x * a + y * b)
    return max + 1
  })
  const size = Math.max(bounds[0] + bounds[24], bounds[12] + bounds[36])
  if (size > w * 0.94 || size < w * 0.12) return []
  const depth = (camera.focal * 2.7) / size
  const center = new Vector3(
    (((bounds[0] - bounds[24]) / 2 - camera.cx) * depth) / camera.focal,
    ((camera.cy - (bounds[12] - bounds[36]) / 2) * depth) / camera.focal,
    -depth,
  )
  const seeds: Pose[] = previous ? [previous] : []
  if (restart || !previous || Math.abs(previous.t.z + depth) > 1.5)
    for (const x of [0.42, -0.42])
      for (const y of [-0.54, 0.54]) seeds.push({ q: new Quaternion().setFromEuler(new Euler(x, y, roll)), t: center })
  return seeds
    .map((seed) => {
      let pose = seed,
        best = seed,
        cost = Infinity
      for (let k = 0; k < 8; k++) {
        const pixels = corners.map((c) => project(pose, c, camera))
        let error = 0
        const matches = directions.map((normal, i) => {
          const [a, b] = normal
          let top = -Infinity,
            index = 0
          for (let j = 0; j < 8; j++) {
            const value = pixels[j][0] * a + pixels[j][1] * b
            if (value > top) {
              top = value
              index = j
            }
          }
          const delta = bounds[i] - top
          error += Math.min(delta * delta, 225)
          const [x, y] = pixels[index]
          return { normal, p: corners[index], pixel: [x + a * delta, y + b * delta] as Pixel }
        })
        if (error < cost) {
          cost = error
          best = pose
        }
        pose = fit(pose, matches, camera, 1, k < 3 ? 15 : 4)
      }
      return { pose: best, error: cost / directions.length }
    })
    .sort((a, b) => a.error - b.error)
}
