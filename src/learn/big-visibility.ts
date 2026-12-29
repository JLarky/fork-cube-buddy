import { turnBig } from '../big-moves'
import { side } from '../engine'
import type { Big } from '../size'
import { rotate } from '../tracker'
import { regrip } from './grips'

export const lineTurns = (n: Big) => [...'FRULDB'].flatMap(f =>
  [f, f + 'w', '2' + f, ...(n === 7 ? ['3' + f + 'w', '3' + f] : [])]
    .flatMap(base => ['', "'", '2'].map(tail => base + tail)),
)

// The color of a side: its fixed middle.
export const centerOf = (state: string, face: string) => side(state, face)[state.length / 12 | 0]

// The colors on top and in front.
export const holdOf = (state: string) => centerOf(state, 'U') + centerOf(state, 'F')

// Turning more than half of the layers carries the fixed middles along, and the
// others stay. For the camera that's the same as turning the others: compare
// all cubes as if their middles had stayed where they are in `like`.
export const steady = (state: string, like: string) =>
  [...'UF'].every(f => centerOf(state, f) === centerOf(like, f)) ? state
    : turnBig(state, ...regrip(state, centerOf(like, 'U'), centerOf(like, 'F')))

export const rolls = [0, 1, 2, 3]
export const grids = (cells: string[]) => rolls.map(k => rotate(cells, k))

export function misses(expected: string, cells: string[]) {
  let errors = 0
  for (let i = 0; i < cells.length; i++)
    if (cells[i] && cells[i] !== expected[i]) errors++
  return errors
}

export function rivals(n: Big, before: string, move: string) {
  const after = steady(turnBig(before, move), before)
  return lineTurns(n).filter(m => m !== move).map(m => steady(turnBig(before, m), before)).filter(s => s !== after)
}

// The camera can't tell a spinning face from a roll of the whole cube.
// Look for a strip that distinguishes the turn from doing nothing AND
// from a different turn (especially a neighboring slice or width).
export function checkable(face: string, before: string, after: string, others: string[]) {
  const target = grids([...side(after, face)])
  const distinct = (s: string) => target.every(g => misses(side(s, face), g) >= 2)
  return distinct(before) && others.every(distinct)
}

// Every other turn of up to all layers but one, as held after it. With wide
// ones, the middles aren't where they were.
export function otherTurns(n: Big, before: string, move: string, sides = 'FRULDB') {
  const after = steady(turnBig(before, move), before)
  const wide = [...sides].flatMap(f => Array.from({ length: n - 3 }, (_, i) => i + 3)
    .flatMap(k => ['', "'", '2'].map(tail => k + f + 'w' + tail)))
  return [...new Set([...lineTurns(n).filter(m => sides.includes(m.match(/[A-Z]/)![0])), ...wide])]
    .map(m => turnBig(before, m)).map(state => ({ state, steady: steady(state, before) }))
    .filter(o => o.steady !== after)
}

// Those after which every side looks the same, but for its roll. On a solved
// cube that's the turn of the opposite layers.
export function mirrors(n: Big, before: string, move: string) {
  const after = steady(turnBig(before, move), before)
  const sides = ['UD', 'RL', 'FB'].find(s => s.includes(move.match(/[A-Z]/)![0]))!
  return [...new Set(otherTurns(n, before, move, sides).map(o => o.steady))]
    .filter(s => [...'URFDLB'].every(f => !checkable(f, s, after, [])))
}
