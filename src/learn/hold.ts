import type { CubeOptions } from '../cube'
import { faces } from '../engine'
import { dock, ready } from '../turn-view'
import { colorName, next } from '../ui'
import { home, members, pairs, type LessonPlan as Plan } from './pairs'
import { placeOf, type Places } from './method'
import type { Cube } from './store'

export const crossHold = 'DF' // yellow on top, green in front
// The white center and the four white edges.
export const pieces = ['U', 'FU', 'RU', 'BU', 'LU']
const centers = [...faces]

const tilted = `<div class="small-views tilted">
  <figure><canvas></canvas><figcaption>Tilted</figcaption></figure>
</div>`

export const cubes = (pairing = false, finding = false, yellowCross = false, yellowEdges = false, yellowCorners = false, twisting = false) => `<div class="cubes">
  ${finding ? tilted : ''}
  <div class="stage"><div id="model"></div></div>
  <div class="small-views">
    <figure class="behind"><canvas></canvas><figcaption>From behind</figcaption></figure>
    <figure class="cross-progress"><canvas></canvas><figcaption>${twisting ? 'Twist corners progress' : yellowCorners ? 'Yellow corners progress' : yellowEdges ? 'Yellow edges progress' : yellowCross ? 'Yellow cross progress' : pairing ? 'First two layers progress' : 'White cross progress'}</figcaption></figure>
  </div>
</div>`
export const smallViews = () => ({
  tilted: document.querySelector<HTMLCanvasElement>('.tilted canvas') ?? undefined,
  behind: document.querySelector<HTMLCanvasElement>('.behind canvas') ?? undefined,
  progress: document.querySelector<HTMLCanvasElement>('.cross-progress canvas') ?? undefined,
})

export const color = (face: string) => colorName(face).toLowerCase()
export const edgeName = (edge: string) => [...edge].map(color).join('-')

export function pairViews(at: Places, pair?: string): CubeOptions {
  return {
    marks: pair ? members(pair).map(piece => ({ piece })) : [],
    progressPieces: pairs.filter(s => home(at, s)).flatMap(members),
  }
}

// How to hold the real cube like the one on screen, if it isn't yet.
export function regrip(from: string, to: string) {
  if (from === to) return ''
  return `hold it with ${from[0] === to[0] ? '' : `${color(to[0])} on top and `}${color(to[1])} in front`
}

// What this part does, with the turn we are at.
export function planLine(plan: Plan, step: number) {
  const { center, part, steps, from, hold } = plan
  if (part === 'last') {
    const trick = steps.map(({ letter }, i) => i === step ? `<b aria-current="step">${letter}</b>` : letter)
    if (center === 'twist-corners') return plan.shape === 'bottom' ? '' :
      `<p class="plan">Twice: ${trick.slice(0, 4).join(' ')} · ${trick.slice(4).join(' ')}</p>`
    if (center === 'yellow-corners') return `<p class="plan">One trick, eight turns: ${trick.join(' ')}</p>`
    if (plan.shape === 'align') return ''
    if (plan.shape === 'next') return `<p class="plan">One trick, seven turns: ${trick.slice(0, 7).join(' ')} · then ${trick[7]}</p>`
    if (plan.shape === 'opposite') {
      const first = step < 7 ? trick.slice(0, 7).join(' ') : 'Left trick'
      const again = step > 7 ? trick.slice(8).join(' ') : 'left trick again'
      return `<p class="plan">${first} · ${trick[7]} · ${again}</p>`
    }
    return `<p class="plan">One trick, six turns: ${trick.join(' ')}</p>`
  }
  if (part === 'pair') {
    const opening = steps.length - 3
    let line = 'Get the pair ready.'
    if (plan.kind === 'out') line = 'Get the stuck piece out.'
    if (plan.kind === 'park') line = step < opening && opening ? 'Line up the edge.' : 'Put the edge in its slot.'
    if (plan.kind === 'join') {
      if (step < opening && opening) line = 'Turn the corner on top of its edge.'
      else if (step <= opening) line = 'Now they match. Take both out together.'
      else line = 'Take both out together.'
    }
    if (plan.kind === 'in') {
      const joined = plan.end === 'together'
      if (step < opening && opening) line = joined ? 'Line up the joined pair.' : 'Bring the corner over its slot.'
      else if (step <= opening) line = joined ? 'They’re joined. Put them in.' : 'The corner is over its slot and the edge is across from it. Put them in.'
      else line = 'Put the pair in.'
    }
    return `<p class="plan">${edgeName(center)} pair · <span aria-current="step">${line}</span></p>`
  }
  const edge = edgeName('U' + center)
  const words = {
    line: `line ${color(center)} up with its center`,
    down: 'send it down',
    home: 'one turn and it is home',
    up: `bring ${edge} to the top${part === 'flipup' ? ' first' : ''}`,
    aside: 'move it aside',
    back: 'put the side back',
    beside: `bring it next to ${color(center)}`,
    trick: 'do one trick',
  }
  const lead = { top: `The white sticker on the ${edge} edge faces up. Yellow stays on top.`, flip: `${edge[0].toUpperCase() + edge.slice(1)} is on top, but its white sticker faces sideways.` }
  // The three turns of the trick are one thing to do.
  const kinds = steps.map((s) => s.kind)
  const parts = [...new Set(kinds)].map((kind) => words[kind])
  let current = step < 0 ? -1 : [...new Set(kinds)].indexOf(kinds[step])
  if (from !== hold) {
    parts.unshift('turn the cube')
    current++
  }
  const spans = parts.map((text, i) => {
    const state = i === current ? 'aria-current="step"' : i < current ? 'class="past"' : ''
    const last = i === parts.length - 1
    const words = !i ? text[0].toUpperCase() + text.slice(1) : last ? 'then ' + text : text
    return `<span ${state}>${words}${last ? '.' : ','}</span>`
  })
  return `<p class="plan">${[(lead as Record<string, string>)[part] ?? '', ...spans].join(' ')}</p>`
}

// Turn the whole cube around, yellow still on top, for the next turns.
export class Regrasp {
  readonly back = 'grasp-back'

  constructor(
    readonly plan: Plan,
    private at: Places,
    private from: string,
    private act: { done: (hold: string) => void; back: () => void },
  ) {}

  action(action: string) {
    if (action === 'grasp-done') this.act.done(this.plan.hold)
    if (action === 'grasp-back') this.act.back()
  }
  render(above: string) {
    const { hold, steps } = this.plan
    const white = 'white' in this.plan ? this.plan.white : undefined
    const side = { R: 'right', L: 'left' }[placeOf(this.from, hold[1])]
    const way = side ? `Bring the ${side} side to the front, a quarter turn.` : 'Turn it halfway around.'
    if (this.plan.center === 'twist-corners') {
      const flip = this.from[0] === 'D'
      const title = flip ? `Turn the cube over so white is on top and ${color(hold[1])} is in front` : `Turn the whole cube so ${color(hold[1])} is in front`
      const hint = `${flip ? 'Yellow goes underneath.' : way + ' Keep white on top.'} The twisted corner comes to the bottom right at the front.`
      return `<h2>${title}</h2><p>${hint}</p>${above}${cubes(true, false, true, false, false, true)}
        ${dock(next('grasp-done', ready()))}`
    }
    const face = steps.find(({ move }) => move[0] !== 'D')!.move[0]
    const place = { R: 'on the right', L: 'on the left' }[placeOf(hold, hold[1] === this.plan.center ? hold[1] : face)]
    return `${planLine({ ...this.plan, from: this.from }, -1)}<h2>Turn your whole cube so ${color(hold[1])} is in front</h2>
      ${white === hold[1] ? '<p>Then white faces you.</p>' : place ? `<p>Then ${color(face)} is ${place}, ready to turn.</p>` : ''}
      <small>${way} Yellow stays on top, and no layer turns.</small>
      ${above}${cubes(this.plan.part === 'pair', false, this.plan.part === 'last', this.plan.center === 'yellow-edges', this.plan.center === 'yellow-corners')}
      ${dock(next('grasp-done', ready()))}`
  }
  options(): CubeOptions {
    const { hold, center, placed } = this.plan
    const edge = 'U' + center
    return {
      orientation: hold,
      carry: this.from,
      steady: true,
      ...smallViews(),
      ...(this.plan.part === 'last' ? { yellowCross: true, yellowEdges: center === 'yellow-edges', yellowCorners: center === 'yellow-corners', twisting: center === 'twist-corners', marks: placed.map(piece => ({ piece })) }
        : this.plan.part === 'pair' ? pairViews(this.at, center) : {
        marks: [{ piece: edge }, { piece: edge[1], tone: 'place' as const }],
        only: [...pieces, ...centers, ...placed],
      }),
    }
  }
}

// Turn the whole cube over, so the cross is built around white on the
// bottom: first how, then the result. The front is the one that the first
// turns need.
export class TurnOver {
  constructor(
    private cube: Cube,
    readonly target: string,
    private change: (changes: Partial<Cube>) => void,
    private leave: () => void,
  ) {}
  get back() {
    return this.held ? 'hold-back' : 'learn'
  }
  get held() {
    return this.cube.hold === this.target
  }

  action(action: string) {
    if (action === 'hold-next') this.leave()
    if (action === 'hold-done') this.change({ hold: this.target, grip: this.target })
    if (action === 'hold-back') this.change({ hold: 'UF' })
  }

  render(above: string) {
    const stage = `${above}<div class="stage"><div id="model"></div></div>`
    const front = this.target[1], name = color(front)
    if (this.held)
      return `<h2>Yellow on top, ${name} in front</h2>
        <p>Great, this is how you’ll hold it for the next part.</p>
        ${stage}${dock(next('hold-next', ready()))}`
    const now = { F: `Keep ${name} facing you`, B: `Now ${name} is at the back`, R: `Now ${name} is on the right`, L: `Now ${name} is on the left` }[placeOf(this.cube.hold, front)]
    return `<h2>Turn your whole cube so yellow is on top and ${name} is in front</h2>
      <p>An edge has two colors. The center is the fixed middle sticker. ${now}${front === 'F' ? ' and turn' : '. Turn'} no layers.</p>
      ${stage}
      ${dock(next('hold-done', ready()))}`
  }
  options(): CubeOptions {
    return {
      orientation: this.target,
      carry: this.held ? undefined : this.cube.hold,
      steady: true,
      marks: [{ piece: 'D' }, { piece: this.target[1] }],
      only: [...pieces, ...centers],
    }
  }
}
