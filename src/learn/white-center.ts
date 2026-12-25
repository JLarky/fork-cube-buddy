import { inverseOf, traceBig, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { centerOf } from './big-visibility'
import { goes, regrip, slides, topFirst } from './grips'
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
  // White stays on top and any side can be in front. `grip` turns the whole
  // cube from the first hold. Slides bring pieces around and leave the top as
  // it was, so the finished white lines stay whole. The bottom never turns.
  const holds = ['', 'y', 'y2', "y'"].map(g => g ? [g] : [])
  const bases = ['R', 'L', 'Rw', 'Lw', ...(n === 7 ? ['3Rw', '3Lw'] : []), 'U', 'F']
  const units = [...bases.flatMap(base => ['', "'", '2'].map(tail => [base + tail])), ...slides(n, 2)]
  const cost = (move: string) => 20 + (move[0] === 'F' ? 6 : move[0] === 'L' ? 4 : 0) + (move.endsWith('2') ? 1 : 0)
  const turns = holds.map((grip, hold) => {
    const out = goes(n, ...grip)
    return { grip, hold, out, moves: units.map(moves => {
      const path = [...grip, ...moves, ...grip.slice().reverse().map(inverseOf)]
      const to = goes(n, ...path)
      return { moves, hold, to, from: goes(n, ...path.slice().reverse().map(inverseOf)), spins: to[0] < count && to[0] > 0,
        effort: moves.reduce((sum, m) => sum + cost(m), 0) + (moves.length > 1 && moves[0].endsWith('2') ? 6 : 0) }
    }) }
  })
  return { lines, centers, turns }
}

type Hold = ReturnType<typeof geometry>['turns'][number]
type Turn = Hold['moves'][number]
const tables = new Map<Big, ReturnType<typeof geometry>>()

// Find the easiest way to add one piece without disturbing the ones in place.
// Lines grow in front of the learner, from the middle out: the loose piece comes
// to them. How the cube is held is part of the search: two turns of the whole
// cube never follow each other. The top may turn, so follow its finished pieces
// too. A full line stands upright in front and goes up to a free place beside
// those.
function join(n: Big, trail: Turn[], lines: number[][], holds: Hold[], start: number, count: number, anchor: number, whites: number[], done: number[], limit: number) {
  const line = lines[anchor], middle = line.length >> 1
  const has = (i: number) => whites.includes(line[i])
  let from = middle, to = middle
  while (has(from - 1)) from--
  while (has(to + 1)) to++
  const filled = line.flatMap((_, i) => i >= from && i <= to ? [i] : [])
  const full = filled.length === line.length
  const wanted = [from - 1, to + 1].filter(i => line[i] !== undefined)
  const spins = [done]
  for (const { to } of Array(3).fill(holds[0].moves.find(t => t.moves.join() === 'U')!)) spins.push(spins.at(-1)!.map(s => to[s]))
  const usable = holds.map(({ moves }) => spins.map(slots => moves.flatMap(turn => {
    if (slots.some(s => turn.to[s] >= count)) return []
    const spin = slots.length ? spins.findIndex(next => next.every(s => slots.some(d => turn.to[d] === s))) : 0
    return [{ turn, spin }]
  })))
  type Place = { hold: number, regripped?: boolean, at: number, piece: number, spin: number, path: Turn[], over?: boolean }
  const queue: Place[][] = [(full ? [anchor] : whites.filter(s => !filled.some(i => line[i] === s)))
    .map(piece => ({ hold: start, at: anchor, piece, spin: 0, path: [] }))]
  const seen = new Set<number>()
  for (let cost = 0; cost < queue.length && cost < limit; cost++) for (const { hold, regripped, at, piece, spin: now, path, over } of queue[cost] ?? []) {
    if (over) return { path, cost, hold }
    const key = ((at * 6 * count + piece) * 4 + now) * 8 + hold
    if (seen.has(key)) continue
    seen.add(key)
    // Nor do we turn it back after a single turn.
    const [before, last] = [...trail, ...path].slice(-2)
    if (!regripped) for (const other of holds) if (other.hold !== hold && !(last && before.hold === other.hold && last.hold === hold))
      (queue[cost + 50] ??= []).push({ hold: other.hold, regripped: true, at, piece, spin: now, path })
    for (const { turn, spin } of usable[hold][now]) {
      const next = turn.to[at], incoming = turn.to[piece]
      if (filled.some(i => turn.to[lines[at][i]] !== lines[next][i])) continue
      const { out } = holds[hold], inFront = Math.floor(out[next] / count) === 2
      const upright = () => Math.floor(out[at] / count) === 2 && out[lines[at][0]] % n === out[at] % n
      const over = full ? next < count && upright() && !lines[next].some(s => spins[spin].includes(s))
        : inFront && wanted.some(i => lines[next][i] === incoming)
      // The top is for full lines. Nothing joins anywhere but in front.
      if (!over && ((next < count && at >= count) || (!full && !inFront && lines[next].includes(incoming)))) continue
      if (!over && seen.has(((next * 6 * count + incoming) * 4 + spin) * 8 + hold)) continue
      ;(queue[cost + turn.effort + (over && !full && next !== at ? 10 : 0)] ??= []).push({ hold, at: next, piece: incoming, spin, path: [...path, turn], over })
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

function nextLine(state: string, n: Big, done: number[], start: number) {
  const count = n * n
  const { lines, centers, turns } = tables.get(n)!
  const whites = centers.filter(s => state[s] === 'U' && !done.includes(s))
  let limit = Infinity
  function build(anchor: number) {
    let pieces = whites, top = done, effort = 0, hold = start
    const path: Turn[] = []
    do {
      const add = join(n, path, lines, turns, hold, count, anchor, pieces, top, limit - effort)
      if (!add) return
      effort += add.cost
      hold = add.hold
      for (const turn of add.path) {
        path.push(turn)
        anchor = turn.to[anchor]
        pieces = pieces.map(s => turn.to[s])
        top = top.map(s => turn.to[s])
      }
    } while (anchor >= count)
    limit = effort // only a shorter way is of interest now
    return { path, hold, column: lines[anchor], done: [...top, ...lines[anchor]] }
  }
  // Try each remaining line middle, inner lines before outer ones: a wide turn
  // that brings an inner line up takes the outer one along.
  const near = missing(n, done)
  const candidates = whites.filter(s => lines[s] && distance(n, s) === near).flatMap(s => build(s) ?? [])
  return candidates.at(-1)
}

type Goal = 'first' | 'align' | 'pair' | 'gap' | 'extend' | 'finish' | 'upright' | 'position' | 'place' | 'insert'
export type WhiteStep = {
  column: number[], target: number[], focus: number[], goal: Goal | 'grip', side: number
  part: number // which line
  first?: number // turn of the first line
  slide?: 1 | 2 // the two turns of a slide
  pieces?: number[] // all pieces of the line, where it begins
}

// Trace the chosen whites back from their destination. Mark the pieces
// that move, plus the ones they join when they reach the line. The search
// keeps white on top: `out` leads from there to how the cube is held.
function describe(n: Big, column: number[], path: Turn[], part: number) {
  const { lines, turns } = tables.get(n)!
  const count = n * n
  const steps: WhiteStep[] = []
  const middle = column.length >> 1
  const upright = (slots: number[]) => slots[0] % n === slots[1] % n
  let after = column, target = column
  for (const turn of path.slice().reverse()) {
    const { out } = turns[turn.hold]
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
    const held = (slots: number[]) => slots.map(s => out[s]), place = held(target)
    steps.unshift({
      column: place, target: place, focus: held(focus), goal, part, pieces: held(before),
      side: Math.floor(out[adding ? after[middle] : focus[0]] / count),
    })
    after = before
  }
  return steps
}

export function whiteCenter(start: string, n: Big) {
  const first = whiteLine(start, n)
  const moves = first.moves.slice(), states = first.states.slice()
  const column = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + (n >> 1))
  const steps: WhiteStep[] = first.moves.map((move, i) => ({
    slide: first.slides[i],
    column, target: column, focus: first.focus[i], goal: move[0] === 'y' ? 'grip' : 'first', side: 0,
    part: 1, first: i, pieces: i ? undefined : first.marks[0],
  }))
  if (!tables.has(n)) tables.set(n, geometry(n))
  const { turns } = tables.get(n)!
  let done = column, hold = 0
  let frame = states.at(-1)! // the same cube, always with white on top
  for (;;) {
    done = withReady(frame, n, done)
    if (done.length === (n - 2) ** 2) break
    const next = nextLine(frame, n, done, hold)
    if (!next) throw Error('No way to extend the white center')
    const part = done.length / (n - 2) + 1
    done = next.done
    const path = topFirst(next.path, (a, b) => a.hold === b.hold)
    const told = describe(n, next.column, path, part)
    for (const [i, turn] of path.entries()) {
      const { pieces, ...rest } = told[i], step: WhiteStep = rest
      if (turn.hold !== hold) {
        const now = states.at(-1)!, then = turnBig(frame, ...turns[turn.hold].grip)
        const grip = regrip(now, centerOf(then, 'U'), centerOf(then, 'F'))
        hold = turn.hold
        // The first screen already turns the whole cube: go straight there.
        if (!moves.length) {
          states[0] = then
          step.pieces = pieces
        } else {
          moves.push(grip.join(' '))
          states.push(then)
          const back = goes(n, ...grip.slice().reverse().map(inverseOf))
          const at = (slots: number[]) => slots.map(s => back[s])
          steps.push({ ...step, focus: at(step.focus), goal: 'grip', pieces: i ? undefined : at(pieces!) })
        }
      } else if (!i) step.pieces = pieces
      frame = turnBig(frame, ...turns[hold].grip, ...turn.moves, ...turns[hold].grip.slice().reverse().map(inverseOf))
      moves.push(...turn.moves)
      states.push(...traceBig(states.at(-1)!, turn.moves).slice(1))
      if (turn.moves.length === 1) steps.push(step)
      else {
        // Only mark what comes along, not the line it goes to.
        const [over, net] = [goes(n, turn.moves[0]), goes(n, ...turn.moves)], focus = step.focus.filter(s => net[s] !== s)
        steps.push({ ...step, focus, slide: 1 }, { ...step, focus: focus.map(s => over[s]), slide: 2, pieces: undefined })
      }
    }
  }
  // Slides may have carried the middles around.
  const now = states.at(-1)!, result = turnBig(now, ...regrip(now, 'U', 'F'))
  return { start, n, hold: centerOf(states[0], 'U') + centerOf(states[0], 'F'), first, steps, moves, states, result }
}

export type WhiteCenter = ReturnType<typeof whiteCenter>
