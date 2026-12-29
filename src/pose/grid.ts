import { LeastSquares } from '../least-squares'
import { outline } from './outline'
import { Quaternion, Vector3 as V } from 'three'
import type { Detection, Engine, RGB } from '../engine'
import { defaultPalette, difference } from '../palette'
import { rotate } from '../tracker'
import {
  basis,
  camera,
  distance,
  fit,
  project,
  rows,
  sides,
  standard,
  visible,
  type Frame,
  type Match,
  type Pose,
  type Side,
  type Estimate,
} from './geometry'

function color(rgb: RGB, palette: RGB[]) {
  const costs = palette.map((ref) => difference(rgb, ref))
  return costs.indexOf(Math.min(...costs))
}

// Map a unit face to normalized sensor coordinates. The first two
// columns of the homography are the camera-space sticker axes up to scale.
function axes(d: Pick<Detection, 'points'>, points: V[], side: Side, camera: Frame['camera']) {
  const ls = new LeastSquares(8)
  d.points.forEach(([u, v], i) => {
    const x = points[i].dot(side.right),
      y = points[i].dot(side.up)
    const a = (u - camera.cx) / camera.focal,
      b = (camera.cy - v) / camera.focal
    ls.add([x, y, 1, 0, 0, 0, -a * x, -a * y], a)
    ls.add([0, 0, 0, x, y, 1, -b * x, -b * y], b)
  })
  const [a, b, c, d1, e, f, g, h] = ls.solve()
  const right = new V(a, d1, -g),
    up = new V(b, e, -h)
  const origin = new V(c, f, -1).multiplyScalar(2 / (right.length() + up.length()))
  right.normalize()
  up.addScaledVector(right, -up.dot(right)).normalize()
  return { right, up, origin }
}

export function gridRotation(d: Pick<Detection, 'points' | 'outer'>, face: number) {
  const n = Math.sqrt(d.points.length), side = rows({ n, outer: d.outer })[face]
  const points = d.points.map((_, i) => side.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1))
  const { right, up } = axes(d, points, side, camera(480))
  return basis(right, up).multiply(basis(side.right, side.up).invert())
}

export function seeds(d: Pick<Detection, 'points'>, points: V[], side: Side, { camera }: Frame) {
  const { right, up, origin } = axes(d, points, side, camera)
  const normal = right.clone().cross(up)
  const ray = origin.clone().normalize()
  // The second planar solution reflects the normal around the viewing ray.
  const flipped = ray.multiplyScalar(2 * ray.dot(normal)).sub(normal)
  const tilt = new Quaternion().setFromUnitVectors(normal, flipped)
  const poses: Pose[] = []
  for (const rotation of [new Quaternion(), tilt]) {
    let x = right.clone().applyQuaternion(rotation),
      y = up.clone().applyQuaternion(rotation)
    for (let k = 0; k < 4; k++) {
      const q = basis(x, y).multiply(basis(side.right, side.up).invert())
      poses.push({ q, t: origin.clone().sub(side.out.clone().applyQuaternion(q)) })
      const next = x.clone().negate()
      x = y
      y = next
    }
  }
  return poses
}

function detect(engine: Engine, image: ImageData, n: number) {
  if (n !== 3) return engine.detectBig(image, n)
  const grids = engine.detectAll(image, true)
  return grids.length ? grids : engine.detectAll(image)
}

export class Grid {
  detections?: Detection[]
  private last?: Estimate
  private recovery?: Estimate
  private lost = 0

  constructor(
    private engine: Engine,
    private lessonRecovery = false,
  ) {}

  update(frame: Frame, detected = detect(this.engine, frame.image, frame.n)): Estimate | undefined {
    this.detections = detected
    const { n, camera, palette = defaultPalette } = frame
    const grids = detected
      .filter((d) => d.points.length === n * n && d.confidence >= 0.5)
      .map((d) => {
        const side = sides[color(d.colors[(n * n - 1) / 2], palette)]
        const { at } = rows({ n, outer: d.outer })[side.face]
        const points = d.points.map((_, i) => at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1))
        const rolls = [0, 1, 2, 3].map((k) => rotate(d.points, k))
        return { d, side, points, rolls }
      })
    const last = this.last
    const prior = last?.q ?? standard('UF')
    let best: { score: number; pose: Pose; points: Match[]; support: number } | undefined
    const candidates = grids.flatMap(({ d, points, side }) => seeds(d, points, side, frame))
    if (last) candidates.push(last)
    for (const pose of candidates) {
      if (!(pose.t.z < -2 && pose.t.z > -50)) continue
      const width = (-2 * camera.focal) / pose.t.z
      const matches: Match[] = []
      let score = 0,
        support = 0
      for (const { points, side, rolls } of grids) {
        if (!visible(pose, side)) continue
        const projected = points.map((p) => project(pose, p, camera))
        const costs = rolls.map((r) =>
          Math.sqrt(r.reduce((sum, px, i) => sum + distance(px, projected[i]) ** 2, 0) / points.length),
        )
        const error = Math.min(...costs)
        if (error > width * 0.14) continue
        const pixels = rolls[costs.indexOf(error)]
        points.forEach((p, i) => matches.push({ p, pixel: pixels[i] }))
        support++
        score += 2 - (error / width) * 6
      }
      if (!support) continue
      score -= prior.angleTo(pose.q) * (last ? 0.28 : 0.02)
      if (!best || score > best.score) best = { score, pose, points: matches, support }
    }
    this.lost++
    if (!best) {
      if (!this.lessonRecovery) return
      const recovery = outline(frame, last, this.lost > 6)
      const stable = recovery && this.recovery && this.recovery.q.angleTo(recovery.q) < 0.08
      this.recovery = recovery
      if (recovery && (!last || last.q.angleTo(recovery.q) < 0.6 || (this.lost > 7 && stable))) {
        this.last = recovery
        this.lost = 0
        this.recovery = undefined
        return recovery
      }
      return
    }
    const pose = fit(best.pose, best.points, camera)
    const rms = Math.sqrt(
      best.points.reduce((sum, m) => sum + distance(m.pixel, project(pose, m.p, camera)) ** 2, 0) / best.points.length,
    )
    const relative = (rms * -pose.t.z) / (2 * camera.focal)
    if (!(relative < 0.046) || pose.t.z >= -2) return
    // An isolated misread center must not rotate the cube by a quarter
    // turn. Require neighboring centers to relocalize after a long gap.
    if (last && pose.q.angleTo(last.q) > 0.63 && (this.lost < 5 || best.support < 2)) return
    this.lost = 0
    this.recovery = undefined
    return (this.last = { ...pose, confidence: Math.min(1, 0.6 + best.support * 0.16 - relative * 6) })
  }
}
