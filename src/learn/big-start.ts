import type { CubeOptions } from '../cube'
import type { Engine } from '../engine'
import { bigMix, hero } from '../home'
import { usePalette } from '../palette'
import type { Big } from '../size'
import { next, t } from '../ui'
import { BigLearn, type Exits } from './big-learn'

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
  dispose() {}
  private get last() {
    return BigLearn.last(this.engine, this.n, this.cb.redraw, this.cb.exits)
  }

  action(action: string) {
    if (action === 'scan' || action === 'manual') return this.cb.enter(action === 'manual')
    const { last } = this
    if (action === 'learn-cube' && last) this.cb.open(last)
  }

  mount(show: (state: string, options?: CubeOptions) => void) {
    const { last } = this
    usePalette(last?.palette)
    document.querySelector('main')!.innerHTML = hero(
      'Learn <br><em>v2</em>',
      (this.invalid ? t('This cube link is invalid. ', 'Dieser Link zu einem Würfel stimmt nicht. ') : '') +
        (this.n === 5
          ? t('Solve all six centers, one line at a time. The edges come later.', 'Löse alle sechs Mitten, Linie für Linie. Die Kanten kommen später.')
          : t('Solve the white center, one line at a time. The rest comes later.', 'Löse die weiße Mitte, Linie für Linie. Der Rest kommt später.')),
      '',
      last && next('learn-cube', t(`Continue: ${last.place}`, `Weiter: ${last.place}`)),
    )
    show(last?.cube ?? bigMix(this.n))
  }
}
