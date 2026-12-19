import { Euler, Matrix4, Quaternion as Q, Vector3 as V } from 'three'
import { faces, type RGB } from '../engine'

// Cube width 2, camera at the origin looking down -Z, +Y up.
export type Pose = { q: Q; t: V }
export type Pixel = [number, number]
export type Match = { p: V; pixel: Pixel; normal?: Pixel; weight?: number }
export type Estimate = Pose & { confidence: number }
export type Frame = { image: ImageData; at: number; n: number; outer?: number; camera: CameraModel; palette?: RGB[] }
export type CameraModel = { cx: number; cy: number; focal: number }
export const camera = (width: number) => ({ cx: width / 2, cy: width / 2, focal: width * 1.1 })
export type Tracker = { update(frame: Frame, anchor?: Estimate): Estimate | undefined }
export const normal = [new V(0, 1, 0), new V(1, 0, 0), new V(0, 0, 1)]
normal.push(...normal.map((v) => v.clone().negate()))
export const sides = normal.map((out, face) => {
  const up = normal[face === 0 ? 5 : face === 3 ? 2 : 0]
  const right = up.clone().cross(out)
  const at = (x: number, y: number) => out.clone().addScaledVector(right, x).addScaledVector(up, -y)
  return { face, out, up, right, at }
})
export type Side = (typeof sides)[number]

// The outer rows of a 6x6 or bigger are often wider, `outer` times the inner
// ones. All trackers place tiles and seams as if the rows were equal. These
// sides take such a position to the real one.
const stretched = new Map<string, Side[]>()
export function rows({ n, outer = 1 }: { n: number; outer?: number }) {
  outer = Math.round(outer * 50) / 50
  if (n < 6 || outer === 1) return sides
  const key = `${n} ${outer}`
  let result = stretched.get(key)
  if (!result) {
    const total = n - 2 + 2 * outer,
      seam = 1 - 2 / n
    const real = (u: number) => {
      const a = Math.abs(u)
      const x = a < seam ? (a * n) / total : 1 - ((1 - a) * n * outer) / total
      return Math.sign(u) * x
    }
    result = sides.map((s) => ({ ...s, at: (x, y) => s.at(real(x), real(y)) }))
    stretched.set(key, result)
  }
  return result
}
export const basis = (right: V, up: V) =>
  new Q().setFromRotationMatrix(new Matrix4().makeBasis(right, up, right.clone().cross(up))).normalize()
export function standard(hold: string) {
  const up = normal[faces.indexOf(hold[0])]
  const front = normal[faces.indexOf(hold[1])]
  return new Q().setFromEuler(new Euler(0.44, -0.58, 0)).multiply(basis(up.clone().cross(front), up).invert())
}
export const visible = ({ q, t }: Pose, s: Side) => -s.out.clone().applyQuaternion(q).dot(t) > 1
export function project(pose: Pose, p: V, { cx, cy, focal }: CameraModel): Pixel {
  const { x, y, z } = p.clone().applyQuaternion(pose.q).add(pose.t)
  return [cx - (focal * x) / z, cy + (focal * y) / z]
}
export const distance = (a: Pixel, b: Pixel) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Small dense normal equations for homographies and rigid pose updates.
export class LeastSquares {
  private rows: Float64Array[]
  constructor(private n: number) {
    this.rows = Array.from({ length: n }, () => new Float64Array(n + 1))
  }
  add(j: number[], error: number, w = 1) {
    for (let i = 0; i < this.n; i++) {
      const a = j[i] * w
      for (let k = 0; k < this.n; k++) this.rows[i][k] += a * j[k]
      this.rows[i][this.n] += a * error
    }
  }
  solve(damping = 1e-8) {
    const a = this.rows
    for (let i = 0; i < this.n; i++) a[i][i] += damping
    for (let i = 0; i < this.n; i++) {
      const pivot = a[i][i]
      for (let k = i; k <= this.n; k++) a[i][k] /= pivot
      for (let j = 0; j < this.n; j++) {
        if (j === i) continue
        const factor = a[j][i]
        for (let k = i; k <= this.n; k++) a[j][k] -= factor * a[i][k]
      }
    }
    return a.map((row) => row[this.n])
  }
}

// IRLS with a Cauchy loss. For contour matches only constrain motion
// perpendicular to the contour (sliding along it is unobservable).
export function fit(initial: Pose, points: Match[], cam: CameraModel, rounds = 5, scale = 4, damping = 1): Pose {
  const q = initial.q.clone(),
    t = initial.t.clone()
  for (let iter = 0; iter < rounds; iter++) {
    const ls = new LeastSquares(6)
    for (const { p, pixel, normal, weight = 1 } of points) {
      const r = p.clone().applyQuaternion(q)
      const depth = -t.z - r.z
      const f = cam.focal / depth
      const x = (r.x + t.x) / depth,
        y = (r.y + t.y) / depth
      const dx = pixel[0] - cam.cx - cam.focal * x
      const dy = pixel[1] - cam.cy + cam.focal * y
      const residual = normal ? dx * normal[0] + dy * normal[1] : Math.hypot(dx, dy)
      const w = weight / (1 + (residual / scale) ** 2)
      function add(u: number, v: number) {
        const g = new V(f * u, -f * v, f * (x * u - y * v))
        const rot = r.clone().cross(g)
        ls.add([rot.x, rot.y, rot.z, g.x, g.y, g.z], u * dx + v * dy, w)
      }
      if (normal) add(...normal)
      else {
        add(1, 0)
        add(0, 1)
      }
    }
    const [a, b, c, x, y, z] = ls.solve(damping)
    const axis = new V(a, b, c)
    const angle = axis.length()
    if (!Number.isFinite(angle) || angle > 1 || Math.abs(z) > 3) break
    q.premultiply(new Q().setFromAxisAngle(axis.normalize(), angle))
    t.add(new V(x, y, z))
    if (angle + Math.hypot(x, y, z) < 1e-5) break
  }
  return { q, t }
}

// Increase bandwidth with speed. Use a dead band only for sub-degree
// detector noise, never for a deliberate small rotation.
export class Smooth {
  private last?: Pose
  private at = 0
  update(pose: Pose, at: number) {
    const prev = this.last
    const dt = Math.min(0.1, Math.max(0.008, (at - this.at) / 1000))
    this.at = at
    if (!prev) return (this.last = { q: pose.q.clone(), t: pose.t.clone() })
    const speed = prev.q.angleTo(pose.q) / dt
    const alpha = 1 - Math.exp(-2 * Math.PI * dt * (1.2 + 8 * Math.max(0, speed - 0.12)))
    prev.q.slerp(pose.q, alpha)
    prev.t.lerp(pose.t, Math.max(alpha, 0.55))
    return prev
  }
}
