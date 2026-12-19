import { pieceLocation, type CubeOptions } from '../cube'
import { faces, type Engine } from '../engine'
import { colorName, btn, next } from '../ui'
import { pieces } from './cross'
import { now, type Cube } from './store'

// The first white edge, straight into the cross around white on the bottom.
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

// The cases the user has shown us so far, not yet a general method.
type Case = {
  hold: string
  edge: string // white first
  at: string // the places of its two colors in this hold
  connect: string[] // side color to its center
  insert: string[] // white down
}
const cases: Case[] = [{ hold: 'DF', edge: 'UF', at: 'FU', connect: ["U'", "R'"], insert: ['F'] }]

const findCase = (state: string, hold: string) =>
  cases.find((c) => {
    const at = [...pieceLocation(state, c.edge)].map((f) => placeOf(hold, f)).join('')
    return c.hold === hold && c.at === at
  })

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

export class FirstEdge {
  readonly back = 'edge-back'
  private known?: Case
  private moves: string[] // by center
  private from: number
  private step: number
  private doing = false

  constructor(
    engine: Engine,
    private cube: Cube,
    private change: (changes: Partial<Cube>, leave?: boolean) => void,
  ) {
    // Follow the turns really made. If they are others, look again from here.
    const { start, hold, turns } = cube
    const look = (from: number) => {
      this.from = from
      this.known = findCase(now(engine, { start, hold, turns: turns.slice(0, from) }), hold)
      return [...(this.known?.connect ?? []), ...(this.known?.insert ?? [])].map((m) => byCenter(hold, m))
    }
    this.from = 0
    this.moves = look(Math.min(cube.edgeFrom!, turns.length))
    if (turns.slice(this.from).some((m, i) => m !== this.moves[i])) this.moves = look(turns.length)
    this.step = turns.length - this.from
  }
  private get move(): string | undefined {
    return this.moves[this.step]
  }

  action(action: string) {
    const { turns } = this.cube
    if (this.doing) return
    if (action === 'edge-again') this.change({})
    if (action === 'edge-back')
      this.change(this.step ? { turns: turns.slice(0, -1), edgeFrom: this.from } : { edgeFrom: undefined })
    if (action === 'edge-did' && this.move) {
      const made = [...turns, this.move]
      this.doing = true
      this.change({}, false)
      setTimeout(() => this.change({ turns: made, edgeFrom: this.from }), 800)
    }
  }

  render() {
    const { known, move, step } = this
    const stage = '<div class="stage"><div id="model"></div></div>'
    if (!known) return `<h2>This case isn’t covered yet.</h2>${stage}`
    const color = colorOf(known.edge[1])
    const edge = `${colorOf('U')}-${color}`
    if (!move)
      return `<h2>The ${edge} edge is in place!</h2>
        <p>${color[0].toUpperCase() + color.slice(1)} matches its center, so white is in the right place too.</p>
        ${stage}${next('edge-next')}`
    const local = [...known.connect, ...known.insert][step]
    const title =
      step < known.connect.length
        ? `Connect the ${edge} edge to the ${color} center`
        : `Connected! Now turn the ${color} side so white goes down`
    return `<h2>${title}</h2>
      <p>${say(local)} <small class="letter">${local}</small></p>
      ${stage}
      <div class="row">${btn('edge-again', 'Show me again', 'RotateCcw')}${next('edge-did', 'I did it', this.doing)}</div>`
  }
  options(): CubeOptions {
    const { known } = this
    const center = known?.edge[1]
    return {
      steady: true,
      move: this.move,
      duration: this.doing ? 700 : undefined,
      once: true,
      marks: known && center ? [{ piece: known.edge }, { piece: center, tone: 'place' }] : [],
      only: [...pieces, 'D', ...(center ? [center] : [])],
    }
  }
}
