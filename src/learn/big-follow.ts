import { sizeOf, turnBig } from '../big-moves'
import { faces, side, type Detection, type RGB } from '../engine'
import { daylight, difference, hue } from '../palette'
import type { Big } from '../size'
import { ring, rotate } from '../tracker'
import type { Screen } from './follow-camera'
import { OwnTurns, type Recovery } from './own-turns'
import { slips, type Slip } from './big-slips'
import { centerOf, checkable, grids, misses, rivals, rolls, steady } from './big-visibility'

export type BigFrame = { at: number; full: Detection[]; motion?: boolean }
// `before` is the same cube as it was held until this whole-cube turn.
// `rewound`: the learner went back, so the turn may still be done.
// Only center lessons supply lineTarget and opt into recovery.
export type BigScreen = Screen & { before?: string; rewound?: boolean; lineTarget?: number[]; verifying?: boolean }
export type Read = Recovery & {
  status: 'hold' | 'watching' | 'tilt' | 'show' | 'checking' | 'lost' | 'slip' | 'back' | 'got' | 'done'
  slip?: Slip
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

// Two sides in one picture also show how each is rolled: one edge of a side
// lies towards the other. U and D' of a solved cube differ in nothing else.
function joined(views: View[]) {
  const middle = ({ points }: View) => points[points.length >> 1]
  const sure = views.flatMap(v => {
    const n = Math.sqrt(v.points.length), half = n >> 1
    for (const w of views) {
      const edge = ring[v.face].indexOf(w.face)
      if (edge < 0) continue
      const [x, y] = middle(w)
      const far = rolls.map(k => {
        const points = rotate(v.points, k)
        const [u, t] = points[[half, half * n + n - 1, n * (n - 1) + half, half * n][edge]]
        return Math.hypot(u - x, t - y)
      })
      const [near, next] = [...far].sort((a, b) => a - b)
      if (near * 1.25 < next) return [{ ...v, grids: [v.grids[far.indexOf(near)]] }]
    }
    return []
  })
  return sure.length > 1 ? sure : undefined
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

// Three pictures within a second, and none against them in between.
class Votes {
  candidate = 0
  private times: number[] = []

  // `agrees`: the picture can't tell, but fits the candidate.
  enough(at: number, candidate: number, agrees: boolean) {
    if (candidate ? candidate !== this.candidate : !agrees) this.times = []
    this.times = this.times.filter(t => at - t < 1000)
    if (!candidate) return false
    this.candidate = candidate
    this.times.push(at)
    return this.times.length >= 3 && at - this.times[0] >= 160
  }

  get any() { return this.times.length > 0 }
}

// One matcher per screen. Use other legal turns only as vetoes: a hidden
// strip, or a wide turn mistaken for a single slice, must never earn a step.
export class BigFollow {
  private centers: string
  private states: string[]
  private rivals: string[][]
  private useful: string[] = []
  private slips: { slip: Slip; state: string; others: string[] }[] = []
  private votes = new Votes()
  private wrong = new Votes()
  private slip?: { slip: Slip; state: string } // the wrong turn we named
  private slipAt = 0 // when a picture last showed it
  private mismatch?: number
  private lastSeen?: number
  private last: Read
  private since?: number // when the message last changed
  private usefulAt?: number
  private rewound: boolean

  constructor(readonly screen: BigScreen, private palette?: RGB[]) {
    const { state, move, nextMoves } = screen
    this.rewound = !!screen.rewound
    const n = sizeOf(state) as Big
    this.centers = [...faces].map(f => side(state, f)[n * n >> 1]).join('')
    this.states = [state]
    this.rivals = []
    if (move) {
      let now = state
      for (const expected of [move, ...nextMoves ?? []]) {
        // A later turn on its own is another one that must not count.
        this.rivals.push([...rivals(n, now, expected), ...(this.states.length > 1 ? [turnBig(state, expected)] : [])].map(s => steady(s, state)))
        this.states.push(steady(now = turnBig(now, expected), state))
      }
      // Turning the top layers of a slide is like turning those below them.
      this.rivals = this.rivals.map(group => group.filter(s => !this.states.includes(s, 1)))
      // Rw twice can also be this step and the next: then never call it wrong.
      this.slips = slips(n, move).map(slip => {
        const after = steady(turnBig(state, slip.move), state)
        return { slip, state: after, others: [...this.states, ...this.rivals.flat().filter(s => s !== after)] }
      })
      this.useful = [...'UFRLBD'].filter(face => checkable(face, state, this.states[1], this.rivals[0]))
    }
    const initial = this.prompt()
    this.last = initial.status === 'show' ? { status: 'watching' } : initial
  }

  get current() { return this.last }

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
    if (next.status === this.last.status && next.show === this.last.show && next.slip === this.last.slip) return this.last
    if (next.status !== 'checking' && at - this.since < 1000) return this.last
    this.since = at
    return this.last = next
  }

  // Name a likely wrong turn only if nothing else comes close. Keep it until
  // the cube shows something else.
  private wrongTurn(at: number, views: View[], scores: number[], sure?: View[]) {
    const wrong = this.slips.map(s => score(s.state, views))
    const name = (views: View[]) => this.slips.findIndex(({ state, others }) => {
      const errors = score(state, views)
      return errors <= 1 && others.every(s => score(s, views) >= errors + 2)
    })
    let k = name(views)
    if (k < 0 && sure) k = name(sure)
    if (this.wrong.enough(at, k + 1, wrong[this.wrong.candidate - 1] <= 1)) this.slip = this.slips[k]
    if (!this.slip) return false
    if (this.slip === this.slips[k]) this.slipAt = at
    const fits = score(this.slip.state, views) <= 1
    if (!fits && scores.some(s => s <= 1)) this.slip = undefined
    return fits
  }

  // How many turns these sides show for sure, if any.
  private turned(views: View[]) {
    const scores = this.states.map(s => score(s, views))
    // Prefer fewer turns if a later one could be out of sight. To skip
    // ahead we must also rule out doing a later turn alone.
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > 1 || scores[0] <= 1 || scores[0] - scores[i] < 2) continue
      if (scores.slice(1, i).some(s => s <= 1)) continue
      if (this.rivals.slice(0, i).some(group => group.some(s => score(s, views) < scores[i] + 2))) continue
      return i
    }
    return 0
  }

  private recovery?: OwnTurns
  private recoveryAt = 0
  private changedFaces = new Set<string>()
  private original = new Votes()
  private conflict = new Votes()

  interrupt() {
    this.recovery = undefined
    this.changedFaces.clear()
    this.original = new Votes()
    this.conflict = new Votes()
    this.votes = new Votes()
  }

  read({ at, full, motion }: BigFrame): Read {
    const seen = full.flatMap(d => view(d, this.centers, this.palette) ?? [])
    if (motion) this.interrupt()
    const planned = this.planned(at, seen)
    if (this.screen.verifying && !planned.advance && !this.votes.any) {
      const bad = seen.find(v => v.grids[0].every(Boolean) &&
        this.states.every(s => score(s,[v]) >= 3) && this.slips.every(s=>score(s.state,[v]) >= 3))
      if (this.conflict.enough(at, bad ? faces.indexOf(bad.face)+1 : 0, false))
        return { status: 'lost', unknown: true }
    }
    if (this.recovery && this.original.enough(at, seen.some(v => this.changedFaces.has(v.face)) && !score(this.screen.state,seen) ? 1 : 0, false)) {
      this.interrupt()
      this.mismatch = undefined
      return this.last = this.prompt(seen)
    }
    if (!this.screen.lineTarget || !this.screen.move || this.rewound || planned.advance || planned.status === 'slip' || this.votes.any) {
      this.recovery = undefined
      return planned
    }
    if (!this.recovery) {
      if (planned.status !== 'lost' || !seen.length || this.states.some(s => score(s, seen) <= 1)) return planned
      this.changedFaces.clear()
      this.original = new Votes()
      this.recovery = new OwnTurns(this.screen.state, this.screen.lineTarget)
      this.recoveryAt = at
    }
    for (const v of seen) if (score(this.screen.state, [v]) > 1) this.changedFaces.add(v.face)
    this.recovery.observe(at, seen.map(v => v.grids[0]), motion, joined(seen)?.map(v => v.grids[0]))
    const answer = this.recovery.ask()
    // A planned sequence can still be in progress as the cube reappears.
    if (at - this.recoveryAt < 350) return planned
    if (!answer) return this.recovery.busy ? { status: 'checking' } : planned
    if (answer.own && this.states.includes(answer.own.state)) return planned
    return { status: 'lost', ...answer }
  }

  private planned(at: number, seen: View[]): Read {
    if (this.screen.phase === 'done') return { status: 'done' }
    // No turn makes most of a side wrong: then the grid sits beside the side.
    const views = seen.filter(v => this.states.some(s => score(s, [v]) <= v.grids[0].length / 2))
    this.lastSeen ??= at
    // It may be fixed by now, out of sight. Then ask for a side again.
    if (at - this.slipAt > 5000) this.slip = undefined
    if (!views.length) {
      // Hands hide the cube while they turn it back.
      return at - this.lastSeen > 3000 && !this.slip ? this.say(at, { status: 'lost' }) : this.last
    }
    this.usefulAt ??= at
    this.lastSeen = at
    const scores = this.states.map(s => score(s, views))
    const before = scores[0]
    const sure = joined(views)
    let advance = 0
    if (!this.screen.move) {
      if (before <= 1 && turnedOver(this.screen, views)) advance = 1
    } else {
      advance = this.turned(views) || (sure ? this.turned(sure) : 0)
      if (before <= 1 && scores[1] > 1) this.rewound = false
      if (advance && this.rewound) return this.say(at, { status: 'back' })
    }
    // A side that can't tell says nothing against the turn. Any other does.
    if (this.votes.enough(at, advance, !!this.screen.move && scores[this.votes.candidate] <= 1)) return { status: 'got', advance }
    if (advance) this.mismatch = undefined
    const named = this.wrongTurn(at, views, scores, sure)
    if (this.votes.any) return this.say(at, { status: 'checking' })
    let next = this.prompt(views)
    const useful = next.status === 'watching'
    if (!named && scores.every(s => s > 1)) {
      this.mismatch ??= at
      if (at - this.mismatch >= 1600) {
        this.slip = undefined
        next = { status: 'lost' }
      }
    } else {
      this.mismatch = undefined
      // A thumb can hide the very strip that would settle the turn.
      if (useful && scores[1] <= 1) next = { status: 'tilt' }
    }
    // Give a new screen time to turn before asking for another side.
    if (useful) this.usefulAt = at
    else if (next.status === 'show' && at - this.usefulAt < 2000) next = { status: 'watching' }
    return this.say(at, this.slip ? { status: 'slip', slip: this.slip.slip } : next)
  }
}
