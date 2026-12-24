import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { whiteLine } from './white-line'

// The middle piece of a side line tells us where all its other slots
// are. A turn that moves that piece carries the entire line with it.
// A turn across the line can fill one or more of its gaps.
function geometry(n: Big) {
  const count = n * n, half = n >> 1
  const labels = Array.from({ length: 6 * count }, (_, i) => String.fromCharCode(i)).join('')
  const permutation = (move: string) => Uint16Array.from(turnBig(labels, move), c => c.charCodeAt(0))
  const lines: number[][] = []
  const centers: number[] = []
  for (const [i, face] of [...faces].entries()) {
    const rotate = permutation(face)
    for (let c = 1; c < n - 1; c++) {
      let line = Array.from({ length: n - 2 }, (_, r) => i * count + n * (r + 1) + c)
      centers.push(...line)
      if (c <= half) continue
      for (let k = 0; k < 4; k++) {
        lines[line[half - 1]] = line
        line = line.map(s => rotate[s])
      }
    }
  }
  // Outer and wide turns only: an inner layer alone is awkward on a real
  // cube, and so is reaching around the back. Prefer the sides a learner sees.
  const bases = ['F', 'R', 'Rw', 'Lw', 'Uw', 'Dw', 'U', 'Fw', 'L', 'D']
  if (n === 7) bases.splice(6, 0, '3Rw', '3Lw', '3Uw', '3Dw', '3Fw')
  const turns = bases.flatMap(base => ['', "'", '2'].map(tail => {
    const move = base + tail
    const to = permutation(inverseOf(move))
    return { move, to, from: permutation(move), spins: to[0] < count && to[0] > 0,
      effort: 20 + (/[LD](?!w)/.test(move) ? 2 : 0) + (tail === '2' ? 1 : 0) }
  }))
  return { lines, centers, turns }
}

type Turn = ReturnType<typeof geometry>['turns'][number]
const tables = new Map<Big, ReturnType<typeof geometry>>()

// Find the shortest way to add one piece without disturbing the ones in place.
// Lines grow where the learner sees them, in front or on the right, from the
// middle out, and join another there. Wide turns may spin the top, so follow
// its finished pieces too. A full line goes to a free place beside those.
function join(lines: number[][], turns: Turn[], count: number, anchor: number, whites: number[], done: number[], limit: number) {
  const line = lines[anchor], middle = line.length >> 1
  const has = (i: number) => whites.includes(line[i])
  let from = middle, to = middle
  while (has(from - 1)) from--
  while (has(to + 1)) to++
  const filled = line.flatMap((_, i) => i >= from && i <= to ? [i] : [])
  const full = filled.length === line.length
  const wanted = [from - 1, to + 1].filter(i => line[i] !== undefined)
  const spins = [done]
  for (const { to } of Array(3).fill(turns.find(t => t.move === 'U'))) spins.push(spins.at(-1)!.map(s => to[s]))
  const usable = spins.map(slots => turns.flatMap(turn => {
    if (slots.some(s => turn.to[s] >= count)) return []
    const spin = slots.length ? spins.findIndex(next => next.every(s => slots.some(d => turn.to[d] === s))) : 0
    return [{ turn, spin }]
  }))
  type Place = { at: number, piece: number, spin: number, path: Turn[], over?: boolean }
  const queue: Place[][] = [(full ? [anchor] : whites.filter(s => !filled.some(i => line[i] === s)))
    .map(piece => ({ at: anchor, piece, spin: 0, path: [] }))]
  const seen = new Set<number>()
  for (let cost = 0; cost < queue.length && cost < limit; cost++) for (const { at, piece, spin: now, path, over } of queue[cost] ?? []) {
    if (over) return { path, cost }
    const key = (at * 6 * count + piece) * 4 + now
    if (seen.has(key)) continue
    seen.add(key)
    for (const { turn, spin } of usable[now]) {
      const next = turn.to[at], incoming = turn.to[piece]
      if (filled.some(i => turn.to[lines[at][i]] !== lines[next][i])) continue
      const visible = next >= count && next < 3 * count
      const over = full ? next < count && !lines[next].some(s => spins[spin].includes(s))
        : visible && wanted.some(i => lines[next][i] === incoming)
      // The top is for full lines. Nothing joins out of sight.
      if (!over && ((next < count && at >= count) || (!full && !visible && lines[next].includes(incoming)))) continue
      if (!over && seen.has((next * 6 * count + incoming) * 4 + spin)) continue
      ;(queue[cost + turn.effort] ??= []).push({ at: next, piece: incoming, spin, path: [...path, turn], over })
    }
  }
}

// How far a line is from the middle one, given the piece in its middle.
const distance = (n: Big, s: number) =>
  Math.abs(s % n - (n >> 1)) + Math.abs(Math.floor(s % (n * n) / n) - (n >> 1))
const missing = (n: Big, done: number[]) => done.length < 3 * (n - 2) ? 1 : 2

// Add the lines on top that happen to be complete, next to the finished ones.
function withReady(state: string, n: Big, done: number[]): number[] {
  const { lines } = tables.get(n)!
  const near = missing(n, done)
  const ready = lines.flatMap((line, s) => s < n * n && distance(n, s) === near &&
    line.every(i => state[i] === 'U' && !done.includes(i)) ? line : [])
  return ready.length ? withReady(state, n, [...done, ...ready]) : done
}

function nextLine(state: string, n: Big, done: number[]) {
  const count = n * n
  const { lines, centers, turns } = tables.get(n)!
  const whites = centers.filter(s => state[s] === 'U' && !done.includes(s))
  let limit = Infinity
  function build(anchor: number) {
    let pieces = whites, top = done, effort = 0
    const path: Turn[] = []
    do {
      const add = join(lines, turns, count, anchor, pieces, top, limit - effort)
      if (!add) return
      effort += add.cost
      for (const turn of add.path) {
        path.push(turn)
        anchor = turn.to[anchor]
        pieces = pieces.map(s => turn.to[s])
        top = top.map(s => turn.to[s])
      }
    } while (anchor >= count)
    limit = effort // only a shorter way is of interest now
    return { path, column: lines[anchor], done: [...top, ...lines[anchor]] }
  }
  // Try each remaining line middle, inner lines before outer ones: a wide turn
  // that brings an inner line up takes the outer one along.
  const near = missing(n, done)
  const candidates = whites.filter(s => lines[s] && distance(n, s) === near).flatMap(s => build(s) ?? [])
  return candidates.at(-1)
}

type Goal = 'first' | 'align' | 'pair' | 'gap' | 'extend' | 'finish' | 'upright' | 'position' | 'place' | 'insert'
export type WhiteStep = { column: number[], target: number[], focus: number[], goal: Goal, side: number }

// Trace the chosen whites back from their destination. Mark the pieces
// that move, plus the ones they join when they reach the line.
function describe(n: Big, column: number[], path: Turn[]) {
  const { lines } = tables.get(n)!
  const steps: WhiteStep[] = []
  const middle = column.length >> 1
  const upright = (slots: number[]) => slots[0] % n === slots[1] % n
  let after = column, target = column
  for (const turn of path.slice().reverse()) {
    const before = after.map(s => turn.from[s])
    if (turn.spins) target = target.map(s => turn.from[s])
    const line = lines[after[middle]]
    const joined = before.filter((_, i) => after[i] === line[i])
    const adding = joined.some(s => !lines[before[middle]].includes(s))
    const moved = before.filter((s, i) => s !== after[i])
    const focus = adding ? joined : moved.length ? moved : before
    let goal: Goal = 'align'
    if (!moved.length) goal = 'place'
    else if (after === column) goal = 'insert'
    else if (joined.length === n - 2) {
      if (adding) goal = 'finish'
      else goal = !upright(before) && upright(after) ? 'upright' : 'position'
    } else if (adding) {
      const span = before.indexOf(joined.at(-1)!) - before.indexOf(joined[0]) + 1
      goal = span > joined.length ? 'gap' : joined.length === 2 ? 'pair' : 'extend'
    }
    const side = Math.floor((adding ? after[middle] : focus[0]) / (n * n))
    steps.unshift({ column, target, focus, goal, side })
    after = before
  }
  return steps
}

export function whiteCenter(start: string, n: Big) {
  const first = whiteLine(start, n)
  const moves = first.moves.slice(), states = first.states.slice()
  const column = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + (n >> 1))
  const steps: WhiteStep[] = first.focus.map(focus => ({ column, target: column, focus, goal: 'first', side: 0 }))
  if (!tables.has(n)) tables.set(n, geometry(n))
  let done = column
  for (;;) {
    const state = states.at(-1)!
    done = withReady(state, n, done)
    if (done.length === (n - 2) ** 2) break
    const next = nextLine(state, n, done)
    if (!next) throw Error('No way to extend the white center')
    done = next.done
    steps.push(...describe(n, next.column, next.path))
    for (const { move } of next.path) {
      moves.push(move)
      states.push(turnBig(states.at(-1)!, move))
    }
  }
  const result = turnBig(states.at(-1)!, ...first.rotation.map(inverseOf))
  return { start, n, hold: first.hold, first, steps, moves, states, result }
}

export type WhiteCenter = ReturnType<typeof whiteCenter>
