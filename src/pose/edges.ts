import type { RGB } from '../engine'
import { fit, project, rows, sides, type Frame, type Estimate, type Match, type Pixel, type Pose } from './geometry'

export function read(image: ImageData, [x, y]: Pixel): RGB | undefined {
  const k = 4 * (Math.round(y) * image.width + Math.round(x))
  if (x >= 0 && x < image.width && image.data[k + 3]) return [image.data[k], image.data[k + 1], image.data[k + 2]]
}
const diff = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

// Search across a projected boundary. Prefer a nearby transition of
// the right polarity. Either outside color is unknown at a silhouette.
function search(image: ImageData, [x, y]: Pixel, [a, b]: Pixel, radius: number, left?: RGB, right?: RGB) {
  const step = radius > 5 ? 2 : 1
  let best = 0,
    offset = 0
  const w = image.width,
    data = image.data
  for (let d = -radius; d <= radius; d++) {
    const i = Math.round(x + (d - step) * a),
      j = Math.round(x + (d + step) * a)
    if (i < 0 || j < 0 || i >= w || j >= w) continue
    const lo = 4 * (i + w * Math.round(y + (d - step) * b)),
      hi = 4 * (j + w * Math.round(y + (d + step) * b))
    if (!data[lo + 3] || !data[hi + 3]) continue
    let contrast = 0,
      cost = 0
    for (let k = 0; k < 3; k++) {
      contrast += Math.abs(data[lo + k] - data[hi + k])
      if (left) cost += Math.abs(data[lo + k] - left[k])
      if (right) cost += Math.abs(data[hi + k] - right[k])
    }
    if (contrast < 55 || cost > 235) continue
    const score = contrast / (1 + cost / 100) / (1 + (d * d) / (radius * radius))
    if (score > best) {
      best = score
      offset = d
    }
  }
  if (best <= 35) return
  // Average the gradient across the transition. Taking just the strongest
  // sample biases an oblique or blurred border to one end of the plateau.
  let sum = 0,
    total = 0
  for (let d = offset - step; d <= offset + step; d++) {
    const lo = 4 * (Math.round(x + (d - 0.5) * a) + w * Math.round(y + (d - 0.5) * b))
    const hi = 4 * (Math.round(x + (d + 0.5) * a) + w * Math.round(y + (d + 0.5) * b))
    const m =
      Math.abs(data[lo] - data[hi]) + Math.abs(data[lo + 1] - data[hi + 1]) + Math.abs(data[lo + 2] - data[hi + 2])
    if (m > 30) {
      sum += d * m
      total += m
    }
  }
  if (total) offset = sum / total
  return [x + offset * a, y + offset * b] as Pixel
}

// At low resolution the front grid alone barely constrains tilt. Measure
// the colored strips extending past it to estimate each adjacent face's
// projected width. Use the longest bounded run to see past fingers.
function correctSmallTilt({ camera, image }: Frame, pose: Pose) {
  const toward = pose.t.clone().normalize().negate()
  const side = sides.find((s) => s.out.clone().applyQuaternion(pose.q).dot(toward) > 0.94)
  if (!side) return
  const scale = -camera.focal / pose.t.z
  for (const swap of [true, false]) {
    const old = side.out.clone().applyQuaternion(pose.q)
    const axis = (swap ? side.up : side.right).clone().applyQuaternion(pose.q)
    const widths = []
    for (const sign of [-1, 1]) {
      const w = []
      for (let i = -8; i <= 8; i++) {
        const p = swap ? side.at(i * 0.11, -sign) : side.at(sign, i * 0.11)
        const [x, y] = project(pose, p, camera)
        let d = 2
        for (; d < scale * 0.8; d++) {
          const c = read(image, [x + sign * d * axis.x, y - sign * d * axis.y])
          if (!c || Math.max(...c) < 95 || Math.min(...c) > 0.46 * Math.max(...c)) break
        }
        w.push(d >= scale * 0.8 ? 0 : d - 2)
      }
      widths.push(Math.max(...w))
    }
    const delta = widths[1] - widths[0]
    const target = Math.abs(delta) < 2 ? 0 : Math.sign(delta) * (Math.max(...widths) / (2 * scale) + 1 / -pose.t.z)
    const change = target - axis.dot(toward)
    if (Math.abs(change) < 0.4)
      pose.q.premultiply(pose.q.clone().setFromAxisAngle(axis.cross(toward).normalize(), change * 0.86))
    pose.t.add(old).sub(side.out.clone().applyQuaternion(pose.q))
  }
}

export class Edges {
  private colors: (RGB | undefined)[] = []
  private last?: Estimate
  private prior?: Estimate
  private remember(frame: Frame, pose?: Estimate) {
    this.prior = this.last
    this.last = pose
    if (!pose) return
    const { n, camera, image } = frame
    for (const s of rows(frame)) {
      if (-s.out.clone().applyQuaternion(pose.q).dot(pose.t) < 1 - 0.15 * pose.t.z) continue
      for (let i = 0; i < n * n; i++) {
        const p = s.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1)
        const c = read(image, project(pose, p, camera))
        if (c) this.colors[s.face * n * n + i] = c
      }
    }
    return pose
  }
  update(frame: Frame, anchor?: Estimate): Estimate | undefined {
    const { last, prior } = this
    if (!last) return this.remember(frame, anchor)
    let pose: Pose = { q: last.q.clone(), t: last.t.clone() }
    if (prior && last.q.angleTo(prior.q) < 0.11) {
      pose.q.slerp(prior.q, -0.6)
      pose.t.lerp(prior.t, -0.6)
    }
    let tracked = refine(frame, pose, last, this.colors)
    if (!tracked && anchor && -frame.camera.focal / anchor.t.z < 50)
      tracked = { ...anchor, q: anchor.q.clone(), t: anchor.t.clone() }

    if (tracked && -frame.camera.focal / tracked.t.z < 50) correctSmallTilt(frame, tracked)
    if (!tracked) this.last = undefined
    return this.remember(frame, tracked ?? anchor)
  }
}

export function refine(frame: Frame, pose: Pose, last: Pose, colors: (RGB | undefined)[]): Estimate | undefined {
  const { n, camera, image } = frame
  let confidence = 0
  for (const radius of [10, 5, 3]) {
    const matches: Match[] = []
    let expected = 0
    for (const s of rows(frame)) {
      if (-s.out.clone().applyQuaternion(pose.q).dot(pose.t) < 1 - 0.065 * pose.t.z) continue
      for (const swap of [false, true]) {
        const point = (x: number, y: number) => (swap ? s.at(y, x) : s.at(x, y))
        const color = (x: number, y: number) =>
          x < 0 || x >= n ? undefined : colors[s.face * n * n + (swap ? x * n + y : y * n + x)]
        for (let k = 0; k <= n; k++) {
          const u = (2 * k) / n - 1
          const start = project(pose, point(u, -1), camera),
            end = project(pose, point(u, 1), camera)
          const dx = end[0] - start[0],
            dy = end[1] - start[1],
            length = Math.hypot(dx, dy)
          if (length < n * 3) continue
          const nx = dy / length,
            ny = -dx / length
          const plus = project(pose, point(u + 0.1, 0), camera)
          const sign = Math.sign((plus[0] - start[0]) * nx + (plus[1] - start[1]) * ny)
          const normal: Pixel = [sign * nx, sign * ny]
          for (let j = 0; j < n; j++) {
            const left = color(k - 1, j),
              right = color(k, j)
            if ((!left && !right) || (left && right && diff(left, right) < 60)) continue
            for (const pos of n === 3 ? [0.2, 0.4, 0.6, 0.8] : [0.28, 0.72]) {
              expected++
              const p = point(u, (2 * (j + pos)) / n - 1)
              const pixel = search(image, project(pose, p, camera), normal, radius, left, right)
              if (pixel) matches.push({ p, pixel, normal })
            }
          }
        }
      }
    }
    confidence = matches.length / Math.max(1, expected)
    if (matches.length < 14 || confidence < 0.41 || pose.q.angleTo(last.q) > 0.25) {
      return
    }
    pose = fit(pose, matches, camera, 3, radius * 0.55)
  }
  return { ...pose, confidence }
}
