import { faces, startOf, type Detection, type Engine, type RGB } from './engine'
import { difference, hue } from './palette'
import { outline, ring, rotate } from './tracker'

export type LiveMatch = {
  move: string | null
  faces: number
  strong: boolean
  hint?: string
  partial?: boolean
}

export type View = {
  points: Detection['points']
  face: string
  colors: string[]
  corners: [number, number][]
  turns?: number
}

// A seam is traversed in opposite directions on its two faces. A second
// center fixes roll, even when the stickers on a face are all the same.
function align(a: View, b: View) {
  if (!ring[a.face].includes(b.face)) return false
  const distance = ([x, y]: number[], [u, v]: number[]) => Math.hypot(x - u, y - v)
  let best = 0.15,
    first = -1,
    second = -1
  for (let i = 0; i < 4; i++) {
    const p = a.corners[i],
      q = a.corners[(i + 1) % 4]
    for (let j = 0; j < 4; j++) {
      const u = b.corners[j],
        v = b.corners[(j + 1) % 4]
      const error = (distance(p, v) + distance(q, u)) / (distance(p, q) + distance(u, v))
      if (error < best) {
        best = error
        first = i
        second = j
      }
    }
  }
  function orient(view: View, neighbor: string, edge: number) {
    const turns = (ring[view.face].indexOf(neighbor) + 4 - edge) % 4
    view.turns ??= turns
    return view.turns === turns
  }
  return first >= 0 && orient(a, b.face, first) && orient(b, a.face, second)
}

const moves = [...faces].flatMap((f) => [f, f + "'", f + '2'])

// Only the anchor and its immediate neighbors are eligible. A second turn
// can hide on the far side: use those states as vetoes, never to skip ahead.
export class LiveMatcher {
  private candidates: { move: string; state: string }[]
  private rivals: string[]
  private glimpse?: { face: string; at: number; repeated: boolean; errors: (state: string) => number }

  constructor(
    engine: Engine,
    state: string,
    private palette?: RGB[],
  ) {
    this.candidates = [
      { move: '', state },
      ...moves.map((move) => ({ move, state: engine.apply(state, move) })),
    ]
    const rivals = new Set<string>()
    for (const first of this.candidates.slice(1)) {
      for (const move of moves) {
        if (first.move[0] !== move[0]) rivals.add(engine.apply(first.state, move))
      }
    }
    this.rivals = [...rivals]
  }

  // Shading and glare change saturation considerably between sides. Once a
  // sticker is clearly pigmented, hue is more reliable. Mask warm, muted
  // samples (usually fingers), rather than calling them orange or white.
  private color(rgb: RGB) {
    if (Math.max(...rgb) < 42) return ''
    const { h, s } = hue(rgb)
    if (s > 0.21 && s < (h >= 9 && h < 36 ? 0.56 : 0.43) && (h < 44 || h > 342)) return ''
    // The illustrations use a turquoise green and a deep blue. Real
    // stickerless cubes range from lime to emerald, and from sky to navy.
    if (!this.palette) {
      if (s <= 0.21) return 'U'
      if (s < 0.36) return ''
      if (h < 12 || h >= 345) return 'R'
      if (h >= 14 && h < 34) return 'L'
      if (h >= 37 && h < 72) return 'D'
      if (h >= 77 && h < 170) return 'F'
      if (h >= 185 && h < 255) return 'B'
      return ''
    }
    let first = Infinity,
      second = Infinity,
      label = ''
    for (let i = 0; i < this.palette.length; i++) {
      const ref = this.palette[i]
      const other = hue(ref)
      const delta = Math.abs(h - other.h)
      const cost =
        s >= 0.39 && other.s >= 0.39
          ? Math.min(delta, 360 - delta) + 8 * Math.abs(s - other.s)
          : difference(rgb, ref)
      if (cost < first) {
        second = first
        first = cost
        label = faces[i]
      } else second = Math.min(second, cost)
    }
    return first <= 24 && second - first >= 5 ? label : ''
  }

  views: View[] = []

  // A child often shows one side, then rocks the cube to show the next.
  // Don't assume the same camera pose between frames. Each glimpse must
  // independently show changed stickers, not just another unchanged face.
  track(detections: Detection[], expected: string, at: number): LiveMatch {
    const match = this.read(detections, expected)
    if (match.faces !== 1) {
      if (detections.length && match.move !== expected) this.glimpse = undefined
      return match
    }
    const [view] = this.views
    const before = this.candidates[0].state
    const after = this.candidates.find((c) => c.move === expected)!.state
    const offset = startOf(view.face)
    const rotations = [0, 1, 2, 3].map((k) => rotate(view.colors, k))
    const mismatch = (state: string, grid: string[]) => {
      let count = 0
      for (let i = 0; i < 9; i++) if (grid[i] && grid[i] !== state[offset + i]) count++
      return count
    }
    const errors = (state: string) => Math.min(...rotations.map((grid) => mismatch(state, grid)))
    // Ask for a neighboring face where the move actually changes the row.
    let best = -1
    for (const f of ring[view.face]) {
      if (f === expected[0]) continue
      let changes = 0
      for (let i = startOf(f); i < startOf(f) + 9; i++) if (before[i] !== after[i]) changes++
      if (changes > best) {
        best = changes
        match.hint = f
      }
    }
    if (view.colors.filter(Boolean).length < 7) return match
    const initial = errors(before)
    if (!initial) {
      this.glimpse = undefined
      // A single face can start coaching, but its roll may be ambiguous.
      // In that case don't paint a direction on the child's cube.
      const rolls = rotations.map((grid) => mismatch(before, grid))
      if (rolls.filter((n) => n < 2).length === 1) view.turns = rolls.indexOf(0)
      if (errors(after) >= 2) match.move = ''
      return match
    }
    if (initial < 2 || errors(after)) {
      this.glimpse = undefined
      return match
    }
    match.partial = true
    const last = this.glimpse
    if (!last || at <= last.at || at - last.at > 1600 || last.face === view.face) {
      const repeated = !!last && last.face === view.face && at > last.at && at - last.at < 350
      this.glimpse = { face: view.face, at, repeated, errors }
      return match
    }
    if (!last.repeated) return match
    // Never use separate glimpses for corrections or high-stakes matches.
    // Even the closest rival gets to choose its best roll on *each* side.
    const misses = (state: string) => errors(state) + last.errors(state)
    if (
      this.candidates.some((c) => c.move !== expected && misses(c.state) < 2) ||
      this.rivals.some((state) => !misses(state))
    )
      return match
    return { move: expected, faces: 2, strong: false, hint: match.hint }
  }

  read(detections: Detection[], expected?: string): LiveMatch {
    const views: View[] = []
    this.views = views
    for (const d of detections) {
      if (d.confidence < 0.72) continue
      const colors = d.colors.map((c) => this.color(c))
      if (!colors[4] || colors.filter(Boolean).length < 4) continue
      views.push({ face: colors[4], colors, corners: outline(d.points), points: d.points })
    }
    const unknown: LiveMatch = { move: null, faces: views.length, strong: false }
    if (!views.length) return unknown
    if (views.length === 1) return { ...unknown, hint: ring[views[0].face][0] }
    for (let i = 0; i < views.length; i++) {
      for (let j = 0; j < i; j++) {
        if (!align(views[i], views[j])) return { ...unknown, faces: 0 }
      }
    }
    const indices: number[] = [],
      colors: string[] = []
    for (const view of views) {
      rotate(view.colors, view.turns!).forEach((color, i) => {
        if (color && i !== 4) {
          indices.push(startOf(view.face) + i)
          colors.push(color)
        }
      })
    }
    if (indices.length < 10) return unknown
    // Require exact agreement on reliable cells. The anchor competes on the
    // same terms, so a single changed sticker can never establish a turn.
    function errors(state: string) {
      let count = 0
      for (let i = 0; i < indices.length; i++) {
        if (state[indices[i]] !== colors[i] && ++count === 3) break
      }
      return count
    }
    const winner = this.candidates.find((c) => errors(c.state) === 0)
    if (!winner) return unknown
    let margin = 3,
      closest = ''
    function compare(state: string) {
      const count = errors(state)
      if (count < margin) {
        margin = count
        closest = state
      }
    }
    for (const candidate of this.candidates) {
      if (candidate !== winner) compare(candidate.state)
    }
    const distinct = margin >= 2
    for (const state of this.rivals) {
      if (!margin) break
      compare(state)
    }
    const strong = indices.length >= 13 && margin >= (views.length === 3 ? 2 : 3)
    // A perfect view of the current cube can guide the next row even if
    // an unrelated turn could hide on the back. Never relax the test for
    // accepting a move, or if the expected result itself looks the same.
    const baseline =
      expected && !winner.move && errors(this.candidates.find((c) => c.move === expected)!.state) >= 2
    const move = baseline || (distinct && margin > 0) ? winner.move : null
    // Of the two possible corners, ask for the one that best separates
    // this match from its closest rival without losing either current face.
    if (!strong && views.length === 2) {
      let best = 0
      for (const f of faces) {
        if (!views.every((v) => ring[v.face].includes(f))) continue
        let changes = 0
        for (let i = startOf(f); i < startOf(f) + 9; i++) {
          if (winner.state[i] !== closest[i]) changes++
        }
        if (changes > best) {
          best = changes
          unknown.hint = f
        }
      }
    }
    return { ...unknown, move, strong }
  }
}
