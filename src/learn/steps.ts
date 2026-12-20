import type { Engine } from '../engine'
import { COLORS } from '../palette'
import { colorName, icon } from '../ui'
import { crossHold } from './hold'
import { home, pairs, type LessonPlan as Plan } from './pairs'
import { holds, sides } from './method'
import type { Cube } from './store'
import { history, type Here } from './track'

// Addresses keep the same names regardless of which edge comes first.
const names: Record<string, string> = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
for (const s of pairs) names[s] = [...s].map(c => names[c]).join('-')
export const stepOf = (plan: Plan) => names[plan.center]
const intro = ['yellow']

// Between edges the same turns can show either the result or the next plan.
export function nextStep({ active, find }: Here) {
  return active ? (find ? 'find-' : '') + stepOf(active.plan) : 'layers'
}

function choose(here: Here, wish?: string) {
  const { active, finished, cross } = here
  const next = nextStep(here)
  if (active && wish === stepOf(active.plan)) return wish
  if (wish === next) return next
  if (cross) return 'cross'
  return finished ? stepOf(finished) : next
}

export function edgeStep(engine: Engine, cube: Cube, wish?: string) {
  return choose(history(engine, cube).at(-1)!, wish)
}

export function settle(engine: Engine, cube: Cube): Cube {
  if (!cube.made.length) {
    if (intro.includes(cube.step)) return cube
    if (cube.step === 'find') return { ...cube, step: 'yellow', hold: 'UF' } // the first screen, once
    if (!Object.values(names).includes(cube.step.replace(/^find-/, '')) && !['cross', 'layers'].includes(cube.step)) {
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
      if (s === 'cross' || (finished && stepOf(finished) === s)) return 2
      return s.startsWith('find-') ? 3 : 4
    }
    if (rank(reached.step) >= rank(step)) return cube
  }
  return { ...cube, reached: { made, step } }
}

export function jump(engine: Engine, cube: Cube, step: string): Partial<Cube> {
  if (intro.includes(step)) return { step, hold: 'UF', made: [] }
  const { made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const start = path.findIndex(h => step === 'cross' ? h.cross : h.active && stepOf(h.active.plan) === step)
  if (start < 0) return {}
  return { step: step === 'cross' ? step : nextStep(path[start]), hold: path[start].hold, made: made.slice(0, start) }
}

export function restart(engine: Engine, cube: Cube): Partial<Cube> {
  return { made: [], hold: cube.startHold ?? crossHold, previous: undefined, reached: undefined, step: edgeStep(engine, { ...cube, made: [] }) }
}

export function stepBar(engine: Engine, cube: Cube) {
  const { step, made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const boundary = path.findIndex(h => h.cross)
  const pairing = cube.step === 'cross' || cube.step === 'layers' || cube.step.includes('-')
  const targets = pairing ? pairs : sides
  const solvedAt = (i: number, c: string) => pairing ? home(path[i].at, c) : path[i].at[c] === 'U' + c
  const reached = new Set<string>()
  const order = new Set(targets.filter(c => solvedAt(pairing ? Math.max(0, boundary) : 0, c)))
  path.forEach(({ active, finished }, i) => {
    if (finished && targets.includes(finished.center)) order.add(finished.center)
    if (!active || !targets.includes(active.plan.center)) return
    order.add(active.plan.center)
    if (i < made.length || stepOf(active.plan) === step.replace(/^find-/, '')) reached.add(active.plan.center)
  })
  targets.forEach(c => order.add(c))
  const items = ['', ...order].map((center) => {
    const name = center ? names[center] : pairing ? 'cross' : 'yellow'
    const open = !center || reached.has(center)
    const solved = center ? solvedAt(cube.made.length, center) : cube.step !== 'yellow'
    const label = center ? [...center].map(colorName).join('-') : pairing ? 'White cross' : 'Yellow on top'
    const dots = [...center].map(c => `<i style="--c:${COLORS[c]}"></i>`).join('')
    return `<li><button data-action="learn-step-${name}" ${open ? '' : 'disabled'} ${name === cube.step.replace(/^find-/, '') ? 'aria-current="step"' : ''}>
      ${solved ? icon('Check', 16) : ''}${dots}${label}</button></li>`
  })
  const again = `<button data-action="learn-restart" class="restart">${icon('RotateCcw', 15)}Restart</button>`
  return `<div class="lesson-steps"><ol aria-label="Steps">${items.join('')}</ol>${made.length ? again : ''}</div>`
}
