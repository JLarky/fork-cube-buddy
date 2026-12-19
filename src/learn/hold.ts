import type { CubeOptions } from '../cube'
import { faces } from '../engine'
import { btn, colorName, next } from '../ui'
import { placeOf, type Plan } from './method'
import type { Cube } from './store'

export const crossHold = 'DF' // yellow on top, green in front
// The white center and the four white edges.
export const pieces = ['U', 'FU', 'RU', 'BU', 'LU']
const centers = [...faces]

// Two small views beside the lesson cube.
export const cubes = `<div class="cubes">
  <div class="stage"><div id="model"></div></div>
  <div class="small-views">
    <figure class="behind"><canvas></canvas><figcaption>From behind</figcaption></figure>
    <figure class="cross-progress"><canvas></canvas><figcaption>White cross progress</figcaption></figure>
  </div>
</div>`
export const smallViews = () => ({
  behind: document.querySelector<HTMLCanvasElement>('.behind canvas') ?? undefined,
  progress: document.querySelector<HTMLCanvasElement>('.cross-progress canvas') ?? undefined,
})

export const color = (face: string) => colorName(face).toLowerCase()
export const edgeName = (edge: string) => [...edge].map(color).join('-')

// How to hold the real cube like the one on screen, if it isn't yet.
export function regrip(from: string, to: string) {
  if (from === to) return ''
  return `hold it with ${from[0] === to[0] ? '' : `${color(to[0])} on top and `}${color(to[1])} in front`
}

// The turn after moving aside or out is on the side we just moved to.
export function planLine({ center, steps, from, hold }: Plan, step: number) {
  const target = color(center)
  const parts = steps.map(({ kind, move }, i) => {
    const edge = i ? 'it' : 'the edge'
    switch (kind) {
      case 'aside':
      case 'out': {
        const side = direction[placeOf(hold, steps[i + 1].move[0])]
        return kind === 'aside' ? `move the edge to the ${side}` : `turn the edge out to the ${side}`
      }
      case 'next': return `bring ${edge} next to the ${target} center`
      case 'in': return `turn the ${target} side so white goes down`
      case 'back': return `put ${color(move[0])} back`
      case 'lift': return `lift ${edge} to the top`
      case 'over': return `bring ${edge} over the ${target} center`
      case 'down': return `turn the ${target} side to bring ${edge} down`
    }
  })
  if (from !== hold) parts.unshift(`turn the cube to see ${target}`)
  const current = step + parts.length - steps.length
  const spans = parts.map((part, i) => {
    const state = i === current ? 'aria-current="step"' : i < current ? 'class="past"' : ''
    const last = i === parts.length - 1
    const words = !i ? part[0].toUpperCase() + part.slice(1) : last ? 'then ' + part : part
    return `<span ${state}>${words}${last ? '.' : ','}</span>`
  })
  return `<p class="plan">${spans.join(' ')}</p>`
}
const direction: Record<string, string> = { F: 'front', R: 'right', B: 'back', L: 'left' }

// Turn the whole cube around, yellow still on top, to see the next edge.
export class Regrasp {
  readonly back = 'grasp-back'

  constructor(
    readonly plan: Plan,
    private from: string,
    private act: { redraw: () => void; done: (hold: string) => void; back: () => void },
  ) {}

  action(action: string) {
    if (action === 'grasp-again') this.act.redraw()
    if (action === 'grasp-done') this.act.done(this.plan.hold)
    if (action === 'grasp-back') this.act.back()
  }
  render(above: string) {
    const { hold, center } = this.plan
    const side = { R: 'right', L: 'left' }[placeOf(this.from, hold[1])]
    const way = side ? `Bring the ${side} side to the front, a quarter turn.` : 'Turn it halfway around.'
    return `${planLine({ ...this.plan, from: this.from }, -1)}<h2>Turn your whole cube so ${color(hold[1])} is in front</h2>
      <p>Now you can see the ${color(center)} center.</p>
      <small>${way} Yellow stays on top, and no layer turns.</small>
      ${above}${cubes}
      <div class="row">${btn('grasp-again', 'Show me again', 'RotateCcw')}${next('grasp-done', `${colorName(hold[1])} is in front`)}</div>`
  }
  options(): CubeOptions {
    const { hold, center, placed } = this.plan
    const edge = 'U' + center
    return {
      orientation: hold,
      carry: this.from,
      steady: true,
      ...smallViews(),
      marks: [{ piece: edge }, { piece: edge[1], tone: 'place' }],
      only: [...pieces, ...centers, ...placed],
    }
  }
}

// Turn the whole cube over, so the cross is built around white on the
// bottom: first how, then the result.
export class TurnOver {

  constructor(
    private cube: Cube,
    private change: (changes: Partial<Cube>) => void,
    private leave: () => void,
  ) {}
  get back() {
    return this.held ? 'hold-back' : 'learn'
  }
  private get held() {
    return this.cube.hold === crossHold
  }

  action(action: string) {
    if (action === 'hold-again') this.change({})
    if (action === 'hold-next') this.leave()
    if (action === 'hold-done') this.change({ hold: crossHold, grip: crossHold })
    if (action === 'hold-back') this.change({ hold: 'UF' })
  }

  render(above: string) {
    const stage = `${above}<div class="stage"><div id="model"></div></div>`
    if (this.held)
      return `<h2>Yellow on top, green in front</h2>
        <p>Great, this is how you’ll hold it for the next part.</p>
        ${stage}${next('hold-next')}`
    return `<h2>Turn your whole cube so yellow is on top</h2>
      <p>We’ll bring the four white edges to the white center. Keep green facing you, and turn no layers.</p>
      ${stage}
      <div class="row">${btn('hold-again', 'Show me again', 'RotateCcw')}${next('hold-done', 'Yellow is on top')}</div>`
  }
  options(): CubeOptions {
    return {
      orientation: crossHold,
      carry: this.held ? undefined : this.cube.hold,
      steady: true,
      marks: [{ piece: 'D' }],
      only: [...pieces, ...centers],
    }
  }
}
