import { inverseOf, traceBig, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { centerOf } from './big-visibility'
import { direct, ends } from './direct'
import { goes, regrip, slides, tops } from './grips'
import { fewest, join, joinTurns } from './joins'
import { sliced, type Slices } from './slices'
import { firstLines, whiteLine, type WhiteLine } from './white-line'

// What we do in one go: a turn of some layers, a slide, a trick that opens some
// layers, turns a side and closes them again, or a turn of the whole cube.
type Unit = { moves: string[], to: Uint16Array, from: Uint16Array, mid?: Uint16Array, effort: number, grip: boolean, rigid: Uint8Array }

// The easiest turns are those of the right hand and its index finger: the right
// side and the top. The front is slower, and the left much more so: a top slide and a
// right turn usually do the same. Half turns are a bit harder.
const extra: Record<string, number> = { U: 0, R: 0, F: 20, L: 35 }
const cost = (move: string) => move[0] === 'y' ? 50 : 20 + extra[move.replace(/^\d/, '')[0]] + (move.endsWith('2') ? 4 : 0)
const tails = ['', "'", '2']

// The middle piece of a side line tells us where all its other slots
// are. A turn that moves that piece carries the entire line with it.
// A turn across the line can fill one or more of its gaps.
function* geometry(n: Big): Slices<Geometry> {
  const count = n * n, half = n >> 1
  const lines: number[][] = []
  const centers: number[] = []
  for (const [i, face] of [...faces].entries()) {
    const rotate = goes(n, inverseOf(face))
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
  // White stays on top and any side can be in front. Slides bring pieces around
  // and leave the top as it was, so the finished white lines stay whole. The
  // bottom never turns. Tricks with the front bring the top down to it first.
  const wide = ['Rw', 'Lw', '3Rw', '3Lw', ...(n === 7 ? ['4Rw', '4Lw'] : [])]
  const tricks = wide.flatMap(base => tails.flatMap(tail => ['U', 'F'].flatMap(side =>
    side === 'F' && tail !== (base.endsWith('Rw') ? "'" : '') ? [] : tails.map(by => [base + tail, side + by, inverseOf(base + tail)]))))
  const bases = ['R', 'L', 'Rw', 'Lw', ...(n === 7 ? ['3Rw', '3Lw'] : []), 'U', 'F', 'y', ...tops(n)]
  const units: Unit[] = []
  for (const moves of [...bases.flatMap(base => tails.map(tail => [base + tail])), ...slides(n, n), ...tricks]) {
    yield
    const to = goes(n, ...moves), rigid = new Uint8Array(6 * count)
    // Which parts of a line go along with its middle piece.
    lines.forEach((line, s) => line.forEach((slot, i) => { if (to[slot] === lines[to[s]][i]) rigid[s] |= 1 << i }))
    units.push({
      moves, to, rigid, from: goes(n, ...moves.slice().reverse().map(inverseOf)), grip: moves[0][0] === 'y',
      mid: moves.length > 2 && moves[1][0] === 'F' ? goes(n, ...moves.slice(0, 2)) : undefined,
      effort: moves.reduce((sum, m) => sum + cost(m), 0) + (moves.length === 2 && moves[0].endsWith('2') ? 6 : 0) + (moves.length === 1 && /Uw/.test(moves[0]) ? 1 : 0),
    })
  }
  return { lines, centers, units, stages: new Map<string, ReturnType<typeof stage>>() }
}
type Geometry = { lines: number[][], centers: number[], units: Unit[], stages: Map<string, ReturnType<typeof stage>> }
const known = new Map<Big, ReturnType<typeof sliced<Geometry>>>()
function geometries(n: Big) {
  if (!known.has(n)) known.set(n, sliced(() => geometry(n)))
  return known.get(n)!
}
const tables = { get: (n: Big) => geometries(n).value }

// How far two places in one row or column are from each other.
function apart(n: number, a: number, b: number) {
  const across = Math.abs(a - b)
  return Math.floor(a / n) === Math.floor(b / n) ? across
    : across % n === 0 && Math.floor(a / n / n) === Math.floor(b / n / n) ? across / n : Infinity
}

// The easiest ways to add one piece to a line without disturbing the ones in
// place, for the finished lines `done` on top and `from`…`to` of the new line.
// Lines grow in front of the learner, from the middle out: the loose piece comes
// to them. Or a trick brings the top down to the front, where the pieces meet.
// The top may turn, so follow its finished pieces too. A full line stands upright
// and goes up to a free place beside those.
function stage(n: Big, done: number[], near: number) {
  const { lines, units, centers } = tables.get(n)
  const count = n * n, middle = (n - 2) >> 1
  const top = goes(n, 'U')
  const spins = [done]
  while (spins.length < 4) spins.push(spins.at(-1)!.map(s => top[s]))
  const taken = spins.map(slots => new Set(slots))
  const spinOf = (slots: number[]) => taken.findIndex(set => slots.every(s => set.has(s)))
  // From the way the top lies now to the way it lies then.
  const usable = spins.map((slots, now) => spinOf(slots) !== now ? [] : units.flatMap(unit => {
    const spin = spinOf(slots.map(s => unit.to[s]))
    return spin < 0 || (unit.moves.length === 3 && spin !== now) ? [] : [{ unit, spin }]
  }))
  const before = spins.map((_, spin) => usable.flatMap((list, now) => list.flatMap(u => u.spin === spin ? [{ unit: u.unit, now }] : [])))
  const inFront = (s: number) => Math.floor(s / count) === 2
  const anchors = centers.filter(s => lines[s])
  const orbit = (s: number) => { // everywhere this piece can go
    const list = [s]
    for (const at of list) for (const { to, moves } of units) if (moves.length === 1 && !list.includes(to[at])) list.push(to[at])
    return list
  }
  const homes = orbit(middle * n + n + middle + 1 + near)
  const width = centers.length, index = new Uint8Array(6 * count), home = new Uint8Array(6 * count)
  centers.forEach((s, i) => { index[s] = i })
  homes.forEach((s, i) => { home[s] = i })
  const id = (at: number, piece: number, spin: number) => (home[at] * width + index[piece]) * 4 + spin

  // `added`: the next part of the line, or none to lift the whole line.
  function search(from: number, to: number, added?: number) {
    let mask = 0
    for (let i = from; i <= to; i++) mask |= 1 << i
    const effort = new Uint16Array(homes.length * width * 4).fill(65535)
    const action = new Uint8Array(effort.length), last = new Uint8Array(effort.length) // the unit to do, and if it's the last one
    const queue: number[][] = []
    const reach = (key: number, cost: number, unit: Unit, final = 0) => {
      if (cost >= effort[key]) return
      effort[key] = cost
      action[key] = units.indexOf(unit)
      last[key] = final
      ;(queue[cost] ??= []).push(key)
    }
    for (const [now, list] of usable.entries()) for (const { unit, spin } of list) for (const at of homes) {
      if (unit.grip || (unit.rigid[at] & mask) !== mask) continue
      const next = unit.to[at]
      if (added === undefined) {
        // One turn also brings it up from the bottom or the back, if it's there,
        // but we see it better in front.
        const upright = (inFront(at) || unit.moves.length === 1) && lines[at][0] % n === at % n
        if (next < count && upright && !lines[next].some(s => taken[spin].has(s))) reach(id(at, at, now), unit.effort + (inFront(at) ? 0 : 10), unit, 1)
        continue
      }
      const piece = unit.from[lines[next][added]]
      if (lines[at][added] === piece) continue // was there before
      // With the layers down, pieces may meet in front and go up again.
      const { mid } = unit
      const meet = at < count && next < count && mid && inFront(mid[at]) && apart(n, mid[at], mid[piece]) === Math.abs(added - middle)
      if (inFront(next) || meet) reach(id(at, piece, now), unit.effort + (next !== at && !meet ? 10 : 0), unit, 1)
    }
    for (let cost = 0; cost < queue.length; cost++) for (const key of queue[cost] ?? []) {
      if (effort[key] !== cost) continue
      const spin = key & 3, piece = centers[(key >> 2) % width], at = homes[Math.floor((key >> 2) / width)]
      // Whole-cube turns stand alone.
      const gripped = units[action[key]].grip
      for (const { unit, now } of before[spin]) {
        if (gripped && unit.grip) continue
        const from = unit.from[at], loose = unit.from[piece]
        if ((unit.rigid[from] & mask) !== mask) continue
        // The top is for full lines. Nothing joins anywhere but in front.
        if (at < count && from >= count) continue
        if (added !== undefined && !inFront(at) && lines[at].includes(piece)) continue
        reach(id(from, loose, now), cost + unit.effort, unit)
      }
    }
    return { effort, action, last }
  }
  const known = new Map<string, ReturnType<typeof search>>()
  function look(from: number, to: number, added?: number) {
    const key = [from, to, added].join()
    if (!known.has(key)) known.set(key, search(from, to, added))
    return known.get(key)!
  }
  return { id, look, spinOf }
}

// How far a line is from the middle one, given the piece in its middle.
const distance = (n: Big, s: number) =>
  Math.abs(s % n - (n >> 1)) + Math.abs(Math.floor(s % (n * n) / n) - (n >> 1))
// Inner lines come before outer ones, if we may choose.
const missing = (n: Big, done: number[]) => {
  const { lines } = tables.get(n)
  return done.filter(s => lines[s] && distance(n, s) === 1 && lines[s].every(i => done.includes(i))).length < 2 ? 1 : 2
}

// Add the lines on top that happen to be complete, next to the finished ones.
function withReady(whites: number[], n: Big, done: number[]): number[] {
  const { lines } = tables.get(n)
  const ready = lines.flatMap((line, s) => s < n * n &&
    line.every(i => whites.includes(i) && !done.includes(i)) ? line : [])
  return [...done, ...ready]
}

// A line on its way: where its middle piece, the other loose whites and the
// finished lines are.
type Part = { anchor: number, pieces: number[], top: number[], effort: number, path: Unit[] }
const WIDTH = 20, WAYS = 5, ENDS = 10 // for every length of a line, piece and finished line
const undone = (path: Unit[]) => path.some((u, i) => i > 1 && u.grip && u.moves[0] === inverseOf(path[i - 2].moves[0]))

// Finished lines that lie another way are the same table.
const lying = (n: Big, done: number[]) =>
  ['', 'U', 'U2', "U'"].map(m => done.map(s => m ? goes(n, m)[s] : s).sort((a, b) => a - b).join()).sort()[0]

// Everything the search will need for almost any cube, one after the other.
export function* prepareWhite(n: Big) {
  yield geometries(n)
  yield firstLines(n)
  yield ends(n, cost)
  const { stages } = tables.get(n), column = (c: number) => Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + c)
  const half = n >> 1, done = column(half)
  for (const c of [half + 1, half - 1, ...n === 7 ? [half + 2, half - 2] : []]) {
    const now = lying(n, done), near = missing(n, done)
    if (!stages.has(now)) stages.set(now, stage(n, now.split(',').map(Number), near))
    const { look } = stages.get(now)!, middle = (n - 2) >> 1
    for (let from = middle; from >= 0; from--) for (let to = middle; to < n - 2; to++) {
      const parts = [from - 1, to + 1].filter(i => i >= 0 && i < n - 2)
      for (const i of parts.length ? parts : [undefined]) yield { step: () => !!look(from, to, i) }
    }
    done.push(...column(c))
  }
}

// All good ways to make the next line, the easiest first. For every length of
// the line, go on with the easiest few ways to get there.
function nextLine(whites: number[], n: Big, done: number[], trail: string[]) {
  const count = n * n, middle = (n - 2) >> 1
  const { lines, units, stages } = tables.get(n)
  const now = lying(n, done)
  const near = missing(n, done)
  const { id, look, spinOf } = stages.get(now) ?? stages.set(now, stage(n, now.split(',').map(Number), near)).get(now)!
  const span = ({ anchor, pieces }: Part) => {
    let from = middle, to = middle
    while (pieces.includes(lines[anchor][from - 1])) from--
    while (pieces.includes(lines[anchor][to + 1])) to++
    return { from, to, size: to - from + 1 }
  }
  const levels: Part[][] = Array.from({ length: n - 1 }, () => [])
  const add = (part: Part) => levels[span(part).size].push(part)
  for (const anchor of whites) if (lines[anchor] && distance(n, anchor) === near) add({ anchor, pieces: whites, top: done, effort: 0, path: [] })
  const ready: Part[] = []
  for (const [size, parts] of levels.entries()) {
    const seen = new Set<string>()
    for (const part of parts.sort((a, b) => a.effort - b.effort)) {
      const { anchor, pieces, top, effort, path } = part
      const key = [anchor, ...pieces.slice().sort((a, b) => a - b)].join()
      if (seen.has(key)) continue
      seen.add(key)
      if (seen.size > WIDTH || effort >= (ready[ENDS - 1]?.effort ?? Infinity)) break
      const follow = (first: number, table: ReturnType<typeof look>, more: number) => {
        const next: Part = { anchor, pieces, top, effort: effort + more, path: path.slice() }
        let piece = first
        for (let going = true; going;) {
          const key = id(next.anchor, piece, spinOf(next.top)), unit = units[table.action[key]]
          going = !table.last[key]
          const move = (s: number) => unit.to[s]
          next.anchor = move(next.anchor)
          next.pieces = next.pieces.map(move)
          next.top = next.top.map(move)
          next.path.push(unit)
          piece = move(piece)
        }
        if (undone(next.path)) next.effort += 40
        next.effort -= join(path.length ? path.at(-1)!.moves : trail, next.path.slice(path.length).flatMap(u => u.moves), cost).saved
        return next
      }
      if (size === n - 2) {
        const table = anchor < count ? undefined : look(0, size - 1)
        ready.push(table ? follow(anchor, table, table.effort[id(anchor, anchor, spinOf(top))]) : part)
        ready.sort((a, b) => a.effort - b.effort)
        continue
      }
      const { from, to } = span(part)
      const options = [from - 1, to + 1].flatMap(i => {
        if (lines[anchor][i] === undefined) return []
        const table = look(from, to, i)
        return pieces.flatMap(s => {
          const cost = table.effort[id(anchor, s, spinOf(top))]
          return cost === 65535 ? [] : [{ s, table, cost }]
        })
      }).sort((a, b) => a.cost - b.cost).slice(0, WAYS)
      for (const { s, table, cost } of options) add(follow(s, table, cost))
    }
  }
  return ready.slice(0, ENDS).map(({ anchor, ...rest }) => ({ ...rest, column: lines[anchor], done: [...rest.top, ...lines[anchor]] }))
}

// Two turns that became one: the end of a trick and the start of another, maybe
// for the next line, or only one of these and a turn beside it. `both`: a line went up with this turn,
// since the turn before had cancelled out.
export type Joins = 'tricks' | 'lines' | 'close' | 'open' | 'both'
type Goal = 'first' | 'align' | 'pair' | 'gap' | 'extend' | 'finish' | 'upright' | 'position' | 'place' | 'insert'
export type WhiteStep = {
  column: number[], target: number[], focus: number[], goal: Goal | 'grip' | 'switch' | 'direct', side: number
  part: number // which line
  first?: number // turn of the first line
  slide?: 1 | 2 // the two turns of a slide
  trick?: 1 | 2 | 3 // open some layers, turn a side, close them again
  joins?: Joins
  pieces?: number[] // all pieces of the line, where it begins
  left?: number // turns to the end, on a short way that isn't line by line
}

// Trace the chosen whites back from their destination. Mark the pieces
// that move, plus the ones they join when they reach the line.
function describe(n: Big, column: number[], path: Unit[], part: number) {
  const { lines } = tables.get(n)
  const count = n * n
  const steps: WhiteStep[] = []
  const middle = column.length >> 1
  const upright = (slots: number[]) => slots[0] % n === slots[1] % n
  let after = column, target = column
  for (const unit of path.slice().reverse()) {
    const before = after.map(s => unit.from[s])
    if (unit.moves.length === 1 && /^(\d?U|y)/.test(unit.moves[0])) target = target.map(s => unit.from[s])
    const line = lines[after[middle]]
    const joined = before.filter((_, i) => after[i] === line[i])
    const adding = joined.some(s => !lines[before[middle]].includes(s))
    const moved = before.filter((s, i) => s !== after[i])
    const focus = adding ? joined : moved.length ? moved : before
    let goal: WhiteStep['goal'] = 'align'
    if (unit.grip) goal = 'grip'
    else if (!moved.length) goal = 'place'
    else if (joined.length === n - 2) {
      if (adding) goal = 'finish'
      else goal = after === column ? 'insert' : !upright(before) && upright(after) ? 'upright' : 'position'
    } else if (adding) {
      const span = before.indexOf(joined.at(-1)!) - before.indexOf(joined[0]) + 1
      goal = span > joined.length ? 'gap' : joined.length === 2 ? 'pair' : 'extend'
    }
    steps.unshift({ column: target, target, focus, goal, part, pieces: before, side: Math.floor((adding ? after[middle] : focus[0]) / count) })
    after = before
  }
  return steps
}

// The best ways to make the next line can leave more or less work for the lines
// after it, so look at a few of them.
type Lines = { trail: string[], whites: number[], done: number[], effort: number, lines: { path: Unit[], column: number[], part: number }[] }
function allLines(whites: number[], n: Big, column: number[], trail: string[]) {
  const levels: Lines[][] = Array.from({ length: n - 1 }, () => [])
  const add = (plan: Lines) => {
    const done = withReady(plan.whites, n, plan.done)
    levels[done.length / (n - 2)].push({ ...plan, done })
  }
  add({ trail, whites, done: column, effort: 0, lines: [] })
  for (const [part, plans] of levels.slice(0, -1).entries()) for (const plan of plans.sort((a, b) => a.effort - b.effort).slice(0, WIDTH)) {
    const { trail, whites, done, effort, lines } = plan
    for (const next of nextLine(whites.filter(s => !done.includes(s)), n, done, trail))
      add({ trail: next.path.at(-1)?.moves ?? trail, whites: [...next.pieces, ...next.top], done: next.done, effort: effort + next.effort, lines: [...lines, { ...next, part: part + 1 }] })
  }
  const [best] = levels.at(-1)!.sort((a, b) => a.effort - b.effort)
  return best
}

// Lines that are finished already, along one way of the top and along the other.
// Only with the one through the middle: without it, no trick can add that one and
// leave the others alone. (Those usually survive, or come back with a turn or two.)
function finished(whites: number[], n: Big) {
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1), half = n >> 1
  const sets = [0, 1].map(way => inner.map(c => inner.map(r => way ? c * n + r : r * n + c)).filter(line => line.every(s => whites.includes(s))))
    .filter(set => set.length > 1 && set.some(line => line.includes(half * n + half)))
  const most = Math.max(...sets.map(set => set.length))
  return sets.filter(set => set.length === most).map(set => set.flat())
}

type Begin = { first: WhiteLine, steps: WhiteStep[], lines: Lines['lines'], effort: number }

function byLines(start: string, n: Big): Begin {
  const first = whiteLine(start, n)
  const column = Array.from({ length: n - 2 }, (_, i) => (i + 1) * n + (n >> 1))
  const { centers } = tables.get(n)
  const whitesOf = (state: string) => centers.filter(s => state[s] === 'U')
  const steps: WhiteStep[] = first.moves.map((move, i) => ({
    slide: first.slides[i],
    column, target: column, focus: first.focus[i], goal: move[0] === 'y' ? 'grip' : 'first', side: 0,
    part: 1, first: i, pieces: i ? undefined : first.marks[0],
  }))
  // Lines that are there stay. One of them may only go if that saves a few turns.
  const kept = finished(whitesOf(start), n).flatMap((done): Begin[] => {
    const rest = allLines(whitesOf(start), n, done, [])
    return rest ? [{ first: { ...first, moves: [], slides: [], focus: [], marks: [[]], states: [start] }, steps: [], ...rest }] : []
  })
  const rest = allLines(whitesOf(first.states.at(-1)!), n, column, first.moves.slice(-1))
  const effort = first.moves.reduce((sum, m) => sum + cost(m), 0) + (rest?.effort ?? Infinity)
  const [best] = kept.sort((a, b) => a.effort - b.effort)
  if (best && best.effort < effort + 60) return best
  if (!rest) throw Error('No way to extend the white center')
  return { first, steps, lines: rest.lines, effort }
}

// Only a few turns are missing.
function directly(start: string, n: Big, limit: number) {
  const way = direct(start, n, [[], ['y'], ["y'"], ['y2']], cost)
  if (!way || way.cost + 10 > limit) return
  const { centers } = tables.get(n), inner = centers.filter(s => s < n * n)
  const states = traceBig(turnBig(start, ...way.grip), way.moves)
  const steps = way.moves.map((move, i): WhiteStep => {
    const whites = centers.filter(s => states[i][s] === 'U'), to = goes(n, move)
    const target = inner.filter(s => states[i][s] !== 'U'), moving = whites.filter(s => to[s] !== s)
    return { goal: 'direct', part: n - 2, side: 0, column: target, target, focus: moving.length ? moving : whites, left: way.moves.length - i }
  })
  return { moves: way.moves, states, steps }
}

export function whiteCenter(start: string, n: Big) {
  const { first, steps, lines, effort } = byLines(start, n)
  const moves = first.moves.slice(), states = first.states.slice()
  const plan = directly(start, n, effort) ?? joinTurns(n, follow(n, lines, moves, states, steps))
  // Turns of the top may have carried the middles around.
  const now = plan.states.at(-1)!, result = turnBig(now, ...regrip(now, 'U', 'F'))
  return { start, n, hold: centerOf(plan.states[0], 'U') + centerOf(plan.states[0], 'F'), first, ...plan, result }
}

function follow(n: Big, lines: Lines['lines'], moves: string[], states: string[], steps: WhiteStep[]) {
  for (const next of lines) {
    // Pieces still have to meet in front.
    const beside = (path: Unit[]) => describe(n, next.column, path, next.part).filter(s => ['pair', 'gap', 'extend', 'finish'].includes(s.goal) && s.side !== 2).length
    const most = beside(next.path), path = fewest(next.path, moves.slice(-3), path => beside(path) <= most)
    let begins = true
    for (const [i, { pieces, ...step }] of describe(n, next.column, path, next.part).entries()) {
      const unit = path[i], now = states.at(-1)!, about = begins ? { ...step, pieces } : step
      // The first screen already turns the whole cube: go straight there.
      if (unit.grip && !moves.length) {
        states[0] = turnBig(now, ...unit.moves)
        continue
      }
      begins = false
      moves.push(...unit.moves)
      states.push(...traceBig(now, unit.moves).slice(1))
      // The layers over, back, or open: follow the pieces that come along.
      let focus = unit.moves.length > 1 ? step.focus.filter(s => unit.to[s] !== s) : step.focus
      if (!focus.length) focus = step.focus
      for (const [k, move] of unit.moves.entries()) {
        steps.push({ ...k ? step : about, focus, slide: unit.moves.length === 2 ? k ? 2 : 1 : undefined, trick: unit.moves.length === 3 ? k + 1 as 1 | 2 | 3 : undefined })
        focus = focus.map(s => goes(n, move)[s])
      }
    }
  }
  return { moves, states, steps }
}

export type WhiteCenter = ReturnType<typeof whiteCenter>
