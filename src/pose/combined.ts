import { Edges } from './edges'
import { Locate } from './locate'
import { evidence, supported } from './evidence'
import { Quaternion, Vector3 } from 'three'
import {
  fit,
  project,
  rows,
  sides,
  normal,
  type Frame,
  type Estimate,
  type Pose,
  type Match,
  type Pixel,
} from './geometry'
import { fitHull, turns } from './outline'
import { pyramid, follow } from './flow'

// Work in hue and saturation, with a separate neutral class for white.
class Paint {
  hues = [0, -7, 140, 56, 11, 210]
  white = 0.31
  map = new Uint8Array(480 * 480)
  scan({ image: { data, width } }: Frame) {
    const h = this.hues
    for (let i = 0, j = 0; i < width * width; i++, j += 4) {
      const r = data[j],
        g = data[j + 1],
        b = data[j + 2],
        v = Math.max(r, g, b),
        d = v - Math.min(r, g, b)
      let k = 6
      if (v > 44 && data[j + 3]) {
        if (d < this.white * v && v > 92) k = 0
        else if (d > 0.53 * v) {
          const a = 60 * (v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d)
          if (a > h[5] - 34 && a < h[5] + 44) k = 5
          else if (a > h[2] - 46 && a < h[2] + 35) k = 2
          else if (a > h[3] - 14 && a < h[3] + 21) k = 3
          else if (a >= -35 && a < Math.min(34, h[4] + 17)) k = a < (h[1] + h[4]) / 2 ? 1 : 4
        }
      }
      this.map[i] = k
    }
  }
  get(x: number, y: number) {
    return x >= 0 && x < 479.5 && y >= 0 && y < 479.5 ? this.map[Math.round(y) * 480 + Math.round(x)] : 6
  }
  // Follow exposure and white balance only from stable interior samples.
  adapt(frame: Frame, pose: Pose, tiles: Tile[], labels: number[]) {
    const { data } = frame.image,
      c = visible(pose),
      sums = new Float64Array(6),
      counts = new Uint16Array(6)
    for (const { p, i, face } of tiles) {
      const k = labels[i]
      if (c[face] < 0.37 || k === undefined) continue
      const [x, y] = project(pose, p, frame.camera)
      if (this.get(x, y) !== k) continue
      const j = 4 * (Math.round(y) * 480 + Math.round(x))
      const r = data[j],
        g = data[j + 1],
        b = data[j + 2],
        v = Math.max(r, g, b),
        d = v - Math.min(r, g, b)
      const h = k === 0 ? d / v : 60 * (v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d)
      sums[k] += h
      counts[k]++
    }
    for (let i = 0; i < 6; i++)
      if (counts[i]) {
        const h = sums[i] / counts[i]
        if (i === 0) this.white += 0.09 * (Math.min(0.42, Math.max(0.22, h + 0.14)) - this.white)
        else this.hues[i] += 0.11 * (h - this.hues[i])
      }
  }
  // Find a compact multicolor component, ignoring large single-color backgrounds.
  hull() {
    const m = new Uint8Array(240 ** 2),
      q = new Int32Array(m.length)
    for (let y = 2; y < 238; y++)
      for (let x = 2; x < 238; x++) {
        const k = this.map[960 * y + 2 * x]
        if (k > 0 && k < 6) m[y * 240 + x] = 1
      }
    let out: Pixel[] = [],
      best = 180
    for (let j = 0; j < m.length; j++)
      if (m[j]) {
        q[0] = j
        m[j] = 0
        let count = 1
        for (let a = 0; a < count; a++)
          for (const d of [-1, 1, 240, -240, 2, -2, 480, -480, 239, -239, 241, -241]) {
            const k = q[a] + d
            if (m[k]) {
              m[k] = 0
              q[count++] = k
            }
          }
        if (count <= best) continue
        let x0 = 240,
          y0 = 240,
          x1 = 0,
          y1 = 0
        const cnt = [0, 0, 0, 0, 0, 0]
        for (let i = 0; i < count; i++) {
          const x = q[i] % 240,
            y = (q[i] / 240) | 0
          cnt[this.map[y * 960 + x * 2]]++
          x0 = Math.min(x, x0)
          x1 = Math.max(x, x1)
          y0 = Math.min(y, y0)
          y1 = Math.max(y, y1)
        }
        if (cnt.filter((c) => c > count * 0.045).length < 3 || count < (x1 - x0) * (y1 - y0) * 0.23) continue
        best = count
        out = []
        for (let y = y0; y <= y1; y++) {
          let l = 240,
            r = 0
          for (let i = 0; i < count; i++)
            if (((q[i] / 240) | 0) === y) {
              l = Math.min(l, q[i] % 240)
              r = Math.max(r, q[i] % 240)
            }
          if (r > l) out.push([2 * l - 1, 2 * y], [2 * r + 1, 2 * y])
        }
      }
    return out
  }
}
// How many frames a lost cube must match what we remember of its stickers.
const patience = 24
const delta = [0, 1, -1, 0, 0]
const offsets = [
  [0, 0],
  [0.39, 0],
  [-0.39, 0],
  [0, 0.39],
  [0, -0.39],
  [0.31, 0.31],
  [-0.31, -0.31],
  [-0.31, 0.31],
  [0.31, -0.31],
]
type Tile = { p: Vector3; face: number; i: number; u: number; v: number }
function layout(frame: Frame) {
  const { n } = frame
  return rows(frame).flatMap((s) =>
    Array.from({ length: n * n }, (_, i) => {
      const u = (2 * (i % n) + 1) / n - 1,
        v = (2 * Math.floor(i / n) + 1) / n - 1
      return { face: s.face, i: s.face * n * n + i, p: s.at(u, v), u, v }
    }),
  )
}
function visible({ q, t }: Pose) {
  return normal.map((a) => (-a.clone().applyQuaternion(q).dot(t) - 1) / -t.z)
}
export class Combined {
  paint = new Paint()
  tiles: Tile[] = []
  outer?: number
  memory: number[] = []
  votes: number[][] = []
  last?: Pose
  prior?: Pose
  prev?: ReturnType<typeof pyramid>
  at = 0
  dt = 33
  private locate = new Locate()
  private contours = new Edges()
  private following = false
  private trusted = false
  private misses = 0
  private tentative?: Pose
  private confirmations = 0
  sample(frame: Frame, pose: Pose) {
    const { n, camera } = frame,
      c = visible(pose),
      labels: number[] = [],
      centers: number[] = []
    let exact = 0,
      border = 0,
      score = 0,
      total = 0,
      seen = 0,
      agree = 0
    const counts = new Uint8Array(7)
    const sides = rows(frame)
    for (const { face, i, u, v } of this.tiles) {
      if (c[face] < 0.105) continue
      counts.fill(0)
      let best = 6,
        m = 0
      for (const [a, b] of offsets) {
        const [x, y] = project(pose, sides[face].at(u + (2 * a) / n, v + (2 * b) / n), camera)
        const k = this.paint.get(x, y)
        if (++counts[k] > m && k !== 6) {
          best = k
          m = counts[k]
        }
      }
      const w = c[face]
      total += w
      if (m >= 5) {
        labels[i] = best
        score += (w * (m - 4)) / 5
        if (i % n ** 2 === (n * n) >> 1 && m >= 6 && w > 0.18) centers[face] = best
        if (this.memory[i] !== undefined) {
          seen += w
          if (this.memory[i] === best) agree += w
        }
      }
    }
    for (const { face, i, u, v } of this.tiles) {
      const k = labels[i]
      if (k === undefined) continue
      const side = sides[face]
      for (let a = 0; a < 4; a++) {
        const du = delta[a],
          dv = delta[a + 1]
        const outer = Math.abs(u + du / n) > 0.999 || Math.abs(v + dv / n) > 0.999
        if (!outer && labels[i + du + n * dv] === k) continue
        const read = (d: number) =>
          this.paint.get(...project(pose, side.at(u + (du * d) / n, v + (dv * d) / n), camera))
        const inner = read(0.78),
          outerLabel = read(1.22)
        if (inner === k && outerLabel !== k) {
          const w = outer ? 0.65 : 1
          border += Math.sqrt(c[face]) * w
          if (read(0.9) === k && read(1.1) !== k) exact += w * c[face]
        }
      }
    }
    return { labels, centers, score: score / total, seen, agree, border: (border + exact) / n / n }
  }
  outlineScore({ camera, n }: Frame, pose: Pose) {
    // Measure whether the observed object stops at the predicted silhouette.
    const c = visible(pose)
    let value = 0
    for (const side of sides) {
      if (c[side.face] < 0.02) continue
      for (const [axis, swap] of [
        [side.right, false],
        [side.up, true],
      ] as const) {
        for (const sign of [-1, 1]) {
          const adjacent = normal.findIndex((v) => v.dot(axis) === sign)
          if (c[adjacent] > 0) continue
          for (let j = 0; j < n * 3; j++) {
            const u = sign,
              t = ((j + 0.5) * 2) / (3 * n) - 1
            const pt = (d: number) => (swap ? side.at(t, -d * u) : side.at(d * u, t))
            const [x, y] = project(pose, pt(1), camera),
              [a, b] = project(pose, pt(0.85), camera)
            const dx = x - a,
              dy = y - b,
              len = Math.hypot(dx, dy)
            if (len < 0.3) continue
            const at = (d: number) => this.paint.get(x + (dx * d) / len, y + (dy * d) / len)
            const k = at(-3),
              l = at(3),
              r = at(6)
            const vivid = (z: number) => z > 0 && z < 6
            value += (k === 6 ? -0.7 : vivid(k) ? 0.5 : 0.15) + (vivid(l) && vivid(r) ? -1 : l === k ? -0.45 : 0.25)
          }
        }
      }
    }
    return (value / (12 * n)) * 0.22
  }
  align(frame: Frame, seed: Pose, labels: number[], rounds: number, fine = false) {
    let pose = seed
    const { camera, n } = frame,
      sides = rows(frame)
    for (let iter = 0; iter < rounds; iter++) {
      const c = visible(pose),
        matches: Match[] = []
      const size = (-2 * camera.focal) / pose.t.z / n
      const radius = fine
        ? Math.max(2, Math.round(size * (iter === 0 ? 0.14 : 0.08)))
        : Math.min(20, Math.max(3, Math.round(size * (iter === 0 ? 0.56 : iter === 1 ? 0.34 : 0.18))))
      for (const { face, u, v, i } of this.tiles) {
        if (c[face] < 0.09 || labels[i] === undefined) continue
        const side = sides[face],
          color = labels[i]
        for (let a = 0; a < 4; a++) {
          const du = delta[a],
            dv = delta[a + 1],
            s = u + du / n,
            t = v + dv / n
          const outer = Math.abs(s) > 0.999 || Math.abs(t) > 0.999
          const other = outer ? undefined : labels[i + du + dv * n]
          if (other === color) continue
          const [x0, y0] = project(pose, side.at(s - (0.5 * dv) / n, t + (0.5 * du) / n), camera)
          const [x1, y1] = project(pose, side.at(s + (0.5 * dv) / n, t - (0.5 * du) / n), camera)
          const len = Math.hypot(x1 - x0, y1 - y0)
          if (len < 2) continue
          const dx = (y0 - y1) / len,
            dy = (x1 - x0) / len
          for (const h of fine ? [-0.56, -0.28, 0, 0.28, 0.56] : [-0.48, 0.48]) {
            const p = side.at(s + (h * dv) / n, t - (h * du) / n),
              [x, y] = project(pose, p, camera)
            let best = Infinity,
              offset = 0
            const gap = Math.max(1, Math.min(3, Math.round(size * 0.085)))
            for (let j = -radius; j <= radius; j++) {
              const k = this.paint.get(x + (j - gap) * dx, y + (j - gap) * dy)
              if (k !== color) continue
              const next = this.paint.get(x + (j + gap) * dx, y + (j + gap) * dy)
              if (next === color) continue
              const cost = Math.abs(j) + (!fine && other !== undefined && next !== other ? radius * 0.5 : 0)
              if (cost < best) {
                best = cost
                offset = j
              }
            }
            if (best === Infinity) continue
            let lo = offset - gap,
              hi = offset + gap
            while (hi - lo > 1) {
              const mid = (hi + lo) >> 1
              if (this.paint.get(x + mid * dx, y + mid * dy) === color) lo = mid
              else hi = mid
            }
            const d = (lo + hi) * 0.5
            matches.push({ p, pixel: [x + d * dx, y + d * dy], normal: [dx, dy], weight: outer && !fine ? 0.7 : 1 })
          }
        }
      }
      if (matches.length < 12) break
      pose = fit(pose, matches, camera, 2, radius * 0.55, fine ? matches.length * 9 : 1)
    }
    return pose
  }
  inFrame({ image }: Frame, x: number, y: number, r: number) {
    // A grid truncated by the video boundary can look like two smaller faces.
    for (const [u, v] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const i = Math.round(x + u * r * 1.16),
        j = Math.round(y + v * r * 1.16)
      if (i < 0 || j < 0 || i >= image.width || j >= image.height || !image.data[(j * image.width + i) * 4 + 3])
        return false
    }
    return true
  }
  start(frame: Frame, grid?: Estimate) {
    const hull = this.paint.hull()
    const seeds = hull.length ? fitHull(frame, hull, undefined, false, 0).map((x) => x.pose) : []
    if (grid) seeds.unshift(grid)
    let winner: Pose | undefined,
      top = 0
    for (const seed of seeds) {
      const first = this.sample(frame, seed)
      if (first.score < 0.3) continue
      let pose = this.align(frame, seed, first.labels, 4)
      let e = this.sample(frame, pose)
      // Sides of one color have no edges inside to line up with: a grid can be
      // better as it is, and all there is to see is where the sides end.
      const plain = e.centers.filter((k) => k !== undefined).length === 3 &&
        [first, e].every(({ labels, centers }) => labels.every((k, i) => k === undefined || k === centers[Math.floor(i / frame.n ** 2)]))
      if (plain && first.score > e.score) [pose, e] = [seed, first]
      if (e.score <= top) continue
      const least = plain && e.score > 0.7 ? 1.3 : 2
      const [x, y] = project(pose, new Vector3(), frame.camera)
      const r = -frame.camera.focal / pose.t.z
      if (
        this.outlineScore(frame, pose) < -0.09 ||
        !this.inFrame(frame, x, y, r) ||
        e.border < Math.min(least, 10 / frame.n)
      )
        continue
      let ring = 0
      for (let j = 0; j < 32; j++) {
        const a = (j * Math.PI) / 16
        const k = this.paint.get(x + Math.sin(a) * r * 2.03, y + Math.cos(a) * r * 2.03)
        if (k > 0 && k < 6) ring++
      }
      if (ring > 10) continue
      const tr = turns.filter((q) =>
        e.centers.every((k, i) => normal[k].clone().applyQuaternion(q).dot(normal[i]) > 0.99),
      )
      if (this.memory.length && this.misses < patience) {
        // Resolve an unseen roll with memorized sticker identities.
        const candidates = tr
          .map((r) => {
            const p = { q: pose.q.clone().multiply(r), t: pose.t }
            const { agree, seen } = this.sample(frame, p)
            return { p, score: 2 * agree - seen, seen }
          })
          .sort((a, b) => b.score - a.score)
        const best = candidates[0]
        if (best && best.seen > frame.n ** 2 * 0.38) {
          if (best.score < 0.42 * best.seen || best.score - (candidates[1]?.score ?? -Infinity) < 1.5) continue
          winner = best.p
          top = e.score
          continue
        }
      }
      if (tr.length !== 1 || e.centers.filter((x) => x !== undefined).length < 2) continue
      top = e.score
      winner = { q: pose.q.clone().multiply(tr[0]), t: pose.t }
    }

    if (!winner || top <= 0.47) return
    // On a small 7×7 a foreshortened center may span only a couple of
    // pixels. Require corroboration before assigning all 294 identities.
    if (frame.n === 7 && !this.memory.length && -winner.t.z > 9) {
      this.confirmations =
        this.tentative && this.tentative.q.angleTo(winner.q) < 0.35 && this.tentative.t.distanceTo(winner.t) < 1
          ? this.confirmations + 1
          : 1
      this.tentative = winner
      if (this.confirmations < 3) return
    }
    return winner
  }
  update(frame: Frame, grid?: Estimate): Estimate | undefined {
    const { at, n } = frame
    if (this.outer !== frame.outer) {
      this.outer = frame.outer
      this.tiles = []
    }
    if (!this.tiles.length) this.tiles = layout(frame)
    this.paint.scan(frame)
    // Replays can repeat a source frame. A repeated timestamp has zero motion.
    const dt = at >= this.at ? at - this.at : 500,
      ratio = Math.min(1.6, dt / Math.max(1, this.dt))
    if (dt) this.dt = dt
    this.at = at
    // A clean, well supported contour fit gives more precise subpixel
    // motion than quantized colors. Keep checking it against sticker memory.
    const anchor = this.following || (this.prior && this.last) ? undefined : this.locate.update(frame, grid)
    const contour = this.contours.update(frame, anchor)
    this.following = false
    if (contour) {
      const ev = evidence(frame, contour)
      if (supported(ev)) {
        const stats = this.sample(frame, contour)
        if (ev.quality > 1.3 && ev.faces >= 2 && stats.score > 0.74) this.trusted = true
        if (stats.agree >= stats.seen * 0.77 && this.trusted && stats.score > 0.52) {
          this.locate.remember(contour, ev.tiles)
          this.following = true
        } else this.trusted = false
      }
      if (!this.following) {
        this.contours = new Edges()
        this.trusted = false
      }
    }
    const last = this.last
    const before = this.prev,
      current = (this.prev = pyramid(frame.image))
    let pose: Pose | undefined, raw: Pose | undefined
    if (this.following) pose = contour
    if (!pose && last && dt < 400) {
      const q = last.q.clone(),
        t = last.t.clone()
      if (this.prior) {
        q.slerp(this.prior.q, -0.83 * ratio)
        t.lerp(this.prior.t, -0.87 * ratio)
      }
      const seed = { q, t }
      const options = [seed, last]
      const facing = visible(last)
      const main = facing.indexOf(Math.max(...facing))
      // Near a face-on view, try both signs of tilt around the dominant face.
      if (facing[main] > 0.73) {
        const front = normal[main].clone().applyQuaternion(q)
        const toward = t.clone().normalize().negate()
        const flat = new Quaternion().setFromUnitVectors(front, toward).multiply(q)
        for (const axis of [new Vector3(), sides[main].right, sides[main].up]) {
          for (const angle of axis.length() ? [0.29, -0.29] : [0]) {
            const rot = flat.clone().multiply(new Quaternion().setFromAxisAngle(axis, angle))
            options.push({ q: rot, t: t.clone().add(front).sub(normal[main].clone().applyQuaternion(rot)) })
          }
        }
      }
      if (before) {
        const patch = new Float32Array(147),
          matches: Match[] = []
        for (const s of rows(frame)) {
          if (visible(last)[s.face] < 0.1) continue
          for (let y = 0; y <= n; y++)
            for (let x = 0; x <= n; x++) {
              const p = s.at((2 * x) / n - 1, (2 * y) / n - 1),
                pixel = follow(before, current, project(last, p, frame.camera), patch)
              if (pixel) matches.push({ p, pixel })
            }
        }
        if (matches.length >= 8) {
          const flow = fit(last, matches, frame.camera, 4, 2)
          if (flow.q.angleTo(last.q) < 0.65) options.push(flow)
        }
      }
      if (grid) {
        const tr = turns.reduce((a, b) =>
          grid.q.clone().multiply(a).angleTo(q) < grid.q.clone().multiply(b).angleTo(q) ? a : b,
        )
        const rot = grid.q.clone().multiply(tr)
        if (rot.angleTo(q) < 0.9) options.push((raw = { q: rot, t: grid.t }))
      }
      let best = -Infinity
      for (const option of options) {
        const approx = this.sample(frame, option)
        const labels = approx.labels.slice()
        this.memory.forEach((v, i) => {
          if (labels[i] === undefined || this.votes[i]?.[v] > 7) labels[i] = v
        })
        const tracked = this.align(frame, option, labels, option === seed ? 5 : 3)
        for (const candidate of [tracked, option]) {
          const e = this.sample(frame, candidate)
          const value =
            (candidate === raw ? (n === 3 ? 0.077 : 0.25) : 0) +
            e.score * 0.52 +
            e.border * 0.21 +
            (e.agree / (n * n)) * 0.32 -
            ((e.seen - e.agree) / (n * n)) * 0.36 -
            0.28 * q.angleTo(candidate.q) +
            this.outlineScore(frame, candidate)
          if (candidate.q.angleTo(last.q) > 0.49 && dt < 95) continue
          if (value > best) {
            pose = candidate
            best = value
          }
        }
      }
      pose = pose ?? seed
      let e = this.sample(frame, pose)
      const labels = e.labels.slice()
      this.memory.forEach((v, i) => {
        if (labels[i] === undefined) labels[i] = v
      })
      const better = this.align(frame, pose, labels, 5, true)
      if (better.q.angleTo(pose.q) < 0.28) {
        pose = better
        e = this.sample(frame, pose)
      }

      if (
        e.border < 0.8 ||
        e.score < 0.24 ||
        (e.agree < e.seen * 0.34 && e.seen > n * n * 0.3) ||
        pose.q.angleTo(last.q) > 0.9
      )
        pose = undefined
    }
    if (!pose) {
      pose = this.start(frame, grid)
      // Found again only without our memory of the stickers: turns have made
      // it wrong. Keeping it would drop the cube again in the next frame.
      if (pose && this.misses >= patience) {
        this.memory = []
        this.votes = []
      }
    }

    this.misses = pose ? 0 : this.misses + 1
    this.prior = dt < 400 ? last : undefined
    this.last = pose
    if (!pose) return
    const e = this.sample(frame, pose)

    this.paint.adapt(frame, pose, this.tiles, e.labels)
    const vis = visible(pose)
    e.labels.forEach((k, i) => {
      const f = Math.floor(i / n / n)
      if (vis[f] < 0.5 || (e.centers[f] !== undefined && e.centers[f] !== f)) return
      const counts = (this.votes[i] ??= Array(6).fill(0))
      // Bound history so a layer turn can replace old sticker identities.
      if (counts[k] < 16) counts[k]++
      else for (let j = 0; j < 6; j++) if (j !== k && counts[j]) counts[j]--
      if (i % (n * n) === (n * n) >> 1) {
        this.memory[i] = f
        return
      }
      if (counts[k] >= Math.max(...counts) && counts[k] >= 2) this.memory[i] = k
    })
    if (this.following) return { ...pose, confidence: e.score }
    if (raw && raw.t.distanceTo(pose.t) < 0.68 && raw.q.angleTo(pose.q) < 0.33) {
      const w = 0.61
      pose = { q: pose.q.clone().slerp(raw.q, w), t: pose.t.clone().lerp(raw.t, w) }
    }
    const face = visible(pose)
    const f = face.indexOf(Math.max(...face))
    if (face[f] > 0.71) {
      const front = normal[f].clone().applyQuaternion(pose.q)
      const toward = pose.t.clone().normalize().negate()
      const axis = front.clone().cross(toward)
      const a = front.angleTo(toward)
      const amount = 0.55 * Math.max(0, 1 - (a / 0.375) ** 3)
      const rot = pose.q.clone().premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), a * amount))
      pose = { q: rot, t: pose.t.clone().add(front).sub(normal[f].clone().applyQuaternion(rot)) }
    }
    return { ...pose, confidence: e.score }
  }
}
