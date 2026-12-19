import type { CubeOptions } from '../cube'
import { btn, colorName, next } from '../ui'
import { placeOf, type Case } from './cases'
import { pieces } from './cross'
import type { Cube } from './store'

export const crossHold = 'DF' // yellow on top, green in front

// The big cube, and a small one that shows its other three sides.
export const cubes = `<div class="cubes">
  <div class="stage"><div id="model"></div></div>
  <figure class="behind"><canvas></canvas><figcaption>From behind</figcaption></figure>
</div>`
export const behind = () => document.querySelector<HTMLCanvasElement>('.behind canvas') ?? undefined

const color = (face: string) => colorName(face).toLowerCase()
export const edgeName = (edge: string) => [...edge].map(color).join('-')

// How to hold the real cube like the one on screen, if it isn't yet.
export function regrip(from: string, to: string) {
  if (from === to) return ''
  return `hold it with ${from[0] === to[0] ? '' : `${color(to[0])} on top and `}${color(to[1])} in front`
}

// How this edge goes in, and how far we are with it. Step -1 turns the cube.
export function planLine({ plan, steps }: Case, step: number) {
  const current = step + plan.length - steps.length
  if (current < 0) return ''
  const parts = plan.map((part, i) => {
    const state = i === current ? 'aria-current="step"' : i < current ? 'class="past"' : ''
    return `<span ${state}>${part}</span>`
  })
  return `<p class="plan">${parts.join(' ')}</p>`
}

// Turn the whole cube around, yellow still on top, to see the next edge.
export class Regrasp {
  readonly back = 'grasp-back'

  constructor(
    private known: Case,
    private from: string,
    private act: { redraw: () => void; done: (hold: string) => void; back: () => void },
  ) {}

  action(action: string) {
    if (action === 'grasp-again') this.act.redraw()
    if (action === 'grasp-done') this.act.done(this.known.hold)
    if (action === 'grasp-back') this.act.back()
  }
  render(above: string) {
    const { hold, why = '' } = this.known
    const side = { R: 'right', L: 'left' }[placeOf(this.from, hold[1])]
    const way = side ? `Bring the ${side} side to the front, a quarter turn.` : 'Turn it halfway around.'
    return `${planLine(this.known, -1)}<h2>Turn your whole cube so ${color(hold[1])} is in front</h2>
      <p>${why}</p>
      <small>${way} Yellow stays on top, and no layer turns.</small>
      ${above}${cubes}
      <div class="row">${btn('grasp-again', 'Show me again', 'RotateCcw')}${next('grasp-done', `${colorName(hold[1])} is in front`)}</div>`
  }
  options(): CubeOptions {
    const { hold, edge, placed } = this.known
    return {
      orientation: hold,
      carry: this.from,
      steady: true,
      behind: behind(),
      marks: [{ piece: edge }, { piece: edge[1], tone: 'place' }],
      only: [...pieces, 'D', edge[1], ...placed.map((e) => e[1])],
    }
  }
}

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
    if (action === 'hold-done') this.change({ hold: crossHold, grip: crossHold })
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
