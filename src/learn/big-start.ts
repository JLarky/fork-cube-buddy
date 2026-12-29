import type { CubeOptions } from '../cube'
import type { Engine } from '../engine'
import { bigMix, hero } from '../home'
import { usePalette } from '../palette'
import type { Big } from '../size'
import { next, t } from '../ui'
import { BigLearn, type Exits } from './big-learn'
import { planningLesson, whenPlanned } from './big-wait'
import { planAhead, planned, prepare } from './centers'

type Callbacks = {
  enter: (manual: boolean) => void
  open: (lesson: BigLearn) => void
  redraw: () => void
  exits: Exits
}

// Learn v2 for big cubes starts here: the last cube, or a new one.
export class BigStart {
  constructor(private engine: Engine, private n: Big, private cb: Callbacks, private invalid = false) {}

  get page() {
    return `learn/${this.n}x${this.n}`
  }
  snapshot() {
    return new BigStart(this.engine, this.n, this.cb)
  }
  dispose() {
    this.active = this.opening = false
  }
  private active = false
  private opening = false
  private get last() {
    return BigLearn.last(this.engine, this.n, this.cb.redraw, this.cb.exits)
  }

  private get cube() {
    const cube = BigLearn.lastCube(this.n)
    return cube && !this.engine.bigProblems(cube).length ? cube : undefined
  }

  action(action: string) {
    if (action === 'scan' || action === 'manual') return this.cb.enter(action === 'manual')
    const cube = action === 'learn-cube' && this.cube
    if (cube && !this.opening) {
      this.opening = true
      whenPlanned(cube, this.n, 'learn-cube', () => {
        this.opening = false
        const lesson = this.last
        if (lesson) this.cb.open(lesson)
      }, () => this.opening, () => (this.opening = false))
    }
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    this.active = true
    // Planning takes a moment. Show the page now, and the name of the step later.
    const { cube } = this, waiting = cube && !planned(cube, this.n) ? cube : undefined
    if (waiting) {
      if (!this.opening) planAhead(waiting, this.n, () => this.active && !this.opening && this.cb.redraw())
    } else prepare(this.n)
    const last = waiting ? undefined : this.last
    usePalette(last?.palette)
    document.querySelector('main')!.innerHTML = hero(
      'Learn <br><em>v2</em>',
      (this.invalid ? t('This cube link is invalid. ', 'Dieser Link zu einem Würfel stimmt nicht. ') : '') +
        t('Solve all six centers, one line at a time. The edges come later.', 'Löse alle sechs Mitten, Linie für Linie. Die Kanten kommen später.'),
      '',
      this.opening ? next('learn-cube', planningLesson())
        : waiting ? next('learn-cube', t('Continue', 'Weiter'))
        : last && next('learn-cube', t(`Continue: ${last.place}`, `Weiter: ${last.place}`)),
    )
    show(waiting || (last?.cube ?? bigMix(this.n)))
  }
}
