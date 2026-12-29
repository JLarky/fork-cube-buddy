import { Quaternion } from 'three'
import type { Detection, RGB } from '../engine'
import { seeds } from './grid'
import { turns } from './outline'
import type { Check } from './neighbors'
import { fit, project, rows, sides, type Frame, type Match, type Pixel, type Pose } from './geometry'

// Where a big cube is, from the dark holes where four pieces meet. They lie on
// every side in the same places whatever its colors, so this never looks at
// what we expect to see. One side found by the scanner gives a first guess, the
// last picture another one.
export type BoxSide = { face: number; facing: number; seen: number; hits: number; error: number }
export type Box = Pose & { sides: BoxSide[]; hits: number; score: number }

export const facing = ({ q, t }: Pose, face: number) =>
  (-sides[face].out.clone().applyQuaternion(q).dot(t) - 1) / -t.z

export function brightness({ width, height, data }: ImageData) {
  const light = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < light.length; i++, j += 4) light[i] = Math.max(data[j], data[j + 1], data[j + 2])
  return light
}

// The hole nearest to where one should be. `a` and `b` are the tile's edges in
// pixels: a hole is darker than the four pieces around it and than the seams.
function hole(light: Uint8Array, w: number, [x0, y0]: Pixel, a: Pixel, b: Pixel, reach: number) {
  const size = Math.min(Math.hypot(...a), Math.hypot(...b)), r = Math.max(1.5, reach * size)
  let best = 0, found: Pixel | undefined
  const around = [[.3, .3], [.3, -.3], [-.3, .3], [-.3, -.3], [.28, 0], [-.28, 0], [0, .28], [0, -.28]]
    .map(([u, v]) => Math.round(u * a[0] + v * b[0]) + w * Math.round(u * a[1] + v * b[1]))
  const edge = Math.ceil(.35 * (Math.max(Math.abs(a[0]) + Math.abs(b[0]), Math.abs(a[1]) + Math.abs(b[1])))) + 1
  const left = Math.max(edge, Math.ceil(x0 - r)), right = Math.min(w - 1 - edge, Math.floor(x0 + r))
  const top = Math.max(edge, Math.ceil(y0 - r)), bottom = Math.min(w - 1 - edge, Math.floor(y0 + r))
  for (let y = top; y <= bottom; y++) for (let x = left, i = y * w + x; x <= right; x++, i++) {
    const v = light[i]
    if (v >= light[i - 1] || v > light[i + 1] || v >= light[i - w] || v > light[i + w]) continue
    const d2 = (x - x0) ** 2 + (y - y0) ** 2
    if (d2 > r * r) continue
    let dark = 255, total = 0
    for (let k = 0; k < 4; k++) {
      const d = light[i + around[k]] - v
      if (d < dark) dark = d
      total += Math.min(80, d)
    }
    if (dark < 14) continue
    let count = 0
    for (let k = 4; k < 8; k++) {
      const d = light[i + around[k]] - v
      if (d > 6) count++
      total += Math.min(60, d)
    }
    if (count < 3) continue
    const score = total * (1 - .5 * d2 / (r * r))
    if (score > best) {
      best = score
      found = [x, y]
    }
  }
  return found
}

type Look = Pick<Frame, 'n' | 'outer' | 'camera'>
export const steepest = .16 // a side seen flatter than this tells nothing

// Between two pieces there is a dark line, or one color ends and another
// begins. Look for it across the line, from `reach` tiles before to after it.
function seam({ data, width: w }: ImageData, [x0, y0]: Pixel, [nx, ny]: Pixel, size: number, reach: number) {
  const gap = Math.max(2, .17 * size), r = Math.max(1.5, reach * size)
  const at = (d: number) => {
    const x = Math.round(x0 + d * nx), y = Math.round(y0 + d * ny)
    return x < 0 || y < 0 || x >= w || y >= w ? -1 : 4 * (y * w + x)
  }
  let best = 26, found: number | undefined, sum = 0, weight = 0
  for (let d = -r; d <= r + .01; d += .5) {
    const a = at(d - gap), b = at(d + gap), c = at(d)
    if (a < 0 || b < 0 || c < 0) continue
    let change = 0, dip = 255
    for (let k = 0; k < 3; k++) change += Math.abs(data[a + k] - data[b + k])
    const high = (i: number) => Math.max(data[i], data[i + 1], data[i + 2])
    dip = Math.min(high(a), high(b)) - high(c)
    const value = (Math.min(120, change) + 1.5 * Math.max(0, Math.min(60, dip))) * (1 - .35 * Math.abs(d) / r)
    if (value > best + 4) {
      best = value
      sum = d
      weight = 1
    } else if (value > best - 4 && weight) {
      sum += d // the middle of a plateau
      weight++
    }
    if (weight) found = sum / weight
  }
  return found
}

// The holes and seams near where this pose expects them.
function marks(image: ImageData, light: Uint8Array, frame: Look, pose: Pose, reach: number, deep = 2) {
  const { n, camera } = frame, w = image.width, m = n + 1, found: Match[] = [], all: BoxSide[] = []
  const look = sides.map(s => facing(pose, s.face)), front = sides[look.indexOf(Math.max(...look))].out
  for (const side of rows(frame)) {
    const c = look[side.face]
    if (c < steepest) continue
    const at = Array.from({ length: m * m }, (_, i) => side.at(2 * (i % m) / n - 1, 2 * Math.floor(i / m) / n - 1))
    const pixel = at.map(p => project(pose, p, camera))
    const one: BoxSide = { face: side.face, facing: c, seen: 0, hits: 0, error: 0 }
    const count = (off: number) => {
      if (off > .16) return
      one.hits++
      one.error += off * off
    }
    for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) {
      const k = j * m + i, p = pixel[k]
      if (p[0] < 0 || p[1] < 0 || p[0] >= w || p[1] >= w || 1 - at[k].dot(front) > deep) continue
      const half = (d: number): Pixel => [(pixel[k + d][0] - pixel[k - d][0]) / 2, (pixel[k + d][1] - pixel[k - d][1]) / 2]
      const a = half(1), b = half(m), hit = c > .3 ? hole(light, w, p, a, b, reach) : undefined
      if (!hit) continue
      found.push({ p: at[k], pixel: hit, weight: 2 * Math.sqrt(c) })
    }
    for (const [step, across] of [[1, m], [m, 1]]) for (let j = 1; j < n; j++) for (let i = 0; i < n; i++) {
      const k = across * j + step * i, [x0, y0] = pixel[k], [x1, y1] = pixel[k + step]
      const long = Math.hypot(x1 - x0, y1 - y0)
      if (long < 3) continue
      const line: Pixel = [(y0 - y1) / long, (x1 - x0) / long]
      const [u, v] = pixel[k + across], [s, t] = pixel[k - across]
      const size = Math.abs((u - s) * line[0] + (v - t) * line[1]) / 2
      if (size < 5) continue
      for (const h of [.32, .68]) {
        const p = at[k].clone().lerp(at[k + step], h), q = project(pose, p, camera)
        if (q[0] < 0 || q[1] < 0 || q[0] >= w || q[1] >= w || 1 - p.dot(front) > deep) continue
        one.seen++
        const d = seam(image, q, line, size, reach)
        if (d === undefined) continue
        count(Math.abs(d) / size)
        found.push({ p, pixel: [q[0] + d * line[0], q[1] + d * line[1]], normal: line, weight: .5 * Math.sqrt(c) })
      }
    }
    if (one.hits) one.error = Math.sqrt(one.error / one.hits)
    if (one.seen) all.push(one)
  }
  return { found, all }
}

// Line a guess up with the marks, then judge it by how many are where they
// should be. A guess that is one tile off misses a whole row of them.
export function settle(image: ImageData, light: Uint8Array, frame: Look, guess: Pose, reach = .4): Box | undefined {
  let pose = guess
  // How far a neighbor reaches back is known best next to the front: go from
  // there, or its rows may be taken for the next ones.
  for (const [r, deep] of [[reach, .5], [.35, .9], [.3, 1.5], [.25, 2]]) {
    const { found } = marks(image, light, frame, pose, r, deep)
    if (found.length < 12) return
    pose = fit(pose, found, frame.camera, 3, 2, 1e-3)
    if (!(pose.t.z < -2.5 && pose.t.z > -50)) return
  }
  const { all } = marks(image, light, frame, pose, .25)
  let score = 0, weight = 0, hits = 0
  for (const s of all) {
    score += s.facing * s.hits / s.seen
    weight += s.facing
    hits += s.hits
  }
  return { ...pose, sides: all, hits, score: score / Math.max(.01, weight) }
}

// Where each tile of each side is on the cube, for each of the 24 ways it can
// be held within the same outline.
const known = new Map<number, number[][]>()
export function places(n: number) {
  let all = known.get(n)
  if (!all) {
    all = turns.map(turn => sides.flatMap(side => Array.from({ length: n * n }, (_, i) => {
      const back = turn.clone().invert()
      const out = side.out.clone().applyQuaternion(back)
      const at = side.at((2 * (i % n) + 1) / n - 1, (2 * Math.floor(i / n) + 1) / n - 1).applyQuaternion(back)
      const s = sides.find(s => s.out.dot(out) > .99)!
      const row = Math.round(((1 - at.dot(s.up)) * n - 1) / 2), column = Math.round(((1 + at.dot(s.right)) * n - 1) / 2)
      return (s.face * n + row) * n + column
    })))
    known.set(n, all)
  }
  return all
}

export type Tile = { i: number; rgb: RGB; stable: number; facing: number; x: number; y: number }

// The tiles of all sides that can be seen, each on its own.
const spots = [[0, 0], [.2, .2], [-.2, .2], [.2, -.2], [-.2, -.2], [.22, 0], [-.22, 0], [0, .22], [0, -.22]]
export function tiles({ data, width: w }: ImageData, frame: Look, pose: Pose, least = .2) {
  const { n, camera } = frame, found: Tile[] = []
  for (const side of rows(frame)) {
    const c = facing(pose, side.face)
    if (c < least) continue
    for (let i = 0; i < n * n; i++) {
      const u = (2 * (i % n) + 1) / n - 1, v = (2 * Math.floor(i / n) + 1) / n - 1
      const rgb = spots.flatMap(([a, b]) => {
        const [x, y] = project(pose, side.at(u + 2 * a / n, v + 2 * b / n), camera).map(Math.round)
        const j = 4 * (y * w + x)
        return x < 0 || y < 0 || x >= w || y >= w ? [] : [[data[j], data[j + 1], data[j + 2]] as RGB]
      })
      if (rgb.length < spots.length) continue
      const middle = [0, 1, 2].map(k => rgb.map(c => c[k]).sort((a, b) => a - b)[rgb.length >> 1]) as RGB
      const stable = rgb.filter(c => Math.abs(c[0] - middle[0]) + Math.abs(c[1] - middle[1]) + Math.abs(c[2] - middle[2]) < 60).length
      const [x, y] = project(pose, side.at(u, v), camera)
      found.push({ i: side.face * n * n + i, rgb: middle, stable: stable / rgb.length, facing: c, x, y })
    }
  }
  return found
}

// How many of one side's crossings have their dark hole where it should be.
export function gaps(light: Uint8Array, w: number, frame: Look, pose: Pose, face: number) {
  const { n, camera } = frame, side = rows(frame)[face], m = n - 1
  const at = (i: number, j: number) => project(pose, side.at(2 * i / n - 1, 2 * j / n - 1), camera)
  let hits = 0
  for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) {
    const [l, r, u, d] = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)]
    if (hole(light, w, at(i, j), [(r[0] - l[0]) / 2, (r[1] - l[1]) / 2], [(d[0] - u[0]) / 2, (d[1] - u[1]) / 2], .2)) hits++
  }
  return hits / m / m
}

// The two ways a flat side can lean, for one found by the scanner. `right` and
// `down`: its grid lies that many tiles off, and what is beyond the side is left out.
export function guesses(d: Detection, frame: Look, right = 0, down = 0) {
  const { n } = frame, side = sides[2], { at } = rows({ n, outer: n === 5 ? frame.outer : d.outer ?? frame.outer })[2]
  const on = d.points.flatMap((pixel, i) => {
    const u = i % n + right, v = Math.floor(i / n) + down
    return u < 0 || v < 0 || u >= n || v >= n ? [] : [{ pixel, p: at((2 * u + 1) / n - 1, (2 * v + 1) / n - 1) }]
  })
  const all = seeds({ points: on.map(o => o.pixel) }, on.map(o => o.p), side, frame as Frame)
  return [all[0], all[4]]
}

// How sharply one side's grid lies on the picture: there is something at every
// seam, and nothing in the middle of a tile. -1 to 1.
export function contrast({ data, width: w }: ImageData, frame: Look, pose: Pose, face: number) {
  const { n, camera } = frame, side = rows(frame)[face]
  let seams = 0, inner = 0, a = 0, b = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (2 * i + 1) / n - 1, v = (2 * j + 1) / n - 1
    for (const [du, dv, last] of [[1, 0, i === n - 1], [0, 1, j === n - 1]] as const) {
      const from = project(pose, side.at(u - .36 * du / n, v - .36 * dv / n), camera)
      const to = project(pose, side.at(u + .36 * du / n, v + .36 * dv / n), camera)
      const long = Math.hypot(to[0] - from[0], to[1] - from[1]) / .36 // a tile
      const x = (from[0] + to[0]) / 2, y = (from[1] + to[1]) / 2
      const step = Math.max(2, .17 * long) / (.36 * long), ex = (to[0] - from[0]) * step, ey = (to[1] - from[1]) * step
      const read = (x: number, y: number) => {
        const p = [[x - ex, y - ey], [x + ex, y + ey], [x, y]].map(([x, y]) =>
          x < 0 || y < 0 || x >= w - .5 || y >= w - .5 ? -1 : 4 * (Math.round(y) * w + Math.round(x)))
        if (p.some(i => i < 0)) return
        const high = (i: number) => Math.max(data[i], data[i + 1], data[i + 2])
        let change = 0
        for (let k = 0; k < 3; k++) change += Math.abs(data[p[0] + k] - data[p[1] + k])
        return Math.min(1, (change + 1.5 * Math.max(0, Math.min(high(p[0]), high(p[1])) - high(p[2]))) / 60)
      }
      const flat = read(x, y)
      if (flat !== undefined) {
        inner += flat
        b++
      }
      if (last) continue
      const [sx, sy] = project(pose, side.at(u + du / n, v + dv / n), camera), edge = read(sx, sy)
      if (edge === undefined) continue
      seams += edge
      a++
    }
  }
  return a && b ? seams / a - inner / b : -1
}

export function clear(image: ImageData, frame: Look, pose: Pose) {
  let total = 0, weight = 0
  for (const { face } of sides) {
    const c = facing(pose, face)
    if (c < steepest) continue
    total += c * contrast(image, frame, pose, face)
    weight += c
  }
  return total / Math.max(.01, weight)
}

// Seen nearly straight on, a side hardly tells how it leans, and its neighbor
// can slip by a row. Lean it bit by bit and look where the neighbor fits.
function leaning(image: ImageData, frame: Look, pose: Pose): Pose[] {
  const look = sides.map(s => facing(pose, s.face)), side = sides[look.indexOf(Math.max(...look))]
  const middle = side.out.clone().applyQuaternion(pose.q).add(pose.t)
  return [side.right, side.up].flatMap(axis => {
    const steps = Array.from({ length: 23 }, (_, i) => {
      const q = pose.q.clone().multiply(new Quaternion().setFromAxisAngle(axis, .035 * (i - 11)))
      const p = { q, t: middle.clone().sub(side.out.clone().applyQuaternion(q)) }
      let value = 0
      for (const s of sides) {
        if (s.face === side.face || Math.abs(s.out.dot(axis)) > .5) continue
        const c = facing(p, s.face)
        if (c > steepest) value = Math.max(value, contrast(image, frame, p, s.face))
      }
      return { p, value }
    })
    return steps.filter(({ value }, i) => value > .15 && value >= (steps[i - 1]?.value ?? 0) && value > (steps[i + 1]?.value ?? 0))
      .sort((a, b) => b.value - a.value).slice(0, 3).map(s => s.p)
  })
}

// One row up, down, left or right: the scanner may take four rows of a side
// and the first one of its neighbor for a whole side.
function shifted(frame: Look, pose: Pose): Pose[] {
  const look = sides.map(s => facing(pose, s.face)), { right, up } = sides[look.indexOf(Math.max(...look))]
  return [right, right.clone().negate(), up, up.clone().negate()].map(v =>
    ({ q: pose.q.clone(), t: pose.t.clone().addScaledVector(v.clone().applyQuaternion(pose.q), 2 / frame.n) }))
}

export const enough = .6 // fits as well as a cube held still does

// Finds the cube in each picture, starting from where it was in the last one.
export class Boxes {
  last?: Box
  private before?: Pose
  private at = -Infinity
  private gap = 100

  reset() {
    this.last = this.before = undefined
  }

  update(image: ImageData, frame: Look, found: Detection[], at: number, light = brightness(image), until = Infinity, check?: Check): Box | undefined {
    let best: Box | undefined
    const tried = (pose: Pose) => {
      if (best && performance.now() > until) return
      const box = settle(image, light, frame, pose)
      if (!box) return
      box.score = clear(image, frame, box)
      if (!best || box.score > best.score) best = box
    }
    const good = () => !!best && best.score >= enough
    const { last, before } = this, passed = at - this.at
    if (last && passed < 350) {
      tried(last)
      if (before && !good()) {
        const ahead = Math.min(1.5, passed / this.gap)
        const spin = last.q.clone().multiply(before.q.clone().invert())
        tried({ q: new Quaternion().slerp(spin, ahead).multiply(last.q), t: last.t.clone().addScaledVector(last.t.clone().sub(before.t), ahead) })
      }
    }
    if (!good()) for (const d of found) guesses(d, frame).forEach(tried)
    if (best && !good()) leaning(image, frame, best).forEach(tried)
    if (best && !good()) shifted(frame, best).forEach(tried)
    if (!best || best.score < .25) {
      if (passed > 350) this.reset()
      return
    }
    this.before = last && passed < 350 ? named(last, best) : undefined
    this.gap = passed
    this.at = at
    const { box, sure } = check?.(best) ?? { box: best, sure: true }
    this.last = box
    return sure ? box : undefined
  }
}

// The same outline can be named in 24 ways. Take the one nearest to the last.
function named(last: Pose, now: Pose): Pose {
  const turn = turns.reduce((a, b) => last.q.clone().multiply(a).angleTo(now.q) < last.q.clone().multiply(b).angleTo(now.q) ? a : b)
  return { q: last.q.clone().multiply(turn), t: last.t }
}

// How wide the camera looks, and how wide the cube's outer rows are: neither
// changes. Start from what is usual, and compare a little more or less of each
// while the cube is well in view.
export class Lens {
  focal = 1.05 // in picture widths
  outer: number
  private turn = 0
  private gains = new Map<number, number[]>()

  constructor(n: number) {
    this.outer = n > 6 ? 1.5 : 1.2
  }

  learn(image: ImageData, light: Uint8Array, frame: (focal: number, outer: number) => Look, box: Box) {
    // One side alone fits any lens.
    if (box.score < .4 || box.sides.filter(s => s.facing > .3 && s.hits > .6 * s.seen).length < 2) return
    const k = this.turn++ % 4, by = k % 2 ? 1 : -1
    const focal = k < 2 ? this.focal * 1.08 ** by : this.focal, outer = k < 2 ? this.outer : this.outer + .07 * by
    if (focal < .6 || focal > 2 || outer < .95 || outer > 1.75) return
    const t = box.t.clone()
    t.z *= focal / this.focal
    const other = frame(focal, outer), now = settle(image, light, other, { q: box.q, t })
    const gains = [...this.gains.get(k) ?? [], (now ? clear(image, other, now) : 0) - box.score].slice(-16)
    this.gains.set(k, gains)
    // Far off, a few pictures tell. Near, only many do.
    const gain = gains.reduce((a, b) => a + b) / gains.length
    if (!(gains.length >= 5 && gain > .025 || gains.length === 16 && gain > .012)) return
    this.focal = focal
    this.outer = outer
    this.gains.clear()
  }
}
