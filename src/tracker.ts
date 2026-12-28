import { faces, type Assembly, type Detection, type RGB } from './engine'
import { difference, hue, pigment } from './palette'

// The four centers around each face, starting above it in solver coordinates.
export const ring: Record<string, string> = {
  F: 'URDL',
  R: 'UBDF',
  B: 'ULDR',
  L: 'UFDB',
  U: 'BRFL',
  D: 'FRBL',
}
// Turn a row-major n×n grid clockwise (n = 2 gives [2, 0, 3, 1], n = 3 gives
// [6, 3, 0, 7, 4, 1, 8, 5, 2]).
export function rotate<T>(grid: T[], turns: number) {
  const n = Math.round(Math.sqrt(grid.length))
  const order = grid.map((_, i) => (n - 1 - (i % n)) * n + Math.floor(i / n))
  for (let k = 0; k < turns; k++) grid = order.map((i) => grid[i])
  return grid
}
// The middle sticker and the middle of each edge of an odd n×n grid.
export const centerOf = (count: number) => (count - 1) >> 1
function edgeMiddles(count: number) {
  const n = Math.round(Math.sqrt(count)),
    h = (n - 1) >> 1
  return { top: h, left: h * n, right: h * n + n - 1, bottom: (n - 1) * n + h }
}

type Point = [number, number]
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
// Extrapolate half a sticker beyond each corner. Local tangents also
// approximate the vanishing lines of a face seen obliquely.
export function outline(p: Point[], outer = 1): Point[] {
  const n = Math.round(Math.sqrt(p.length)),
    last = n * n - 1
  return [
    [0, 1, n],
    [n - 1, n - 2, 2 * n - 1],
    [last, last - 1, last - n],
    [last - n + 1, last - n + 2, last - 2 * n + 1],
  ].map(([i, j, k]) => [0, 1].map((d) => p[i][d] + (outer / (1 + outer)) * (2 * p[i][d] - p[j][d] - p[k][d])) as Point)
}
function quality(d: Detection) {
  const m = edgeMiddles(d.points.length)
  const w = distance(d.points[m.left], d.points[m.right]),
    h = distance(d.points[m.top], d.points[m.bottom])
  // Prefer broad views, not the narrow strip just coming around the corner.
  return 0.65 * d.confidence + 0.2 * Math.min(w / h, h / w) + 0.15 * Math.min(1, Math.min(w, h) / 125)
}
// Match the pattern, not the screen position: the cube can move freely,
// including through a diagonal where the detector's row/column axes swap.
function align(reference: RGB[], colors: RGB[]) {
  let best = Infinity,
    turns = 0
  const c = centerOf(colors.length)
  if (reference.length !== colors.length || difference(reference[c], colors[c]) > 19) return { cost: best, turns }
  for (let k = 0; k < 4; k++) {
    const oriented = rotate(colors, k)
    const distances = oriented.map((c, i) => Math.min(45, difference(reference[i], c)))
    const cost = distances.reduce((a, b) => a + b) / colors.length
    if (cost < best) {
      best = cost
      turns = k
    }
  }
  return { cost: best, turns }
}

type Reading = { colors: RGB[]; score: number; frame: number }
// What a tracker knows, as plain values: links name other tracks by index.
export type Tracked = {
  frame: number
  tracks: { views: Reading[]; last: number; links: [number, number[]][] }[]
}

class Track {
  samples: RGB[] = []
  solid?: number
  views: Reading[] = []
  links = new Map<Track, number[]>()
  ready = false
  last = 0
  get strength() {
    return this.views[0].score + Math.min(this.views.length, 5) * 0.035
  }
  add(d: Detection, turns: number, snapshot: boolean, frame: number, retry: boolean) {
    this.last = frame
    const score = quality(d)
    // A crisp image of a finger can outrank every clear view that follows.
    // Once assembly fails, let repeated readings retire even the sharpest
    // old ones. An explicit recapture replaces this side immediately.
    if (retry && snapshot) this.views = []
    this.views.push({ colors: rotate(d.colors, turns), score, frame })
    this.views.sort(retry ? (a, b) => b.frame - a.frame : (a, b) => b.score - a.score)
    if (this.views.length > 7) this.views.pop()
    if (retry) this.views.sort((a, b) => b.score - a.score)
    this.settle()
    if (snapshot || this.views.length >= (this.views[0].score >= 0.73 ? 2 : 3)) this.ready = true
  }
  settle() {
    // Keep an odd number of the best views. Channel medians suppress transient glare.
    const count = this.views.length % 2 ? this.views.length : this.views.length - 1
    const group = this.views.slice(0, count)
    this.samples = group[0].colors.map(
      (c, i) => c.map((_, j) => group.map((v) => v.colors[i][j]).sort((a, b) => a - b)[count >> 1]) as RGB,
    )
    const paint = pigment(this.samples[centerOf(this.samples.length)])
    this.solid = this.samples.filter((c) => pigment(c) === paint).length >= this.samples.length - 1 ? paint : undefined
  }
  link(other: Track, edge: number, weight: number) {
    const votes = this.links.get(other) ?? [0, 0, 0, 0]
    votes[edge] += weight
    this.links.set(other, votes)
  }
}

type View = { d: Detection; track: Track; turns: number }
// Adjacent faces share a physical edge, traversed in opposite directions.
// This constrains roll even on a nearly solved cube with repetitive colors.
export function sharedEdge(a: Detection, b: Detection) {
  const x = outline(a.points, a.outer),
    y = outline(b.points, b.outer)
  let best = 0.18,
    first = -1,
    second = -1
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const u = x[(i + 1) % 4],
        v = y[(j + 1) % 4]
      const err = (distance(x[i], v) + distance(y[j], u)) / (distance(x[i], u) + distance(y[j], v))
      if (err < best) {
        best = err
        first = i
        second = j
      }
    }
  if (first >= 0) return { first, second, best }
}

function connect(a: View, b: View, snapshot: boolean) {
  const edge = sharedEdge(a.d, b.d)
  if (!edge) return false
  const { first, second, best } = edge
  const weight = snapshot || best < 0.065 ? 2 : 1
  a.track.link(b.track, (first + a.turns) % 4, weight)
  b.track.link(a.track, (second + b.turns) % 4, weight)
  return true
}

function duplicate(first: Track, second: Track) {
  const a = first.samples,
    b = second.samples
  // On solved sides there are no other stickers to compare. Nine copies
  // of a new exposure also pass both the color count and cube legality!
  // Count one solid side per pigment unless we saw two sharing a seam.
  if (
    first.solid !== undefined &&
    first.solid === second.solid &&
    !first.links.get(second)?.some((n) => n >= 2)
  )
    return true
  const m = centerOf(a.length)
  const x = hue(a[m]),
    y = hue(b[m])
  if (Math.max(x.s, y.s) < 0.26 || difference(a[m], b[m]) < 7) return true
  // Lighting can shift an entire group of stickers together. Compare
  // where the center pigment repeats as well as the surrounding colors,
  // in all four rolls. Similar hue alone can't merge e.g. pink and red.
  const gap = (u: RGB, v: RGB) => {
    const x = hue(u),
      y = hue(v)
    if (Math.min(x.s, y.s) < 0.26) return Math.max(x.s, y.s) < 0.26 ? 0 : Infinity
    const d = Math.abs(x.h - y.h)
    return Math.min(d, 360 - d)
  }
  const centerGap = gap(a[m], b[m])
  // A neutral center can have any hue. A noisy white must not pass
  // for green just because the eight surrounding stickers line up.
  if (centerGap === Infinity) return false
  // In mixed light the same green can swing from lime to turquoise.
  // Do not allow this wide a shift between reds, oranges and yellows.
  const green = (h: number) => h >= 78 && h < 165
  if (centerGap >= 14 && !(green(x.h) && green(y.h))) return false
  for (let turn = 0; turn < 4; turn++) {
    const candidate = rotate(b, turn)
    let repeated = 0,
      others = 0
    for (let i = 0; i < a.length; i++) {
      if (gap(a[i], a[m]) < 14 && gap(candidate[i], b[m]) < 14) repeated++
      else if (gap(a[i], candidate[i]) < 25) others++
    }
    if (repeated + others >= a.length - 1 && others && (centerGap < 14 || (repeated >= 3 && others >= 3))) return true
  }
  return false
}

function preferences(rgb: RGB, centers?: RGB[]) {
  if (centers) return centers.map((c) => difference(rgb, c))
  if (pigment(rgb) === 0) return [0, 90, 90, 90, 90, 90]
  const { h, s } = hue(rgb)
  return [0, 0, 144, 57, 26, 214].map((target, i) => {
    if (i === 0) return 65
    const d = Math.abs(h - target)
    // One unfamiliar color shouldn't displace the other five.
    return Math.min(d, 360 - d, 50) + (i === 1 && s < 0.6 ? 14 : 0)
  })
}

// A sharp image can still contain a finger, straddle two sides, or be a
// second exposure of a face. Prefer six views whose colors fit together:
// as many stickers per center as a side has, close to the observed pigments. This only
// ranks real views. Assembly still has to verify a unique, legal cube.
function preferConsistent(chosen: Track[], tracks: Track[]) {
  function score(group: Track[]) {
    const counts = Array(6).fill(0)
    let cost = 0
    for (const track of group) {
      cost += 20 * (1 - track.strength)
      for (const rgb of track.samples) {
        let best = Infinity,
          nearest = 0
        for (let i = 0; i < 6; i++) {
          const d = difference(rgb, group[i].samples[centerOf(group[i].samples.length)])
          if (d < best) {
            best = d
            nearest = i
          }
        }
        counts[nearest]++
        cost += Math.min(best, 40)
      }
    }
    const per = group[0].samples.length
    return cost + counts.reduce((sum, n) => sum + (12 * 9 * Math.abs(n - per)) / per, 0)
  }
  let best = score(chosen)
  for (const track of tracks) {
    if (chosen.includes(track)) continue
    let replace = -1
    for (let i = 0; i < 6; i++) {
      if (chosen.some((other, j) => i !== j && duplicate(other, track))) continue
      const cost = score(chosen.map((other, j) => (i === j ? track : other)))
      if (cost < best) {
        best = cost
        replace = i
      }
    }
    if (replace >= 0) chosen[replace] = track
  }
}

// Find a one-to-one assignment, not six independent color names. A familiar
// scheme is a useful preference, but an unfamiliar pigment can fill any slot.
// A check or retake instead uses the original cube's own measured references.
function identify(tracks: Track[], centers?: RGB[]) {
  const unique: Track[] = []
  for (const track of tracks) {
    if (unique.some((other) => duplicate(track, other))) continue
    unique.push(track)
    if (unique.length === 6) break
  }
  if (unique.length === 6 && tracks.length > 6) preferConsistent(unique, tracks)
  const costs = unique.map((track) => preferences(track.samples[centerOf(track.samples.length)], centers))
  let best = Infinity,
    chosen = ''
  function assign(order: string, cost: number) {
    if (cost >= best) return
    if (order.length === unique.length) {
      best = cost
      chosen = order
      return
    }
    for (let i = 0; i < 6; i++) {
      if (order.includes(faces[i])) continue
      assign(order + faces[i], cost + costs[order.length][i])
    }
  }
  assign('', 0)
  return new Map([...chosen].map((f, i) => [f, unique[i]]))
}

// A side in the last picture. `turns` leads from the picture to the samples;
// it's missing if this was another exposure of the side.
export type Seen = { face: string; d: Detection; turns?: number }

export class Tracker {
  private tracks: Track[] = []
  private frame = 0
  private labeled = new Map<string, Track>()
  samples: Record<string, RGB[]> = {}
  up = '??????'
  seen: Seen[] = []
  joined = false // did two sides in the last picture share an edge?
  // `enough` votes settle how a side is turned: a good picture has two.
  constructor(
    private centers?: RGB[],
    private enough = 2,
  ) {}

  // Every side we are sure of, to continue the same scan after a reload.
  save(): Tracked {
    const ready = this.tracks.filter((t) => t.ready)
    return {
      frame: this.frame,
      tracks: ready.map(({ views, last, links }) => ({
        views,
        last,
        links: [...links].filter(([t]) => t.ready).map(([t, votes]) => [ready.indexOf(t), votes]),
      })),
    }
  }
  restore(saved: Tracked) {
    this.frame = saved.frame
    this.tracks = saved.tracks.map(({ views, last }) => {
      const track = Object.assign(new Track(), { views: [...views], last, ready: true })
      track.settle()
      return track
    })
    for (const [i, { links }] of saved.tracks.entries())
      for (const [other, votes] of links) this.tracks[i].links.set(this.tracks[other], [...votes])
    this.update([])
  }

  private pendingPair?: { key: string; at: number }

  // A projected neighbor may only orient already saved sides. Require an
  // unambiguous match to every tile, including a lone odd sticker on a
  // nearly solid face. Do not blend these oblique colors into the samples.
  confirmPair(views: Detection[], loose: string) {
    const previous = this.pendingPair
    this.pendingPair = undefined
    this.joined = false
    this.seen = []
    if (views.length !== 2 || this.labeled.size !== 6) return false
    const edge = sharedEdge(views[0], views[1])
    if (!edge || edge.best >= 0.095) return false
    const centers = [...this.labeled].map(([face, t]) => ({ face, rgb: t.samples[centerOf(t.samples.length)] }))
    const label = (color: RGB) => {
      const [best, second] = centers.map(({ face, rgb }) => ({ face, cost: difference(rgb, color) }))
        .sort((a, b) => a.cost - b.cost)
      if (best.cost < 14 && second.cost - best.cost > 5) return best.face
    }
    const identifyEdge = (d: Detection, index: number) => {
      const colors = d.colors.map(label)
      const face = colors[centerOf(colors.length)]
      if (!face || colors.includes(undefined)) return
      const track = this.labeled.get(face)!
      const saved = track.samples.map(label)
      // Symmetric sides can match in several rolls. Use the lowest
      // equivalent edge, independent of camera roll and detection order.
      for (let k = 0; k < 4; k++) {
        const turns = (k + 4 - index) % 4
        if (rotate(colors, turns).every((c, i) => c === saved[i]))
          return { face, track, d, turns, edge: k }
      }
    }
    const a = identifyEdge(views[0], edge.first), b = identifyEdge(views[1], edge.second)
    if (!a || !b || !ring[a.face].includes(b.face) || !(loose.includes(a.face) || loose.includes(b.face))) return false
    this.seen = [a, b]
    this.joined = true
    const key = [a.face + a.edge, b.face + b.edge].sort().join('')
    const at = performance.now()
    if (!previous || previous.key !== key || at - previous.at > 2000) {
      this.pendingPair = { key, at }
      return false
    }
    a.track.link(b.track, a.edge, this.enough)
    b.track.link(a.track, b.edge, this.enough)
    this.up = orientations(this.labeled, this.enough)
    return true
  }

  forget(face: string) {
    this.pendingPair = undefined
    const old = this.labeled.get(face)
    // A lower-ranked view of the same side must not instantly refill it.
    if (old) this.tracks = this.tracks.filter((t) => !duplicate(old, t))
    this.update([])
  }
  update(detections: Detection[], snapshot = false, retry = false) {
    this.frame++
    const views: View[] = []
    this.joined = false
    for (const d of detections) {
      if (d.confidence < 0.56 || Math.max(...d.colors[centerOf(d.colors.length)]) < 42) continue
      let best = 12,
        turns = 0,
        match: Track | undefined
      for (const track of this.tracks) {
        if (track.last === this.frame) continue
        const fit = align(track.samples, d.colors)
        if (fit.cost < best) {
          best = fit.cost
          turns = fit.turns
          match = track
        }
      }
      if (!match) {
        match = new Track()
        this.tracks.push(match)
      }
      match.add(d, turns, snapshot, this.frame, retry)
      const view = { d, track: match, turns }
      for (const other of views) if (connect(view, other, snapshot)) this.joined = true
      views.push(view)
    }
    this.tracks = this.tracks
      .filter((t) => t.ready || this.frame - t.last < 12)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 20)
    for (const track of this.tracks)
      for (const other of track.links.keys()) if (!this.tracks.includes(other)) track.links.delete(other)
    this.labeled = identify(
      this.tracks.filter((track) => track.ready),
      this.centers,
    )
    this.samples = Object.fromEntries([...this.labeled].map(([f, t]) => [f, t.samples]))
    this.up = orientations(this.labeled, this.enough)
    this.seen = views.flatMap(({ d, track, turns }): Seen[] => {
      for (const [face, t] of this.labeled) if (t === track) return [{ face, d, turns }]
      for (const [face, t] of this.labeled) if (track.samples.length && duplicate(t, track)) return [{ face, d }]
      return []
    })
  }

  // If the usual opposite pairs are wrong, try other physical schemes. Of
  // 6! labelings only 30 differ by more than rotating the whole cube. Keep
  // the most familiar orientation per scheme, then require a unique legal
  // reconstruction. Never reinterpret a saved palette during a check.
  alternateLayout<A extends Assembly>(assemble: (samples: RGB[], up: string) => A) {
    if (this.centers || this.labeled.size !== 6) return
    const tracks = [...faces].map((f) => this.labeled.get(f)!)
    const costs = tracks.map((t) => preferences(t.samples[centerOf(t.samples.length)]))
    if (costs.every((row, i) => row[i] < 25)) return
    const layouts = new Map<string, { order: string; cost: number }>()
    function orderFaces(order: string, cost: number) {
      if (order.length < 6) {
        for (let i = 0; i < 6; i++)
          if (!order.includes(faces[i])) orderFaces(order + faces[i], cost + costs[order.length][i])
        return
      }
      // Record the four neighbors round track zero, starting at the
      // lowest-numbered one. This preserves handedness but not camera roll.
      const neighbors = [...ring[order[0]]].map((f) => order.indexOf(f))
      const start = neighbors.indexOf(Math.min(...neighbors))
      const key = neighbors
        .concat(neighbors)
        .slice(start, start + 4)
        .join('')
      const prev = layouts.get(key)
      if (!prev || cost < prev.cost) layouts.set(key, { order, cost })
    }
    orderFaces('', 0)
    let match
    for (const { order } of layouts.values()) {
      if (order === faces) continue
      const labeled = new Map([...order].map((f, i) => [f, tracks[i]]))
      // Centers seen sharing a seam cannot be on opposite sides.
      const conflict = ['UD', 'RL', 'FB'].some(([a, b]) => {
        const votes = labeled.get(a)!.links.get(labeled.get(b)!)
        return votes?.some((n) => n >= 2)
      })
      if (conflict) continue
      const samples = Object.fromEntries([...labeled].map(([f, t]) => [f, t.samples]))
      const result = assemble(
        [...faces].flatMap((f) => samples[f]),
        orientations(labeled, this.enough),
      )
      if (!result.alternatives) continue
      if (match || result.alternatives !== 1) return
      match = { samples, result }
    }
    return match
  }
}

// Does a side look the same upside down? Then its pictures are matched either
// way, by chance, and so are the edges seen next to other sides.
export const halfTurn = (samples: RGB[]) => {
  const other = rotate(samples, 2)
  const off = samples.map((c, i) => difference(c, other[i]))
  return off.filter((d) => d > 15).length <= samples.length * 0.03 && off.reduce((a, b) => a + b) < 5 * samples.length
}

function orientations(labeled: Map<string, Track>, enough: number) {
  const centers = [...labeled.values()].map(track => track.samples[centerOf(track.samples.length)])
  // Similar center colors cannot establish sticker identity reliably.
  const distinct = centers.length === 6 && centers.every((a, i) => centers.slice(i + 1).every(b => difference(a, b) > 15))
  const closest = (color: RGB) => centers.map(c => difference(color, c)).reduce((best, d, j, all) => d < all[best] ? j : best, 0)
  return [...faces]
    .map((f) => {
      const t = labeled.get(f)
      if (!t) return '?'
      const votes = [0, 0, 0, 0]
      for (const [neighbor, other] of labeled) {
        const index = ring[f].indexOf(neighbor)
        if (index < 0) continue
        t.links.get(other)?.forEach((count, k) => (votes[(index + 4 - k) % 4] += count))
      }
      // Both ways give the same cube, so either will do.
      const classifiedSymmetry = t.samples.length !== 9 || (distinct && t.samples.every((sample, i) =>
        closest(sample) === closest(t.samples[t.samples.length - 1 - i])))
      if (classifiedSymmetry && halfTurn(t.samples))
        for (const k of [0, 1]) {
          votes[k] += votes[k + 2]
          votes[k + 2] = 0
        }
      const max = Math.max(...votes)
      return max >= enough && 2 * max > votes.reduce((a, b) => a + b) ? ring[f][votes.indexOf(max)] : '?'
    })
    .join('')
}
