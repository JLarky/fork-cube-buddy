import type { Engine } from '../engine'
import { COLORS } from '../palette'
import { colorName, icon } from '../ui'
import { crossHold } from './hold'
import { holds, sides, type Plan } from './method'
import type { Cube } from './store'
import { history, type Here } from './track'

// Addresses keep the same names regardless of which edge comes first.
const names: Record<string, string> = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
export const stepOf = (plan: Plan) => names[plan.center]
const intro = ['yellow']

// Between edges the same turns can show either the result or the next plan.
function choose({ active, finished }: Here, wish?: string) {
  const next = active ? stepOf(active.plan) : 'cross'
  return finished && wish !== next ? stepOf(finished) : next
}

export function edgeStep(engine: Engine, cube: Cube, wish?: string) {
  return choose(history(engine, cube).at(-1)!, wish)
}

export function settle(engine: Engine, cube: Cube): Cube {
  if (!cube.made.length) {
    if (intro.includes(cube.step)) return cube
    if (cube.step === 'find') return { ...cube, step: 'yellow', hold: 'UF' } // the first screen, once
    if (!Object.values(names).includes(cube.step) && cube.step !== 'cross') {
      // Without a step, the lesson's turns may be glued to the earlier ones.
      for (const i of cube.before.keys()) {
        const split = { ...cube, before: cube.before.slice(0, i), made: cube.before.slice(i) }
        if (history(engine, split).every((h) => !h.undo)) return settle(engine, split)
      }
      return { ...cube, step: 'yellow' }
    }
  }
  const here = history(engine, cube).at(-1)!
  const step = choose(here, cube.step)
  // At the start of an edge the address says whether we already regrasped.
  const starting = here.active && !here.active.step && !here.active.half && !here.undo && step === stepOf(here.active.plan)
  const hold = starting && holds.includes(cube.hold) ? cube.hold : here.hold
  return { ...cube, step, hold }
}

const starts = (list: string[], prefix: string[]) => prefix.every((m, i) => m === list[i])

// Remember a later screen while going back along the same turns. With
// equal turn counts, the next edge comes after the previous edge's result.
export function reach(engine: Engine, cube: Cube): Cube {
  const { made, step, reached } = cube
  if (reached && starts(reached.made, made)) {
    if (reached.made.length > made.length) return cube
    const rank = (s: string) => {
      if (intro.includes(s)) return intro.indexOf(s)
      const { finished } = history(engine, cube).at(-1)!
      return finished && stepOf(finished) === s ? 2 : 3
    }
    if (rank(reached.step) >= rank(step)) return cube
  }
  return { ...cube, reached: { made, step } }
}

export function jump(engine: Engine, cube: Cube, step: string): Partial<Cube> {
  if (intro.includes(step)) return { step, hold: 'UF', made: [] }
  const { made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const start = path.findIndex(({ active }) => active && stepOf(active.plan) === step)
  if (start < 0) return {}
  return { step, hold: path[start].hold, made: made.slice(0, start) }
}

export function restart(engine: Engine, cube: Cube): Partial<Cube> {
  return { made: [], hold: crossHold, reached: undefined, step: edgeStep(engine, { ...cube, made: [] }) }
}

export function stepBar(engine: Engine, cube: Cube) {
  const { step, made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const { at } = path[cube.made.length]
  const reached = new Set<string>()
  const order = new Set(sides.filter((c) => path[0].at[c] === 'U' + c))
  path.forEach(({ active, finished }, i) => {
    if (finished) order.add(finished.center)
    if (active && (i < made.length || stepOf(active.plan) === step)) reached.add(active.plan.center)
  })
  const current = path.at(-1)!.active
  if (current) order.add(current.plan.center)
  sides.forEach((c) => order.add(c))
  const items = ['', ...order].map((center) => {
    const name = center ? names[center] : 'yellow'
    const open = !center || reached.has(center)
    const solved = center ? at[center] === 'U' + center : cube.step !== 'yellow'
    const label = center ? colorName(center) : 'Yellow on top'
    return `<li><button data-action="learn-step-${name}" ${open ? '' : 'disabled'} ${name === cube.step ? 'aria-current="step"' : ''}>
      ${solved ? icon('Check', 16) : ''}${center ? `<i style="--c:${COLORS[center]}"></i>` : ''}${label}</button></li>`
  })
  const again = `<button data-action="learn-restart" class="restart">${icon('RotateCcw', 15)}Restart</button>`
  return `<div class="lesson-steps"><ol aria-label="Steps">${items.join('')}</ol>${made.length ? again : ''}</div>`
}
