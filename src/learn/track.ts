import { pieceLocation } from '../cube'
import type { Engine } from '../engine'
import { holds, plan, sides, turn, type Places, type Plan } from './method'
import { now, type Cube } from './store'

export type Spot = { plan: Plan; step: number; half?: string }
export type Here = { at: Places; active?: Spot; finished?: Plan; undo?: { move: string; resume: Here }; hold: string }

function begin(at: Places, hold: string, last?: string): Here {
  const next = plan(at, hold, last)
  return { at, hold, active: next && { plan: next, step: 0 } }
}

export function expected({ plan, step, half }: Spot) {
  return half ?? plan.steps[step].move
}

const inverse = (m: string) => m.endsWith('2') ? m : m.endsWith("'") ? m[0] : m + "'"

// Replay by center. A plan stays fixed until its last turn, and then the same
// edge goes on until it is home, even when another looks like a better choice.
export function follow(start: Places, made: string[]) {
  const path = [begin(start, holds[0])]
  for (const move of made) {
    const prev = path.at(-1)!
    const { active, undo } = prev
    const hold = active?.plan.hold ?? prev.hold
    const at = Object.fromEntries(sides.map((c) => [c, turn(prev.at[c], move)]))
    if (undo) {
      // An undo resumes even a half-completed turn. A second deviation
      // means the learner has taken a different route.
      if (move === undo.move) path.push({ ...undo.resume, hold })
      else if (undo.move === move[0] + '2') path.push({ at, hold, active, undo: { ...undo, move } })
      else path.push(begin(at, hold, active?.plan.center))
    } else if (active && move === expected(active)) {
      const { plan, step } = active
      const { center } = plan
      if (step + 1 < plan.steps.length) path.push({ at, hold, active: { plan, step: step + 1 } })
      else path.push({ ...begin(at, hold, center), finished: at[center] === 'U' + center ? plan : undefined })
    } else if (active && expected(active) === move[0] + '2') {
      path.push({ at, hold, active: { ...active, half: move } })
    } else {
      path.push({ at, hold, active, undo: { move: inverse(move), resume: prev } })
    }
  }
  return path
}

export function history(engine: Engine, cube: Cube) {
  const state = now(engine, { ...cube, made: [] })
  const start = Object.fromEntries(sides.map((c) => [c, pieceLocation(state, 'U' + c)]))
  return follow(start, cube.made)
}
