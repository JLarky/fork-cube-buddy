import { faces, type Corner, type Engine, type RGB } from './engine'
import { difference, hue } from './palette'

// The 2x2 seen by the camera: one corner at a time, up to three faces of
// four stickers each (see Corner in engine.ts). Without centers, a view
// can sit on any of the 8 corners in 3 ways: one per whole-cube rotation.

type Vec = [number, number, number]
const axes: Vec[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const normal: Record<string, Vec> = {
  U: [0, 1, 0],
  R: [1, 0, 0],
  F: [0, 0, 1],
  D: [0, -1, 0],
  L: [-1, 0, 0],
  B: [0, 0, -1],
}
const faceOf = (n: Vec) => [...faces].find((f) => dot(normal[f], n) === 1)!

// The sticker of face f on the piece at p (each coordinate ±1), in the
// same reading order as the 3D model: rows from the top, seen from outside.
export function facelet(f: string, p: Vec) {
  const out = normal[f]
  const up = f === 'U' ? normal.B : f === 'D' ? normal.F : normal.U
  const right = cross(up, out)
  return faces.indexOf(f) * 4 + (dot(p, up) > 0 ? 0 : 2) + (dot(p, right) > 0 ? 1 : 0)
}

// Each placement maps a view's 12 stickers (face k, sticker i) to facelets.
// A view's edges go clockwise on screen, i.e. (E_k × E_k+1)·s < 0 for the
// corner s seen from outside.
export const placements: number[][] = []
for (let corner = 0; corner < 8; corner++) {
  const s: Vec = [corner & 1 ? -1 : 1, corner & 2 ? -1 : 1, corner & 4 ? -1 : 1]
  for (const first of [0, 1, 2]) {
    const rest = [0, 1, 2].filter((a) => a !== first)
    const edge = (a: number) => axes[a].map((x) => -x * s[a]) as Vec
    const order = dot(cross(edge(first), edge(rest[0])), s) < 0 ? [first, ...rest] : [first, rest[1], rest[0]]
    const map: number[] = []
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [order[k], order[(k + 1) % 3], order[(k + 2) % 3]]
      const f = faceOf(axes[c].map((x) => x * s[c]) as Vec)
      const flip = (p: Vec, axis: number) => p.map((x, i) => (i === axis ? -x : x)) as Vec
      for (const p of [s, flip(s, a), flip(s, b), flip(flip(s, a), b)]) map.push(facelet(f, p))
    }
    placements.push(map)
  }
}
// The placement with the URF corner nearest and U on the given face.
export const holding = (top: number) =>
  placements.findIndex((map, i) => i < 3 && Math.floor(map[4 * top] / 4) === 0)

const unread = (c: RGB) => c[0] + c[1] + c[2] === 0

// Pure hues for white, red, green, yellow, orange and blue (URFDLB).
const pigments: RGB[] = [
  [250, 250, 245],
  [220, 30, 30],
  [40, 200, 60],
  [250, 220, 40],
  [250, 120, 20],
  [30, 100, 220],
]

// Exposure changes brightness from face to face, so compare colors in the
// chroma plane only: hue as the angle, saturation as the distance from
// white. Pastel plastic (light green) sits closer to white than a sticker
// would, so cluster rather than cut at a fixed saturation, starting from
// the usual pigments (or a measured palette).
type Chroma = [number, number]
const chroma = (c: RGB): Chroma => {
  const { h, s } = hue(c)
  const a = (h * Math.PI) / 180
  return [s * Math.cos(a), s * Math.sin(a)]
}
const nearest = (p: Chroma, centers: Chroma[]) => {
  let best = 0
  const d = (q: Chroma) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
  for (let k = 1; k < centers.length; k++) if (d(centers[k]) < d(centers[best])) best = k
  return best
}
// Fingers hold the cube and cover stickers: warm and pale, between white
// and orange. A seventh cluster takes them; its samples count as unread.
const skin: RGB = [225, 180, 160]
export function classify(samples: RGB[], seeds: (RGB | undefined)[] = []) {
  const points = samples.map(chroma)
  // Seed each color at its usual hue, as saturated as this camera shows
  // that hue (pastel plastic is far from a pure pigment), and fingers at
  // half the saturation of the warm colors.
  const sat = (c: RGB) => hue(c).s
  const percentile = (list: number[], q: number) => list.sort((a, b) => a - b)[Math.floor(list.length * q)]
  const near = (h: number) =>
    samples.filter((c) => sat(c) > 0.15 && Math.min(Math.abs(hue(c).h - h), 360 - Math.abs(hue(c).h - h)) < 20).map(sat)
  const warm = near(15)
  const skinSat = warm.length >= 8 ? percentile(warm, 0.75) * 0.6 : 0.3
  let centers = [...pigments, skin].map((p, k): Chroma => {
    if (seeds[k]) return chroma(seeds[k])
    const { h } = hue(p)
    const list = near(h)
    const s = k === 0 ? 0 : k === 6 ? skinSat : list.length >= 4 ? percentile(list, 0.75) : 0.4
    const a = (h * Math.PI) / 180
    return [s * Math.cos(a), s * Math.sin(a)]
  })
  let labels: number[] = []
  for (let round = 0; round < 8; round++) {
    labels = points.map((p) => nearest(p, centers))
    centers = centers.map((old, k) => {
      const mine = points.filter((_, i) => labels[i] === k)
      if (!mine.length) return old
      const median = (ch: 0 | 1) => mine.map((p) => p[ch]).sort((a, b) => a - b)[mine.length >> 1]
      return [median(0), median(1)]
    })
  }
  const rgb = pigments.map((pigment, k) => {
    const mine = samples.filter((_, i) => labels[i] === k)
    if (!mine.length) return seeds[k] ?? pigment
    return [0, 1, 2].map((ch) => mine.map((c) => c[ch]).sort((a, b) => a - b)[mine.length >> 1]) as RGB
  })
  return { labels: labels.map((k) => faces[k] ?? ''), centers: rgb }
}

export type View = { labels: string[]; top: number } // 12 letters or '' (unread)

export function views(corners: Corner[], seeds?: RGB[]) {
  const samples = corners.flatMap((c) => c.faces.flatMap((f) => f.colors)).filter((c) => !unread(c))
  const { labels, centers } = classify(samples, seeds)
  let next = 0
  const out: View[] = corners.map((c) => {
    const flat = c.faces.flatMap((f) => f.colors)
    // The face highest on screen, to hold the result as the person does.
    const heights = c.faces.map((f, k) =>
      f.colors.some((x) => !unread(x)) ? f.points.reduce((sum, p) => sum + p[1], 0) : Infinity,
    )
    return {
      labels: flat.map((x) => (unread(x) ? '' : labels[next++])),
      top: heights.indexOf(Math.min(...heights)),
    }
  })
  return { views: out, centers }
}

function score(votes: Map<number, Map<string, number>>, view: View, map: number[]) {
  let matches = 0,
    conflicts = 0
  view.labels.forEach((letter, i) => {
    const seen = letter && votes.get(map[i])
    if (!seen) return
    const agree = seen.get(letter) ?? 0
    const total = [...seen.values()].reduce((a, b) => a + b, 0)
    if (agree * 2 > total) matches++
    else if (agree * 2 < total) conflicts++
  })
  return matches - 2 * conflicts
}

// Place views one by one, most agreeable first, starting from the first
// view held as URF. A view is only used once its placement is unique.
export function assemble(list: View[]) {
  const votes = new Map<number, Map<string, number>>()
  const placed: number[] = new Array(list.length).fill(-1)
  const add = (view: View, map: number[]) =>
    view.labels.forEach((letter, i) => {
      if (!letter) return
      const seen = votes.get(map[i]) ?? new Map<string, number>()
      seen.set(letter, (seen.get(letter) ?? 0) + 1)
      votes.set(map[i], seen)
    })
  if (!list.length) return { state: '?'.repeat(24), placed }
  placed[0] = holding(list[0].top)
  add(list[0], placements[placed[0]])
  for (;;) {
    let best: { view: number; placement: number; score: number; margin: number } | undefined
    list.forEach((view, v) => {
      if (placed[v] >= 0) return
      const scores = placements.map((map) => score(votes, view, map))
      const top = Math.max(...scores)
      const second = Math.max(...scores.filter((_, i) => i !== scores.indexOf(top)))
      if (top >= 4 && top - second >= 2 && (!best || top > best.score))
        best = { view: v, placement: scores.indexOf(top), score: top, margin: top - second }
    })
    if (!best) break
    placed[best.view] = best.placement
    add(list[best.view], placements[best.placement])
  }
  const state = Array.from({ length: 24 }, (_, i) => {
    const seen = votes.get(i)
    if (!seen) return '?'
    return [...seen].sort((a, b) => b[1] - a[1])[0][0]
  }).join('')
  return { state, placed }
}

const ids = 'abcdefghijklmnopqrstuvwx'
const readable = (c: Corner) => c.faces.filter((f) => f.colors.filter((x) => !unread(x)).length >= 3).length

// Collects corner views while the person turns the cube. Each frame adds at
// most one view; a still cube adds a view now and then, not every frame.
export class Collector {
  list: Corner[] = []
  private lastAt = -Infinity
  constructor(private limit = 72) {}
  add(corners: Corner[], now: number, snapshot = false) {
    const best = corners.filter((c) => readable(c) >= 2).sort((a, b) => b.confidence - a.confidence)[0]
    if (!best) return false
    const last = this.list.at(-1)
    if (!snapshot && last && now - this.lastAt < 450 && similar(last, best)) return false
    if (!snapshot && now - this.lastAt < 120) return false
    this.lastAt = now
    this.list.push(best)
    if (this.list.length > this.limit) this.list.shift()
    return true
  }
  clear() {
    this.list = []
    this.lastAt = -Infinity
  }
  // The cube so far, held the way the latest view shows it: its top face up
  // and its nearest corner at the front right. A complete, valid cube wins
  // over one built from more views.
  result(engine: Pick<Engine, 'rotations' | 'valid'>, seeds?: RGB[]) {
    const { views: list, centers } = views(this.list, seeds)
    // A misread view can't anchor the rest: try a few others too.
    type Try = { state: string; placed: number[]; rank: number }
    let best: Try = { state: '?'.repeat(24), placed: [], rank: -1 }
    const n = list.length
    const anchors = [...new Set([0, n >> 2, n >> 1, (3 * n) >> 2, n - 1])].filter((a) => a >= 0 && a < n)
    for (const anchor of anchors) {
      const order = [anchor, ...list.keys()].filter((v, i) => i === 0 || v !== anchor)
      const { state, placed } = assemble(order.map((v) => list[v]))
      const count = placed.filter((p) => p >= 0).length
      const rank = count + (!state.includes('?') && engine.valid(state) ? 1000 : 0)
      if (rank > best.rank) {
        const back: number[] = []
        order.forEach((v, i) => (back[v] = placed[i]))
        best = { state, placed: back, rank }
      }
    }
    const known = [...best.state].filter((c) => c !== '?').length
    let state = best.state
    const valid = best.rank >= 1000
    let latest = best.placed.length - 1
    while (latest >= 0 && !(best.placed[latest] >= 0)) latest--
    if (latest >= 0) {
      // Whole-cube rotations of distinct letters say where each facelet goes.
      const from = placements[best.placed[latest]]
      const to = placements[holding(list[latest].top)]
      const held = engine.rotations(ids).find((r) => from.every((f, i) => r[to[i]] === ids[f]))
      if (held) state = [...held].map((c) => state[ids.indexOf(c)]).join('')
    }
    // Lost: the latest views fit nowhere, e.g. after turning too fast.
    const lost = n >= 6 && best.placed.slice(-6).every((p) => !(p >= 0))
    // The same cube held another way has the same key.
    const key = valid ? engine.rotations(state).sort()[0] : ''
    return { state, known, valid, key, centers, lost }
  }
}

function similar(a: Corner, b: Corner) {
  if (a.faces.length !== b.faces.length) return false
  let total = 0,
    n = 0
  a.faces.forEach((f, k) =>
    f.colors.forEach((c, i) => {
      const d = b.faces[k].colors[i]
      if (unread(c) || unread(d)) return
      total += difference(c, d)
      n++
    }),
  )
  return n >= 8 && total / n < 12
}

// Read one view with known sticker colors (a scan's palette, or pigments).
export function label(corner: Corner, palette: (RGB | undefined)[] = pigments): View {
  const centers = [...pigments.map((p, k) => chroma(palette[k] ?? p)), chroma(skin)]
  const heights = corner.faces.map((f) =>
    f.colors.some((x) => !unread(x)) ? f.points.reduce((sum, p) => sum + p[1], 0) : Infinity,
  )
  return {
    labels: corner.faces.flatMap((f) =>
      f.colors.map((c) => (unread(c) ? '' : (faces[nearest(chroma(c), centers)] ?? ''))),
    ),
    top: heights.indexOf(Math.min(...heights)),
  }
}

// How well a view fits a cube held any way: the best placement, the
// stickers that agree there and the stickers that were read at all.
export function fit(view: View, state: string) {
  let placement = 0,
    agree = -1,
    second = -1
  placements.forEach((map, p) => {
    const n = view.labels.filter((l, i) => l && l === state[map[i]]).length
    if (n > agree) [placement, agree, second] = [p, n, agree]
    else if (n > second) second = n
  })
  return { placement, agree, unique: agree > second, read: view.labels.filter(Boolean).length }
}
