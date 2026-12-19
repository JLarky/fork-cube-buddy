import type { Engine } from '../engine'
import { COLORS } from '../palette'
import { colorName, icon } from '../ui'
import { cases } from './cases'
import { crossHold } from './hold'
import type { Cube } from './store'
import { follows, history, holdAfter, type Spot } from './track'

// The steps of the lesson, by their names in the address. An edge goes by its
// center; a cube at no known case finds its way back at `cross`.
const names: Record<string, string> = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
const edgeCenters = [...new Set(cases.map(({ edge }) => edge[1]))]
export const stepOf = ({ known }: Spot) => names[known.edge[1]]
const steps = ['find', 'yellow', ...edgeCenters.map((center) => names[center])]

const starts = (list: string[], with_: string[]) => with_.every((m, i) => m === list[i])

// The edge step for the turns made: `wish` if it fits them. Right after an
// edge is finished, its own step fits, and the next one.
export function edgeStep(engine: Engine, cube: Cube, wish = '') {
  const { finished, active } = history(engine, cube).at(-1)!
  const fits = [finished, active].flatMap((spot) => (spot ? [stepOf(spot)] : []))
  if (!active) fits.push('cross')
  return fits.includes(wish) ? wish : fits[0]
}

// The turns decide where an address leads; its step and hold only choose
// between screens that fit them.
export function settle(engine: Engine, cube: Cube): Cube {
  if (!cube.made.length) {
    if (cube.step === 'find' || cube.step === 'yellow') return cube
    if (!steps.includes(cube.step) && cube.step !== 'cross') {
      // Without a step, the lesson's turns may be glued to the earlier ones.
      for (const i of cube.before.keys()) {
        const split = { ...cube, before: cube.before.slice(0, i), made: cube.before.slice(i) }
        if (follows(engine, split)) return settle(engine, split)
      }
      return { ...cube, step: 'find' }
    }
  }
  const step = edgeStep(engine, cube, cube.step)
  const path = history(engine, cube)
  // Right after an edge is finished, its own step comes before the next case.
  const { finished } = path.at(-1)!
  const ended = finished && stepOf(finished) === step
  const kept = cases.some(({ hold }) => hold === cube.hold) ? cube.hold : crossHold
  const hold = holdAfter(ended ? [...path.slice(0, -1), { ...path.at(-1)!, active: undefined }] : path) ?? kept
  return { ...cube, hold, step }
}

// Remember the furthest place, until a turn differs from the way there.
export function reach(engine: Engine, cube: Cube): Cube {
  const { made } = cube
  const reached =
    cube.reached && (starts(cube.reached.made, made) || starts(made, cube.reached.made)) ? cube.reached : undefined
  let { step } = cube
  if (step === 'cross') {
    const last = history(engine, cube).filter(({ finished, active }) => finished || active).at(-1)
    step = last ? stepOf((last.active ?? last.finished)!) : 'yellow'
  }
  const further = !reached || steps.indexOf(step) > steps.indexOf(reached.step)
  return {
    ...cube,
    reached: {
      step: further ? step : reached.step,
      made: reached && reached.made.length > made.length ? reached.made : made,
    },
  }
}

// How many turns were made before this step's edge was first at its case.
const startOf = (path: ReturnType<typeof history>, step: string) =>
  path.findIndex(({ active }) => active && stepOf(active) === step)

// A step from its start, with the cube and hold as they were then.
export function jump(engine: Engine, cube: Cube, step: string): Partial<Cube> {
  if (step === 'find' || step === 'yellow') return { step, hold: 'UF', made: [] }
  const { made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const start = startOf(path, step)
  return { step, hold: holdAfter(path.slice(0, start)) ?? crossHold, made: made.slice(0, start) }
}

// The cross from its start: no turns made yet, and no edge reached.
export function restart(engine: Engine, cube: Cube): Partial<Cube> {
  return { made: [], hold: crossHold, reached: undefined, step: edgeStep(engine, { ...cube, made: [] }) }
}

export function stepBar(engine: Engine, cube: Cube) {
  const { step, made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const { at } = history(engine, cube).at(-1)!
  const furthest = steps.indexOf(step)
  const items = steps.map((name, i) => {
    const center = edgeCenters[i - 2]
    const open = i <= furthest && (!center || startOf(path, name) >= 0)
    const current = name === cube.step
    // An edge is checked while it is solved on the cube we show. The steps
    // before the edges are done once we got past them.
    const solved = !!center && at[i - 2] === 'U' + center
    const passed = !center && !current && (i < furthest || !['find', 'yellow'].includes(cube.step))
    const label = center ? colorName(center) : i ? 'Yellow on top' : 'Find the pieces'
    return `<li><button data-action="learn-step-${name}" ${open ? '' : 'disabled'} ${current ? 'aria-current="step"' : ''}>
      ${solved || passed ? icon('Check', 16) : ''}${center ? `<i style="--c:${COLORS[center]}"></i>` : ''}${label}</button></li>`
  })
  const again = `<button data-action="learn-restart" class="restart">${icon('RotateCcw', 15)}Restart</button>`
  return `<div class="lesson-steps"><ol aria-label="Steps">${items.join('')}</ol>${made.length ? again : ''}</div>`
}
