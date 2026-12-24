import { turnBig } from '../big-moves'
import { side } from '../engine'
import type { Big } from '../size'
import { rotate } from '../tracker'

export const lineTurns = (n: Big) => [...'FRULDB'].flatMap(f =>
  [f, f + 'w', '2' + f, ...(n === 7 ? ['3' + f + 'w', '3' + f] : [])]
    .flatMap(base => ['', "'", '2'].map(tail => base + tail)),
)

// The color of a side: its fixed middle.
export const centerOf = (state: string, face: string) => side(state, face)[state.length / 12 | 0]

export const rolls = [0, 1, 2, 3]
export const grids = (cells: string[]) => rolls.map(k => rotate(cells, k))

export function misses(expected: string, cells: string[]) {
  let errors = 0
  for (let i = 0; i < cells.length; i++)
    if (cells[i] && cells[i] !== expected[i]) errors++
  return errors
}

export function rivals(n: Big, before: string, move: string) {
  return lineTurns(n).filter(m => m !== move).map(m => turnBig(before, m))
}

// The camera can't tell a spinning face from a roll of the whole cube.
// Look for a strip that distinguishes the turn from doing nothing AND
// from a different turn (especially a neighboring slice or width).
export function checkable(face: string, before: string, after: string, others: string[]) {
  const target = grids([...side(after, face)])
  const distinct = (s: string) => target.every(g => misses(side(s, face), g) >= 2)
  return distinct(before) && others.every(distinct)
}
