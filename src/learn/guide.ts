import { Quaternion, Vector3 } from 'three'
import { standard } from '../pose/geometry'

const radians = Math.PI / 180
const x = new Vector3(1, 0, 0)
const y = new Vector3(0, 1, 0)
const z = new Vector3(0, 0, 1)
const turned = (axis: Vector3, degrees: number) => new Quaternion().setFromAxisAngle(axis, degrees * radians)
const between = (a: number, low: number, high: number) => Math.min(high, Math.max(low, a))
const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180

// The top seen a little from above, like the big cube.
const above = turned(x, 25)
const corner = above.clone().multiply(turned(y, (-0.58 * 180) / Math.PI))

// Which way to turn the whole cube: around the wanted front (roll), top
// (spin) or right side (tip). `frame` takes those axes to the picture.
export type Arrow = { kind: 'roll' | 'spin' | 'tip'; degrees: number; yaw: number; frame: Quaternion }
const axes = [
  { kind: 'roll', axis: z, handicap: 0 },
  { kind: 'spin', axis: y, handicap: 15 },
  { kind: 'tip', axis: x, handicap: 25 },
] as const
type Axis = (typeof axes)[number]

// A turn about one axis, out of a rotation: the angle that gets closest.
const part = (q: Quaternion, axis: Vector3) => wrap((2 * Math.atan2(axis.dot(new Vector3(q.x, q.y, q.z)), q.w)) / radians)

// Compares the cube in someone's hands, as they see it, with the hold on
// screen. People hold a cube straight on or corner-on: the wanted front may
// face them, or be the left one of two sides.
export class Guide {
  right = false
  private turned: Quaternion // undoes the wanted hold
  // The movement under way: its axis, and the pose it leads to.
  private now?: Axis & { yaw: number; frame: Quaternion; least: number; sign: number }

  // `half` says which way round to go at half a turn, as in the animation.
  constructor(
    hold: string,
    private half?: Quaternion,
  ) {
    this.turned = corner.clone().invert().multiply(standard(hold)).invert()
  }

  // Both are relative to the wanted hold seen straight on from this height.
  private matches(q: Quaternion, [most, left, right]: number[]) {
    const front = z.clone().applyQuaternion(q)
    const facing = Math.atan2(front.x, front.z) / radians
    return y.clone().applyQuaternion(q).angleTo(y) / radians < most && facing > left && facing < right
  }

  // The fewest movements to a hold we accept, then the shortest.
  private plan(q: Quaternion) {
    let best = { cost: Infinity, axis: axes[0] as Axis, yaw: -20 }
    for (const yaw of [-44, -32, -20, -8, 4]) {
      const goal = turned(y, yaw)
      const start = goal.clone().invert().multiply(q)
      // The cube as this hold sees it: turn it until nothing is left.
      const after = (from: Quaternion, { axis }: Axis) => {
        const degrees = part(from.clone().invert(), axis)
        return { degrees, to: turned(axis, degrees).multiply(from) }
      }
      const good = (p: Quaternion) => this.matches(goal.clone().multiply(p), [18, -52, 14])
      for (const a of axes) {
        const one = after(start, a)
        const once = Math.abs(one.degrees) + a.handicap
        let cost = 200 + once
        if (!good(one.to)) {
          cost = Infinity
          for (const b of axes) {
            const two = after(one.to, b)
            const left = two.to.angleTo(new Quaternion()) / radians
            cost = Math.min(cost, 400 + once + Math.abs(two.degrees) + b.handicap / 2 + (good(two.to) ? 0 : 200 + 2 * left))
          }
        }
        if (cost < best.cost) best = { cost, axis: a, yaw }
      }
    }
    return best
  }

  // The wanted hold, at the angle they have chosen.
  lined(near: Quaternion) {
    const q = above.clone().invert().multiply(near).multiply(this.turned)
    return above.clone().multiply(turned(y, part(q, y))).multiply(this.turned.clone().invert())
  }

  // One movement at a time, to its end. Nothing is left to do when right.
  update(near: Quaternion): Arrow | undefined {
    const q = above.clone().invert().multiply(near).multiply(this.turned)
    this.right = this.matches(q, this.right ? [45, -75, 38] : [32, -62, 26])
    if (this.right) {
      this.now = undefined
      return
    }
    const size = this.now && Math.abs(this.left(q, this.now))
    if (!this.now || size! < 10 || size! > this.now.least + 40) {
      const { axis, yaw } = this.plan(q)
      const same = this.now?.kind === axis.kind
      this.now = { ...axis, yaw, frame: above.clone().multiply(turned(y, yaw)), least: Infinity, sign: same ? this.now!.sign : 0 }
    }
    const { now } = this
    let degrees = this.left(q, now)
    now.least = Math.min(now.least, Math.abs(degrees))
    if (!now.sign && this.half) now.sign = Math.sign(Math.round(part(this.half, now.axis)))
    // At about half a turn both ways are as good. Don't change our mind.
    if (now.sign && Math.abs(degrees) > 150 && Math.sign(degrees) !== now.sign) degrees += 360 * now.sign
    now.sign = Math.sign(degrees) || 1
    return { kind: now.kind, degrees: between(degrees, -200, 200), yaw: now.yaw, frame: now.frame }
  }

  // How far to turn around an axis of the wanted hold.
  private left(q: Quaternion, { yaw, axis }: { yaw: number; axis: Vector3 }) {
    return part(q.clone().invert().multiply(turned(y, yaw)), axis)
  }
}

// On the canvas of "Your side", with the cube 2 wide at `distance`.
export function drawArrow(ctx: CanvasRenderingContext2D, { kind, degrees, yaw, frame }: Arrow, distance: number, front: boolean) {
  const w = ctx.canvas.width
  const { axis, middle, offset } = {
    roll: { axis: z, middle: y, offset: 1.05 },
    spin: { axis: y, middle: z.clone().applyAxisAngle(y, -yaw * radians), offset: -0.1 },
    tip: { axis: x, middle: z, offset: 0.35 },
  }[kind]
  const length = Math.max(14, Math.abs(degrees) - 12)
  const way = Math.sign(degrees)
  const at = (t: number) => {
    const p = middle.clone().applyAxisAngle(axis, way * (t - 0.5) * length * radians)
    p.multiplyScalar(2.02).addScaledVector(axis, offset).applyQuaternion(frame)
    const scale = (1.1 * w) / (distance - p.z)
    return { x: w / 2 + p.x * scale, y: w / 2 - p.y * scale, front: kind === 'roll' || p.z > -0.2 }
  }
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = w * 0.03
  ctx.strokeStyle = ctx.fillStyle = '#ffd931'
  const steps = 48
  for (let k = 0; k < steps; k++) {
    const a = at(k / steps)
    const b = at((k + 1) / steps)
    if (a.front !== front) continue
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  const tip = at(1)
  if (tip.front === front) {
    const back = at(1 - Math.min(0.5, 5 / length))
    const size = w * 0.058
    ctx.translate(tip.x, tip.y)
    ctx.rotate(Math.atan2(tip.y - back.y, tip.x - back.x))
    ctx.beginPath()
    ctx.moveTo(size * 1.25, 0)
    ctx.lineTo(-size * 0.55, -size)
    ctx.lineTo(-size * 0.55, size)
    ctx.fill()
  }
  ctx.restore()
}
