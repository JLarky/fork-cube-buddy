import type { CubeOptions } from '../cube'
import { colorName, btn, next } from '../ui'
import { byCenter, placeOf, type Step } from './cases'
import { pieces } from './cross'
import { crossHold } from './hold'
import type { Detour, Spot } from './track'

const colorOf = (v: string) => colorName(v).toLowerCase()
export const edgeName = (edge: string) => [...edge].map(colorOf).join('-')

// Which layer and which way, as the learner sees it.
const words: Record<string, [layer: string, way: string, back: string]> = {
  U: ['top layer', 'to the left', 'to the right'],
  D: ['bottom layer', 'to the right', 'to the left'],
  R: ['right side', 'up, away from you', 'down, toward you'],
  L: ['left side', 'down, toward you', 'up, away from you'],
  F: ['front side', 'clockwise', 'counterclockwise'],
  B: ['back side', 'so its top goes to the left side', 'so its top goes to the right side'],
}
function say(local: string) {
  const [layer, way, back] = words[local[0]]
  if (local.endsWith('2')) return `Turn the ${layer} halfway around.`
  return `Turn the ${layer} ${local.endsWith("'") ? back : way}.`
}

// One screen about the cross: a turn to make, or a place to stop and look.
export type Scene = {
  title: string
  text?: string
  step?: Step
  edge?: string // outlined, with its center
  placed?: string[] // edges whose centers keep their colors, too
  next?: boolean
}

export function lessonScene({ known, step }: Spot): Scene {
  const { edge, steps, placed, done } = known
  const now = steps[step]
  const about = { edge: now?.mark ?? edge, placed: [...placed, edge] }
  if (now) return { ...about, title: now.title, text: now.text ?? say(now.move), step: now }
  return { ...about, title: `The ${edgeName(edge)} edge is in place!`, text: done, next: true }
}

// Turns of our own, from a cube that is at no known case to the nearest one.
export function detourScene({ missing, way, lost }: Detour): Scene {
  if (!missing.length) return { title: 'The white cross is done!' }
  if (missing.join() === 'UL') return { title: `The ${edgeName('UL')} edge isn’t in the lesson yet.`, edge: 'UL' }
  if (!way) return { title: 'This case isn’t covered yet.' }
  const { known, moves } = way
  const move = placeOf(crossHold, moves[0][0]) + moves[0].slice(1)
  const title = lost ? 'Let’s get back on track' : `Let’s set up the ${edgeName(known.edge)} edge`
  const note = moves.length > 1 ? `${moves.length} turns, then the lesson goes on.` : 'One turn, then the lesson goes on.'
  return { title, text: say(move), step: { move, title, note }, edge: known.edge, placed: [...known.placed, known.edge] }
}

export class PlaceEdge {
  readonly back = 'edge-back'
  private doing = false

  constructor(
    private scene: Scene,
    private act: { redraw: () => void; did: (move: string) => void; back: () => void; next: () => void },
  ) {}

  action(action: string) {
    const { step } = this.scene
    if (this.doing) return
    if (action === 'edge-again') this.act.redraw()
    if (action === 'edge-back') this.act.back()
    if (action === 'edge-next') this.act.next()
    if (action === 'edge-did' && step) {
      this.doing = true
      this.act.redraw()
      setTimeout(() => this.act.did(byCenter(crossHold, step.move)), this.duration + 100)
    }
  }
  private get duration() {
    return this.scene.step?.move.endsWith('2') ? 1300 : 700
  }

  render(above: string) {
    const { title, text, step, next: more } = this.scene
    return `<h2>${title}</h2>
      ${text ? `<p>${text}${step ? ` <small class="letter">${step.move}</small>` : ''}</p>` : ''}
      ${step?.note ? `<small>${step.note}</small>` : ''}
      ${above}<div class="cubes">
        <div class="stage"><div id="model"></div></div>
        <figure class="behind"><canvas></canvas><figcaption>From behind</figcaption></figure>
      </div>
      ${step ? `<div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it', this.doing)}</div>` : ''}
      ${more ? next('edge-next') : ''}`
  }
  options(): CubeOptions {
    const { step, edge, placed = [] } = this.scene
    return {
      steady: true,
      move: step && byCenter(crossHold, step.move),
      duration: this.doing ? this.duration : undefined,
      once: true,
      twice: step?.move === 'U2', // the top goes step by step, until it fits
      behind: document.querySelector<HTMLCanvasElement>('.behind canvas') ?? undefined,
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : [],
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
    }
  }
}
