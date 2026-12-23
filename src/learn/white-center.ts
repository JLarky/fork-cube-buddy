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
  // Leave U alone. Slide rows between sides, or turn a vertical
  // slice through a column that's still open on top.
  const bases = ['F', 'R', 'L', 'D', 'B', 'Rw', 'Lw', '2U', 'Dw', '2D']
  if (n === 7) bases.push('3R', '3L', '3U', '3Dw', '3D')
  const turns = bases.flatMap(base => ['', "'", '2'].map(tail => {
    const move = base + tail
    return { move, to: permutation(inverseOf(move)), from: permutation(move) }
  }))
  return { lines, centers, turns }
}

type Turn = ReturnType<typeof geometry>['turns'][number]
const tables = new Map<Big, ReturnType<typeof geometry>>()

// Find the shortest way to add one piece without disturbing the ones
// in place. Only track the line's middle and the incoming piece. When
// the line is full, just follow its middle to an open column on U.
function join(lines: number[][], turns: Turn[], count: number, anchor: number, whites: number[]) {
  const line = lines[anchor]
  const filled = line.flatMap((s, i) => whites.includes(s) ? [i] : [])
  const full = filled.length === line.length
  const queue = (full ? [anchor] : whites.filter(s => !line.includes(s)))
    .map(piece => ({ at: anchor, piece, path: [] as Turn[] }))
  const seen = new Set<number>()
  for (const { at, piece, path } of queue) {
    for (const turn of turns) {
      const next = turn.to[at], incoming = turn.to[piece]
      if (next === at && incoming === piece) continue
      if (next < count && !full) continue
      if (filled.some(i => turn.to[lines[at][i]] !== lines[next][i])) continue
      if (full ? next < count : lines[next].includes(incoming)) return [...path, turn]
      const key = next * 6 * count + incoming
      if (seen.has(key)) continue
      seen.add(key)
      queue.push({ at: next, piece: incoming, path: [...path, turn] })
    }
  }
  throw Error('No way to extend the white line')
}

function nextLine(state: string, n: Big) {
  const count = n * n
  const { lines, centers, turns } = tables.get(n)!
  const whites = centers.filter(s => state[s] === 'U' && (s >= count || s % n !== (n >> 1)))
  const complete = whites.filter(s => s < count && lines[s] && lines[s].every(i => state[i] === 'U'))
  const available = turns.filter(m => complete.every(s => m.to[s] === s))
  function build(anchor: number) {
    let pieces = whites
    const path: Turn[] = []
    do {
      const add = join(lines, available, count, anchor, pieces)
      for (const turn of add) {
        path.push(turn)
        anchor = turn.to[anchor]
        pieces = pieces.map(s => turn.to[s])
      }
    } while (anchor >= count)
    return { path, column: lines[anchor] }
  }
  // Try each remaining line middle. On the 7×7 this lets an almost
  // complete outer line go in before an inner one, or vice versa.
  const candidates = whites.filter(s => lines[s] && !complete.includes(s)).map(build)
  return candidates.sort((a, b) => a.path.length - b.path.length)[0]
}

type Goal = 'first' | 'align' | 'pair' | 'gap' | 'extend' | 'finish' | 'upright' | 'position' | 'insert'
export type WhiteStep = { column: number[], focus: number[], goal: Goal, side: number }

// Trace the chosen whites back from their destination. Mark the pieces
// that move, plus the ones they join when they reach the line.
function describe(n: Big, column: number[], path: Turn[]) {
  const { lines } = tables.get(n)!
  const steps: WhiteStep[] = []
  const middle = column.length >> 1
  const upright = (slots: number[]) => slots[0] % n === slots[1] % n
  let after = column
  for (const turn of path.slice().reverse()) {
    const before = after.map(s => turn.from[s])
    const line = lines[after[middle]]
    const joined = before.filter((_, i) => after[i] === line[i])
    const adding = joined.some(s => !lines[before[middle]].includes(s))
    const focus = adding ? joined : before.filter((s, i) => s !== after[i])
    let goal: Goal = 'align'
    if (after === column) goal = 'insert'
    else if (joined.length === n - 2) {
      if (adding) goal = 'finish'
      else goal = !upright(before) && upright(after) ? 'upright' : 'position'
    } else if (adding) {
      const span = before.indexOf(joined.at(-1)!) - before.indexOf(joined[0]) + 1
      goal = span > joined.length ? 'gap' : joined.length === 2 ? 'pair' : 'extend'
    }
    const side = Math.floor((adding ? after[middle] : focus[0]) / (n * n))
    steps.unshift({ column, focus, goal, side })
    after = before
  }
  return steps
}

export function whiteCenter(start: string, n: Big) {
  const first = whiteLine(start, n)
  const moves = first.moves.slice(), states = first.states.slice()
  const column = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + (n >> 1))
  const steps: WhiteStep[] = first.focus.map(focus => ({ column, focus, goal: 'first', side: 0 }))
  if (!tables.has(n)) tables.set(n, geometry(n))
  for (;;) {
    const next = nextLine(states.at(-1)!, n)
    if (!next) break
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
