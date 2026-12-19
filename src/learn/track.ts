import { pieceLocation } from '../cube'
import { faces, solved, type Engine } from '../engine'
import { byCenter, cases, centers, placeOf, type Case } from './cases'
import { crossHold } from './hold'
import { now, type Cube } from './store'

// Where a cube is in the lesson. Only the white edges of the known cases
// count, so follow just their places: white's first, then the other color's.
const edges = [...new Set(cases.map(({ edge }) => edge))]
type Places = string[]
const home = (at: Places) => at.filter((place, i) => place === edges[i]).length

const turns = [...faces].flatMap((f) => [f, `${f}'`, `${f}2`])
let table: Map<string, Map<string, string>>
let points: Point[]
// Every place an edge can be in, and the same table with their numbers.
const sides = ['UD', 'RL', 'FB']
const all = [...faces].flatMap((a) =>
  [...faces].filter((b) => !sides.some((pair) => pair.includes(a) && pair.includes(b))).map((b) => a + b),
)
let numbers: number[][]
const turn = (at: Places, move: string) => at.map((place) => table.get(move)!.get(place)!)

// A case before one of its turns, or after the last.
export type Spot = { known: Case; step: number }
type Point = Spot & { at: (string | undefined)[] }
const isEnd = ({ known, step }: Spot) => step === known.steps.length
const isOpen = (ends: Spot[]) => (p: Spot) => !ends.some((end) => end.known.edge === p.known.edge)
const matches = (point: Point, at: Places) => point.at.every((place, i) => !place || place === at[i])

function prepare(engine: Engine) {
  if (points) return
  table = new Map(
    turns.map((move) => {
      const state = engine.apply(solved, move)
      return [move, new Map(all.map((place) => [place, pieceLocation(state, place)]))]
    }),
  )
  numbers = turns.map((move) => all.map((place) => all.indexOf(table.get(move)!.get(place)!)))
  points = cases.flatMap((known) => {
    const { hold, at, edge, placed, steps } = known
    const place = [...at].map((p) => centers(hold)[faces.indexOf(p)]).join('')
    let here = edges.map((e) => (e === edge ? place : placed.includes(e) ? e : undefined))
    const list: Point[] = [{ known, step: 0, at: here }]
    steps.forEach(({ move }, i) => {
      const moved = table.get(byCenter(hold, move))!
      here = here.map((p) => p && moved.get(p))
      list.push({ known, step: i + 1, at: here })
    })
    return list
  })
}

// The places at the start of the lesson and after each of its turns.
function trail(engine: Engine, cube: Cube) {
  prepare(engine)
  const state = now(engine, { ...cube, made: [] })
  const list = [edges.map((edge) => pieceLocation(state, edge))]
  for (const move of cube.made) list.push(turn(list.at(-1)!, move))
  return list
}
// The edge the last turn finished, and the case the cube is at now. With
// neither, the cube is on a detour. A detour may pass by a case on its way:
// that only counts with at least the edges that were home when it began.
export type Here = { at: Places; finished?: Spot; active?: Spot; floor: number; ends: Spot[] }
export function isPlaced({ at }: Here, edge: string) {
  return at[edges.indexOf(edge)] === edge
}

export function history(engine: Engine, cube: Cube) {
  const path: Here[] = []
  trail(engine, cube).forEach((at, i) => {
    const before = path.at(-1)
    const { known, step } = before?.active ?? {}
    const planned = known && byCenter(known.hold, known.steps[step!].move) === cube.made[i - 1]
    const floor = before && !planned ? before.floor : home(at)
    const ends = before?.ends ?? []
    const here = planned || home(at) >= floor ? points.filter((p) => matches(p, at)) : []
    // Each edge is finished once, however often it comes and goes after that.
    const open = here.filter(isOpen(ends))
    const ended = open.filter(isEnd)
    const finished = before && (ended.find((p) => planned && p.known === known) ?? ended.at(-1))
    const next = planned && here.find((p) => p.known === known && p.step === step! + 1 && !isEnd(p))
    const active = next || open.filter((p) => !isEnd(p)).at(-1)
    const done = [...ends, ...points.filter((p) => isEnd(p) && matches(p, at))]
    path.push({ at, finished, active, floor: finished || active ? home(at) : floor, ends: done })
  })
  return path
}

// How the cube is held after these turns. Only a turn of a case tells. Where
// one starts, or setup turns finished it, the learner may hold the cube the
// old way or have regrasped it already.
export function holdAfter(path: Here[]) {
  const i = path.map(({ finished, active }) => !!(finished || active)).lastIndexOf(true)
  if (i < 0) return crossHold
  const { known } = (path[i].active ?? path[i].finished)!
  return path[i - 1]?.active?.known === known ? known.hold : undefined
}

// Do all the turns follow the known cases, from the start of one?
export function follows(engine: Engine, cube: Cube) {
  const { made } = cube
  const path = history(engine, cube)
  for (let i = 0; i < made.length; ) {
    const active = path[i].active
    if (!active || (!i && active.step)) return false
    const { known, step } = active
    const rest = known.steps.slice(step).map(({ move }) => byCenter(known.hold, move))
    if (made.slice(i, i + rest.length).some((m, k) => m !== rest[k])) return false
    i += rest.length
  }
  return made.length > 0
}

export type Detour = {
  missing: string[] // white edges that aren't home
  lost: boolean // left a known case, rather than never having been at one
  way?: { known: Case; moves: string[] }
}
const limit = 5
const strain: Record<string, number> = { U: 0, R: 0, F: 0, L: 1, D: 2, B: 3 }

// The fewest turns to any point of a known case, without losing edges
// that were home before the detour. Of equals, undo the last turn, or take the easiest on the hand.
export function detour(engine: Engine, cube: Cube): Detour {
  const state = now(engine, cube)
  const missing = edges.filter((edge) => pieceLocation(state, edge) !== edge)
  const path = history(engine, cube)
  const { at: start, floor, ends } = path.at(-1)!
  const lost = !!path.filter(({ finished, active }) => finished || active).at(-1)?.active
  const goals = points.filter(isOpen(ends))
  const last = cube.made.at(-1)
  const undo = last && (last.endsWith('2') ? last : last.endsWith("'") ? last[0] : `${last}'`)

  // All places together are one number, and `far` is how many turns away it is.
  const unpack = (code: number) => edges.map((_, i) => Math.floor(code / all.length ** i) % all.length)
  const pack = (at: number[]) => at.reduceRight((code, place) => code * all.length + place, 0)
  const after = (at: number[], move: number) => pack(at.map((place) => numbers[move][place]))
  const far = new Int8Array(all.length ** edges.length).fill(-1)
  const paths = (code: number): string[][] => {
    if (!far[code]) return [[]]
    const at = unpack(code)
    // Back over each turn that could have been the last.
    return turns.flatMap((move, i) => {
      const from = after(at, i % 3 === 2 ? i : i % 3 ? i - 1 : i + 1)
      return far[from] === far[code] - 1 ? paths(from).map((path) => [...path, move]) : []
    })
  }
  let level = [pack(start.map((place) => all.indexOf(place)))]
  far[level[0]] = 0
  for (let depth = 1; depth <= limit; depth++) {
    const following: number[] = []
    for (const code of level) {
      const at = unpack(code)
      for (let move = 0; move < turns.length; move++) {
        const to = after(at, move)
        if (far[to] >= 0) continue
        far[to] = depth
        following.push(to)
      }
    }
    const ways = following
      .flatMap((code) => {
        const at = unpack(code).map((place) => all[place])
        const goal = home(at) >= floor && goals.filter((p) => matches(p, at)).at(-1)
        return goal ? paths(code).map((moves) => ({ known: goal.known, moves, home: home(at) })) : []
      })
      .map((way) => {
        const { moves } = way
        const hard = moves.reduce((sum, m) => sum + strain[placeOf(cube.hold, m[0])], 0)
        const halves = moves.filter((m) => m.endsWith('2')).length
        return { way, score: [moves[0] === undo ? 0 : 1, -way.home, hard, halves] }
      })
      .sort((a, b) => a.score.map((v, i) => v - b.score[i]).find((v) => v) ?? 0)
    if (ways.length) return { missing, lost, way: ways[0].way }
    level = following
  }
  return { missing, lost }
}
