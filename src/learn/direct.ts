import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { goes, quarters, tops } from './grips'
import { join, sameLayers } from './joins'
import { sliced, type Slices } from './slices'

// A nearly solved cube may only be a few turns away. No lesson with lines finds
// that, so look for it first: up to two turns from here, and up to two back from
// the end. On a 7×7 only white counts.
export const REACH = 4
type Way = { moves: string[], cost: number }
type Turn = { move: string, from: number[] }

function geometry(n: Big) {
  const count = n * n, inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const slots = [...faces].flatMap((_, f) => inner.flatMap(r => inner.map(c => f * count + r * n + c)))
  const index = new Map(slots.map((s, i) => [s, i]))
  const bases = ['R', 'L', 'Rw', 'Lw', ...(n === 7 ? ['3Rw', '3Lw'] : []), 'U', ...tops(n), 'F']
  const turns = bases.flatMap(base => ['', "'", '2'].map((tail): Turn => {
    const from = goes(n, inverseOf(base + tail)) // where each sticker comes from
    return { move: base + tail, from: slots.map(s => index.get(from[s])!) }
  }))
  return { slots, turns }
}
const known = new Map<Big, ReturnType<typeof geometry>>(), backwards = new Map<Big, ReturnType<typeof sliced<Map<string, Way>>>>()

const geometries = (n: Big) => known.get(n) ?? known.set(n, geometry(n)).get(n)!

// Without colors: a solved cube looks the same from everywhere.
function pattern(cells: string[], n: Big) {
  if (n === 7) return cells.map(c => c === 'U' ? 'U' : '-').join('')
  const names = new Map<string, number>()
  return cells.map(c => names.get(c) ?? (names.set(c, names.size), names.size - 1)).join('')
}

// One turn cuts through four sides at most, along one line on each. So the borders
// between colors tell how many turns it takes at least.
function atLeast(cells: string[], n: Big) {
  const width = n - 2
  const look = n === 7 ? cells.map(c => c === 'U') : cells
  let borders = 0
  for (const [i, c] of look.entries()) {
    const at = i % (width * width)
    if (at % width < width - 1 && look[i + 1] !== c) borders++
    if (at < width * (width - 1) && look[i + width] !== c) borders++
  }
  // White alone has fewer of them: never more than 10 for a turn on a 7×7.
  return Math.ceil(borders / (n === 7 ? 10 : 12))
}

function* within(cells: string[], n: Big, cost: (move: string) => number, visit: (cells: string[], way: Way) => void): Slices<void> {
  const { turns } = geometries(n)
  visit(cells, { moves: [], cost: 0 })
  for (const a of turns) {
    yield
    const one = a.from.map(i => cells[i])
    visit(one, { moves: [a.move], cost: cost(a.move) })
    for (const b of turns) if (!sameLayers(a.move, b.move))
      visit(b.from.map(i => one[i]), { moves: [a.move, b.move], cost: cost(a.move) + cost(b.move) })
  }
}

// The last two turns, from everywhere.
export function ends(n: Big, cost: (move: string) => number) {
  if (!backwards.has(n)) backwards.set(n, sliced(function* () {
    const map = new Map<string, Way>(), solved = [...faces].map(f => f.repeat(n * n)).join('')
    yield* within(geometries(n).slots.map(s => solved[s]), n, cost, (cells, { moves, cost }) => {
      const key = pattern(cells, n)
      if (cost < (map.get(key)?.cost ?? Infinity)) map.set(key, { moves: moves.slice().reverse().map(inverseOf), cost })
    })
    return map
  }))
  return backwards.get(n)!
}

export function direct(start: string, n: Big, grips: string[][], cost: (move: string) => number) {
  const { slots } = geometries(n)
  const cellsOf = (state: string) => slots.map(s => state[s])
  if (atLeast(cellsOf(start), n) > REACH) return
  const known = ends(n, cost).value
  let best: (Way & { grip: string[] }) | undefined
  for (const grip of grips) {
    const state = turnBig(start, ...grip)
    // White belongs on top, unless it's done. Otherwise prefer a small turn.
    const extra = cost('y') / 20 * quarters(grip) + (n === 5 && state[n * n >> 1] !== 'U' ? cost('y') / 2 : 0)
    const all = within(cellsOf(state), n, cost, (cells, way) => {
      if (way.cost + extra >= (best?.cost ?? Infinity)) return
      const end = known.get(pattern(cells, n))
      if (!end) return
      const { list, saved } = join(way.moves, end.moves, cost), total = way.cost + end.cost - saved + extra
      if (total < (best?.cost ?? Infinity)) best = { grip, moves: list, cost: total }
    })
    while (!all.next().done);
  }
  return best
}
