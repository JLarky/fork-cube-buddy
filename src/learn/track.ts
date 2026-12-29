import { corners, twistPlan, yellowCorners, yellowEdges, yellowPlan } from './last'
import { pieceLocation } from '../cube'
import type { Engine } from '../engine'
import { compare, holds, plan, sides, turn, type Places } from './method'
import { home, members, pairs, pairPlan, type LessonPlan as Plan } from './pairs'
import { now, type Cube } from './store'

type Spot = { plan: Plan; step: number; half?: string }
export type Here = {
  at: Places
  hold: string
  cross?: boolean // the cross result can be shown at this point
  layers?: boolean
  yellow?: boolean
  edges?: boolean
  corners?: boolean
  find?: boolean // a new pair or yellow cross shape
  active?: Spot
  finished?: Plan
  undo?: { move: string; resume: Here }
}

function begin(at: Places, hold: string, last?: string): Here {
  const edge = plan(at, hold, last)
  const early = edge ?? pairPlan(at, hold, last)
  const layers = !early && !last?.startsWith('yellow-')
  const beforeEdges = early ?? yellowPlan(at, hold)
  const yellow = !beforeEdges && (layers || last === 'yellow-cross')
  const beforeCorners = beforeEdges ?? yellowEdges(at, hold)
  const edges = !beforeCorners && last !== 'yellow-corners'
  const beforeTwist = beforeCorners ?? yellowCorners(at, hold)
  const corners = !beforeTwist
  const next = beforeTwist ?? twistPlan(at, hold)
  const cross = !edge && (!last || last.length === 1)
  const find = (next?.part === 'last' && next.shape !== 'align') || (next?.part === 'pair' && next.center !== last)
  return { at, hold, cross, layers, yellow, edges, corners, find, active: next && { plan: next, step: 0 } }
}

export function turnHold({ plan, step }: Spot) {
  return plan.part === 'last' && step ? plan.during : plan.hold
}

export function expected({ plan, step, half }: Spot) {
  return half ?? plan.steps[step].move
}

const inverse = (m: string) => m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"

// Replay by center. A plan stays fixed until its last turn, and then the same
// edge or pair goes on until it is home, even when another looks like a better choice.
function stepHere(prev: Here, move: string): Here {
  const { active, undo } = prev
  const hold = active ? turnHold(active) : prev.hold
  const at = Object.fromEntries(Object.keys(prev.at).map((c) => [c, turn(prev.at[c], move)]))
  if (undo) {
    // An undo resumes even a half-completed turn. A second deviation
    // means the learner has taken a different route.
    if (move === undo.move) return { ...undo.resume, hold }
    if (undo.move === move[0] + '2') return { at, hold, active, undo: { ...undo, move } }
    return begin(at, hold[0] === 'D' ? hold : 'D' + hold[1], active?.plan.center)
  }
  if (active && move === expected(active)) {
    const { plan, step } = active
    const { center } = plan
    if (step + 1 < plan.steps.length) {
      const following = { plan, step: step + 1 }
      return { at, hold: turnHold(following), active: following }
    }
    if (center === 'twist-corners') {
      const next = twistPlan(at, hold)
      return { at, hold, find: !!next && next.shape !== 'bottom', active: next && { plan: next, step: 0 } }
    }
    if (plan.part === 'last') return begin(at, plan.hold, center)
    const solved = plan.part === 'pair' ? home(at, center) : at[center] === 'U' + center
    return { ...begin(at, hold, center), finished: solved ? plan : undefined }
  }
  if (active && expected(active) === move[0] + '2') return { at, hold, active: { ...active, half: move } }
  if (active && active.plan.part === 'last' && active.plan.shape === 'bottom' && expected(active) === 'D' && move === "D'") {
    // The long way around gets there, too. Older addresses always went this way.
    return { at, hold, active: { plan: twistPlan(at, hold)!, step: 0 } }
  }
  return { at, hold, active, undo: { move: inverse(move), resume: prev } }
}

function follow(start: Places, made: string[], startHold = holds[0]) {
  const path = [begin(start, startHold)]
  for (const move of made) path.push(stepHere(path.at(-1)!, move))
  return path
}

// Run the lesson's own planning forward to solved and count layer turns left.
export function turnsAhead(start: Here, limit = 500): number | undefined {
  let here = start
  let count = 0
  try {
    while (here.undo || here.active) {
      if (count >= limit) return undefined
      const move = here.undo ? here.undo.move : expected(here.active!)
      here = stepHere(here, move)
      count++
    }
    return count
  } catch {
    return undefined
  }
}

// The turn that the plan still wants once the wrong one is undone.
export const wanted = ({ resume }: NonNullable<Here['undo']>) => resume.active && expected(resume.active)

// Undoing a wrong turn and going on at once leaves no trace of the wrong turn.
export function addTurns(engine: Engine, cube: Cube, moves: string[]) {
  const path = history(engine, cube)
  if (moves.length < 2 || moves[0] !== path.at(-1)!.undo?.move) return [...cube.made, ...moves]
  const right = path.length - 1 - [...path].reverse().findIndex(h => !h.undo)
  return [...cube.made.slice(0, right), ...moves.slice(1)]
}

export function history(engine: Engine, cube: Cube) {
  const state = now(engine, { ...cube, made: [] })
  const start = Object.fromEntries(sides.map((c) => [c, pieceLocation(state, 'U' + c)]))
  for (const piece of pairs.flatMap(members)) start[piece] = pieceLocation(state, piece)
  for (const c of sides) start['D' + c] = pieceLocation(state, 'D' + c)
  for (const c of corners) start[c] = pieceLocation(state, c)
  return follow(start, cube.made, cube.startHold)
}

const first = (engine: Engine, cube: Cube) => history(engine, { ...cube, made: [] })[0]

// Where the first turn of the whole cube goes: straight to the hold that the
// first plan needs. The plan itself still follows from `startHold`, so that
// every address replays as it always did.
export function firstHold(engine: Engine, cube: Cube) {
  const { active, hold } = first(engine, cube)
  return active && active.plan.center !== 'twist-corners' ? turnHold(active) : hold
}

// The best front to plan from: the fewest turns and new holds until this stage
// is done, then the first hold that is easiest to reach from the scan.
// Undefined if there is nothing to do with yellow on top.
export function bestStart(engine: Engine, cube: Cube): string | undefined {
  const stage = ({ part, center }: Plan) => part === 'last' ? center : part === 'pair' ? part : 'cross'
  const ease = ['DF', 'DB', 'DR', 'DL']
  const options = ease.flatMap(start => {
    let here = first(engine, { ...cube, startHold: start })
    const plan = here.active?.plan
    if (!plan || plan.center === 'twist-corners') return []
    let turns = 0, held = plan.hold
    while (here.active && stage(here.active.plan) === stage(plan)) {
      const { steps, hold, center } = here.active.plan
      turns += steps.length + Number(hold !== held)
      held = hold
      const at = Object.fromEntries(Object.entries(here.at).map(([c, place]) => [c, steps.reduce((p, s) => turn(p, s.move), place)]))
      here = begin(at, hold, center)
    }
    return { start, rank: [turns, ease.indexOf(plan.hold), Number(plan.hold !== start)] }
  })
  return options.sort((a, b) => compare(a.rank, b.rank))[0]?.start
}
