import { Quaternion, Vector3 } from 'three'
import { normal, standard } from './geometry'
import { faces } from '../engine'

const radians = Math.PI / 180
// People look at their cube from a little above.
const height = 27
// In degrees: how far an upright side leans to the viewer.
const lean = ({ y, z }: Vector3) => Math.atan2(z, y) / radians
const leaning = (angle: number) => new Vector3(0, Math.cos(angle * radians), Math.sin(angle * radians))
const halfway = (vertical: Vector3) => new Quaternion().setFromAxisAngle(vertical, Math.PI)

// Where the learner's eyes are, from how the cube is held before the camera.
// A webcam looks at the learner's cube from its far side: level with the eyes
// (then the top leans away from it), or down into the lap (then it sees the top).
// We only estimate that one angle, slowly. A quick tilt of the cube is a tilt.
// A phone's rear camera sees about what the eyes see: only a confirmed hold
// changes that view.
export class Eyes {
  turn?: Quaternion // from the camera to the eyes, as shown
  private exact?: Quaternion // from a confirmed hold
  private base = 5 // how far the top leans to the camera as a rule
  private top?: number // the side that points up
  private recent: { at: number; lean: number }[] = []
  private since?: number
  private moving?: number
  private path: { at: number; q: Quaternion }[] = []

  constructor(private rear: boolean) {}

  confirm(hold: string, q: Quaternion, pose = standard(hold)) {
    this.exact = pose.clone().multiply(q.clone().invert())
    this.turn ??= this.exact.clone()
    this.top = faces.indexOf(hold[0])
    this.base = lean(normal[this.top].clone().applyQuaternion(q))
    this.recent = []
    this.moving = undefined
  }

  update(q: Quaternion, at: number) {
    // While the cube is being turned around, which side points up says
    // nothing about where we look from. Wait for it to come to rest.
    this.path = this.path.filter((p) => p.at > at - 300 && p.at <= at)
    this.path.push({ at, q: q.clone() })
    if (this.turn && this.path[0].q.angleTo(q) > 14 * radians) {
      this.recent = []
      return
    }
    const before = this.recent.at(-1)?.at ?? at
    const dt = Math.max(0, Math.min(100, at - before))
    this.since ??= at
    this.top = this.upright(q)
    this.recent = this.recent.filter((r) => r.at > at - 1000 && r.at <= at)
    this.recent.push({ at, lean: lean(normal[this.top].clone().applyQuaternion(q)) })
    const leans = this.recent.map((r) => r.lean).sort((a, b) => a - b)
    const middle = leans[leans.length >> 1]
    const off = middle - this.base
    if (!this.exact && at - this.since < 500) this.base = middle
    else {
      // Another position: the cube has been leaning differently for a while.
      const lasting = leans.filter((l) => (l - this.base) * Math.sign(off) > 15).length > 0.85 * leans.length
      if (at - this.recent[0].at > 700 && Math.abs(off) > 22 && lasting) {
        this.moving ??= at
        if (!this.rear) this.exact = undefined
      }
      // Follow until the cube has come to rest in its new position.
      const spread = leans[Math.floor(leans.length * 0.9)] - leans[Math.floor(leans.length * 0.1)]
      if (this.moving !== undefined && (at - this.moving > 2000 || (Math.abs(off) < 3 && spread < 8)))
        this.moving = undefined
      if (this.moving !== undefined) this.base = middle
      else if (!this.exact) this.base += (off * dt) / 8000
    }
    const goal = this.exact ?? (this.rear ? new Quaternion() : this.estimate())
    if (!this.turn) this.turn = goal.clone()
    else {
      const angle = this.turn.angleTo(goal)
      this.turn.rotateTowards(goal, Math.min((angle * dt) / 220, (110 * radians * dt) / 1000))
    }
  }

  // The same height from the other side, which is the webcam's own view.
  opposite(near: Quaternion) {
    let angle = height
    if (!this.rear && this.turn) {
      const camera = new Vector3(0, 0, 1).applyQuaternion(this.turn)
      angle = Math.atan2(camera.y, -camera.z) / radians / 2
    }
    return near.clone().premultiply(halfway(leaning(angle)))
  }

  private estimate() {
    // Halfway around the true vertical, with the eyes as high as the camera.
    return halfway(leaning((height + this.base) / 2))
  }

  // Which side points up? Seen from the front the next one is a quarter turn
  // off, so mostly it is the one nearest to what we expect.
  private upright(q: Quaternion) {
    const expected = leaning(this.base)
    const sides = normal.map((n, i) => {
      const v = n.clone().applyQuaternion(q)
      const angle = lean(v)
      const sideways = Math.asin(Math.min(1, Math.abs(v.x))) / radians
      const odd = Math.max(0, -40 - angle, angle - 60)
      const cost = sideways + 2 * odd + 0.3 * Math.abs(angle - this.base) - (i === this.top ? 15 : 0)
      return { i, cost, away: v.angleTo(expected) / radians }
    })
    const nearest = sides.reduce((a, b) => (a.away < b.away ? a : b))
    if (this.top !== undefined && nearest.away < (nearest.i === this.top ? 28 : 14)) return nearest.i
    return sides.reduce((a, b) => (a.cost < b.cost ? a : b)).i
  }
}
