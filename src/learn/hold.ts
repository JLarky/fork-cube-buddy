import type { CubeOptions } from '../cube'
import { btn, next } from '../ui'
import { pieces } from './cross'
import type { Cube } from './store'

export const crossHold = 'DF' // yellow on top, green in front

// Turn the whole cube over, so the cross is built around white on the
// bottom: first how, then the result.
export class TurnOver {
  readonly back = 'hold-back'

  constructor(
    private cube: Cube,
    private change: (changes: Partial<Cube>) => void,
    private leave: () => void,
  ) {}
  private get held() {
    return this.cube.hold === crossHold
  }

  action(action: string) {
    if (action === 'hold-again') this.change({})
    if (action === 'hold-next') this.leave()
    if (action === 'hold-done') this.change({ hold: crossHold })
    if (action === 'hold-back') this.change(this.held ? { hold: 'UF' } : { step: 'find' })
  }

  render(above: string) {
    const stage = `${above}<div class="stage"><div id="model"></div></div>`
    if (this.held)
      return `<h2>Yellow on top, green in front</h2>
        <p>Great, this is how you’ll hold it for the next part.</p>
        ${stage}${next('hold-next')}`
    return `<h2>Turn your whole cube so yellow is on top</h2>
      <p>Keep green facing you, so your cube matches the picture. No layer turns, just the whole cube in your hands.</p>
      ${stage}
      <div class="row">${btn('hold-again', 'Show me again', 'RotateCcw')}${next('hold-done', 'Yellow is on top')}</div>`
  }
  options(): CubeOptions {
    return {
      orientation: crossHold,
      carry: this.held ? undefined : this.cube.hold,
      steady: true,
      marks: [{ piece: 'D' }],
      only: [...pieces, 'D', 'F'],
    }
  }
}
