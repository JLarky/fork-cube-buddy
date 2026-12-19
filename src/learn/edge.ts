import { pieceLocation, type CubeOptions } from '../cube'
import { faces, type Engine } from '../engine'
import { colorName, btn, next } from '../ui'
import { pieces } from './cross'
import { crossHold } from './hold'
import { now, type Cube } from './store'

// The white edges, one by one, straight into the cross around white on the bottom.
// Turns are saved by center (D'), and listed and told as the learner sees
// them in their hold (U', the top layer).
const colorOf = (v: string) => colorName(v).toLowerCase()
const opposite: Record<string, string> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }
const around: Record<string, string> = { U: 'BRFL', D: 'FRBL', F: 'URDL', B: 'ULDR', R: 'UBDF', L: 'UFDB' }

// The center at each of the learner's places, in URFDLB order.
function centers(hold: string) {
  const [top, front] = hold
  const right = around[top][(around[top].indexOf(front) + 3) % 4]
  return [top, right, front, opposite[top], opposite[right], opposite[front]].join('')
}
const placeOf = (hold: string, face: string) => faces[centers(hold).indexOf(face)]
const byCenter = (hold: string, move: string) => centers(hold)[faces.indexOf(move[0])] + move.slice(1)

// Where to look from, instead of the front right. The hold stays the same.
const views = { left: [0, 1.16], back: [0, 2.85] } satisfies Record<string, [number, number]>
type Step = {
  move: string
  title: string
  text?: string // instead of the plain words for the turn
  note?: string
  view?: keyof typeof views
  mark?: string // another edge than the one this case is about
}
type Case = {
  hold: string
  placed: string[] // edges that are home already
  edge: string // white first
  at: string // the places of its two colors in this hold
  steps: Step[]
  done: string
  view?: Step['view'] // once it is done
}
const tilt = 'Tilt your cube a little to see the red center on the left.'
const peek = 'Peek at the back left of your cube.'
// The cases the user has shown us so far, not yet a general method.
const cases: Case[] = [
  {
    hold: 'DF',
    placed: [],
    edge: 'UF',
    at: 'FU',
    steps: [
      { move: "U'", title: 'Connect the white-green edge to the green center' },
      { move: "R'", title: 'Connect the white-green edge to the green center' },
      { move: 'F', title: 'Connected! Now turn the green side so white goes down' },
    ],
    done: 'Green matches its center, so white is in the right place too.',
  },
  {
    hold: 'DF',
    placed: ['UF'],
    edge: 'UR',
    at: 'FR',
    steps: [
      {
        move: 'R',
        title: 'Bring the white-red edge up to the top',
        note: 'From there it goes over the red center, then down into place.',
      },
      {
        move: 'U2',
        title: 'Turn the top until the red side is over the red center',
        text: 'Either direction is fine. Here it takes two turns.',
        note: tilt,
        view: 'left',
      },
      {
        move: 'L2',
        title: 'Now turn the red side halfway around',
        text: 'White goes down, next to the white center.',
        note: tilt,
        view: 'left',
      },
    ],
    done: 'Red matches its center, so white is in the right place too.',
    view: 'left',
  },
  {
    hold: 'DF',
    placed: ['UF', 'UR'],
    edge: 'UB',
    at: 'LU',
    // Seen from the back, left and right swap and "toward you" points away.
    // Say where the edge goes instead.
    steps: [
      {
        move: "L'",
        title: 'Connect the white-blue edge to the blue center',
        text: 'Turn the left side so the white-blue edge goes to the back.',
        note: `${peek} White-red moves out for a moment. You’ll put it back in two turns.`,
        view: 'back',
      },
      {
        move: 'B',
        title: 'Connected! Now turn the blue side so white goes down',
        text: 'Turn the back side so the white-blue edge goes to the bottom.',
        note: peek,
        view: 'back',
      },
      { move: 'L', title: 'Now put the white-red edge back', view: 'left', mark: 'UR' },
    ],
    done: 'Blue matches its center, and red is back too.',
    view: 'back',
  },
]

const findCase = (state: string, hold: string) =>
  cases.find((c) => {
    const at = [...pieceLocation(state, c.edge)].map((f) => placeOf(hold, f)).join('')
    return c.hold === hold && c.at === at && c.placed.every((edge) => pieceLocation(state, edge) === edge)
  })

// Follow the turns made in the lesson, edge by edge. The last one is still to
// be finished, and there is none if the cube is at no known case.
export type Edge = { known: Case; from: number; moves: string[]; made: number }
export const isDone = ({ moves, made }: Edge) => made === moves.length
export function walk(engine: Engine, cube: Cube): Edge[] {
  const { made } = cube
  const edges: Edge[] = []
  for (let from = 0; ; ) {
    const known = findCase(now(engine, { ...cube, made: made.slice(0, from) }), crossHold)
    if (!known) return edges
    const moves = known.steps.map(({ move }) => byCenter(crossHold, move))
    const other = moves.findIndex((m, i) => m !== made[from + i])
    const edge = { known, from, moves, made: other < 0 ? moves.length : other }
    edges.push(edge)
    if (!isDone(edge)) return edges
    from += moves.length
  }
}
// The centers of the edges we can teach, in order.
export const edgeCenters = cases.map(({ edge }) => edge[1])

// Turns that take a cube from one list of turns to another, in this hold.
export function between(from: string[], to: string[], hold: string) {
  let same = 0
  while (same < from.length && from[same] === to[same]) same++
  const undo = from
    .slice(same)
    .reverse()
    .map((m) => (m.endsWith('2') ? m : m.endsWith("'") ? m[0] : `${m}'`))
  const turns: [face: string, quarters: number][] = []
  for (const move of [...undo, ...to.slice(same)]) {
    const quarters = move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1
    const last = turns.at(-1)
    if (last?.[0] !== move[0]) turns.push([move[0], quarters])
    else if ((last[1] + quarters) % 4) last[1] = (last[1] + quarters) % 4
    else turns.pop()
  }
  return turns.map(([face, quarters]) => placeOf(hold, face) + ['', '', '2', "'"][quarters]).join(' ')
}

// Which layer and which way, as the learner sees it.
const words: Record<string, [layer: string, way: string, back: string]> = {
  U: ['top layer', 'to the left', 'to the right'],
  D: ['bottom layer', 'to the right', 'to the left'],
  R: ['right side', 'up, away from you', 'down, toward you'],
  L: ['left side', 'down, toward you', 'up, away from you'],
  F: ['front side', 'clockwise', 'counterclockwise'],
  B: ['back side', 'so its top goes left', 'so its top goes right'],
}
function say(local: string) {
  const [layer, way, back] = words[local[0]]
  if (local.endsWith('2')) return `Turn the ${layer} halfway around.`
  return `Turn the ${layer} ${local.endsWith("'") ? back : way}.`
}

export class PlaceEdge {
  readonly back = 'edge-back'
  private known?: Case
  private moves: string[]
  private step: number
  private doing = false

  constructor(
    private cube: Cube,
    edge: Edge | undefined, // none if the cube is at no known case
    private change: (changes: Partial<Cube>, leave?: boolean) => void,
    private leave: (by: 1 | -1) => void,
  ) {
    this.known = edge?.known
    this.moves = edge?.moves ?? []
    this.step = edge?.made ?? 0
  }
  private get move(): string | undefined {
    return this.moves[this.step]
  }

  action(action: string) {
    const { made } = this.cube
    if (this.doing) return
    if (action === 'edge-again') this.change({})
    if (action === 'edge-back') this.step ? this.change({ made: made.slice(0, -1) }) : this.leave(-1)
    if (action === 'edge-next') this.leave(1)
    if (action === 'edge-did' && this.move) {
      const now = [...made, this.move]
      this.doing = true
      this.change({}, false)
      setTimeout(() => this.change({ made: now, real: now }), this.duration + 100)
    }
  }

  private get duration() {
    return this.move?.endsWith('2') ? 1300 : 700
  }

  render(above: string) {
    const { known, move, step } = this
    const stage = `${above}<div class="stage"><div id="model"></div></div>`
    if (!known) return `<h2>This case isn’t covered yet.</h2>${stage}`
    const color = colorOf(known.edge[1])
    const edge = `${colorOf('U')}-${color}`
    if (!move)
      return `<h2>The ${edge} edge is in place!</h2>
        <p>${known.done}</p>
        ${stage}${next('edge-next')}`
    const { move: local, title, text, note } = known.steps[step]
    return `<h2>${title}</h2>
      <p>${text ?? say(local)} <small class="letter">${local}</small></p>
      ${note ? `<small>${note}</small>` : ''}
      ${stage}
      <div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it', this.doing)}</div>`
  }
  options(): CubeOptions {
    const { known } = this
    const step = known?.steps[this.step]
    const view = step ? step.view : known?.view
    const edge = step?.mark ?? known?.edge
    return {
      steady: true,
      move: this.move,
      duration: this.doing ? this.duration : undefined,
      once: true,
      twice: step?.move === 'U2', // the top goes step by step, until it fits
      look: view && views[view],
      marks: edge ? [{ piece: edge }, { piece: edge[1], tone: 'place' }] : [],
      only: [...pieces, 'D', ...(known ? [known.edge, ...known.placed].map((e) => e[1]) : [])],
    }
  }
}
