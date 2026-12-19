import { startOf, type Detection, type Engine, type RGB } from '../engine'
import { LiveMatcher, type View } from '../live-match'
import { rotate } from '../tracker'
import { byCenter, placeOf, sides } from './method'
import { Recovery } from './recover'

export type Screen = {
  state: string
  hold: string
  move?: string // by center
  target?: string // new hold on a regrasp
  phase: 'turn' | 'grasp' | 'yellow' | 'placed' | 'done'
  anchor?: boolean // require a baseline after a navigation jump or manual turn
}
export type Frame = { at: number; full: Detection[]; detail?: Detection[] }
export type Decision = {
  status: 'watching' | 'checking' | 'got' | 'lost' | 'hold' | 'confirm'
  moves?: string[]
  confirm?: boolean
}

function area({ corners: [a, b, , d] }: View) {
  return Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]))
}

function dominant(views: View[]) {
  const [first, next] = views.filter((v) => sides.includes(v.face)).sort((a, b) => area(b) - area(a))
  if (first && (!next || area(first) > 1.1 * area(next))) return first.face
}

function unchanged(state: string, views: View[]) {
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
  private lastClear?: number
  private recovery?: Recovery
  private anchored: boolean
  private done = false

  constructor(
    private engine: Engine,
    readonly screen: Screen,
    palette?: RGB[],
    public place?: string,
  ) {
    this.matcher = new LiveMatcher(engine, screen.state, palette)
    this.anchored = !screen.anchor
  }

  // A manual confirmation tells us which way the learner is holding
  // the real cube, even when we have never seen the previous hold.
  teach(hold: string, at: number) {
    const c = this.center
    if (c.value && c.frames >= 2 && at - c.last < 500) this.place = placeOf(hold, c.value)
    return this.place
  }

  read({ at, full, detail }: Frame): Decision {
    const { state, hold, move, phase, target } = this.screen
    if (this.done || phase === 'done') return { status: 'got' }
    const match = this.matcher.track(full, move ?? '', at, detail)
    let views = this.matcher.views
    if (!views.length) {
      const wide = this.matcher.grids(full) ?? []
      const close = detail && this.matcher.grids(detail)
      views = close && close.length > wide.length ? close : wide
    }
    const face = dominant(views)
    const held = this.center.see(face ?? '', at)
    const same = unchanged(state, views)
    this.lastClear ??= at
    if (same) {
      this.lastClear = at
      this.recovery = undefined
      if (views.length >= 2) this.anchored = true
    }

    if (phase === 'grasp' || phase === 'yellow') {
      if (target && !this.place) return { status: 'confirm' }
      const facing = target ? face === byCenter(target, this.place!) : views.some((v) => v.face === 'D')
      const duration = this.candidate.see(facing && same ? face ?? '' : '', at)
      if (duration >= 800 && this.candidate.frames >= 4) {
        this.done = true
        return { status: 'got', confirm: true }
      }
      return { status: duration ? 'checking' : at - this.lastClear > 1200 ? 'lost' : 'watching' }
    }
    if (phase === 'placed') return { status: 'got' }
    if (!this.anchored) return { status: 'hold' }

    // No preferred move. Even a confident strip on one side is insufficient
    // here because the learner can make a completely different turn.
    const single = match.faces >= 2 && match.move && !same ? match.move : ''
    if (!single && at - this.lastClear > 850) this.recovery ??= new Recovery()
    const moves = this.recovery ? this.recovery.read(this.engine, state, views, at) : single ? [single] : undefined
    const elapsed = this.candidate.see(moves?.join(' ') ?? '', at)
    if (moves?.length && this.candidate.frames >= 3 && elapsed >= (this.recovery ? 450 : match.strong ? 180 : 320)) {
      this.done = true
      if (!this.recovery && (!this.place || held >= 650)) this.teach(hold, at)
      return { status: 'got', moves }
    }
    if (this.recovery) return { status: 'lost' }
    if (single) return { status: 'checking' }
    if (face && this.place && held > 1200 && face !== byCenter(hold, this.place)) return { status: 'hold' }
    return { status: 'watching' }
  }
}
