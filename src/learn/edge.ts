import type { CubeOptions } from '../cube'
import { btn, icon, next } from '../ui'
import { byCenter, cases, placeOf } from './cases'
import { pieces } from './cross'
import { behind, cubes, edgeName, planLine } from './hold'
import { isPlaced, type Detour, type Here, type Spot } from './track'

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
  if (local.endsWith('2')) return `Turn the ${layer} halfway around`
  return `Turn the ${layer} ${local.endsWith("'") ? back : way}`
}
const letter = (local: string) => ` <small class="letter">${local}</small>`

// One screen about the cross: a turn to make, or a place to stop and look.
export type Scene = {
  plan?: string
  title: string
  text?: string
  note?: string
  move?: string // in this hold
  why?: string // we turn a side back, or don't
  edge?: string // outlined, with its center
  placed?: string[] // edges whose centers keep their colors, too
  next?: boolean
}
const { done: text, edge: last, placed: others } = cases.at(-1)!
const crossDone: Scene = { title: 'The white cross is done!', text, placed: [...others, last] }

function reason({ known, step }: Spot, path: Here[]) {
  const { steps, hold, skip } = known
  const mark = steps[step]?.mark
  if (mark) return `This time we do turn it back, because ${edgeName(mark)} was already solved.`
  if (step !== skip?.at) return
  // Only true if that side had no solved edge to lose when we turned it.
  const before = path.at(skip.turn - step - 1)
  const face = steps[skip.turn].move[0]
  const edge = 'U' + byCenter(hold, face)
  if (before?.active?.known !== known || before.active.step !== skip.turn) return
  if (isPlaced(before, edge) || isPlaced(path.at(-1)!, edge)) return
  const side = words[face][0]
  return `We don’t turn the ${side} back. The edge at its bottom isn’t solved yet, so there’s nothing to restore.`
}

export function lessonScene(spot: Spot, path: Here[]): Scene {
  const { known, step } = spot
  const { edge, steps, placed, done } = known
  const now = steps[step]
  const about = { edge: now?.mark ?? edge, placed: [...placed, edge], why: reason(spot, path) }
  if (now) {
    const { move, title = say(move), text } = now
    return { ...about, plan: planLine(known, step), title: title + letter(move), text, move }
  }
  if (edge === last) return crossDone
  return { ...about, title: `The ${edgeName(edge)} edge is in place!`, text: done, next: true }
}

// Turns of our own, from a cube that is at no known case to the nearest one.
export function detourScene({ missing, way, lost }: Detour, hold: string): Scene {
  if (!missing.length) return crossDone
  if (!way) return { title: 'This case isn’t covered yet.' }
  const { known, moves } = way
  const move = placeOf(hold, moves[0][0]) + moves[0].slice(1)
  const title = lost ? 'Let’s get back on track' : `Let’s set up the ${edgeName(known.edge)} edge`
  const note = moves.length > 1 ? `${moves.length} turns, then the lesson goes on.` : 'One turn, then the lesson goes on.'
  return { title, text: `${say(move)}.${letter(move)}`, note, move, edge: known.edge, placed: [...known.placed, known.edge] }
}

export class PlaceEdge {
  readonly back = 'edge-back'
  private doing = false

  constructor(
    private scene: Scene,
    private hold: string,
    private act: { redraw: () => void; did: (move: string) => void; back: () => void; next: () => void },
  ) {}

  action(action: string) {
    const { move } = this.scene
    if (this.doing) return
    if (action === 'edge-again') this.act.redraw()
    if (action === 'edge-back') this.act.back()
    if (action === 'edge-next') this.act.next()
    if (action === 'edge-did' && move) {
      this.doing = true
      this.act.redraw()
      setTimeout(() => this.act.did(byCenter(this.hold, move)), this.duration + 100)
    }
  }
  private get duration() {
    return this.scene.move?.endsWith('2') ? 1300 : 700
  }

  render(above: string) {
    const { plan = '', title, text, note, move, why, next: more } = this.scene
    return `${plan}<h2>${title}</h2>
      ${text ? `<p>${text}</p>` : ''}
      ${note ? `<small>${note}</small>` : ''}
      ${why ? `<small class="why">${icon('Lightbulb', 16)}<span>${why}</span></small>` : ''}
      ${above}${cubes}
      ${move ? `<div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it', this.doing)}</div>` : ''}
      ${more ? next('edge-next') : ''}`
  }
  options(): CubeOptions {
    const { move, edge, placed = [] } = this.scene
    return {
      steady: true,
      move: move && byCenter(this.hold, move),
      duration: this.doing ? this.duration : undefined,
      once: true,
      twice: move === 'U2', // the top goes step by step, until it fits
      behind: behind(),
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : placed.map((piece) => ({ piece })),
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
    }
  }
}
