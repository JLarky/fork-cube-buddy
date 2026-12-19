import { Quaternion } from 'three'
import { cluster, evidence, oriented, supported } from './evidence'
import { fitHull } from './outline'
import { normal, project, rows, type Frame, type Pose, type Estimate } from './geometry'
import { read, refine } from './edges'

function improve(frame: Frame, pose: Pose) {
  const { n, image, camera } = frame
  const colors = []
  for (const s of rows(frame)) {
    if (-s.out.clone().applyQuaternion(pose.q).dot(pose.t) < 1 - 0.06 * pose.t.z) continue
    for (let i = 0; i < n * n; i++) {
      const p = s.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1)
      colors[s.face * n * n + i] = read(image, project(pose, p, camera))
    }
  }
  return refine(frame, pose, pose, colors)
}

export class Locate {
  private last?: Estimate
  private tiles?: number[]
  private pending?: Estimate
  private misses = 0
  // Learn can skip Grid while Edges is healthy. Retain its most recent
  // pose so recovery checks the last location before trying new holds.
  remember(pose: Estimate, tiles: number[]) {
    this.last = pose
    this.tiles = tiles
    this.pending = undefined
    this.misses = 0
  }

  update(frame: Frame, grid?: Estimate) {
    const last = this.last
    const candidates: Pose[] = []
    if (this.pending) candidates.push(this.pending)
    if (last) candidates.push(last)
    if (grid) candidates.push(grid)
    let best: Estimate | undefined,
      score = 0
    let top: Pose | undefined,
      quality = 0
    const test = (seed: Pose) => {
      const rough = improve(frame, seed) ?? seed
      const pose = improve(frame, rough) ?? rough
      const e = evidence(frame, pose)
      if (e.coverage > 0.7 && e.quality > quality) {
        quality = e.quality
        top = pose
      }
      const close = last && last.q.angleTo(pose.q) < 0.2 && this.misses < 4
      const p = close && supported(e, this.tiles) ? { ...pose, confidence: 0.7 } : oriented(pose, e)
      if (e.quality <= score) return
      if (p) {
        score = e.quality
        best = p
      }
    }
    for (const pose of candidates) test(pose)
    if (!best || (!last && (!this.pending || score < 1.34))) {
      const ends = cluster(frame)
      if (ends.length)
        for (const candidate of fitHull(frame, ends, undefined, false, [0, 0.25, -0.25][this.misses % 3])) {
          if (candidate.error < 120) test(candidate.pose)
        }
    }
    // An alignment one row off can have evenly colored tiles but put
    // the fixed centers in the wrong places. Check nearby grid phases.
    if (top && (!last || this.misses > 1) && score < 1.48) {
      const origin: Pose = top
      const pitch = 2 / frame.n
      for (const axis of normal.slice(0, 3)) {
        for (const delta of [-1, 1, -0.55, 0.55]) {
          const q = origin.q.clone().multiply(new Quaternion().setFromAxisAngle(axis, delta * pitch))
          const seed = { q, t: origin.t }
          if (evidence(frame, seed).quality > 0.78) test(seed)
        }
      }
    }
    this.misses++
    const previous = this.pending
    this.pending = best
    if (!best) return
    const ref = previous ?? last
    if (!ref || ref.q.angleTo(best.q) > 0.18 || ref.t.distanceTo(best.t) > 0.65) return
    this.pending = undefined
    this.misses = 0
    this.tiles = evidence(frame, best).tiles
    return (this.last = best)
  }
}
