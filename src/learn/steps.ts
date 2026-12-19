import type { Engine } from '../engine'
import { COLORS } from '../palette'
import { colorName, icon } from '../ui'
import { edgeCenters, isDone, walk } from './edge'
import { crossHold } from './hold'
import type { Cube } from './store'

// The steps of the lesson, by their names in the address. An edge goes by its
// center; a cube at no known case waits at `cross`.
const names: Record<string, string> = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
export const edgeStep = (center: string) => names[center]
const steps = ['find', 'yellow', ...edgeCenters.map(edgeStep)]
const place = (step: string) => (step === 'cross' ? steps.length : steps.indexOf(step))

const starts = (list: string[], with_: string[]) => with_.every((m, i) => m === list[i])

// The turns decide where an address leads; its step and hold only choose
// between screens that fit them.
export function settle(engine: Engine, cube: Cube): Cube {
  const known = steps.includes(cube.step) || cube.step === 'cross'
  if (!known && !cube.made.length) {
    // Without a step, the lesson's turns may be glued to the earlier ones.
    for (const i of cube.before.keys()) {
      const split = { ...cube, before: cube.before.slice(0, i), made: cube.before.slice(i) }
      if (fitting(engine, split).length) return settle(engine, split)
    }
    return { ...cube, step: 'find' }
  }
  if (!cube.made.length && place(cube.step) < 2) return cube
  const fits = fitting(engine, cube).map(({ known }) => edgeStep(known.edge[1]))
  return { ...cube, hold: crossHold, step: fits.includes(cube.step) ? cube.step : (fits[0] ?? 'cross') }
}
// The edges whose turns end where the cube is: one just finished, the next.
const fitting = (engine: Engine, cube: Cube) =>
  walk(engine, cube).filter(({ from, made }) => from + made === cube.made.length)

// Remember the furthest place, until a turn differs from the way there.
export function reach(cube: Cube): Cube {
  const { step, made, reached } = cube
  const on = reached && (starts(reached.made, made) || starts(made, reached.made))
  if (!on) return { ...cube, reached: { step, made } }
  return {
    ...cube,
    reached: {
      step: place(step) > place(reached.step) ? step : reached.step,
      made: made.length > reached.made.length ? made : reached.made,
    },
  }
}

// A step from its start, with the cube and hold as they were then.
export function jump(engine: Engine, cube: Cube, step: string): Partial<Cube> {
  if (place(step) < 2) return { step, hold: 'UF', made: [] }
  const { made } = cube.reached!
  const edge = walk(engine, { ...cube, made }).find(({ known }) => edgeStep(known.edge[1]) === step)
  return { step, hold: crossHold, made: made.slice(0, edge?.from ?? 0) }
}

export function stepBar(engine: Engine, cube: Cube) {
  const { step, made } = cube.reached!
  const edges = walk(engine, { ...cube, made })
  const items = steps.map((name, i) => {
    const center = edgeCenters[i - 2]
    const edge = edges.find(({ known }) => known.edge[1] === center)
    const open = i <= place(step) && (i < 2 || !!edge)
    const current = name === cube.step
    const done = !current && (edge ? isDone(edge) : i < 2 && i < place(step))
    const label = center ? colorName(center) : i ? 'Yellow on top' : 'Find the pieces'
    return `<li><button data-action="learn-step-${name}" ${open ? '' : 'disabled'} ${current ? 'aria-current="step"' : ''}>
      ${done ? icon('Check', 16) : ''}${center ? `<i style="--c:${COLORS[center]}"></i>` : ''}${label}</button></li>`
  })
  return `<ol class="lesson-steps" aria-label="Steps">${items.join('')}</ol>`
}
