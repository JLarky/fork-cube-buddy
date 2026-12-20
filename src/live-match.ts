import { faces, solved, startOf, type Detection, type Engine, type RGB } from './engine'
import { difference, hue } from './palette'
import { outline, ring, rotate } from './tracker'

type Planned = { moves: string; state: string }

export type LiveMatch = {
  move: string | null
  faces: number
  strong: boolean
  partial?: boolean
  tracking?: boolean
  corroborated?: boolean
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

const moves = ['', ...[...faces].flatMap((f) => [f, f + "'", f + '2'])]

// A sighting is evidence about *every* possible state, not just the next
// instruction. A zero means the visible stickers fit at some allowed roll.
// Keep scores, never frames, and count a given side at most once.
type Sighting = { face: string; at: number; cells: number; misses: Uint8Array }
const memoryMs = 4500
const readingsPerFace = 4

function errors(state: string, offset: number, grid: string[]) {
  let count = 0
  for (let i = 0; i < 9; i++) {
    if (grid[i] && grid[i] !== state[offset + i]) count++
  }
  return count
}

// Compare corresponding corners in camera space after undoing any change
// in the detector's choice of grid axes.
function samePose(points: View['points'], reference: View['points']) {
  const [cx, cy] = reference[4]
  return [0, 2, 6, 8].every((i) => {
    const [x, y] = points[i],
      [u, v] = reference[i]
    return Math.hypot(x - u, y - v) < Math.hypot(u - cx, v - cy) * 0.4
  })
}

// A uniform face loses its orientation as soon as its neighbor goes out
// of sight. For the arrow alone, follow its corners while it stays in view.
function displayRoll(view: View, state: string, last?: View) {
  const rolls = [0, 1, 2, 3].map((k) => errors(state, startOf(view.face), rotate(view.colors, k)))
  if (rolls.filter((n) => n < 2).length === 1) return rolls.indexOf(0)
  if (last?.turns === undefined) return
  const canonical = rotate(last.points, last.turns)
  const roll = rolls.findIndex((n, k) => !n && samePose(rotate(view.points, k), canonical))
  if (roll >= 0) return roll
}

// Only the anchor and its immediate neighbors are eligible. A second turn
// can hide on the far side: use those states as vetoes, never to skip ahead.
export class LiveMatcher {
  private states: string[]
  private rivals = new Map<string, [string, string]>()
  private before?: { face: string; points: View['points']; at: number }
  private history = new Map<string, Sighting[]>()
  private lastFrame = -Infinity
  private lastPlausible = -Infinity

  constructor(
    engine: Engine,
    state: string,
    private palette?: RGB[],
  ) {
    this.states = moves.map((move) => (move ? engine.apply(state, move) : state))
    for (let i = 1; i < moves.length; i++) {
      for (const move of moves.slice(1)) {
        if (moves[i][0] !== move[0]) this.rivals.set(engine.apply(this.states[i], move), [moves[i], move])
      }
    }
    this.states.push(...this.rivals.keys())
  }

  // Shading and glare change saturation considerably between sides. Once a
  // sticker is clearly pigmented, hue is more reliable. Mask warm, muted
  // samples (usually fingers), rather than calling them orange or white.
  private color(rgb: RGB) {
    if (Math.max(...rgb) < 42) return ''
    const { h, s } = hue(rgb)
    const warm = h < 36 || h > 350
    if (s > 0.21 && (h < 44 || h > 342) && s < (warm ? 0.56 : 0.43)) return ''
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
      label = '',
      saturation = 0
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
        saturation = other.s
      } else second = Math.min(second, cost)
    }
    // A fingertip can have the same hue as a sticker, but much less
    // pigment than the reds and oranges measured on this particular cube.
    if (warm && s > 0.21 && s < 0.76 * saturation) return ''
    return first <= 24 && second - first >= 5 ? label : ''
  }

  views: View[] = []

  // Any face can contribute, including a partial neighbor or a face that
  // didn't change. A seam fixes roll only in THIS frame. Regripping never
  // forces two sightings to use the same screen orientation.
  private sight(view: View, at: number): Sighting {
    const offset = startOf(view.face)
    const grids =
      view.turns === undefined
        ? [0, 1, 2, 3].map((k) => rotate(view.colors, k))
        : [rotate(view.colors, view.turns)]
    const misses = Uint8Array.from(this.states, (state) =>
      Math.min(...grids.map((grid) => errors(state, offset, grid))),
    )
    return { face: view.face, cells: view.colors.filter(Boolean).length - 1, at, misses }
  }

  // Don't multiply the weight of the mostly stationary side in front of
  // the camera. Each side votes once, using the second-best observation
  // against each alternative. A lone bad read can't rule a state out.
  private remember(observations: Sighting[], at: number, baseline: boolean) {
    for (const [face, samples] of this.history) {
      const fresh = samples.filter((s) => at - s.at <= memoryMs)
      if (fresh.length) this.history.set(face, fresh)
      else this.history.delete(face)
    }
    // A changed sticker starts a new interval. Old, unchanged faces do
    // not vouch for a state that the child hadn't reached at the time.
    const changed = (s: Sighting) => s.misses[0] > 0
    const moving = [...this.history.values()].some((list) => list.some(changed))
    if (moving ? baseline : observations.some(changed)) this.history.clear()
    for (const s of observations) {
      if (s.cells < 4) continue
      const samples = this.history.get(s.face) ?? []
      this.history.set(s.face, [s, ...samples.slice(0, readingsPerFace - 1)])
    }
    return this.evidence()
  }

  private evidence(since = -Infinity, target?: number) {
    const evidence: Sighting[] = []
    const finishing = target !== undefined && this.states[target] === solved
    for (const list of this.history.values()) {
      // Two complete, consecutive readings are still required at the
      // finish. Elsewhere, a covered sticker needn't erase two recent
      // votes against a rival from the same side.
      const samples = (finishing ? list.slice(0, 2) : list).filter((s) => s.at >= since)
      if (samples.length < 2) continue
      const [last, prev] = samples
      if (target !== undefined && (last.misses[target] || prev.misses[target])) continue
      const misses = last.misses.map((_, i) => {
        let best = 0,
          second = 0
        for (const sample of samples) {
          const count = sample.misses[i]
          second = Math.max(second, Math.min(count, best))
          best = Math.max(best, count)
        }
        return second
      })
      evidence.push({ ...last, cells: Math.min(last.cells, prev.cells), misses })
    }
    return evidence
  }

  // The same state comparison works for simultaneous faces and accumulated
  // observations. Temporal evidence has a higher bar for a strong match.
  private decide(evidence: Sighting[], target: number, temporal: boolean): LiveMatch {
    const unknown: LiveMatch = { move: null, faces: evidence.length, strong: false }
    if (!evidence.length) return unknown
    const cells = evidence.reduce((sum, s) => sum + s.cells, 0)
    const total = (i: number) => evidence.reduce((sum, s) => sum + s.misses[i], 0)
    if (evidence.length === 1) {
      if (target > 0 && cells >= 6) {
        if (!total(0) && total(target) >= 2) unknown.move = ''
        if (total(0) >= 2 && !total(target)) unknown.partial = true
      }
      return unknown
    }
    if (cells < (temporal ? 11 : 10)) return unknown
    const winner = moves.findIndex((_, i) => !total(i))
    if (winner < 0) {
      if (temporal) this.history.clear()
      return unknown
    }
    let margin = Infinity
    for (let i = 0; i < this.states.length; i++) {
      if (i === winner) continue
      const distance = total(i)
      if (distance < (i < moves.length ? 2 : 1)) {
        // A hidden unrelated turn needn't prevent coaching the starting
        // pose. Never relax the test for an actual turn.
        if (!winner && target > 0 && total(target) >= 2) unknown.move = ''
        return unknown
      }
      margin = Math.min(margin, distance)
    }
    const strong = temporal
      ? evidence.length >= 3 &&
        cells >= 18 &&
        margin >= 3 &&
        (winner === 0 || evidence.filter((s) => s.misses[0] >= 2).length >= 2)
      : cells >= 13 && margin >= (evidence.length === 3 ? 2 : 3)
    return { move: moves[winner], faces: evidence.length, strong }
  }

  // One still face cannot verify a turn. A continuous view can, if all
  // three stickers of exactly one strip changed and the other six stayed
  // put. Lock the roll from the BEFORE image, never from the desired move.
  private changedStrip(view: View, s: Sighting, target: number) {
    const before = this.before
    if (!before || before.face !== view.face || s.at - before.at > 1000 || s.cells !== 8) return false
    const move = moves[target]
    if (!ring[view.face].includes(move[0]) || this.states[target] === solved) return false
    if (s.misses[0] !== 3 || moves.some((_, i) => i !== target && s.misses[i] < 2)) return false
    const roll = [0, 1, 2, 3].find((k) => samePose(rotate(view.points, k), before.points))
    if (roll === undefined) return false
    const grid = rotate(view.colors, roll)
    const offset = startOf(view.face)
    if (errors(this.states[target], offset, grid)) return false
    // A turn hidden entirely on the back is invisible, but no pair of
    // other moves may explain the observed change in this same grip.
    for (const [state, pair] of this.rivals) {
      if (!pair.includes(move) && !errors(state, offset, grid)) return false
    }
    return true
  }

  track(detections: Detection[], expected: string, at: number, detail?: Detection[]): LiveMatch {
    if (at <= this.lastFrame) return { move: null, strong: false, faces: 0 }
    const previous = at - this.lastFrame < 300 ? this.views : []
    const match = this.update(detections, expected, at, detail)
    if (match.move !== null && this.views.length === 1) {
      const view = this.views[0]
      const state = this.states[moves.indexOf(match.move)]
      view.turns = displayRoll(
        view,
        state,
        previous.find((v) => v.face === view.face),
      )
    }
    return match
  }

  private update(detections: Detection[], expected: string, at: number, detail?: Detection[]): LiveMatch {
    this.lastFrame = at
    const target = moves.indexOf(expected)
    const full = this.observe(detections, at)
    const close = detail?.length ? this.observe(detail, at) : undefined
    // Judge both scales against the same set, including wrong turns and
    // two-turn vetoes. Never prefer the instruction, or vote twice.
    const best = close && close.cells > full.cells ? close : full
    const both = close?.cells && full.cells ? [...full.sightings, ...close.sightings] : undefined
    if (both && !this.plausible(both)) {
      this.views = []
      this.before = undefined
      this.history.clear()
      return { move: null, strong: false, faces: best.views.length }
    }
    this.views = best.views
    const current = best.sightings
    if (!current.length) {
      // Impossible readings during a twist or regrip are not votes. Let
      // brief glitches pass, but don't bridge a sustained contradiction.
      if ((full.invalid || close?.invalid) && at - this.lastPlausible > 500) this.history.clear()
      return { move: null, strong: false, faces: 0 }
    }
    this.lastPlausible = at
    const match = this.decide(current, target, false)
    const evidence = this.remember(current, at, match.move === '')
    if (match.move === '') {
      const view = this.views[0]
      const roll = displayRoll(view, this.states[0])
      const recent = this.history.get(view.face) ?? []
      const stable =
        recent.length >= 2 &&
        recent.slice(0, 2).every((s) => s.cells === 8 && !s.misses[0] && at - s.at <= 250)
      this.before =
        stable && roll !== undefined ? { face: view.face, points: rotate(view.points, roll), at } : undefined
    } else if (
      !match.partial ||
      this.history.size > 1 ||
      both?.some((s) => s.face !== this.before?.face || s.misses[target])
    )
      this.before = undefined
    if (match.strong || !evidence.some((s) => s.at === at)) return match
    const combined = this.decide(evidence, target, true)
    // The other scale may veto a match built from older sightings, even
    // though only one scale contributes votes to that history.
    const fits = (i: number) => (both ?? current).every((s) => !s.misses[i])
    if (
      combined.move !== null &&
      fits(moves.indexOf(combined.move)) &&
      (match.move === null || match.move === combined.move)
    ) {
      // For recovery without a baseline, don't let an older glimpse back
      // up a single current face. Require two fresh readings of each side.
      if (!combined.strong && combined.move === expected) {
        const fresh = this.evidence(at - 1500, target)
        if (this.decide(fresh, target, true).move === expected) {
          combined.corroborated = true
          // A solved side looks identical in all four rolls. Two complete
          // adjacent sides distinguish the finish just as well across a
          // regrip, after the same rival checks as a simultaneous view.
          if (this.states[target] === solved) {
            const full = fresh.filter((s) => s.cells === 8)
            combined.strong = full.some((a) => full.some((b) => ring[a.face].includes(b.face)))
          }
        }
      }
      return combined
    }
    if (evidence.some((s) => s.misses[0]) && evidence.every((s) => !s.misses[target]) && fits(target))
      match.tracking = true
    // Still subject to the gate's consecutive frames, established starting
    // position and stronger multi-face requirement on the final turn.
    if (match.partial && match.tracking && this.changedStrip(this.views[0], current[0], target))
      return { move: expected, strong: false, faces: 1 }
    return match
  }

  read(detections: Detection[]): LiveMatch {
    const frame = this.observe(detections, 0)
    this.views = frame.views
    return this.decide(frame.sightings, -1, false)
  }

  private plausible(sightings: Sighting[]) {
    return this.states.some((_, i) => sightings.every((s) => !s.misses[i]))
  }

  nearby(labels: string, ahead: Planned[] = [], tolerance = 0) {
    const fits = (state: string) => {
      let misses = 0
      for (let i = 0; i < 54; i++)
        if (labels[i] !== '?' && labels[i] !== state[i] && ++misses > tolerance) return false
      return true
    }
    return ahead.some(p => fits(p.state)) || moves.some((_, i) => fits(this.states[i]))
  }

  // One compact, replayable reading in canonical sticker order.
  classify(samples: [number, RGB][]) {
    const labels = Array(54).fill('?')
    for (const [i, rgb] of samples) labels[i] = this.color(rgb) || '?'
    return labels.join('')
  }

  // Two quick bottom turns and a single half turn describe the same cube.
  // Count that state once, using the lesson's turns when they coincide.
  private candidates(ahead: Planned[]) {
    const singles = moves.map((move, i) => ({ moves: move, state: this.states[i] }))
    if (!ahead.length) return singles
    return [...singles.filter(s => !ahead.some(p => p.state === s.state)), ...ahead]
  }

  pose(labels: string, ahead: Planned[] = []) {
    const counts = Array(6).fill(0)
    const seen: number[] = []
    for (let i = 0; i < 54; i++) {
      if (labels[i] === '?') continue
      seen.push(i)
      counts[Math.floor(i / 9)]++
    }
    if (seen.length < 9 || counts.filter(n => n >= 3).length < 2) return
    const misses = (state: string) => seen.filter(i => state[i] !== labels[i]).length
    const options = this.candidates(ahead).map(p => ({ move: p.moves, errors: misses(p.state) }))
    const [best, second] = options.sort((a, b) => a.errors - b.errors)
    if (best.errors * 12 <= seen.length && second.errors >= best.errors + 2) return best.move
  }

  // Aligned sides fix the roll. Compare every readable sticker against
  // the unchanged cube, every single turn and each remaining step in the plan.
  exact(views: View[], ahead: Planned[] = [], partial = false) {
    if (views.length < 2 || views.some((v) => v.turns === undefined)) return []
    const grids = views.map((v) => ({ offset: startOf(v.face), grid: rotate(v.colors, v.turns!) }))
    const counts = grids.map(v => v.grid.filter(Boolean).length)
    const total = counts.reduce((a, b) => a + b, 0)
    if (partial ? total < 12 || Math.max(...counts) < 8 : total < 14) return []
    const fits = (state: string) => grids.every(v => !errors(state, v.offset, v.grid))
    return this.candidates(ahead).filter(p => fits(p.state)).map(p => p.moves)
  }

  // Learn also needs aligned grids when a missed sequence puts the cube
  // outside the two-turn neighborhood used by the guided matcher.
  grids(detections: Detection[]) {
    const views: View[] = []
    for (const d of detections) {
      if (d.confidence < 0.72) continue
      const colors = d.colors.map((c) => this.color(c))
      if (!colors[4] || colors.filter(Boolean).length < 4) continue
      views.push({ face: colors[4], colors, corners: outline(d.points), points: d.points })
    }
    for (let i = 0; i < views.length; i++) {
      for (let j = 0; j < i; j++) {
        if (!align(views[i], views[j])) return
      }
    }
    return views
  }

  private observe(detections: Detection[], at: number) {
    const views = this.grids(detections)
    if (!views) return { views: [], sightings: [], cells: 0, invalid: true }
    const sightings = views.map((view) => this.sight(view, at))
    if (!this.plausible(sightings)) {
      return { views: [], sightings: [], cells: 0, invalid: true }
    }
    const cells = sightings.reduce((sum, s) => sum + s.cells, 0)
    return { views, sightings, cells, invalid: false }
  }
}
