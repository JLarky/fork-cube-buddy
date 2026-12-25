import type { Engine } from '../engine'
import { COLORS } from '../palette'
import { colorName, icon } from '../ui'
import { home, pairs, type LessonPlan as Plan } from './pairs'
import { holds, sides } from './method'
import type { Cube } from './store'
import { bestStart, firstHold, history, turnHold, type Here } from './track'

// Addresses keep the same names regardless of which edge comes first.
const names: Record<string, string> = { F: 'green', R: 'red', B: 'blue', L: 'orange' }
for (const s of pairs) names[s] = [...s].map(c => names[c]).join('-')
export const stepOf = (plan: Plan) => plan.part === 'last' ? plan.center : names[plan.center]
const intro = ['yellow']

// Between edges the same turns can show either the result or the next plan.
export function nextStep({ active, find }: Here) {
  return active ? (find ? 'find-' : '') + stepOf(active.plan) : 'twist-corners'
}

function choose(here: Here, wish?: string) {
  const { active, finished, cross } = here
  const next = nextStep(here)
  if (here.layers && wish === 'layers') return wish
  if (here.yellow && wish === 'yellow-cross') return wish
  if (here.edges && active && wish === 'yellow-edges') return wish
  if (here.corners && active && (wish === 'yellow-corners' || wish === 'find-yellow-corners')) return 'yellow-corners'
  if (!active && wish?.includes('-')) return next
  if (active && wish === stepOf(active.plan)) return wish
  if (wish === next) return next
  if (cross) return 'cross'
  if (here.layers && !finished) return 'layers'
  if (here.yellow && !finished) return 'yellow-cross'
  if (here.edges && active && !finished) return 'yellow-edges'
  if (here.corners && active && !finished) return 'yellow-corners'
  return finished ? stepOf(finished) : next
}

export function edgeStep(engine: Engine, cube: Cube, wish?: string) {
  return choose(history(engine, cube).at(-1)!, wish)
}

// Buttons and Live both record center turns. The wide trick changes
// the hold as part of the move, including when stepping back through it.
export function afterTurns(engine: Engine, cube: Cube, made: string[], wish?: string, did = false) {
  const here = history(engine, { ...cube, made }).at(-1)!
  const { active } = here
  const newShape = did && here.find && active?.plan.part === 'last' && !here.layers
  // Back from a completed cross returns to its last turn, even when
  // the preceding edge's result shares that position.
  const step = !did && wish === 'cross' && active ? stepOf(active.plan) : choose(here, newShape ? undefined : wish)
  // At the start they already turned the cube to the hold that comes first.
  const hold = !made.length && holds.includes(cube.hold) ? cube.hold
    : active?.plan.part === 'last' && step === active.plan.center && !here.undo ? turnHold(active)
    : step.endsWith('twist-corners') || step.includes('yellow-') || cube.step.includes('yellow-') ? here.hold : cube.hold
  return { made, step, hold, ...(did ? { real: made, grip: hold } : {}) }
}

export function settle(engine: Engine, cube: Cube): Cube {
  if (!cube.made.length) {
    if (intro.includes(cube.step)) return cube
    if (cube.step === 'find') return { ...cube, step: 'yellow', hold: 'UF' } // the first screen, once
    const name = cube.step.replace(/^find-/, '')
    if (!Object.values(names).includes(name) && !['cross', 'layers', 'yellow-cross', 'yellow-edges', 'yellow-corners', 'twist-corners'].includes(name)) {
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
  const starting = !cube.made.length || here.active && !here.active.step && !here.active.half && !here.undo && step === stepOf(here.active.plan)
  const twist = step.endsWith('twist-corners') && here.corners && here.active
  const hold = twist && [here.hold, 'U' + here.hold[1], twist.plan.hold].includes(cube.hold)
    ? cube.hold : starting && holds.includes(cube.hold) ? cube.hold : here.hold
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
      if (s === 'layers') return 3
      if (s === 'yellow-cross') return 5
      if (s === 'find-yellow-edges') return 6
      if (s === 'yellow-edges') return 7
      if (s === 'find-yellow-corners') return 8
      if (s === 'yellow-corners') return 9
      if (s === 'find-twist-corners') return 10
      if (s === 'twist-corners') return 11
      return s.startsWith('find-') ? 4 : 6
    }
    if (rank(reached.step) >= rank(step)) return cube
  }
  return { ...cube, reached: { made, step } }
}

export function jump(engine: Engine, cube: Cube, step: string): Partial<Cube> {
  if (intro.includes(step)) return { step, hold: 'UF', made: [] }
  const { made } = cube.reached!
  const path = history(engine, { ...cube, made })
  const start = path.findIndex(h => {
    if (step === 'cross') return h.cross
    if (step === 'layers') return h.layers
    if (step === 'twist-corners') return h.corners
    if (step === 'yellow-cross') return h.layers
    if (step === 'yellow-edges') return h.yellow
    if (step === 'yellow-corners') return h.edges
    return h.active && stepOf(h.active.plan) === step
  })
  if (start < 0) return {}
  const result = step === 'layers' || step === 'cross' || (step === 'yellow-corners' && path[start].corners && path[start].active) || (step === 'yellow-cross' && path[start].yellow) ||
    (step === 'yellow-edges' && path[start].edges && path[start].active)
  return { step: result ? step : nextStep(path[start]), hold: start ? path[start].hold : firstHold(engine, cube), made: made.slice(0, start) }
}

// The first screen for a cube. Only the last corners are twisted with white on
// top, as after the scan: then the cube doesn't turn over at all.
export function opening(engine: Engine, cube: Cube): Pick<Cube, 'step' | 'hold' | 'startHold'> {
  const startHold = bestStart(engine, cube)
  const twist = !startHold && history(engine, { ...cube, made: [] })[0].active
  return { step: twist ? 'find-twist-corners' : 'yellow', hold: 'UF', startHold }
}

export function restart(engine: Engine, cube: Cube): Partial<Cube> {
  const first = opening(engine, cube)
  const startHold = cube.startHold ?? first.startHold
  const fresh = { made: [], startHold, previous: undefined, reached: undefined }
  if (!startHold) return { ...fresh, step: first.step, hold: first.hold }
  return { ...fresh, hold: firstHold(engine, { ...cube, startHold }), step: edgeStep(engine, { ...cube, ...fresh }) }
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
    const solved = center ? cube.step.includes('yellow-') || solvedAt(cube.made.length, center) : cube.step !== 'yellow'
    const label = center ? [...center].map(colorName).join('-') : pairing ? 'White cross' : 'Yellow on top'
    const dots = [...center].map(c => `<i style="--c:${COLORS[c]}"></i>`).join('')
    return `<li><button data-action="learn-step-${name}" ${open ? '' : 'disabled'} ${name === cube.step.replace(/^find-/, '') ? 'aria-current="step"' : ''}>
      ${solved ? icon('Check', 16) : ''}${dots}${label}</button></li>`
  })
  if (pairing) {
    const twist = cube.step.endsWith('twist-corners')
    const reachedTwist = step.endsWith('twist-corners')
    if (twist || cube.step.includes('yellow-') || cube.step === 'layers')
      items.splice(0, items.length, `<li><button data-action="learn-step-layers">${icon('Check', 16)}First two layers</button></li>`)
    const current = cube.step.endsWith('yellow-cross')
    const here = path[cube.made.length]
    const corners = cube.step.endsWith('yellow-corners')
    const done = twist || here.yellow || cube.step.endsWith('yellow-edges') || corners
    const open = reachedTwist || step.includes('yellow-') || step === 'layers' || path.slice(0, -1).some(h => h.layers)
    items.push(`<li><button data-action="learn-step-yellow-cross" ${open ? '' : 'disabled'} ${current ? 'aria-current="step"' : ''}>
      ${done ? icon('Check', 16) : ''}<i style="--c:${COLORS.D}"></i>Yellow cross</button></li>`)
    const edges = cube.step.endsWith('yellow-edges')
    const available = reachedTwist || step.endsWith('yellow-corners') || step.endsWith('yellow-edges') || path.slice(0, -1).some(h => h.yellow)
    items.push(`<li><button data-action="learn-step-yellow-edges" ${available ? '' : 'disabled'} ${edges ? 'aria-current="step"' : ''}>
      ${twist || corners || (edges && here.edges) ? icon('Check', 16) : ''}<i style="--c:${COLORS.D}"></i>Yellow edges</button></li>`)
    const reachedCorners = reachedTwist || step.endsWith('yellow-corners') || path.slice(0, -1).some(h => h.edges)
    items.push(`<li><button data-action="learn-step-yellow-corners" ${reachedCorners ? '' : 'disabled'} ${corners ? 'aria-current="step"' : ''}>
      ${twist || (corners && here.corners) ? icon('Check', 16) : ''}<i style="--c:${COLORS.D}"></i>Yellow corners</button></li>`)
    items.push(`<li><button data-action="learn-step-twist-corners" ${reachedTwist ? '' : 'disabled'} ${twist ? 'aria-current="step"' : ''}>
      ${twist && !here.active ? icon('Check', 16) : ''}<i style="--c:${COLORS.D}"></i>Twist corners</button></li>`)
  }
  const again = `<button data-action="learn-restart" class="restart">${icon('RotateCcw', 15)}Restart</button>`
  return `<div class="lesson-steps"><ol aria-label="Steps">${items.join('')}</ol>${made.length ? again : ''}</div>`
}
