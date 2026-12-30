import { Euler, Quaternion } from 'three'
import { gridRotation } from '../pose/grid'
import { inverseOf, sizeOf, turnBig } from '../big-moves'
import { faces, side, type Detection, type RGB } from '../engine'
import { daylight, difference, hue } from '../palette'
import { afterHold, complementary, turnFixed, widthOf } from '../shuffle-hold'
import type { Big } from '../size'
import { ring, rotate } from '../tracker'
import type { Screen } from './follow-camera'
import { OwnTurns, type Recovery } from './own-turns'
import { slips, type Slip } from './big-slips'
import { BoxFollow, BoxTiles } from './box-turns'
import { byCenter, local } from './method'
import { order, tipTurn, type Tip } from './side-tips'
import { centerOf, checkable, grids, holdOf, mirrors, misses, otherTurns, rivals, rolls, steady } from './big-visibility'

// `box`: single tiles read on the outline of the cube, see BoxFollow.
// `settling`: the setup view is still waiting for a steady hold.
export type BigFrame = { at: number; full: Detection[]; opposite?: boolean; slow?: boolean; box?: string; corner?: string; settling?: true }
// `before` is the same cube as it was held until this whole-cube turn.
// `rewound`: the learner went back, so the turn may still be done, and so may
// those after it: `passed` are the next cubes of the plan.
// `recover`: go on after the learner's own turns. `verifying`: we just did, and
// may be wrong. `earlier` is the cube before those turns.
export type BigScreen = Screen & { before?: string; rewound?: boolean; passed?: string[]; recover?: boolean; verifying?: boolean; earlier?: string; shuffle?: true }
export type Read = Recovery & {
  status: 'hold' | 'watching' | 'tilt' | 'show' | 'checking' | 'lost' | 'slip' | 'back' | 'got' | 'done'
  slip?: Slip
  show?: string // center color, not the local face
  tip?: Tip // how to show it to the camera, once we are stuck
  top?: boolean // only two sides together can tell now
  different?: boolean // not the cube we went on with
  advance?: number
  held?: true
  restore?: true
  undoHold?: string
  regrasp?: string // the learner's hold before the move, if any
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

type View = { face: string; grids: string[][]; rgb: RGB[]; points: Detection['points']; outer?: number }

// Read each side by its fixed middle. The lesson's state is already in
// the chosen grip, so F might have a red, green, blue or orange center.
function view(d: Detection, centers: string, palette?: RGB[]): View | undefined {
  const rgb = daylight(d.colors), cells = rgb.map(c => color(c, palette))
  const middle = cells[cells.length >> 1]
  if (!middle || cells.filter(Boolean).length < .72 * cells.length) return
  const face = faces[centers.indexOf(middle)]
  if (face) return { face, grids: grids(cells), rgb, points: d.points, outer: d.outer }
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

// The roll that puts a side upright in the picture. None if it is held askew.
function upright({ points }: View) {
  const n = Math.sqrt(points.length)
  return rolls.find(k => {
    const [a, b, c] = [0, n - 1, n * n - n].map(i => rotate(points, k)[i])
    return b[0] - a[0] > 1.7 * Math.abs(b[1] - a[1]) && c[1] - a[1] > Math.abs(c[0] - a[0])
  })
}

// How a side looks in the picture while the cube is held as asked. Across from
// the learner, the camera sees the top with its front edge up.
const shown = (state: string, face: string, opposite?: boolean) =>
  rotate([...side(state, face)], face === 'U' && opposite ? 2 : 0).join('')

// An asymmetric grid fixes all three axes. For a symmetric one the
// neighboring center can supply the missing roll. Use sensor coordinates,
// independent of the CSS preview mirror.
function orientation(state: string, views: View[], sure?: View[]) {
  let pose: Quaternion | undefined
  for (const v of views) {
    const expected = side(state, v.face)
    const errors = v.grids.map(g => misses(expected, g))
    const best = Math.min(...errors)
    if (best > Math.ceil(expected.length * .1)) continue
    const pair = sure?.find(w => w.points === v.points)
    const k = pair ? v.grids.indexOf(pair.grids[0]) : errors.indexOf(best)
    if (errors[k] > best + 1) return
    if (!pair && errors.some((e, i) => i !== k && e <= best + 1)) continue
    const q = gridRotation({ points: rotate(v.points, k), outer: v.outer }, faces.indexOf(v.face))
    if (pose && pose.angleTo(q) > .65) return
    pose = pose ? pose.slerp(q, .5) : q
  }
  return pose
}

// A front camera normally looks back at the learner, level or from above.
const farSide = [.35, .75].map(pitch => new Quaternion().setFromEuler(new Euler(pitch, Math.PI, 0)))

export class Viewpoint {
  pose?: Quaternion
  lessonHold?: { want: string; seen: string }
  showedSide = -Infinity
  learn(pose?: Quaternion) {
    if (!pose) return
    // A turn may be shown by deliberately bringing another side around.
    // Discard a contradicted estimate until the next confirmed turn.
    this.pose = this.pose && this.pose.angleTo(pose) > .85 ? undefined : pose
  }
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
  if (['U', 'F'].every(f => views.some(v => v.face === f))) return true
  // With no previous hold, a lone upright front could equally be on top.
  if (!before) return false
  return !held(before, views.map(v => ({ ...v, face: [...faces].find(f => centerOf(before, f) === centerOf(state, v.face))! })))
}

// Three pictures, and none against them in between. `lasting`: how long hands may
// hide the cube before a picture is forgotten. At low rates two clear matches suffice.
class Votes {
  candidate = 0
  private times: number[] = []
  private perfect: number[] = []

  constructor(private lasting = 1000, private span = 160) {}

  // `agrees`: the picture can't tell, but fits the candidate.
  enough(at: number, candidate: number, agrees: boolean, perfect = false, slow = false) {
    if (candidate ? candidate !== this.candidate : !agrees) this.times = this.perfect = []
    const lasts = (t: number) => slow ? at - t <= 2000 : at - t < this.lasting
    this.times = this.times.filter(lasts)
    this.perfect = this.perfect.filter(lasts)
    if (!candidate) return false
    this.candidate = candidate
    this.times.push(at)
    if (perfect) this.perfect.push(at)
    return this.times.length >= 3 && at - this.times[0] >= this.span || this.perfect.length >= 2 && at - this.perfect[0] >= 80
  }

  recent(at: number) { return at - (this.times.at(-1) ?? -Infinity) < 1000 }
}

// Turns that differ in one tile only, like Rw and R when the second layer has
// nearly the same colors: that tile has to be beyond doubt, in many pictures in
// a row. One poor picture must never do, and neither may colors we mix up.
const alike = ['RL', 'LR', 'UD', 'DU']
class CloseCalls {
  private times: number[] = []
  private key = ''

  reset() { this.times = [] }

  enough(at: number, key: string) {
    if (key !== this.key) this.times = []
    this.key = key
    this.times = this.times.filter(t => at - t < 2500)
    this.times.push(at)
    return this.times.length >= 5 && at - this.times[0] >= 500
  }
}

// One matcher per screen. Use other legal turns only as vetoes: a hidden
// strip, or a wide turn mistaken for a single slice, must never earn a step.
export class BigFollow {
  private centers: string
  private states: string[]
  private actual: string[] = []
  private rivals: string[][]
  private useful: string[] = []
  // Turns that no side can tell from this one without knowing which way up it
  // is, like U and D' of a solved cube.
  private twins: string[] = []
  private held?: ReturnType<typeof otherTurns> // all other turns, once needed
  private slips: { slip: Slip; state: string; others: string[] }[] = []
  private votes = new Votes(2000)
  private close = new CloseCalls()
  private box?: BoxFollow
  private wrong = new Votes()
  private votesAway = new Votes() // another hold than the one asked for
  private holdVotes = new Votes(2000, 650)
  private wrongHoldVotes = new Votes(2000, 500)
  private wrongHoldState?: string
  private wrongHoldSince?: number
  private slow = false
  private slip?: { slip: Slip; state: string } // the wrong turn we named
  private slipAt = 0 // when a picture last showed it
  private mismatch?: number
  readable = false
  answered?: number // when they showed the side we asked for
  private lastSeen?: number
  private last: Read
  private since?: number // when the message last changed
  private rewound: boolean
  private passed: string[]
  private opposite?: boolean
  private looksTurned = false // the readings fit the turn, but another one could fit
  private asked?: { face: string; tip: Tip; from: string; moved?: { from: string; at: number } }
  private tried = new Set<string>() // sides they showed us since
  private elsewhere?: number // since when it has been none of those
  private lessonHoldVotes = new Votes(2200, 650)
  private lessonUndoVotes = new Votes(2000, 450)
  private lessonUndoGrip?: { move: string; hold: string }
  private corner = false // two sides face the camera alike: the front is unsure
  private restoreSkipped = false
  private askedAt = -Infinity
  private questionCount = 0
  private questionAt = -Infinity

  // `sides`: when each center color was last in the picture, on any screen.
  constructor(readonly screen: BigScreen, private palette?: RGB[], private sides = new Map<string, number>(), private camera = new Viewpoint()) {
    const { state, nextMoves } = screen
    const move = screen.move ?? nextMoves?.[0]
    this.rewound = !!screen.rewound
    this.passed = (screen.passed ?? []).map(s => steady(s, state))
    const n = sizeOf(state) as Big
    this.centers = [...faces].map(f => side(state, f)[n * n >> 1]).join('')
    this.states = [state]
    this.rivals = []
    if (move) {
      let now = state
      const all = screen.move ? [move, ...nextMoves ?? []] : [move]
      // Later turns without the first one can look like it from one side, or
      // like all of them together.
      const late = all.flatMap((_, from) => all.slice(from).map((_, k) => all.slice(from, from + k + 1))).filter((_, i) => i >= all.length)
      for (const expected of all) {
        const others = this.rivals.length ? [] : late.map(moves => turnBig(state, ...moves))
        this.rivals.push([...rivals(n, now, expected), ...others].map(s => steady(s, state)))
        now = turnBig(now, expected)
        this.actual.push(now)
        this.states.push(steady(now, state))
      }
      // Turning the top layers of a slide is like turning those below them.
      this.rivals = this.rivals.map(group => group.filter(s => !this.states.includes(s, 1)))
      // Rw twice can also be this step and the next: then never call it wrong.
      if (screen.move) this.slips = slips(n, move).map(slip => {
        const after = steady(turnBig(state, slip.move), state)
        return { slip, state: after, others: [...this.states, ...this.rivals.flat().filter(s => s !== after)] }
      })
      this.twins = mirrors(n, state, move)
      const others = this.rivals[0].filter(s => !this.twins.includes(s))
      this.useful = [...'FRLDBU'].filter(face => checkable(face, state, this.states[1], others))
    }
    if (move && screen.move) this.box = new BoxFollow(this.states, this.rivals, this.slips, [move, ...nextMoves ?? []], this.actual[0])
    // Turning the whole cube over ends the hold we saw before it.
    if (screen.recover && !screen.move) camera.lessonHold = undefined
    this.last = this.initial
  }

  private get initial(): Read {
    return { status: this.screen.phase === 'done' ? 'done' : this.screen.move ? 'watching' : 'hold' }
  }

  get current() { return this.last }
  // They went back here, and what is asked for may be done already.
  get waiting() { return this.rewound }
  get needsHold() {
    return !!this.screen.recover && !!this.screen.move && !this.restoreSkipped &&
      this.camera.lessonHold?.want === holdOf(this.screen.state)
  }

  skipHold() {
    this.restoreSkipped = true
    this.camera.lessonHold = undefined
  }

  private lessonGrip(at: number, tiles: BoxTiles, before: boolean, opposite?: boolean) {
    if (!this.screen.recover || !this.screen.move || this.rewound || this.restoreSkipped) return
    const state = this.screen.state, want = holdOf(state)
    const candidate = before || this.needsHold ? tiles.playerHold(state, opposite) : undefined
    const seen = candidate === want || before && !this.corner ? candidate : undefined
    const alternate = seen && (seen === want || at - this.camera.showedSide < 8000 ||
      !tiles.playerHolds(state, opposite).includes(want))
    if (this.lessonHoldVotes.enough(at, holdKey(alternate ? seen : undefined), !seen) && seen) {
      this.camera.lessonHold = seen === want ? undefined : { want, seen }
      if (seen === want) this.camera.showedSide = -Infinity
    }
  }

  private lessonUndo(at: number, tiles: BoxTiles | undefined, opposite?: boolean, candidate?: string): Read | undefined {
    const hold = this.camera.lessonHold
    const move = this.screen.move
    if (!tiles || !this.needsHold || !hold || !move) return
    const { state } = this.screen, n = sizeOf(state)
    const wrong = local(hold.want, byCenter(hold.seen, move))
    if (wrong === move) return
    const fixed = turnFixed(state, wrong)
    if (fixed === this.states[1]) return
    const errors = tiles.misses(fixed)
    const actualHold = afterHold(n, hold.seen, move)
    const gap = Math.min(tiles.misses(state), tiles.misses(this.states[1])) - errors
    const proves = gap >= 2 && (candidate === fixed && tiles.playerHolds(fixed, opposite).includes(actualHold) ||
      errors <= 1 && tiles.playerHold(fixed, opposite) === actualHold &&
      this.rivals[0].every(s => s === fixed || tiles.misses(s) >= errors + 1.5))
    // A patchy grid can keep a vote alive, but only clear pictures cast one.
    const agrees = tiles.count < n ** 2 || errors <= 4 && gap >= 0
    if (this.lessonUndoVotes.enough(at, proves ? 1 : 0, agrees)) {
      this.slip = { slip: { kind: 'other', move: wrong }, state: fixed }
      this.lessonUndoGrip = { move: wrong, hold: actualHold }
      this.slipAt = at
      return this.last = { status: 'slip', slip: this.slip.slip, regrasp: hold.seen, undoHold: actualHold }
    }
  }

  prompt(seen: View[] = []): Read {
    if (this.screen.phase === 'done') return { status: 'done' }
    if (!this.screen.move) return { status: 'hold' }
    if (!this.useful.length) return this.tilt
    if (this.useful.some(f => seen.some(v => v.face === f))) return { status: 'watching' }
    // The easiest one for this camera to see. Of the left and the right, the
    // one they showed last. Don't insist on a side that didn't help.
    const rank = (f: string) => order(this.opposite).indexOf(this.place(f).replace('L', 'R'))
    const natural = order(this.opposite)[0], places = seen.map(v => this.place(v.face))
    const from = places.includes(natural) ? natural : places[0] ?? natural
    const half = (f: string) => this.screen.recover && Math.abs(faces.indexOf(this.place(f)) - faces.indexOf(from)) === 3 ? 1 : 0
    const [face] = [...this.useful].sort((a, b) => +this.tried.has(a) - +this.tried.has(b) ||
      half(a) - half(b) || rank(a) - rank(b) || this.seenAt(b) - this.seenAt(a))
    return { status: 'show', show: this.color(face) }
  }

  // Where a side is in their hands after the turn. Wide ones move the middles.
  private place(face: string) {
    return [...faces].find(f => centerOf(this.actual[0], f) === this.color(face))!
  }

  private get tilt(): Read { return this.twins.length ? { status: 'tilt', top: true } : { status: 'tilt' } }

  private color(face: string) { return this.centers[faces.indexOf(face)] }

  private seenAt(face: string) { return this.sides.get(this.color(face)) ?? -1e9 }

  // Sides come and go between fingers. Leave each message up for a second, but
  // show at once that the turn was seen.
  private say(at: number, next: Read): Read {
    this.since ??= at
    if (next.status === this.last.status && next.show === this.last.show && next.slip === this.last.slip &&
      next.tip?.turn === this.last.tip?.turn && next.tip?.fits === this.last.tip?.fits &&
      next.tip?.moreFront === this.last.tip?.moreFront) return this.last
    if (next.status !== 'checking' && !next.tip && at - this.since < 1000 && !this.last.tip) return this.last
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
    if (this.wrong.enough(at, k + 1, wrong[this.wrong.candidate - 1] <= 1, this.slow && wrong[k] === 0, this.slow)) this.slip = this.slips[k]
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

  // A readable side that fits another state clearly better. One that fits
  // nothing is half covered or misread, and says nothing.
  private against(turns: number, views: View[]) {
    const others = [...this.states.slice(0, turns), ...this.rivals.slice(0, turns).flat()]
    return views.some(v => {
      const errors = score(this.states[turns], [v])
      return others.some(s => {
        const other = score(s, [v])
        return other <= v.points.length / 5 && other + 2 <= errors
      })
    })
  }

  // One clear side is enough for the next turn, whatever the others look like,
  // unless one of them shows something else.
  private proven(views: View[]) {
    for (const v of views) {
      const turns = this.turned([v])
      if (!turns || this.against(turns, views)) continue
      // To skip ahead, every readable side must agree: another turn in between
      // leaves one that fits nothing we expect.
      if (turns === 1 || score(this.states[turns], views) <= 1) return turns
    }
    return 0
  }

  // Tell the turn from its twins by which way up a side is: 1 for the turn, -1
  // for a twin, 0 if we can't tell. A side next to it knows best, or else we
  // trust that the cube is held as asked, turned to the camera at most.
  private placed(views: View[], sure?: View[], opposite?: boolean) {
    if (!this.twins.length) return 0
    const [before, after] = this.states, { state, move } = this.screen
    let found = 0
    for (const v of views) {
      const errors = score(after, [v])
      if (errors > 1 || score(before, [v]) < errors + 2) continue
      this.held ??= otherTurns(sizeOf(state) as Big, state, move!)
      // Upright, U2 and R2 differ as well.
      const close = (s: string) => score(s, [v]) < errors + 2
      const others = this.held.filter(o => close(o.steady))
      if (this.rivals[0].some(s => close(s) && !others.some(o => o.steady === s))) continue
      const pair = sure?.find(w => w.points === v.points)
      const k = pair ? 0 : upright(v)
      if (k === undefined) continue
      const at = (state: string) => [...faces].find(f => centerOf(state, f) === this.color(v.face))!
      const natural = opposite ? 'UB' : 'UF', here = at(this.actual[0])
      const fit = (state: string) => {
        const face = at(state)
        return face === 'D' ? Infinity : misses(shown(state, face, opposite), v.grids[k])
      }
      const right = pair ? score(after, [pair]) : fit(this.actual[0])
      const wrong = others.map(t => {
        if (pair) return score(t.steady, [pair])
        // Rw2 from behind looks like 3Rw2 from the front: go by the sides
        // the camera sees without turning the cube.
        const errors = fit(t.state), there = at(t.state)
        return right <= 1 && errors < right + 2 && natural.includes(here) && !natural.includes(there) ? Infinity : errors
      })
      if (right <= 1 && wrong.every(e => e >= right + 2)) found ||= 1
      else if (right > 1 && wrong.some(e => e <= 1)) found = -1
    }
    return found > 0 && this.against(1, views) ? 0 : found
  }

  // The same side again and again, all of it read and right, and each other turn
  // is wrong in at least one tile whose color can't be a mistake.
  private nearly(at: number, views: View[]) {
    const { palette } = this, after = this.states[1]
    if (!palette) return false
    const others = [this.states[0], ...this.rivals[0]]
    let key = ''
    for (const v of views) {
      const errors = score(after, [v]), scores = others.map(s => score(s, [v]))
      if (scores.some(e => e < errors)) return this.close.reset(), false
      if (errors || scores[0] < 2 || scores.some(e => !e) || v.grids[0].filter(c => !c).length > 2) continue
      const right = rolls.filter(k => !misses(side(after, v.face), v.grids[k]))
      if (right.length !== 1) continue
      const cells = v.grids[right[0]], rgb = rotate(v.rgb, right[0])
      const sure = (i: number, other: string) => {
        const [own, wrong] = [cells[i], other].map(c => difference(rgb[i], palette[faces.indexOf(c)]))
        return !alike.includes(cells[i] + other) && own <= 14 && wrong - own >= 25
      }
      const tiles = new Set<number>()
      const clear = others.every((s, k) => scores[k] > 1 || grids([...side(s, v.face)]).every(g => {
        const wrong = g.flatMap((c, i) => cells[i] && cells[i] !== c ? i : [])
        if (wrong.length > 1) return true
        tiles.add(wrong[0])
        return sure(wrong[0], g[wrong[0]])
      }))
      if (clear) key = v.face + [...tiles].sort()
    }
    return !!key && !this.against(1, views) && this.close.enough(at, key)
  }

  // Ask for a side, and keep asking until we read it.
  private ask(at: number, views: View[], face: string, moreFront?: true): Read {
    const places = views.map(v => this.place(v.face)), side = this.place(face)
    const natural = order(this.opposite)[0]
    const from = moreFront ? 'U' : places.includes(natural) ? natural : places[0] ?? this.asked?.from ?? natural
    const tip = { side, fits: true, turn: tipTurn(this.actual[0], side, from), ...moreFront && { moreFront } }
    if (this.asked?.face !== face || this.asked.tip.moreFront !== moreFront) {
      this.asked = { face, from, tip }
      this.askedAt = at
    }
    else if (from === this.asked.from) this.asked.moved = undefined
    else if (this.asked.moved?.from !== from) this.asked.moved = { from, at }
    // They hold it another way now, so another movement leads there.
    else if (at - this.asked.moved.at >= 1000)
      this.asked = { face, from, tip }
    return { status: 'show', show: this.color(face), tip: this.asked.tip }
  }

  private askAfter(at: number, views: View[]) {
    if (this.asked) return this.ask(at, views, this.asked.face, this.asked.tip.moreFront)
    const visible = views.map(v => this.place(v.face))
    // Across the table this is the learner's back. For a top wide turn,
    // seeing farther down that face can distinguish the neighboring widths.
    const front = order(this.opposite)[0]
    if (/^\d*[UD]w/.test(this.screen.move!) && !visible.includes(front)) {
      const face = [...faces].find(f => this.place(f) === front)!
      const after = side(this.states[1], face)
      if (this.rivals[0].some(s => side(s, face) !== after)) return this.ask(at, views, face, true)
    }
    const next = this.prompt(views)
    if (next.status === 'show') return this.ask(at, views, this.useful.find(f => this.color(f) === next.show)!)
    return this.tilt
  }

  private calm() {
    this.looksTurned = false
    this.asked = undefined
    this.tried.clear()
  }

  // Every sticker of a side is read and right, and no other turn comes close.
  private perfect(turns: number, views: View[]) {
    const others = [...this.states.slice(0, turns), ...this.rivals.slice(0, turns).flat()]
    return views.some(v => v.grids[0].every(Boolean) && !score(this.states[turns], [v]) && others.every(s => score(s, [v]) >= 4))
  }

  private own?: OwnTurns
  private astray = false // they made other turns, and we are finding out which
  private different = false // the cube isn't the one we went on with
  private changed = new Set<string>() // sides that differed from the start
  private restored = new Votes()
  private question?: Read
  private gaveUp = -Infinity

  // The camera was away: nothing it saw before counts any more.
  interrupt() {
    this.camera.pose = undefined
    this.calm()
    this.close.reset()
    this.box?.reset()
    this.votes = new Votes(2000)
    this.wrong = new Votes()
    this.holdVotes = new Votes(2000, 650)
    this.wrongHoldVotes = new Votes(2000, 500)
    this.wrongHoldState = this.wrongHoldSince = undefined
    this.lessonHoldVotes = new Votes(2200, 650)
    this.lessonUndoVotes = new Votes(2000, 450)
    this.lessonUndoGrip = undefined
    this.camera.lessonHold = undefined
    this.camera.showedSide = -Infinity
    this.slip = this.since = this.lastSeen = this.elsewhere = undefined
    this.home()
    this.last = this.initial
  }

  private home() {
    this.own?.reset()
    this.astray = this.different = false
    this.changed.clear()
    this.restored = new Votes()
    this.question = this.mismatch = undefined
    this.questionCount = 0
    this.questionAt = -Infinity
  }

  // Finding a cube takes longer than a picture may, so that happens between
  // pictures. True while there is more to do.
  think(time: number) {
    if (this.busy) this.own!.ask(time)
    return this.busy
  }

  get busy() { return !!this.own?.busy }

  read(frame: BigFrame): Read {
    const result = this.readTurn(frame)
    return this.needsHold && !result.advance && !result.slip && !result.own ? { ...result, restore: true } : result
  }

  private readTurn({ at, full, opposite, slow, box, corner, settling }: BigFrame): Read {
    this.corner = !!corner
    this.slow = !!slow
    const seen = full.flatMap(d => view(d, this.centers, this.palette) ?? [])
    this.readable = seen.length > 0
    const planned = this.planned(at, seen, opposite, box)
    const { recover, phase, move, verifying, state, earlier } = this.screen
    if (!move && planned.advance) return settling && planned.advance === 1 ? { ...this.last, held: true } : planned
    // They went back and then turned something else: look out for that again.
    if (this.rewound && move && seen.length) {
      const odd = seen.some(v => [...this.states, ...this.passed].every(s => score(s, [v]) > 1))
      this.elsewhere = odd ? this.elsewhere ?? at : undefined
      if (odd && at - this.elsewhere! >= 1600) this.rewound = false
    }
    if (!recover || phase === 'done' || !move && !verifying || this.rewound) return planned
    // Look out for other turns from the first side that fits none of ours.
    const strange = seen.filter(v => this.states.every(s => score(s, [v]) > 1))
    const known = [...this.states, ...this.slips.map(s => s.state)]
    const off = verifying && seen.some(v => known.every(s => score(s, [v]) > 0))
    if (!this.own && (strange.length || off)) this.own = new OwnTurns(earlier && verifying ? [state, earlier] : [state])
    if (!this.own) return planned
    for (const v of seen) if (score(state, [v]) > 1) this.changed.add(v.face)
    this.own.observe(at, seen.map(v => v.grids[0]), joined(seen)?.map(v => v.grids[0]), this.slow)
    const answer = this.own.ask()
    if (planned.advance && !(this.astray && this.own.contradicts(this.states[planned.advance]))) return planned
    // After going on from their own turns, two stickers are enough to doubt it.
    if (verifying && !this.astray && !planned.advance && this.own.doubts(known, at)) this.astray = this.different = true
    if (move && strange.length && this.own.odd(known, at, planned.status === 'lost' ? 0 : 1600)) this.astray = true
    // One wrong turn: say how to undo it, as always.
    if (planned.status === 'slip') this.home()
    if (!this.astray) return planned
    // A side that was different is as it was before their turns.
    const restored = seen.some(v => this.changed.has(v.face)) && !score(state, seen)
    if (answer?.own?.state === state || this.restored.enough(at, restored ? 1 : 0, !seen.length, this.slow, this.slow)) {
      this.home()
      this.since = at
      return this.last = this.initial
    }
    if (answer?.own) {
      const advance = this.states.indexOf(answer.own.state)
      return advance > 0 ? { status: 'got', advance } : { status: 'lost', own: answer.own }
    }
    if (this.questionCount > 2) return { status: 'lost', unknown: true }
    // Don't start asking again right after giving up.
    if (answer?.unknown) this.gaveUp = at
    if (answer?.show && at - this.gaveUp > 6000) {
      if (answer.show !== this.question?.show || answer.beside !== this.question?.beside || at - this.questionAt > 3500) {
        this.questionCount++
        this.questionAt = at
      }
      this.question = this.questionCount > 2 ? { status: 'lost', unknown: true } : { status: 'lost', ...answer }
    } else if (answer?.unknown) this.question = { status: 'lost', ...answer }
    else if (!this.own.sides && at - this.gaveUp > 6000) this.question = undefined
    const read: Read = this.question ?? { status: this.different || !this.own.sides ? 'lost' : 'checking' }
    return this.different ? { ...read, different: true } : read
  }

  private got(at: number, turns: number, views: View[]): Read {
    // Wide layers can carry the centers. Learn in the plan's actual
    // hold, before steady() undoes that rotation for sticker matching.
    const after = this.actual[turns - 1]
    const held = views.map(v => ({ ...v, face: [...faces].find(f => centerOf(after, f) === this.color(v.face))! }))
    this.camera.learn(orientation(after, held, joined(held)))
    if (this.screen.recover) {
      if (at - this.askedAt < 8000) this.camera.showedSide = at
      if (this.needsHold && this.camera.lessonHold) {
        const n = sizeOf(after), { move, nextMoves = [] } = this.screen
        let { want, seen } = this.camera.lessonHold
        for (const [i, m] of [move!, ...nextMoves].slice(0, turns).entries()) {
          seen = afterHold(n, seen, local(seen, byCenter(want, m)))
          want = holdOf(this.actual[i])
        }
        this.camera.lessonHold = seen !== want ? { want, seen } : undefined
      }
    }
    return { status: 'got', advance: turns }
  }

  private slipRead(at: number, { slip, state }: { slip: Slip; state: string }, tiles?: BoxTiles): Read {
    const { screen } = this
    if (screen.recover && this.lessonUndoGrip?.move === slip.move)
      return { status: 'slip', slip, undoHold: this.lessonUndoGrip.hold }
    if (!screen.shuffle || /^\d[A-Z](?!w)/.test(slip.move)) return { status: 'slip', slip }
    const n = sizeOf(state) as Big
    const before = slip.kind === 'after' ? this.actual[0] : screen.state
    const other = complementary(n, slip.move)
    const grips = tiles?.playerHolds(state, this.opposite) ?? []
    if (slip.kind !== 'after') {
      const sameTurn = this.changedHold(at, state, grips)
      if (sameTurn) return sameTurn
    }
    const fits = (move: string) => grips.includes(holdOf(turnBig(before, move)))
    const a = fits(slip.move), b = fits(other)
    const move = a !== b ? a ? slip.move : other : widthOf(slip.move) > n / 2 ? other : slip.move
    if (move === slip.move) return { status: 'slip', slip }
    const kind = slip.kind === 'after' ? 'after' : slips(n, screen.move!).find(s => s.move === move)?.kind ?? 'other'
    return { status: 'slip', slip: { move, kind } }
  }

  private changedHold(at: number, state: string, holds: string[], span = 500): Read | undefined {
    const { state: before, move: shown } = this.screen
    const expected = holdOf(before), n = sizeOf(before)
    const candidates = holds.map(hold => afterHold(n, hold, inverseOf(shown!)))
      .filter(hold => hold !== expected && turnFixed(before, local(expected, byCenter(hold, shown!))) === state)
    const hold = candidates.length === 1 ? candidates[0] : undefined
    if (hold) this.wrongHoldSince ??= at
    if (at - (this.wrongHoldSince ?? at) >= 2500) return
    if (this.wrongHoldState !== state) {
      this.wrongHoldState = state
      this.wrongHoldVotes = new Votes(2500, span)
    }
    if (this.wrongHoldVotes.enough(at, holdKey(hold), !holds.length) && hold)
      return this.last = { status: 'slip', slip: { kind: 'other', move: local(expected, byCenter(hold, shown!)) }, regrasp: hold }
    if (hold || !holds.length && this.wrongHoldVotes.recent(at)) return { status: 'checking' }
  }

  // An outline can sit on the wrong grid. Keep its veto when the full sides
  // leave the alternative possible, including when its changed strip is hidden.
  private refutes(state: string, expected: string, views: View[]) {
    return views.every(v => score(expected, [v]) <= 1) &&
      views.some(v => v.grids[0].every(Boolean) && !score(expected, [v]) && score(state, [v]) >= 4)
  }

  private planned(at: number, seen: View[], opposite?: boolean, box?: string): Read {
    this.opposite = opposite
    if (this.screen.phase === 'done') return { status: 'done' }
    // No turn makes most of a side wrong: then the grid sits beside the side.
    const views = seen.filter(v => this.states.some(s => score(s, [v]) <= v.grids[0].length / 2))
    this.lastSeen ??= at
    // It may be fixed by now, out of sight. Then ask for a side again.
    if (at - this.slipAt > 5000) this.slip = undefined
    const tiles = box && (this.box || this.screen.shuffle) ? BoxTiles.from(box) : undefined
    const partial = tiles && this.box?.read(at, tiles)
    if (partial) {
      const { advance, slip, tells } = partial
      if (advance && !this.against(advance, views)) return this.rewound ? this.say(at, { status: 'back' }) : this.got(at, advance, views)
      if (tells) {
        if (tells === 'before' && !views.length && this.wrongHoldSince !== undefined && this.last.status === 'checking') {
          this.last = this.initial
          this.since = at
        }
        this.wrongHoldState = this.wrongHoldSince = undefined
        if (tells === 'before') {
          this.rewound = false
          this.lessonUndoGrip = undefined
          this.lessonUndoVotes.enough(at, 0, false)
          this.calm()
        }
        this.readable = true
        this.slip = undefined
        this.lastSeen = at
      }
      if (slip !== undefined) {
        this.slip = this.slips[slip]
        this.slipAt = this.lastSeen = at
      }
    }
    if (tiles) this.lessonGrip(at, tiles, partial?.tells === 'before', opposite)
    const boxSlip = (advance = 0) => {
      if (!partial) return
      const { slip, candidate, other } = partial
      const refuted = (state: string) => this.screen.shuffle && !!advance && this.refutes(state, this.states[advance], views)
      if (slip !== undefined && !views.length) return this.say(at, this.slipRead(at, this.slips[slip], tiles))
      if (this.screen.shuffle && !this.rewound && candidate && !candidate.after && !refuted(candidate.state)) {
        const reoriented = this.changedHold(at, candidate.state, tiles!.playerHolds(candidate.state, opposite), 1500)
        if (reoriented?.regrasp) return reoriented
        if (other && reoriented) return this.say(at, reoriented)
      }
      // In a lesson we go on from there. After going back they may be further on.
      if (other && !this.rewound && !this.screen.recover && !refuted(other.state)) {
        const { move, after, state } = other
        this.slip = { slip: { kind: after ? 'after' : 'other', move }, state }
        this.slipAt = this.lastSeen = at
        this.calm()
        return this.say(at, this.slipRead(at, this.slip, tiles))
      }
    }
    if (!this.screen.shuffle) {
      const wrong = boxSlip()
      if (wrong) return wrong
    }
    const restoreHold = () => {
      if (!this.screen.checkHold) return
      const state = this.screen.state, expected = holdOf(state)
      const held = partial && partial.tells === 'before' ? tiles?.playerHold(state, opposite) : undefined
      const seen = this.corner && held !== expected ? undefined : held
      const away = seen && seen !== expected && !tiles!.playerHolds(state, opposite).includes(expected) ? seen : undefined
      if (this.holdVotes.enough(at, holdKey(away), !tiles)) return this.last = { status: 'hold', regrasp: away }
    }
    if (this.screen.realign && tiles) {
      const { state, before } = this.screen, goal = holdOf(state)
      const holds = tiles.playerHolds(state, opposite)
      const visible = tiles.playerHold(state, opposite)
      const right = visible ? visible === goal : before && holds.includes(goal) && !holds.includes(holdOf(before))
      if (this.holdVotes.enough(at, right ? 1 : 0, !holds.length)) {
        this.camera.pose = undefined
        return { status: 'got', advance: 1 }
      }
    }
    if (!views.length) {
      // Hands hide the cube while they turn it back.
      const wrong = this.screen.shuffle && boxSlip()
      if (wrong) return wrong
      const lessonUndo = this.lessonUndo(at, tiles, opposite, partial?.candidate?.state)
      if (lessonUndo) return lessonUndo
      if (partial?.ambiguous && !this.slip && !this.votes.recent(at)) {
        this.looksTurned = true
        return this.say(at, this.askAfter(at, views))
      }
      // The outline alone shows that they turned it back.
      if (this.last.status === 'slip' && partial?.tells === 'before') return this.say(at, this.initial)
      if (this.last.status === 'checking' && at - (this.wrongHoldSince ?? at) >= 2500)
        return this.say(at, this.initial)
      if (this.last.tip && !this.asked) return this.say(at, this.initial)
      return restoreHold() ?? (at - this.lastSeen > 3000 && !this.slip && !this.asked ? this.say(at, { status: 'lost' }) : this.last)
    }
    this.lastSeen = at
    for (const v of views) this.sides.set(this.color(v.face), at)
    const scores = this.states.map(s => score(s, views))
    const before = scores[0]
    const sure = joined(views)
    const placed = this.placed(views, sure, opposite)
    const advance = this.turned(views) || (sure ? this.turned(sure) : 0) || this.proven(views) || Math.max(0, placed)
    if (!this.screen.move) {
      const state = this.states[advance]
      const pose = orientation(state, views, sure)
      // Distinct cube holds are at least 90 degrees apart. Stay short of
      // halfway, so no other hold (including the previous one) can fit.
      const known = this.screen.realign ? undefined : this.camera.pose
      // A camera across from them must see the cube from there: the front below
      // the top would be the front turned away from them.
      const far = pose && farSide.some(q => pose.angleTo(q) < .72)
      const right = known ? pose && pose.angleTo(known) < .72 :
        opposite ? far : scores[advance] <= 1 && turnedOver({ ...this.screen, state }, views)
      // They went back to this screen and may still hold it this way. Go on by
      // itself only after another hold.
      if (this.rewound) {
        const away = !!pose && !right && (!!known || !!opposite || views.length > 1)
        if (!this.votesAway.enough(at, away ? 1 : 0, !right, false, this.slow)) return this.say(at, { status: right ? 'back' : 'hold' })
        this.rewound = false
      }
      if (this.votes.enough(at, right ? advance + 1 : 0, !pose, this.slow && scores[advance] === 0, this.slow)) {
        if (this.screen.realign) this.camera.pose = pose
        return { status: 'got', advance: advance + 1 }
      }
      return this.say(at, { status: this.votes.recent(at) ? 'checking' : 'hold' })
    }
    if (before <= 1 && scores[1] > 1) this.rewound = false
    const nearly = this.nearly(at, views)
    if (nearly && this.rewound) return this.say(at, { status: 'back' })
    if (advance && this.rewound) return this.say(at, { status: 'back' })
    // A side that can't tell says nothing against the turn. Any other does.
    const enough = nearly || this.votes.enough(at, advance, placed >= 0 && !this.against(this.votes.candidate, views),
      !!advance && (this.perfect(advance, views) || this.slow && scores[advance] === 0), this.slow)
    // One side can look right on a cube that is a turn further.
    const expected = nearly ? 1 : advance
    if (enough && !this.box?.denies(at, state => !this.screen.shuffle || !this.refutes(state, this.states[expected], views))) {
      return this.got(at, expected, views)
    }
    if (this.screen.shuffle) {
      const wrong = boxSlip(expected)
      if (wrong) return wrong
    }
    const restore = restoreHold()
    if (restore) return restore
    const undo = this.lessonUndo(at, tiles, opposite, partial?.candidate?.state)
    if (undo) return undo
    if (advance) this.mismatch = undefined
    const named = this.wrongTurn(at, views, scores, sure)
    const stillBefore = partial?.tells === 'before' || before <= 1 && scores[1] > 1 || views.length > 1 && views.some(v =>
      score(this.states[0], [v]) <= 1 && score(this.states[1], [v]) > 1)
    if (stillBefore) this.calm()
    else if (before > 1 && scores[1] <= 1 || partial?.ambiguous) this.looksTurned = true
    if (this.asked && views.some(v => v.face === this.asked!.face)) {
      this.tried.add(this.asked.face)
      this.answered = at
      this.asked = undefined
      this.looksTurned = false
    }
    if (this.votes.recent(at) && !this.asked) return this.say(at, { status: 'checking' })
    let next = this.initial
    if (!named && !partial?.ambiguous && scores.every(s => s > 1)) {
      this.mismatch ??= at
      if (at - this.mismatch >= 1600) {
        this.slip = undefined
        this.calm()
        next = { status: 'lost' }
      }
    } else this.mismatch = undefined
    if (!this.slip && this.looksTurned) next = this.askAfter(at, views)
    return this.say(at, this.slip ? this.slipRead(at, this.slip, tiles) : next)
  }
}

const holdKey = (hold?: string) => hold ? 1 + faces.indexOf(hold[0]) * 6 + faces.indexOf(hold[1]) : 0
