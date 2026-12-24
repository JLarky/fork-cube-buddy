import { sizeOf, turnBig } from '../big-moves'
import { faces, side, type Detection, type RGB } from '../engine'
import { daylight, difference, hue } from '../palette'
import type { Big } from '../size'
import { rotate } from '../tracker'
import type { Screen } from './follow-camera'
import { centerOf, checkable, grids, misses, rivals, rolls } from './big-visibility'

export type BigFrame = { at: number; full: Detection[] }
// `before` is the same cube as it was held until this whole-cube turn.
export type BigScreen = Screen & { before?: string }
export type Read = {
  status: 'hold' | 'watching' | 'tilt' | 'show' | 'checking' | 'lost' | 'got' | 'done'
  show?: string // center color, not the local face
  advance?: number
}

// Mask dark seams and fingers. Without measured centers, use hue ranges
// for real plastic, including orange shifted towards red in cool light.
function color(rgb: RGB, palette?: RGB[]) {
  const { h, s } = hue(rgb)
  if (Math.max(...rgb) < 42 || (s > .23 && s < .55 && (h < 38 || h > 345))) return ''
  if (palette) {
    const sorted = palette.map((ref, i) => ({ i, cost: difference(rgb, ref) })).sort((a, b) => a.cost - b.cost)
    return sorted[0].cost < 29 && sorted[1].cost - sorted[0].cost >= 4 ? faces[sorted[0].i] : ''
  }
  if (s <= .23) return 'U'
  if (s < .35) return ''
  if (h < 7 || h > 344) return 'R'
  if (h >= 9 && h < 36) return 'L'
  if (h >= 38 && h < 74) return 'D'
  if (h >= 78 && h < 174) return 'F'
  if (h >= 182 && h < 260) return 'B'
  return ''
}

type View = { face: string; grids: string[][]; points: Detection['points'] }

// Read each side by its fixed middle. The lesson's state is already in
// the chosen grip, so F might have a red, green, blue or orange center.
function view(d: Detection, centers: string, palette?: RGB[]): View | undefined {
  const cells = daylight(d.colors).map(c => color(c, palette))
  const middle = cells[cells.length >> 1]
  if (!middle || cells.filter(Boolean).length < .72 * cells.length) return
  const face = faces[centers.indexOf(middle)]
  if (face) return { face, grids: grids(cells), points: d.points }
}

function score(state: string, views: View[]) {
  let errors = 0
  for (const v of views) {
    const expected = side(state, v.face)
    errors += Math.min(...v.grids.map(g => misses(expected, g)))
  }
  return errors
}

// In the requested grip the lower edge of U meets the upper edge of F.
// A single asymmetric face can establish that orientation on its own.
function held(state: string, views: View[]) {
  const top = views.find(v => v.face === 'U'), front = views.find(v => v.face === 'F')
  if (top && front) {
    const [x, y] = top.points[top.points.length >> 1]
    const [u, v] = front.points[front.points.length >> 1]
    return v - y > Math.abs(u - x)
  }
  const v = top ?? front
  if (!v) return false
  const expected = side(state, v.face)
  const possible = rolls.filter(k => misses(expected, v.grids[k]) <= 1)
  if (possible.length !== 1) return false
  const points = rotate(v.points, possible[0])
  const [x, y] = points[0], [u, w] = points[Math.sqrt(points.length) - 1]
  return u - x > Math.abs(w - y)
}

// One side alone can look the same before and after a whole-cube turn: a front
// that goes up to the top. Then wait for another side.
function turnedOver({ state, before }: BigScreen, views: View[]) {
  if (!held(state, views)) return false
  if (!before || ['U', 'F'].every(f => views.some(v => v.face === f))) return true
  return !held(before, views.map(v => ({ ...v, face: [...faces].find(f => centerOf(before, f) === centerOf(state, v.face))! })))
}

// One matcher per screen. Use other legal turns only as vetoes: a hidden
// strip, or a wide turn mistaken for a single slice, must never earn a step.
export class BigFollow {
  private centers: string
  private states: string[]
  private rivals: string[][]
  private useful: string[] = []
  private votes: number[] = []
  private candidate = 0
  private mismatch?: number
  private lastSeen?: number
  private last: Read
  private since?: number // when the message last changed
  private usefulAt?: number

  constructor(readonly screen: BigScreen, private palette?: RGB[]) {
    const { state, move, nextMoves } = screen
    const n = sizeOf(state) as Big
    this.centers = [...faces].map(f => side(state, f)[n * n >> 1]).join('')
    this.states = [state]
    this.rivals = []
    if (move) {
      for (const expected of [move, nextMoves?.[0]]) {
        if (!expected) break
        const before = this.states.at(-1)!
        this.rivals.push(rivals(n, before, expected))
        this.states.push(turnBig(before, expected))
      }
      this.useful = [...'UFRLBD'].filter(face => checkable(face, state, this.states[1], this.rivals[0]))
    }
    this.last = this.prompt()
  }

  prompt(seen: View[] = []): Read {
    if (this.screen.phase === 'done') return { status: 'done' }
    if (!this.screen.move) return { status: 'hold' }
    if (!this.useful.length) return { status: 'tilt' }
    if (this.useful.some(f => seen.some(v => v.face === f))) return { status: 'watching' }
    const face = this.useful[0]
    return { status: 'show', show: this.centers[faces.indexOf(face)] }
  }

  // Sides come and go between fingers. Leave each message up for a second, but
  // show at once that the turn was seen.
  private say(at: number, next: Read): Read {
    this.since ??= at
    if (next.status === this.last.status && next.show === this.last.show) return this.last
    if (next.status !== 'checking' && at - this.since < 1000) return this.last
    this.since = at
    return this.last = next
  }

  read({ at, full }: BigFrame): Read {
    if (this.screen.phase === 'done') return { status: 'done' }
    // No turn makes most of a side wrong: then the grid sits beside the side.
    const views = full.flatMap(d => view(d, this.centers, this.palette) ?? [])
      .filter(v => this.states.some(s => score(s, [v]) <= full[0].colors.length / 2))
    this.lastSeen ??= at
    if (!views.length) {
      return at - this.lastSeen > 3000 ? this.say(at, { status: 'lost' }) : this.last
    }
    this.lastSeen = at
    const scores = this.states.map(s => score(s, views))
    const before = scores[0]
    let advance = 0
    if (!this.screen.move) {
      if (before <= 1 && turnedOver(this.screen, views)) advance = 1
    } else {
      // Prefer a single turn if the second could be out of sight. To
      // skip ahead we must also rule out doing the second turn alone.
      for (let i = 1; i < scores.length; i++) {
        if (scores[i] > 1 || before <= 1 || before - scores[i] < 2) continue
        if (i === 2 && scores[1] <= 1) continue
        if (this.rivals.slice(0, i).some(group => group.some(s => score(s, views) < scores[i] + 2))) continue
        advance = i
        break
      }
    }
    // A side that can't tell says nothing against the turn. Any other does.
    const agrees = this.screen.move && scores[this.candidate] <= 1
    if (advance ? advance !== this.candidate : !agrees) this.votes = []
    if (advance) this.candidate = advance
    this.votes = this.votes.filter(t => at - t < 1000)
    if (advance) {
      this.mismatch = undefined
      this.votes.push(at)
      if (this.votes.length >= 3 && at - this.votes[0] >= 160) return { status: 'got', advance }
    }
    if (this.votes.length) return this.say(at, { status: 'checking' })
    let next = this.prompt(views)
    const useful = next.status === 'watching'
    if (scores.every(s => s > 1)) {
      this.mismatch ??= at
      if (at - this.mismatch >= 1600) next = { status: 'lost' }
    } else {
      this.mismatch = undefined
      // A thumb can hide the very strip that would settle the turn.
      if (useful && scores[1] <= 1) next = { status: 'tilt' }
    }
    // Ask for a side only once it has been away for a while.
    if (useful) this.usefulAt = at
    else if (next.status === 'show' && at - (this.usefulAt ?? -Infinity) < 1000) next = { status: 'watching' }
    return this.say(at, next)
  }
}
