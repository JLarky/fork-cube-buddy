import type { CubeOptions } from '../cube'
import { didIt, dock, turnedBack } from '../turn-view'
import { btn, colorName, next } from '../ui'
import { byCenter, local, placeOf, sides, turn } from './method'
import { cubes, edgeName, pairViews, pieces, planLine, smallViews } from './hold'
import { frontCorners } from './last'
import { expected, wanted, type Here } from './track'

// Which layer and which way, as the learner sees it.
const words: Record<string, [layer: string, way: string, back: string]> = {
  U: ['top layer', 'to the left', 'to the right'],
  D: ['bottom layer', 'to the right', 'to the left'],
  R: ['right side', 'up, away from you', 'down, toward you'],
  L: ['left side', 'down, toward you', 'up, away from you'],
  F: ['front side', 'clockwise', 'counterclockwise'],
  B: ['back side', 'so its top goes to the left side', 'so its top goes to the right side'],
}
export function say(local: string) {
  const [layer, way, back] = words[local[0]]
  if (local === 'L2') return 'Turn the left side up, away from you, halfway around'
  if (local.endsWith('2')) return `Turn the ${layer} halfway around`
  return `Turn the ${layer} ${local.endsWith("'") ? back : way}`
}
const notation = (move: string) => move === 'L2' ? "L2'" : move
export const letter = (local: string) => ` <button class="letter" data-action="learn-letters" aria-label="Explain ${notation(local)}">${notation(local)}</button>`

// One lesson screen: a turn to make, or a place to stop and look.
type Scene = {
  preview?: ReturnType<typeof preview>
  solved?: boolean
  correction?: boolean
  undo?: boolean // this turn takes one back
  plan?: string
  title: string
  text?: string
  move?: string // in this hold
  centerMove?: string
  nextMoves?: string[] // by center, within this plan only
  halves?: string[] // either half of the last of those, if it is a half turn
  middle?: { hold: string; move: string } // turn only the middle layer back, seen from this hold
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

const opposite: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }
const back = (move: string) => move.endsWith('2') ? move : move.endsWith("'") ? move[0] : move + "'"
// The middle layer next to a side, turned the way that side turns.
const slice = (move: string) => 'LDF'.includes(move[0]) ? 'MES'['LDF'.indexOf(move[0])] + move.slice(1)
  : 'MES'['RUB'.indexOf(move[0])] + back('_' + move.slice(1)).slice(1)

function where(hold: string, location: string) {
  const faces = [...location].map(f => placeOf(hold, f))
  const layer = faces.includes('U') ? 'on top' : faces.includes('D') ? 'on the bottom' : 'in the middle layer'
  const depth = faces.includes('F') ? ' at the front' : faces.includes('B') ? ' at the back' : ''
  const side = faces.includes('R') ? ' on the right' : faces.includes('L') ? ' on the left' : ''
  return layer + depth + side
}

export function lessonScene({ undo, active, finished, hold, at }: Here, ended: boolean, screen: string): Scene {
  if (screen === 'cross') return crossDone
  const yellow = { yellowCross: true, yellowEdges: screen.endsWith('yellow-edges'), yellowCorners: screen.endsWith('yellow-corners'), twisting: screen.endsWith('twist-corners') }
  if (undo) {
    const move = local(hold, undo.move)
    const pair = active?.plan.part === 'last' ? yellow : active?.plan.part === 'pair' ? pairViews(at, active.plan.center) : undefined
    const next = wanted(undo)
    const live = {
      undo: true, pair, move, centerMove: undo.move, nextMoves: next ? [next] : [],
      halves: next?.endsWith('2') ? [next[0], next[0] + "'"] : [],
    }
    // Two layers turned together look like a turn of the opposite side. The
    // middle one took the centers along, so the cube is held differently now.
    const made = back(undo.move), { plan, step } = undo.resume.active ?? {}
    const wide = plan?.part === 'last' && plan.steps[step!].letter.startsWith('f')
    if (next && !wide && opposite[next[0]] + next.slice(1) === made) return {
      ...live, middle: { hold: [...hold].map(f => turn(next[0] + f, back(next))[1]).join(''), move: slice(made) },
      title: 'Turn only the middle layer back',
      text: `You turned two layers together. Only the ${words[placeOf(hold, next[0])][0]} should turn.`,
    }
    return { ...live, title: say(move) + letter(move), text: 'That was a different turn. Turn it back, and we go on.' }
  }
  if (screen === 'layers') return {
    title: 'The first two layers are done!', text: 'Next: the yellow cross on top.', next: true, pair: {},
  }
  if (screen === 'yellow-cross' && active?.plan.center !== 'yellow-cross') return {
    title: 'The yellow cross is done!', text: 'Next: match the yellow edges with their centers.',
    next: true, pair: yellow,
  }
  if (screen === 'yellow-edges' && active && active.plan.center !== 'yellow-edges') return {
    title: 'The yellow edges match!', text: 'Next: put the yellow corners in their places.',
    next: true, pair: yellow,
  }
  if (screen === 'yellow-corners' && active?.plan.center === 'twist-corners') return {
    title: 'The corners are in their places!', text: 'Next we’ll turn the cube over and twist the corners.', next: true, pair: yellow,
  }
  if (!active && !ended) return {
    solved: true, title: 'You solved the cube!', text: 'Every side is one color.', pair: { yellowCross: true, yellowCorners: true },
  }
  const plan = ended ? finished! : active!.plan
  if (plan.part === 'last') {
    const { shape, steps, placed } = plan
    if ('first' in plan && screen.startsWith('find-')) {
      const side = shape === 'front' ? 'front' : 'right'
      const warning = plan.first ? 'The hold stays the same until the end. The cube will look broken for a while. That’s normal. It comes back with the last corner. ' : ''
      return {
        title: `Yellow is on the ${side}`, next: true,
        text: warning + `The trick is ${steps.slice(0, 4).map(s => s.letter).join(' ')}, twice.`,
        pair: { ...yellow, marks: placed.map(piece => ({ piece })) },
      }
    }
    if (yellow.yellowCorners && screen.startsWith('find-')) {
      if (shape === 'none') return {
        title: 'No corner is in its place yet', next: true,
        text: 'We’ll do the trick once, then look again.',
        pair: { ...yellow, marks: placed.map(piece => ({ piece })) },
      }
      const { piece } = frontCorners(at, plan.hold).find(c => c.home)!
      const front = piece.includes(hold[1])
      const side = piece.includes(byCenter(hold, 'R')) ? 'right' : 'left'
      const hint = plan.hold === hold ? 'The other front corner shares its side color.'
        : front ? 'We’ll bring it to the other front side.' : 'We’ll bring it to the front.'
      return {
        title: `The ${edgeName(piece.slice(1))} corner is in its place`, next: true,
        text: `It’s at the ${front ? 'front' : 'back'} on the ${side}, even if twisted. ${hint}`,
        pair: { ...yellow, marks: [{ piece }] },
      }
    }
    if (yellow.yellowEdges && screen.startsWith('find-')) {
      const opposite = shape === 'opposite'
      const colors = placed.filter(p => p.length === 1).map(c => colorName(c).toLowerCase()).join(' and ')
      const instruction = opposite ? 'They should be on the left and right.' : plan.hold !== hold ? 'They should be in front and on the left.'
        : steps[0].letter === 'L' ? 'They are in front and on the left. The left hand goes first.'
        : 'They are at the back and on the right. The right hand goes first.'
      return {
        pair: { ...yellow, marks: placed.map(piece => ({ piece })) }, next: true,
        title: 'Two edges match: ' + colors,
        text: (opposite ? 'They are opposite each other. ' : 'They are next to each other. ') + instruction,
      }
    }
    if (screen.startsWith('find-')) return {
      pair: { ...yellow, marks: placed.map(piece => ({ piece })) }, next: true,
      title: shape === 'dot' ? 'No yellow edge faces up yet' : 'Two yellow edges face up: ' + (shape === 'L' ? 'an L' : 'a line'),
      text: shape === 'dot' ? 'Any side in front is fine.' : shape === 'L'
        ? 'They should be in front and on the right.' : 'The line should run from left to right.',
    }
    const step = active!.step
    const centerMove = expected(active!)
    const move = active!.half ? local(hold, centerMove) : steps[step].letter
    const title = move.startsWith('f') ? 'Turn the front two layers ' + (step ? 'counterclockwise' : 'clockwise') : say(move)
    return {
      pair: yellow, plan: planLine(plan, step), title: title + letter(move), move, centerMove,
      nextMoves: steps.slice(step + 1).map(s => s.move),
      text: 'last' in plan && shape === 'bottom'
        ? (active!.half ? 'One more quarter turn in the same direction. '
          : move === "D'" ? 'Use your right ring finger. ' : 'Turn only the bottom. ' + (move === 'D2' ? 'Either direction is fine. ' : '')) +
          (plan.last ? 'This solves the cube.' : 'This brings the next twisted corner to the front right.')
        : shape === 'align' ? 'Turn the top until two edges match their centers.' : move === 'f' ? 'Two layers this time: the front and the middle one.' : undefined,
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
    const letters = trick.map(s => s === now ? `<b>${notation(move)}</b>` : notation(local(plan.hold, s.move)))
    text = `One trick, three turns: ${letters.join(' ')}`
  } else if (plan.part === 'pair') text = 'Turn the top to line up the trick.'
  else if (guest && !step) text = `${edgeName('U' + guest)} moves out for a moment. It comes back in two turns.`
  else if (guest && now.kind === 'back') text = `This brings ${edgeName('U' + guest)} home again.`
  else if (move === 'U2') text = 'Either direction is fine. Here it takes two turns.'
  if (text) text = text[0].toUpperCase() + text.slice(1)
  return { ...about, plan: planLine(plan, step), title: say(move) + letter(move), text, move, nextMoves: steps.slice(step + 1).map(s => s.move) }
}

export function preview(active: NonNullable<Here['active']>, hold: string) {
  const { plan, step } = active
  const move = expected(active)
  const target = hold === plan.hold ? undefined : plan.hold
  const wide = plan.part === 'last' && plan.steps[step].letter === 'f'
  const action = target ? `Turn the whole cube so ${colorName(target[1]).toLowerCase()} is in front`
    : wide ? 'Turn the front two layers clockwise' : say(local(hold, move))
  return { action, target, move, wide, rest: plan.steps.slice(step + 1).map(s => s.move),
    text: 'Next: ' + action[0].toLowerCase() + action.slice(1) + '.' }
}

export function correctionScene(move: string, undo: boolean): Scene {
  return {
    correction: true, undo, move, pair: {},
    title: say(move) + letter(move),
    text: undo ? 'Undo this turn to go back on your cube.' : 'Make this turn to catch up with the lesson.',
  }
}

export class PlaceEdge {
  readonly back = 'edge-back'

  constructor(
    readonly scene: Scene,
    private hold: string,
    private act: { did: (...moves: string[]) => void; back: () => void; next: () => void },
  ) {}

  action(action: string) {
    const { move, centerMove } = this.scene
    if (action === 'edge-back') this.act.back()
    if (action === 'edge-next') this.act.next()
    if (action === 'edge-did' && this.scene.middle) this.act.did(centerMove!, ...this.scene.nextMoves!)
    else if (action === 'edge-did' && move) this.act.did(centerMove ?? byCenter(this.hold, move))
  }

  render(above: string, live = false) {
    const { plan = '', title, text, move, finding, next: more } = this.scene
    const instruction = live && this.scene.preview
    return `${plan}<h2>${title}</h2>
      ${instruction ? `<strong class="find-action">${instruction.action}</strong>` : ''}
      ${finding ? '<p>Look at the top and the two sides facing you, then tilt the cube to see the white side.</p>' : ''}
      ${text ? `<p>${text}</p>` : ''}
      ${!live && this.scene.preview ? `<small>${this.scene.preview.text}</small>` : ''}
      ${above}${cubes(!!this.scene.pair, finding, this.scene.pair?.yellowCross, this.scene.pair?.yellowEdges, this.scene.pair?.yellowCorners, this.scene.pair?.twisting)}
      ${this.scene.correction ? btn('learn-return', 'Return to my cube', 'Undo2', 'link') : ''}
      ${move ? dock(next('edge-did', this.scene.undo ? turnedBack() : didIt())) : more ? dock(next('edge-next')) : ''}`
  }
  options(live = false): CubeOptions {
    const { edge, placed = [], middle } = this.scene
    const preview = live ? this.scene.preview : undefined
    const move = preview && !preview.target
      ? preview.wide ? 'f' : local(this.hold, preview.move)
      : this.scene.move
    return {
      steady: true,
      ...(preview?.target && { orientation: preview.target, carry: this.hold }),
      ...(middle && { orientation: middle.hold }),
      move: middle ? middle.move : move?.startsWith('f') ? this.hold[1].toLowerCase() + move.slice(1) : move && byCenter(this.hold, move),
      reverseHalf: move === 'L2',
      twice: move === 'U2', // the top goes step by step, until it fits
      ...smallViews(),
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : placed.map((piece) => ({ piece })),
      only: [...pieces, 'D', ...[edge ?? '', ...placed].map((e) => e[1] ?? '')],
      ...(this.scene.pair && { only: undefined, ...this.scene.pair }),
    }
  }
}
