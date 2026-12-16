import { faces, type Corner, type RGB } from './engine'
import { difference } from './palette'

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

// Six clusters, seeded by the usual sticker colors. Exposure differs from
// face to face, so compare hue and saturation, not brightness.
export function classify(samples: RGB[], seeds: RGB[] = pigments) {
  let centers = seeds.map((c) => [...c] as RGB)
  let labels: number[] = []
  for (let round = 0; round < 6; round++) {
    labels = samples.map((c) => {
      let best = 0
      for (let k = 1; k < 6; k++) if (difference(c, centers[k]) < difference(c, centers[best])) best = k
      return best
    })
    centers = centers.map((old, k) => {
      const mine = samples.filter((_, i) => labels[i] === k)
      if (!mine.length) return old
      return [0, 1, 2].map((ch) => mine.map((c) => c[ch]).sort((a, b) => a - b)[mine.length >> 1]) as RGB
    })
  }
  return { labels: labels.map((k) => faces[k]), centers }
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
