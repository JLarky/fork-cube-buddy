import { inverseOf, traceBig, turnBig } from '../big-moves'
import { faces } from '../engine'
import { checkable, rivals, steady } from './big-visibility'
import { sliced, type Slices } from './slices'
import { goes, slides, tops } from './grips'
import type { Big } from '../size'

// A piece one step from a fixed middle can only go to one of 24 such
// places (four per face). So can a piece two steps away, independently.
// The line needs an unordered pair of each kind: 276 or 276² positions.
const pairs = 24 * 23 / 2
const pair = (a: number, b: number) => {
  const hi = Math.max(a, b)
  return hi * (hi - 1) / 2 + Math.min(a, b)
}
function orbit(n: Big, distance: number, permutations: string[]) {
  const slots = [...faces].flatMap((_, i) => {
    const middle = i * n * n + (n * n - 1) / 2
    return [-n, n, -1, 1].map(d => middle + distance * d)
  })
  const choices: number[][] = []
  for (let i = 1; i < slots.length; i++)
    for (let j = 0; j < i; j++) choices.push([slots[j], slots[i]])

  // turnBig gives the source of each sticker, exactly what we need
  // when looking backwards from the finished line.
  const from = permutations.map(p => Int16Array.from(choices, ([a, b]) => {
    const x = p.charCodeAt(a), y = p.charCodeAt(b)
    // Once a selected white piece is on top, keep it there. It can
    // still slide into line with a turn of U. (On a 7×7, wide turns can't
    // always reach the inner pieces without the outer ones.)
    if (n === 5 && ((x < n * n && a >= n * n) || (y < n * n && b >= n * n))) return -1
    return pair(slots.indexOf(x), slots.indexOf(y))
  }))
  const white = (state: string) => choices.flatMap(([a, b], i) => state[a] === 'U' && state[b] === 'U' ? [i] : [])
  return { choices, from, white }
}

type Found = { cost: number, moves: string[], marks: number[][], focus: number[][], slides: (1 | 2 | undefined)[] }
function* search(n: Big): Slices<(state: string) => Found> {
  // The top and the right and left sides, up to three layers of them. Pieces
  // from the sides slide around, and the bottom layer stays in our hand.
  const turns = [...(n === 7 ? ['3Rw', '3Lw'] : []), 'Rw', 'Lw', 'U', 'R', 'L', 'F', 'y']
    .flatMap(base => ['', "'", '2'].map(tail => [base + tail])).concat(slides(n, n), tops(n).flatMap(base => ['', "'", '2'].map(tail => [base + tail])))
  const labels = Array.from({ length: 6 * n * n }, (_, i) => String.fromCharCode(i)).join('')
  const permutations = turns.map(moves => turnBig(labels, ...moves))
  const inner = orbit(n, 1, permutations)
  yield
  const outer = n === 7 ? orbit(n, 2, permutations) : undefined
  yield
  const width = outer ? pairs : 1
  const count = pairs * width
  const queue = new Uint32Array(count)
  const next = new Uint32Array(count)
  const action = new Uint8Array(count)
  const cost = new Uint16Array(count).fill(65535)
  // Break ties in breadth-first order. The right hand and its index finger are
  // the easiest: a turn of the left or the front has to save other turns.
  const effort = turns.map(moves => moves.reduce((sum, m) => sum + 100 + (/^3?L/.test(m) ? 150 : m[0] === 'F' ? 90 : m[0] === 'y' ? 80 : 0) + (m.endsWith('2') ? 1 : 0), 0) + (moves.length === 1 && /Uw/.test(moves[0]) ? 1 : 0))
  cost[0] = 0 // first pair in each orbit is above and below the fixed white
  let end = 1
  for (let k = 0; k < end; k++) {
    if (k % 2000 === 1999) yield
    const to = queue[k]
    const a = Math.floor(to / width), b = to % width
    for (let m = 0; m < turns.length; m++) {
      const near = inner.from[m][a], far = outer ? outer.from[m][b] : 0
      if (near < 0 || far < 0) continue
      const from = near * width + far
      const score = cost[to] + effort[m]
      if (score >= cost[from]) continue
      if (cost[from] === 65535) queue[end++] = from
      cost[from] = score
      next[from] = to
      action[from] = m
    }
  }
  // Some pairs already on U are at right angles and can't be used
  // together. We can always pick two per orbit without using either
  // sideways slot: there are four white stickers and only two to skip.
  const aligned = (slots: number[]) => slots.every(s => s >= n * n || s % n === (n >> 1))
  for (let id = 0; id < count; id++) {
    if (cost[id] === 65535 && aligned(inner.choices[Math.floor(id / width)]) &&
      (!outer || aligned(outer.choices[id % width]))) throw Error('Unreachable center pair')
  }

  return (state: string) => {
    const far = outer?.white(state) ?? [0]
    let best = 65535, start = 0
    for (const i of inner.white(state)) for (const j of far) {
      const id = i * width + j
      if (cost[id] < best) {
        best = cost[id]
        start = id
      }
    }
    const at = (id: number) => [...inner.choices[Math.floor(id / width)], ...(outer?.choices[id % width] ?? [])]
    const moves: string[] = [], marks = [at(start)], focus: number[][] = [], halves: (1 | 2 | undefined)[] = []
    for (let id = start; id; id = next[id]) {
      const unit = turns[action[id]], half = unit.length > 1 ? goes(n, unit[0]) : undefined
      moves.push(...unit)
      halves.push(...half ? [1, 2] as const : [undefined])
      if (half) marks.push(marks.at(-1)!.map(s => half[s]))
      const targets = at(next[id])
      marks.push(targets)
      // Point only at pieces we lift this turn, or the ones we move
      // into position if this is a setup turn.
      const source = (s: number) => permutations[action[id]].charCodeAt(s)
      const lift = targets.filter(s => s < n * n && source(s) >= n * n)
      focus.push((lift.length ? lift : targets.filter(s => source(s) !== s)).map(source))
      if (half) focus.push(focus.at(-1)!.map(s => half[s]))
    }
    return { cost: best, moves, marks, focus, slides: halves }
  }
}

const tables = new Map<Big, ReturnType<typeof sliced<(state: string) => Found>>>()
export function firstLines(n: Big) {
  if (!tables.has(n)) tables.set(n, sliced(() => search(n)))
  return tables.get(n)!
}

// Moves, stickers and pictures all use the learner's grip. Only the
// review needs to go back to the scanner's green-front coordinates.
export function whiteLine(start: string, n: Big) {
  const find = firstLines(n).value
  const middle = (n * n - 1) / 2
  const plans = [[], ['y'], ["y'"], ['y2']].map(rotation => {
    const state = turnBig(start, ...rotation)
    const plan = find(state)
    const states = traceBig(state, plan.moves)
    return { ...plan, states, rotation, hold: 'U' + state[2 * n * n + middle] }
  })
  plans.sort((a, b) => a.cost - b.cost)
  const visible = plans.find(({ states, moves }) => moves.every((move, i) => {
    if (move[0] === 'y') return true
    const others = rivals(n, states[i], move)
    return ['U', 'F'].some(f => checkable(f, states[i], steady(states[i + 1], states[i]), others))
  }))
  const { states, rotation, hold, moves, marks, focus, slides } = visible ?? plans[0]
  const spun = [...rotation, ...moves.filter(m => m[0] === 'y')]
  const result = turnBig(states.at(-1)!, ...spun.reverse().map(inverseOf))
  return { start, n, hold, moves, marks, focus, slides, states, result, rotation }
}

export type WhiteLine = ReturnType<typeof whiteLine>
