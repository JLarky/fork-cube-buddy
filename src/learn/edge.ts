import type { CubeOptions } from '../cube'
import { btn, colorName, icon, next } from '../ui'
import { byCenter, local, placeOf, sides, type Places, type Plan } from './method'
import { pieces } from './cross'
import { behind, color, cubes, edgeName, planLine } from './hold'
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
  why?: string // we turn a side back, or don't
  edge?: string // outlined, with its center
  placed?: string[] // edges whose centers keep their colors, too
  next?: boolean
}
const crossDone: Scene = {
  title: 'The white cross is done!',
  text: 'All four edges match their centers.',
  placed: sides.map((c) => 'U' + c),
}

function reason({ center, flipped, steps, hold, placed }: Plan, step: number, at: Places) {
  if (flipped && !step)
    return 'It’s already in the right place, but white faces the wrong way. So it has to come out first.'
  const now = steps[step]
  if (now?.kind === 'back')
    return `This time we do turn it back, because ${edgeName('U' + now.move[0])} was already solved.`

  // Explain a missing restore at the point where it would have been made.
  const previous = steps[step - 1]?.kind
  if (previous !== 'in' && previous !== 'over') return
  const displaced = steps[step - 2]
  if (displaced?.kind !== 'next' && displaced?.kind !== 'lift') return
  const face = displaced.move[0]
  if (face === center || placed.includes(face) || at[face] === 'U' + face) return
  const side = words[placeOf(hold, face)][0]
  return `We leave the ${side} as it is. The edge at its bottom isn’t solved yet, so there’s nothing to restore.`
}

export function lessonScene({ at, undo, active, finished, hold }: Here, ended: boolean): Scene {
  if (undo) {
    const move = local(hold, undo.move)
    return { move, title: say(move) + letter(move), text: 'That was a different turn. Turn it back, and we go on.' }
  }
  if (!active) return crossDone
  const plan = ended ? finished! : active.plan
  const { center, placed, steps } = plan
  const step = ended ? steps.length : active.step
  const now = steps[step]
  const edge = 'U' + (now?.kind === 'back' ? now.move[0] : center)
  const about = { edge, placed: [...placed, center].map((c) => 'U' + c), why: reason(plan, step, at) }
  if (ended) {
    const name = colorName(center)
    const back = steps.find((s) => s.kind === 'back')
    const text = back
      ? `${name} matches its center, and ${color(back.move[0])} is back too.`
      : `${name} matches its center, so white is in the right place too.`
    return { ...about, title: `The ${edgeName(edge)} edge is in place!`, text, next: true }
  }

  const move = local(plan.hold, expected(active))
  let text
  if (active.half) text = 'One more quarter turn in the same direction.'
  else if (steps[step + 2]?.kind === 'back')
    text = `White-${color(now.move[0])} moves out for a moment. You’ll put it back in two turns.`
  else if (move === 'U2') text = 'Either direction is fine. Here it takes two turns.'
  else if (now.kind === 'in' && !step) text = `The edge is already connected to the ${color(center)} center.`
  const title = now.kind === 'lift' && move[0] === 'B' && !move.endsWith('2') && !active.half
    ? 'Turn the back side so the edge goes up'
    : say(move)
  return { ...about, plan: planLine(plan, step), title: title + letter(move), text, move }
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
    const { plan = '', title, text, move, why, next: more } = this.scene
    return `${plan}<h2>${title}</h2>
      ${text ? `<p>${text}</p>` : ''}
      ${why ? `<small class="why">${icon('Lightbulb', 16)}<span>${why}</span></small>` : ''}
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
      behind: behind(),
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : placed.map((piece) => ({ piece })),
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
    }
  }
}
