import type { CubeOptions } from '../cube'
import { btn, colorName, next } from '../ui'
import { byCenter, local, placeOf, sides } from './method'
import { cubes, edgeName, pairViews, pieces, planLine, smallViews } from './hold'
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

// One lesson screen: a turn to make, or a place to stop and look.
type Scene = {
  plan?: string
  title: string
  text?: string
  move?: string // in this hold
  centerMove?: string
  nextMoves?: string[] // by center, within this plan only
  edge?: string // outlined, with its center
  placed?: string[] // edges whose centers keep their colors, too
  next?: boolean
  pair?: CubeOptions
  finding?: boolean
}
const crossDone: Scene = {
  next: true,
  title: 'The white cross is done!',
  text: 'All four edges match their centers.',
  placed: sides.map((c) => 'U' + c),
}

function where(hold: string, location: string) {
  const faces = [...location].map(f => placeOf(hold, f))
  const layer = faces.includes('U') ? 'on top' : faces.includes('D') ? 'on the bottom' : 'in the middle layer'
  const depth = faces.includes('F') ? ' at the front' : faces.includes('B') ? ' at the back' : ''
  const side = faces.includes('R') ? ' on the right' : faces.includes('L') ? ' on the left' : ''
  return layer + depth + side
}

export function lessonScene({ undo, active, finished, hold, at }: Here, ended: boolean, screen: string): Scene {
  if (screen === 'cross') return crossDone
  if (undo) {
    const move = local(hold, undo.move)
    const pair = active?.plan.part === 'last' ? { yellowCross: true } : active?.plan.part === 'pair' ? pairViews(at, active.plan.center) : undefined
    return { pair, move, title: say(move) + letter(move), text: 'That was a different turn. Turn it back, and we go on.' }
  }
  const yellow = { yellowCross: true }
  if (screen === 'layers') return {
    title: 'The first two layers are done!', text: 'Next: the yellow cross on top.', next: true, pair: yellow,
  }
  if (!active && !ended) return { title: 'The yellow cross is done!', text: 'All four yellow edges face up.', pair: yellow }
  const plan = ended ? finished! : active!.plan
  if (plan.part === 'last') {
    const { shape, steps, placed } = plan
    if (screen.startsWith('find-')) return {
      pair: { ...yellow, marks: placed.map(piece => ({ piece })) }, next: true,
      title: shape === 'dot' ? 'No yellow edge faces up yet' : 'Two yellow edges face up: ' + (shape === 'L' ? 'an L' : 'a line'),
      text: shape === 'dot' ? 'Any side in front is fine.' : shape === 'L'
        ? 'Hold it so they are in front and on the right.' : 'Hold it so the line goes from left to right.',
    }
    const step = active!.step
    const { letter: move, move: centerMove } = steps[step]
    const title = move.startsWith('f') ? 'Turn the front two layers ' + (step ? 'counterclockwise' : 'clockwise') : say(move)
    return {
      pair: yellow, plan: planLine(plan, step), title: title + letter(move), move, centerMove,
      nextMoves: steps.slice(step + 1).map(s => s.move),
      text: move === 'f' ? 'Two layers this time: the front and the middle one.' : undefined,
    }
  }
  const { center, placed, steps } = plan
  if (plan.part === 'pair') {
    const pair = pairViews(at, center)
    const name = edgeName(center)
    if (ended) return { pair, title: `The ${name} pair is in place!`, text: 'Both pieces match their centers.', next: true }
    if (screen.startsWith('find-')) {
      const corner = at['U' + center]
      const edge = at[center]
      return {
        pair, title: `Find the ${name} pair`, next: true, finding: true,
        text: `Start with a corner that has white: the white-${name} one is ${where(hold, corner)}. Its partner, the ${name} edge, is ${where(hold, edge)}.`,
      }
    }
  }
  const step = ended ? steps.length : active!.step
  const now = steps[step]
  const guest = plan.part === 'out' ? placed.find(c => c === steps[0].move[0]) : undefined
  const edge = 'U' + (now?.kind === 'back' && guest ? guest : center)
  const about = plan.part === 'pair'
    ? { pair: pairViews(at, center) }
    : { edge, placed: [...placed, center].map(c => 'U' + c) }
  if (ended) {
    const text = `${colorName(center)} matches its center, so white is in the right place too.`
    return { ...about, title: `The ${edgeName('U' + center)} edge is in place!`, text, next: true }
  }
  const move = local(plan.hold, expected(active!))
  const trick = steps.filter((s) => s.kind === 'trick')
  let text
  if (active!.half) text = 'One more quarter turn in the same direction.'
  else if (now.kind === 'trick') {
    const letters = trick.map((s) => (s === now ? `<b>${local(plan.hold, s.move)}</b>` : local(plan.hold, s.move)))
    text = `One trick, three turns: ${letters.join(' ')}`
  } else if (plan.part === 'pair') text = 'Turn the top to line up the trick.'
  else if (guest && !step) text = `${edgeName('U' + guest)} moves out for a moment. It comes back in two turns.`
  else if (guest && now.kind === 'back') text = `This brings ${edgeName('U' + guest)} home again.`
  else if (move === 'U2') text = 'Either direction is fine. Here it takes two turns.'
  if (text) text = text[0].toUpperCase() + text.slice(1)
  return { ...about, plan: planLine(plan, step), title: say(move) + letter(move), text, move, nextMoves: steps.slice(step + 1).map(s => s.move) }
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
    this.act.did(this.scene.centerMove ?? byCenter(this.hold, this.scene.move!))
  }
  private get duration() {
    return this.scene.move?.endsWith('2') ? 1300 : 700
  }

  render(above: string) {
    const { plan = '', title, text, move, finding, next: more } = this.scene
    return `${plan}<h2>${title}</h2>
      ${finding ? '<p>Look at the top and the two sides facing you, then tilt the cube to see the white side.</p>' : ''}
      ${text ? `<p>${text}</p>` : ''}
      ${above}${cubes(!!this.scene.pair, finding, this.scene.pair?.yellowCross)}
      ${move ? `<div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it')}</div>` : ''}
      ${more ? next('edge-next') : ''}`
  }
  options(): CubeOptions {
    const { move, edge, placed = [] } = this.scene
    return {
      steady: true,
      move: move?.startsWith('f') ? this.hold[1].toLowerCase() + move.slice(1) : move && byCenter(this.hold, move),
      duration: this.doing ? this.duration : undefined,
      once: true,
      twice: move === 'U2', // the top goes step by step, until it fits
      ...smallViews(),
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : placed.map((piece) => ({ piece })),
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
      ...(this.scene.pair && { only: undefined, ...this.scene.pair }),
    }
  }
}
