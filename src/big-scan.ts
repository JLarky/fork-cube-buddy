import { faces, type Assembly, type Detection, type Engine, type RGB } from './engine'
import { daylight, difference, measuredPalette } from './palette'
import type { PairFit } from './pose/pair-fit'
import { clearestPair, looseSides, rivals, type Rival } from './rivals'
import type { Big } from './size'
import { SolidSides } from './solid'
import { Tracker, rotate } from './tracker'

type Update = 'filled' | 'complete' | 'progress' | undefined

// Shared by the scanner page and a scan from Live. Only a single valid
// assembly can be accepted automatically.
export class BigScan {
  readonly tracker = new Tracker(undefined, 4)
  samples: Record<string, RGB[]> = {}
  draft?: Assembly
  rivals: Rival[] = []
  private solid = new SolidSides()
  private previousViews: Detection[] = []
  private fitting?: { key: string; all: Rival[]; left?: number; seam?: string }
  private against = new Map<string, { count: number; at: number }>()
  private lastAttempt = ''
  private nextAttempt = 0

  constructor(private engine: Engine, private n: Big, private fillSolved: boolean) {}

  get solved() { return [...faces].map(f => f.repeat(this.n ** 2)).join('') }

  forget(face: string) {
    this.against.clear()
    this.previousViews = []
    this.tracker.forget(face)
    this.samples = this.tracker.samples
    this.draft = undefined
    this.lastAttempt = ''
  }

  align() {
    const result = this.draft!
    for (const [i, face] of [...faces].entries()) this.samples[face] = rotate(this.samples[face], result.rotations[i])
  }

  accept(update: Update) {
    if (update !== 'filled' && update !== 'complete') return
    const state = update === 'filled' ? this.solved : this.draft!.state
    if (this.engine.bigProblems(state).length) return
    if (update === 'complete') this.align()
    return { state, palette: measuredPalette(state, this.samples) }
  }

  observe(views: Detection[], snapshot = false, fit?: PairFit): Update {
    if (fit && this.draft && this.compare(fit)) return this.assemble(true)
    if (this.fillSolved) this.solid.observe(views)
    // Capture can hand us the same camera frame again. A fallback grid
    // needs a second picture agreeing on every tile, even for photos.
    const last = this.previousViews
    this.previousViews = views
    if (views.length === 1 && (views[0].junction || last[0]?.junction)) {
      const face = views[0]
      const repeated = last.some(old => old !== face && [0, 1, 2, 3].some(turns =>
        rotate(old.colors, turns).every((c, k) => difference(c, face.colors[k]) < 12)))
      if (!repeated && face.junction) return
      if (repeated) snapshot = true
    }
    views = views.map((d) => ({ ...d, colors: daylight(d.colors) }))
    this.tracker.update(views, snapshot, this.draft?.alternatives === 0)
    const previous = this.samples
    this.samples = this.tracker.samples
    if (Object.keys(this.samples).length < 6) {
      this.draft = undefined
      const complete = this.fillSolved && this.solid.complete(this.samples, this.n)
      if (complete) {
        this.samples = complete
        return 'filled'
      }
      if (snapshot || Object.keys(this.samples).some((f) => !previous[f]) || Object.keys(previous).some((f) => !this.samples[f]))
        return 'progress'
      return
    }
    return this.assemble(snapshot)
  }

  // Two pictures in a row have to rule a cube out.
  private compare({ fits, out }: PairFit) {
    const now = performance.now()
    let news = false
    for (const state of fits) this.against.delete(state)
    for (const state of out) {
      const before = this.against.get(state)
      if (before && before.count > 1) continue // already out
      const count = before && now - before.at < 2000 ? before.count + 1 : 1
      this.against.set(state, { count, at: now })
      if (count > 1) news = true
    }
    return news && !!this.rivals.length
  }

  // Leave out the cubes that the pictures ruled out, and ask for the two sides
  // that tell the others apart best.
  private narrow(draft: Assembly): Assembly {
    this.rivals = []
    if (draft.alternatives < 2 || !draft.loose || draft.uncertain) return draft
    const key = draft.state + draft.loose + draft.rotations
    if (this.fitting?.key !== key) this.fitting = { key, all: rivals(this.engine, draft) }
    let left = this.fitting.all.filter(r => !((this.against.get(r.state)?.count ?? 0) > 1))
    if (!left.length) {
      this.against.clear()
      left = this.fitting.all
    }
    if (left.length === 1) return { ...draft, ...left[0], alternatives: 1, loose: '', seam: '' }
    if (!left.length) return draft
    this.rivals = left
    if (this.fitting.left !== left.length) Object.assign(this.fitting, { left: left.length, seam: left.length > 12 ? '' : clearestPair(left.map(r => r.state)) })
    return { ...draft, ...left[0], alternatives: left.length, loose: looseSides(left), seam: this.fitting.seam || draft.seam }
  }

  private assemble(snapshot: boolean): Update {
    const up = this.tracker.up
    const ordered = [...faces].map((f) => this.samples[f])
    const key = up + ordered.flat(2).map((x) => x >> 3).join(',')
    if (!snapshot && (key === this.lastAttempt || performance.now() < this.nextAttempt)) return
    this.nextAttempt = performance.now() + 400
    this.lastAttempt = key
    const assemble = (samples: RGB[], up: string) => this.engine.assembleBig(samples, this.n, up)
    let result: Assembly = assemble(ordered.flat(), up)
    if (!result.alternatives && up !== '??????') {
      // A poor edge fit must not override unambiguous sticker evidence.
      const unconstrained = assemble(ordered.flat(), '??????')
      if (unconstrained.alternatives) result = unconstrained
    }
    if (!result.alternatives) {
      const alternate = this.tracker.alternateLayout(assemble)
      if (alternate) {
        this.samples = alternate.samples
        result = alternate.result
      }
    }
    this.draft = result = this.narrow(result)
    return result.alternatives === 1 && !result.uncertain ? 'complete' : 'progress'
  }
}
