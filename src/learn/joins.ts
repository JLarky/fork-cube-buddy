import { turnBig } from '../big-moves'
import type { CenterStep } from './centers'
import { goes } from './grips'
import type { WhiteStep } from './white-center'

// Two turns of the same layers, one right after the other, are one turn for the
// hand: two quarter turns make a half turn, and opposite ones cancel out.
const layers = (move: string) => move.replace(/['2]$/, '')
const amount = (move: string) => move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1
export const sameLayers = (a?: string, b?: string) => !!a && !!b && !/^[xyz]/.test(a) && layers(a) === layers(b)
const sum = (a: string, b: string) => ['', layers(a), layers(a) + '2', layers(a) + "'"][(amount(a) + amount(b)) % 4]

// What is left after doing `moves` too, and how much effort joining saves.
export function join(trail: string[], moves: string[], cost: (move: string) => number) {
  const list = trail.slice()
  let saved = 0
  for (const move of moves) {
    const last = list.at(-1)
    if (!sameLayers(last, move)) {
      list.push(move)
      continue
    }
    const both = sum(last!, move)
    list.pop()
    saved += cost(last!) + cost(move) - (both ? cost(both) : 0)
    if (both) list.push(both)
  }
  return { list, saved }
}

// Turns of the top and of layers below it can go in any order. Take the one with
// the fewest turns, after joining those of the same layers. `trail`: turns before. `fine`: may the path
// be like this?
const top = (unit: { moves: string[] }) => unit.moves.every(m => /^\d?U/.test(m))
const orders = <T>(list: T[]): T[][] => list.length < 2 ? [list] :
  list.flatMap((first, i) => orders(list.filter((_, k) => k !== i)).map(rest => [first, ...rest]))
export function fewest<T extends { moves: string[] }>(path: T[], trail: string[], fine: (path: T[]) => boolean) {
  let best = path
  const count = (units: T[]) => join(trail, units.flatMap(u => u.moves), () => 1).list.length
  for (let i = 0, end = 0; i < path.length; i = end + 1) {
    for (end = i; end < path.length && top(path[end]);) end++
    if (end - i < 2 || end - i > 5) continue
    for (const order of orders(path.slice(i, end))) {
      const other = [...best.slice(0, i), ...order, ...best.slice(end)]
      if (count(other) < count(best) && fine(other)) best = other
    }
  }
  return best
}

// Join them in a finished plan, across tricks and lines. Never across a turn of
// the whole cube: after that the same letters are other layers.
type Step = WhiteStep | CenterStep
const trick = (step: Step) => 'trick' in step ? step.trick : undefined
const closing = (step: Step) => step.goal === 'back' || trick(step) === 3
export function joinTurns<S extends Step>(n: number, plan: { moves: string[], states: string[], steps: S[] }) {
  const moves: string[] = [], steps: S[] = [], states = [plan.states[0]]
  // What the next step takes over from one that is gone.
  let left: { pieces?: number[], part?: number, first?: boolean, whole?: boolean } = {}
  let across = false, bare = false // in a trick that nothing opened, because a lift cancelled that out
  for (const [i, move] of plan.moves.entries()) {
    const step = { ...plan.steps[i] }
    if (bare && step.goal === 'turn') Object.assign(step, { story: undefined })
    else if (bare && step.goal === 'back') {
      step.goal = across ? 'switch' : 'lift'
      if (across) step.joins = 'both'
    } else bare = false
    if (left.pieces && left.part === step.part) step.pieces = left.pieces
    if (left.first !== undefined && 'center' in step) step.first = left.first
    if (left.whole) step.slide = undefined
    left = {}
    const last = moves.at(-1)
    if (!sameLayers(last, move)) {
      moves.push(move)
      steps.push(step)
      states.push(plan.states[i + 1])
      continue
    }
    const before = steps.pop()!, both = sum(moves.pop()!, move)
    states.pop()
    // Half of a slide is an ordinary turn.
    if (before.slide === 2) steps.at(-1)!.slide = undefined
    if (step.slide === 1) left = { whole: true, first: true }
    const to = goes(n, move)
    if (step.pieces) left = { ...left, part: step.part, pieces: step.pieces.map(s => to[s]) }
    if (!both) {
      // The line now begins with the next turn. Its pieces lie as they did.
      if (before.pieces && before.part === step.part) left = { ...left, first: true, part: before.part, pieces: before.pieces }
      // A cancelled setup turn can leave a standalone lift after a closed trick.
      if (bare && 'center' in before) left.first = before.first
      // The layers don't go back yet.
      const turn = steps.at(-1)
      if (turn?.goal === 'turn' && 'story' in turn) turn.story = undefined
      if ('center' in before && 'center' in step && step.first && step.goal === 'over') {
        left.first = before.first
        bare = !['back', 'switch'].includes(before.goal)
        across = before.part !== step.part
      }
      continue
    }
    const closes = closing(before), opens = step.goal === 'over' || trick(step) === 1
    // The pieces of the first turn, or those of the second where they were then.
    const same = before.part === step.part, there = goes(n, last!)
    const back = (slots: number[]) => slots.map(s => there.indexOf(s))
    const between = before.goal === 'turn' && step.goal === 'turn'
    const turn = !between && (closes || opens || !same)
    steps.push({
      ...step, first: before.first || before.slide === 2, part: before.part, pieces: before.pieces,
      focus: same ? back(step.focus) : before.focus,
      target: same && /^\d?U/.test(move) ? back(step.target) : same ? step.target : before.target,
      ...turn ? { goal: 'switch' } : step.goal === 'first' ? { goal: 'align' } : {},
      joins: !turn ? undefined : closes && opens ? same ? 'tricks' : 'lines' : closes ? 'close' : opens ? 'open' : 'both',
      finished: same && 'finished' in step && step.finished,
      face: between ? both[0] : undefined, story: undefined, slide: undefined, trick: undefined,
    } as S)
    moves.push(both)
    states.push(turnBig(states.at(-1)!, both))
  }
  return { moves, states, steps }
}
