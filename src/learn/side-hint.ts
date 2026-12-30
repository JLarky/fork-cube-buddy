import { sizeOf } from '../big-moves'
import { faces } from '../engine'
import { icon, t } from '../ui'
import { look } from './look'
import { heldAfter, type Tip } from './side-tips'
import { tipWords } from './side-words'

// Where the learner looks: a line on the big cube, which shows the movement
// itself once the turn seems made. Before that it goes on showing the turn.
export class SideHint {
  private line = document.createElement('div')
  private shown?: Tip
  private drawn = false
  private tick?: ReturnType<typeof setTimeout>

  constructor() {
    this.line.className = 'side-hint'
    this.line.ariaHidden = 'true' // Live's own line says it, too
  }

  // `state` is the cube after the turn.
  show(tip: Tip | undefined, state: string) {
    if (this.tick && !tip) return this.place()
    if (this.tick) this.clear()
    if (tip && (tip.turn !== this.shown?.turn || tip.side !== this.shown.side || tip.fits !== this.shown.fits ||
      tip.moreFront !== this.shown.moreFront)) {
      this.line.classList.remove('seen')
      this.line.textContent = tipWords(tip)
      this.restore()
    }
    this.shown = tip
    if (!tip) return this.clear()
    this.place()
    if (!tip.fits || this.drawn) return
    this.drawn = true
    const count = sizeOf(state) ** 2, start = faces.indexOf(tip.side) * count
    look.at?.({ state, options: {
      steady: true, carry: 'UF', orientation: heldAfter(state, tip.turn),
      markedTiles: Array.from({ length: count }, (_, i) => start + i),
    } })
  }

  // The camera has seen that side, or enough of another one.
  seen(hold?: string) {
    if (!this.shown) return
    this.restore()
    this.shown = undefined
    this.line.classList.add('seen')
    this.line.innerHTML = icon('Check', 20) + t('Seen!', 'Gesehen!')
    if (hold) this.line.append(' ' + t('Back to the previous hold. ', 'Halte den Würfel wieder wie vorher. ') + hold)
    this.tick = setTimeout(() => this.clear(), hold ? 1900 : 900)
  }

  // The page was drawn again, and the big cube with it.
  redrawn() {
    this.drawn = false
    if (this.tick || this.shown) this.place()
  }

  clear() {
    clearTimeout(this.tick)
    this.tick = this.shown = undefined
    this.restore()
    this.line.remove()
  }

  private restore() {
    if (this.drawn) look.at?.()
    this.drawn = false
  }

  private place() {
    const stage = document.querySelector(':is(.big-cubes, .turn-views) .stage')
    if (stage && this.line.parentElement !== stage) stage.append(this.line)
  }
}
