import type { CubeOptions } from '../cube'
import { btn, colorName, next } from '../ui'
import { byCenter, local, sides } from './method'
import { color, cubes, edgeName, pieces, planLine, smallViews } from './hold'
import { expected, type Here } from './track'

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
  move?: string // in this hold
  edge?: string // outlined, with its center
  placed?: string[] // edges whose centers keep their colors, too
  next?: boolean
}
const crossDone: Scene = {
  title: 'The white cross is done!',
  text: 'All four edges match their centers.',
  placed: sides.map((c) => 'U' + c),
}

export function lessonScene({ undo, active, finished, hold }: Here, ended: boolean): Scene {
  if (undo) {
    const move = local(hold, undo.move)
    return { move, title: say(move) + letter(move), text: 'That was a different turn. Turn it back, and we go on.' }
  }
  if (!active) return crossDone
  const plan = ended ? finished! : active.plan
  const { center, placed, steps } = plan
  const step = ended ? steps.length : active.step
  const now = steps[step]
  // A solved edge that had to move out for a moment.
  const guest = plan.part === 'out' ? placed.find((c) => c === steps[0].move[0]) : undefined
  const edge = 'U' + (now?.kind === 'back' && guest ? guest : center)
  const about = { edge, placed: [...placed, center].map((c) => 'U' + c) }
  if (ended) {
    const text = `${colorName(center)} matches its center, so white is in the right place too.`
    return { ...about, title: `The ${edgeName(edge)} edge is in place!`, text, next: true }
  }

  const move = local(plan.hold, expected(active))
  const trick = steps.filter((s) => s.kind === 'trick')
  let text
  if (active.half) text = 'One more quarter turn in the same direction.'
  else if (now.kind === 'trick') {
    const letters = trick.map((s) => (s === now ? `<b>${local(plan.hold, s.move)}</b>` : local(plan.hold, s.move)))
    text = `One trick, three turns: ${letters.join(' ')}`
  } else if (guest && !step) text = `${edgeName('U' + guest)} moves out for a moment. It comes back in two turns.`
  else if (guest && now.kind === 'back') text = `This brings ${edgeName('U' + guest)} home again.`
  else if (move === 'U2') text = 'Either direction is fine. Here it takes two turns.'
  if (text) text = text[0].toUpperCase() + text.slice(1)
  return { ...about, plan: planLine(plan, step), title: say(move) + letter(move), text, move }
}

export class PlaceEdge {
  readonly back = 'edge-back'
  doing = false
  private timer?: number

  constructor(
    readonly scene: Scene,
    private hold: string,
    private act: { redraw: () => void; did: (move: string) => void; back: () => void; next: () => void },
  ) {}

  action(action: string) {
    const { move } = this.scene
    // Going on during the animation finishes the turn right away.
    if (this.doing) return action === 'edge-did' ? this.finish() : undefined
    if (action === 'edge-again') this.act.redraw()
    if (action === 'edge-back') this.act.back()
    if (action === 'edge-next') this.act.next()
    if (action === 'edge-did' && move) {
      this.doing = true
      this.act.redraw()
      this.timer = window.setTimeout(() => this.finish(), this.duration + 100)
    }
  }
  private finish() {
    clearTimeout(this.timer)
    this.act.did(byCenter(this.hold, this.scene.move!))
  }
  private get duration() {
    return this.scene.move?.endsWith('2') ? 1300 : 700
  }

  render(above: string) {
    const { plan = '', title, text, move, next: more } = this.scene
    return `${plan}<h2>${title}</h2>
      ${text ? `<p>${text}</p>` : ''}
      ${above}${cubes}
      ${move ? `<div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it')}</div>` : ''}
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
      ...smallViews(),
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : placed.map((piece) => ({ piece })),
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
    }
  }
}
