import { startOf, type Detection, type Engine, type RGB } from '../engine'
import { LiveMatcher, type View } from '../live-match'
import { rotate } from '../tracker'
import { byCenter, placeOf, sides } from './method'
import { Rebuild } from './rebuild'
import { Recovery } from './recover'

export type Screen = {
  state: string
  hold: string
  move?: string // by center
  find?: boolean
  nextMoves?: string[] // by center, before any result or regrasp
  halves?: string[] // halfway through the last of those
  target?: string // new hold on a regrasp
  realign?: true // restore the shuffle's planned hold
  checkHold?: true // check the hold again after an undo
  phase: 'turn' | 'grasp' | 'yellow' | 'placed' | 'done'
  wideTurn?: boolean
  wideGrip?: boolean // temporary grip between f and f'
  rescan?: boolean
  idle?: boolean // only keep the picture
  anchor?: boolean // require a baseline for recovery after a jump or manual turn
}
export type Frame = { at: number; full?: Detection[]; detail?: Detection[]; pose?: string }
export type Decision = {
  status: 'camera' | 'tilt' | 'watching' | 'checking' | 'got' | 'lost' | 'baseline' | 'hold' | 'confirm' | 'scan'
  state?: string
  moves?: string[]
  confirm?: boolean
  wrong?: true
  regrasp?: string // the actual hold before the reported moves
}

function area({ corners: [a, b, , d] }: View) {
  return Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]))
}

function dominant(views: View[]) {
  const [first, next] = views.filter((v) => sides.includes(v.face)).sort((a, b) => area(b) - area(a))
  if (first && (!next || area(first) > 1.1 * area(next))) return first.face
}

function fits(state: string, views: View[]) {
  return views.length > 0 && views.every((view) => {
    const offset = startOf(view.face)
    const rolls = view.turns === undefined ? [0, 1, 2, 3] : [view.turns]
    return rolls.some((r) => rotate(view.colors, r).every((c, i) => !c || state[offset + i] === c))
  })
}

class Stable {
  value = ''
  since = 0
  last = -Infinity
  frames = 0

  see(value: string, at: number) {
    if (!value || value !== this.value || at - this.last > 400) {
      this.value = value
      this.since = at
      this.frames = 0
    }
    this.last = at
    this.frames++
    return at - this.since
  }
}

// One instance per lesson screen. Only the learned camera position survives
// a transition; a delayed detection must never count towards the next turn.
export class FollowCamera {
  private matcher: LiveMatcher
  private center = new Stable()
  private candidate = new Stable()
  private grip = new Stable()
  private visible = new Stable()
  private unexpectedPose = new Stable()
  private unexpectedGrid = new Stable()
  private hits: number[] = []
  private voted?: string
  private ahead: { moves: string; state: string; half?: boolean }[] = []
  private poseHits: number[] = []
  private poseMove?: string
  private lastClear?: number
  private recovery?: Recovery
  private scan?: Rebuild
  private anchored: boolean
  private done = false

  constructor(
    private engine: Engine,
    readonly screen: Screen,
    palette?: RGB[],
    public place?: string,
  ) {
    this.matcher = new LiveMatcher(engine, screen.state, palette)
    if (screen.move && screen.nextMoves?.length) {
      let moves = screen.move
      for (const move of screen.nextMoves) {
        moves += ' ' + move
        this.ahead.push({ moves, state: engine.apply(screen.state, moves) })
      }
      const before = [screen.move, ...screen.nextMoves.slice(0, -1)].join(' ')
      for (const half of screen.halves ?? []) {
        const moves = before + ' ' + half
        this.ahead.push({ moves, state: engine.apply(screen.state, moves), half: true })
      }
    }
    this.anchored = !screen.anchor
  }

  // A manual confirmation tells us which way the learner is holding
  // the real cube, even when we have never seen the previous hold.
  teach(hold: string, at: number) {
    const c = this.center
    if (c.value && c.frames >= 2 && at - c.last < 500) this.place = placeOf(hold, c.value)
    return this.place
  }

  get scanned() {
    return this.scan?.sides
  }

  classify(samples: [number, RGB][]) {
    return this.matcher.classify(samples)
  }

  // The two workers can see the same video frame. Keep their votes separate.
  private readPose(labels: string, at: number, wrong: boolean): Decision {
    const move = this.matcher.pose(labels, this.ahead)
    const unexpected = this.unexpectedPose.see(!wrong && move ? move : '', at)
    if (move === undefined) {
      this.scan ??= new Rebuild()
      const state = this.scan.read(this.engine, labels, at)
      if (state && !this.matcher.nearby(state, this.ahead)) {
        this.done = true
        return { status: 'got', state }
      }
      // An ambiguous view isn't evidence of a different cube. Once
      // prompted, keep scanning until a known state or move returns.
      if (this.scan.prompting(at) && !this.matcher.nearby(this.scan.stickers, this.ahead, 2))
        this.scan.active = true
      if (this.scan.active) return { status: 'scan' }
      return { status: this.recovery ? 'lost' : this.anchored ? 'watching' : 'baseline' }
    }
    this.scan = undefined
    this.lastClear = at
    this.recovery = undefined
    if (!move) {
      this.anchored = true
      this.poseHits = []
      return { status: 'watching' }
    }
    this.poseHits = move === this.poseMove ? this.poseHits.filter(t => at - t <= 1200) : []
    this.poseMove = move
    this.poseHits.push(at)
    // A brief intermediate quarter of a double turn, or a passing
    // misalignment, should not send the learner to an undo screen.
    const planned = move === this.screen.move || this.ahead.some(p => p.moves === move && !p.half)
    // During f the front layer can move before the middle catches up.
    if (this.screen.find && !planned && unexpected < 1500) return { status: 'checking' }
    const delay = this.screen.wideTurn && move[0] === (this.screen.target ?? this.screen.hold)[1] ? 1000 : 500
    if (this.poseHits.length < 3 || (!planned && at - this.poseHits[0] < delay)) return { status: 'checking' }
    this.done = true
    return { status: 'got', moves: move.split(' ') }
  }

  private holdHint(at: number, wrong?: boolean): Decision {
    if (wrong === false) return { status: 'checking' }
    if (at - this.visible.last > 400) return { status: 'camera' }
    const elapsed = at - this.visible.since
    if (wrong === undefined && elapsed >= 8000) return { status: 'confirm' }
    if (elapsed >= 5000) return { status: 'tilt' }
    return { status: wrong ? 'hold' : 'watching' }
  }

  // `wrong`: we can see that the cube is held differently.
  read({ at, full = [], detail, pose }: Frame, wrong?: boolean): Decision {
    const { state, hold, phase, target } = this.screen
    if (!this.done && this.screen.rescan) {
      this.scan ??= new Rebuild()
      const found = pose && this.scan.read(this.engine, pose, at)
      if (!found) return { status: 'scan' }
      this.done = true
      return { status: 'got', state: found }
    }
    if (this.done || phase === 'done') return { status: 'got' }
    // A front center alone cannot distinguish a flip. The pose guide
    // checks both axes, including when there are no sticker grids.
    if (target && this.grip.see(wrong === false ? target : '', at) >= 800) {
      this.done = true
      return { status: 'got', confirm: true }
    }
    if (pose && phase === 'turn') {
      const result = this.readPose(pose, at, !!wrong)
      if (target && result.status === 'watching') return this.holdHint(at, wrong)
      return result
    }
    const wide = this.matcher.grids(full) ?? []
    const close = detail ? this.matcher.grids(detail) ?? [] : []
    // A grid shifted by one sticker can put an edge at the center. Judge
    // each scale independently, but count a frame only once.
    let wideMatches = this.matcher.exact(wide, this.ahead)
    let closeMatches = this.matcher.exact(close, this.ahead)
    // Only fall back when neither scale explains the frame. Keep all
    // rivals in the vote, even though only lesson moves can win it.
    const partial = !!this.screen.move && !wideMatches.length && !closeMatches.length
    if (partial) {
      wideMatches = this.matcher.exact(wide, this.ahead, true)
      closeMatches = this.matcher.exact(close, this.ahead, true)
    }
    const exact = new Set([...wideMatches, ...closeMatches])
    const preferClose = Boolean(closeMatches.length) !== Boolean(wideMatches.length)
      ? closeMatches.length > 0
      : close.length > wide.length
    const views = preferClose ? close : wide
    const face = dominant(views)
    const held = this.center.see(face ?? '', at)
    const same = exact.has('') || (!exact.size && fits(state, views))
    this.lastClear ??= at
    if (same && (!this.recovery || views.length >= 2)) {
      this.lastClear = at
      this.recovery = undefined
      if (!partial && exact.has('')) this.anchored = true
    }

    // A Find screen may see either the new grip or the turns that follow it.
    // Let evidence of a turn win so the learner never has to repeat it.
    if (target && (views.length || wrong !== undefined)) this.visible.see('cube', at)
    if (phase === 'grasp' || phase === 'yellow' || (target && (!exact.size || same))) {
      // The side facing the camera can stay the same through a flip.
      // Require an aligned top above it, even after learning the camera side.
      const facing = target && this.place && byCenter(target, this.place)
      const aligned = (grids: View[]) => {
        const top = grids.find(v => v.face === target?.[0])
        const side = grids.find(v => v.face === facing)
        return top && side && dominant(grids) === facing && top.points[4][1] < side.points[4][1]
      }
      const fitsHold = !wrong && (aligned(wide) || aligned(close))
      const duration = this.candidate.see(fitsHold ? facing! : '', at)
      if (duration >= 800 && this.candidate.frames >= 4) {
        this.done = true
        return { status: 'got', confirm: true }
      }
      return fitsHold ? { status: 'checking' } : this.holdHint(at, wrong)
    }
    if (phase === 'placed') return { status: 'got' }

    // The learner may have already turned before we saw a baseline.
    // Ignore gaps and ambiguous frames. Seeing the starting cube resets the vote.
    const [winner] = exact
    if (exact.has('')) this.hits = []
    const planned = winner === this.screen.move || this.ahead.some(p => p.moves === winner && !p.half)
    const unexpected = this.unexpectedGrid.see(!wrong && exact.size === 1 && winner ? winner : '', at)
    if (winner && exact.size === 1 && (!partial || planned)) {
      this.hits = winner === this.voted ? this.hits.filter((t) => at - t <= 1200) : []
      this.voted = winner
      this.hits.push(at)
      if (this.hits.length < 3 || (this.screen.find && !planned && unexpected < 1500)) return { status: 'checking' }
      this.done = true
      if (!this.place || held >= 650) this.teach(target ?? hold, at)
      return { status: 'got', moves: winner.split(' ') }
    }
    if (exact.size === 1 && !partial) this.scan = undefined
    const scanning = this.scan?.active
    if (!this.anchored) return { status: scanning ? 'scan' : 'baseline' }
    if (!same && at - this.lastClear > 850) this.recovery ??= new Recovery()
    if (this.recovery) {
      const moves = this.recovery.read(this.engine, state, views, at)
      const fitsNow = moves && !exact.size && fits(this.engine.apply(state, moves.join(' ')), views)
      const elapsed = this.candidate.see(fitsNow && (!this.screen.find || !wrong) ? moves.join(' ') : '', at)
      if (fitsNow && this.candidate.frames >= 3 && elapsed >= (this.screen.find ? 1500 : 450)) {
        this.done = true
        return { status: 'got', moves }
      }
      return { status: scanning ? 'scan' : 'lost' }
    }
    if (scanning) return { status: 'scan' }
    if (!this.screen.wideGrip && face && this.place && held > 1200 && face !== byCenter(hold, this.place)) return { status: 'hold' }
    return { status: 'watching' }
  }
}
