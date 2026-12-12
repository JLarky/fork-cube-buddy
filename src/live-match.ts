import { faces, startOf, type Detection, type Engine, type RGB } from './engine'
import { difference } from './palette'
import { outline, ring, rotate } from './tracker'

export type LiveMatch = { move: string | null; faces: number; strong: boolean; hint?: string }

type View = {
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

  constructor(
    engine: Engine,
    state: string,
    private palette: RGB[],
  ) {
    this.candidates = [{ move: '', state }, ...moves.map((move) => ({ move, state: engine.apply(state, move) }))]
    const rivals = new Set<string>()
    for (const first of this.candidates.slice(1)) {
      for (const move of moves) {
        if (first.move[0] !== move[0]) rivals.add(engine.apply(first.state, move))
      }
    }
    this.rivals = [...rivals]
  }

  // Mask ambiguous, dark or off-palette samples before scoring any state.
  // Face confidence measures grid quality, not whether a finger covers a cell.
  private color(rgb: RGB) {
    if (Math.max(...rgb) < 42) return ''
    let first = Infinity,
      second = Infinity,
      label = ''
    for (let i = 0; i < this.palette.length; i++) {
      const cost = difference(rgb, this.palette[i])
      if (cost < first) {
        second = first
        first = cost
        label = faces[i]
      } else second = Math.min(second, cost)
    }
    return first <= 18 && second - first >= 6 ? label : ''
  }

  read(detections: Detection[]): LiveMatch {
    const views: View[] = []
    for (const d of detections) {
      if (d.confidence < 0.75) continue
      const colors = d.colors.map((c) => this.color(c))
      if (!colors[4] || colors.filter(Boolean).length < 7) continue
      views.push({ face: colors[4], colors, corners: outline(d.points) })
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
    const strong = margin >= (views.length === 3 ? 2 : 3)
    const move = distinct && margin > 0 ? winner.move : null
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
