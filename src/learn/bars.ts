import { inverseOf, turnBig } from '../big-moves'
import type { Big } from '../size'
import { goes, tops } from './grips'
import { sliced, type Slices } from './slices'

const tails = ['', "'", '2']
const turns = (base: string) => tails.map(t => base + t)
const layers = (m: string) => m.replace(/['2]$/, '')
// A new hold in the middle of a bar has to save about three turns.
export function effort(m: string) {
  return (/^[xy]/.test(m) ? 28 : m.includes('L') ? 27 : m[0] === 'F' ? 15 : 10) + (m.endsWith('2') ? 4 : 0)
}
type Round = {
  moves: string[], to: Uint16Array, from: Uint16Array, near: Uint8Array, bad: Uint8Array, cost: number, first: string, last: string,
  grip: boolean, insert: Uint16Array[]
}

// Work backwards from the places in ONE bar. Two neighboring pieces of it
// may meet only where both are visible. Check each turn, even inside a trick:
// a piece can join on the way over and be carried back by the closing turn.
function* geometry(n: Big, front: boolean): Slices<Geometry> {
  const count = n * n, half = n >> 1
  const inner = Array.from({ length: n - 2 }, (_, i) => i + 1)
  const face = (s: number) => Math.floor(s / count)
  const slots = Array.from({ length: 6 }, (_, f) => inner.flatMap(r => inner.map(c => f * count + r * n + c)))
  // Number only the center pieces: smaller tables are much faster.
  const centers = slots.flat(), size = centers.length, short = new Uint8Array(6 * count)
  centers.forEach((s, i) => { short[s] = i })
  const home = front ? 2 : 0
  const column = (c: number) => inner.map(r => home * count + r * n + c)
  const spin = goes(n, front ? 'F' : 'U')
  const bars = inner.map(column)
  const sets = [bars, bars.map(line => line.map(s => spin[s]))]
  const rounds: Round[] = []
  const singles = front ? ['U', 'F', 'x'] : ['U', 'R', 'F', 'y', ...tops(n)]
  const paths = singles.flatMap(base => turns(base).map(m => [m]))
  for (const hand of 'RL') for (let depth = 2; depth <= (hand === 'R' ? n - 2 : half + 1); depth++) {
    const base = (depth === 2 ? '' : depth) + hand + 'w'
    if (depth <= half) paths.push(...turns(base).map(m => [m]))
    for (const open of turns(base)) for (const side of 'UF') {
      for (const twist of turns(side)) paths.push([open, twist, inverseOf(open)])
    }
  }
  if (n === 7) for (const side of 'UF') for (const by of tails) for (const open of ['3Rw', "3Rw'", '3Lw', "3Lw'"]) {
    const thin = open.slice(1)
    paths.push([open, inverseOf(thin), side + by, thin, inverseOf(open)])
  }
  // With only opposite centers unfinished, share a visible side between
  // them: one half comes from each direction. Turn it, put both back.
  const wide = (depth: number, hand: string) => (depth === 2 ? '' : depth) + hand + 'w'
  for (const face of 'UF') for (let k = 2; k < n - 1; k++) {
    const by = face === 'U' ? "'" : ''
    const a = wide(k, 'R') + by, b = wide(n - k, 'L') + by
    for (const m of turns(face)) for (const [x, y] of [[a, b], [b, a]])
      paths.push([x, y, m, inverseOf(y), inverseOf(x)])
  }
  for (const moves of paths) {
    yield
    const from = goes(n, ...moves.slice().reverse().map(inverseOf))
    const bad = new Uint8Array(size * size)
    const insert: Uint16Array[] = []
    let suffix = goes(n), prior = goes(n)
    for (const m of moves.slice().reverse()) {
      const prev = goes(n, inverseOf(m))
      for (const a of centers) for (const b of [a + 1, a + n]) {
        if (b % n === n - 1 || b % count >= count - n) continue
        const x = prev[a], y = prev[b]
        if ([1, n].includes(Math.abs(x - y))) continue
        if (face(a) >= 3 || face(x) >= 3 || face(y) >= 3) {
          bad[short[suffix[a]] * size + short[suffix[b]]] = bad[short[suffix[b]] * size + short[suffix[a]]] = 1
        }
      }
      prior = Uint16Array.from(prior, s => prev[s])
      if (/[RL]w/.test(m) && !m.endsWith('2')) insert.push(prior)
      const next = goes(n, m)
      suffix = Uint16Array.from(next, s => suffix[s])
    }
    rounds.push({ moves, to: suffix, from, near: Uint8Array.from(centers, s => short[suffix[s]]), bad, insert, cost: moves.reduce((c, m) => c + effort(m), 0),
      first: layers(moves[0]), last: layers(moves.at(-1)!), grip: /^[xy]/.test(moves[0]) })
  }
  const orbit: number[][] = []
  for (const a of centers) if (!orbit[a]) {
    const all = [a]
    for (const s of all) for (const { to } of rounds) if (!all.includes(to[s])) all.push(to[s])
    for (const s of all) orbit[s] = all
  }
  return { count, size, short, slots, orbit, sets, spin, home, rounds, stages: new Map() }
}
type Geometry = {
  count: number, size: number, short: Uint8Array, slots: number[][], orbit: number[][], sets: number[][][], spin: Uint16Array,
  home: number, rounds: Round[], stages: Map<string, Stage>
}
const cache = new Map<string, ReturnType<typeof sliced<Geometry>>>()
export function board(n: Big, front: boolean) {
  const key = n + ':' + front
  if (!cache.has(key)) cache.set(key, sliced(() => geometry(n, front)))
  return cache.get(key)!
}

// At a round boundary the completed bars can lie four ways. For a side
// center we can also tip the cube about x to see the pieces behind it.
type Way = { done: number[], fixed: number[], home: number, after: { round: Round, way: number }[], before: { round: Round, way: number }[] }
type Stage = { ways: Way[], goals: { line: number[], way: number }[], start: (done: number[]) => number }
const same = (a: number[], b: number[]) => a.length === b.length && a.every(s => b.includes(s))
function stage(n: Big, g: Geometry, done: number[], fixed: number[], near: number) {
  const { home, spin, slots, sets, count } = g
  const middle = count >> 1
  const face = (s: number) => Math.floor(s / count)
  const turns = [done]
  while (turns.length < 4) turns.push(turns.at(-1)!.map(s => spin[s]))
  for (const t of turns) t.sort((a, b) => a - b)
  turns.sort()
  const key = [near, fixed.join(), turns[0].join()].join(':')
  const known = g.stages.get(key)
  if (known) return known
  const ways: Way[] = []
  const find = (done: number[], fixed: number[], home: number) => ways.findIndex(w => w.home === home && same(w.fixed, fixed) && same(w.done, done))
  for (const move of ['', ...tails.map(t => (home ? 'x' : 'y') + t)]) {
    const map = move ? goes(n, move) : goes(n)
    const moveFace = (f: number) => face(map[f * count + middle])
    for (const line of turns) {
      const d = line.map(s => map[s]), f = fixed.map(moveFace), h = moveFace(home)
      if (find(d, f, h) < 0) ways.push({ done: d, fixed: f, home: h, before: [], after: [] })
    }
  }
  for (const [index, w] of ways.entries()) for (const round of g.rounds) {
    const { from, grip } = round
    const to = (f: number) => face(from[f * count + middle])
    if (!grip && to(w.home) !== w.home) continue
    if (w.fixed.some(f => slots[f].some(s => face(from[s]) !== to(f)))) continue
    if (round.moves.length > 3 && round.moves.slice(0, 2).some(m => m.includes('L')) && fixed.length < 3) continue
    const way = find(w.done.map(s => from[s]), w.fixed.map(to), to(w.home))
    if (way < 0) continue
    ways[way].after.push({ round, way: index })
    w.before.push({ round, way })
  }
  const goals = ways.flatMap(({ home: h, done }, way) => h !== home ? [] :
    sets.flatMap(set => set.every(l => l.every(s => done.includes(s)) || l.every(s => !done.includes(s))) ?
      set.flatMap((line, c) => Math.abs(c - (n >> 1) + 1) === near && !done.includes(line[0]) ? [{ line, way }] : []) : []))
  const result = { ways, goals, start: (done: number[]) => find(done, fixed, home) }
  g.stages.set(key, result)
  return result
}

// Minimum effort to get any two pieces of the right kinds to a given
// pair of places. Using all neighboring pairs gives the search a hint
// about pairs and longer runs that already exist.
function* pairPrices(g: Geometry, ways: Way[], first: number, line: number[], state: string, color: string, done: number[]): Slices<Uint16Array> {
  const { size, short } = g, area = size * size
  const price = new Uint16Array(ways.length * area).fill(65535)
  const queue: number[][] = []
  const sources = line.map(a => g.orbit[a].filter(s => state[s] === color && !done.includes(s)))
  queue[0] = []
  for (let i = 1; i < line.length; i++) for (const a of sources[i - 1]) for (const b of sources[i]) {
    // On a 7×7 the two oblique orbits are mirror images. A half
    // turn carries a left column to the right in the reverse order.
    for (const key of [first * area + short[a] * size + short[b], first * area + short[b] * size + short[a]]) {
      if (!price[key]) continue
      price[key] = 0
      queue[0].push(key)
    }
  }
  let work = 0
  for (let cost = 0; cost < queue.length; cost++) for (const key of queue[cost] ?? []) {
    if (price[key] !== cost) continue
    if (++work % 500 === 0) yield
    const way = Math.floor(key / area), pair = key - way * area, b = pair % size, a = (pair - b) / size
    for (const { round, way: w } of ways[way].after) {
      const at = round.near[a] * size + round.near[b]
      const next = w * area + at, total = cost + round.cost
      if (price[next] <= total || round.bad[at]) continue
      price[next] = total
      ;(queue[total] ??= []).push(next)
    }
  }
  return price
}

// Weighted search backwards from any allowed line. The price of the
// hardest pair and the sum over the line favor existing runs. Cap the
// queue work per bar so a rare position cannot stall the entire plan.
type Path = { slots: number[], way: number, cost: number, next?: Path, round?: Round }
export type Bar = { pieces: number[], target: number[], path: Round[], part: number, cost: number }
function* search(state: string, n: Big, g: Geometry, done: number[], fixed: number[], near: number, previous: string, limit: number, mode: 'normal' | 'retry' | 'partial' = 'normal'): Slices<Bar[]> {
  const { ways, goals, start } = stage(n, g, done, fixed, near)
  const { size, short, count, home } = g
  const first = start(done), color = state[home * count + (count >> 1)]
  const queue: Path[][] = [], seen = new Map<number, number>()
  if (!goals.length) return []
  const prices = yield* pairPrices(g, ways, first, goals[0].line, state, color, done)
  let low = Infinity, high = 0
  const push = (slots: number[], way: number, cost: number, next?: Path, round?: Round) => {
    let key = way, sum = 0, max = 0
    for (let i = 0; i < slots.length; i++) {
      key = key * size + short[slots[i]]
      if (!i) continue
      const d = prices[(way * size + short[slots[i - 1]]) * size + short[slots[i]]]
      if (d === 65535) return
      sum += d
      max = Math.max(max, d)
    }
    if (!sum && way === first && (round?.first === previous || (home && round?.grip && !previous))) return
    if ((seen.get(key) ?? Infinity) <= cost) return
    seen.set(key, cost)
    const score = cost + Math.floor(sum * (n === 5 ? .34 : mode === 'normal' ? .46 : .66) + (n === 5 ? .77 : .6) * max)
    const q = queue[score] ??= []
    q.push({ slots, way, cost, next, round })
    if (score < low) low = score
    if (score > high) high = score
  }
  for (const { line, way } of goals) push(line, way, 0)
  const found: Bar[] = []
  let visits = 0
  while (low <= high && ++visits < (found.length ? 450 : mode === 'normal' ? 5500 : 12000)) {
    const item = queue[low]?.pop()
    if (!item) { low++; continue }
    if (visits % 100 === 0) yield
    const { slots, way, cost, round: after } = item
    if (way === first && after?.first !== previous && slots.every(s => state[s] === color)) {
      const path: Round[] = []
      let end = item
      while (end.next) {
        path.push(end.round!)
        end = end.next
      }
      found.push({ pieces: slots, target: end.slots, path, part: 1 + done.length / (n - 2), cost })
      if (found.length === limit) break
      continue
    }
    // Commuting turns must not hide a repeated turn of the same layers.
    const repeated: string[] = []
    if (mode === 'normal' && after) {
      for (let next: Path | undefined = item; next?.round; next = next.next) {
        if (!onAxis(after.first, next.round.first)) break
        repeated.push(next.round.first)
        if (next.round.moves.length > 1) break
      }
    }
    for (const { round, way: w } of ways[way].before) {
      const { from, bad, last, grip } = round
      if (after && (last === after.first || (grip && after.grip) || repeated.includes(last))) continue
      if (!after && grip) continue
      // White and the first side have no opposite center to protect
      // on this axis. Prefer a single right turn for their placement.
      if (!after && near && mode === 'normal' && last.includes('L')) continue
      if (!after && near && mode === 'normal' && fixed.length === (home ? 2 : 0) && round.moves.length > 1) continue
      // A side bar comes across as a complete upright column, sometimes
      // on the way back from a trick.
      if (!after && near && mode !== 'partial' && !round.insert.some(map => slots.every(s => Math.floor(map[s] / count) === 2 - home) &&
        Math.abs(map[slots[0]] - map[slots[1]]) === n)) continue
      let ok = true
      for (let j = 1; j < slots.length; j++) for (let k = 0; k < j; k++) {
        if (bad[short[slots[k]] * size + short[slots[j]]]) ok = false
      }
      if (!ok) continue
      const prev = slots.map(s => from[s])
      // Nor does a line need another turn once it is in place.
      if (!after && round.moves.length === 1 && prev.every(s => Math.floor(s / count) === home)) continue
      // Two turns of the top make a slide. Longer runs of them are hard to follow.
      let run = 0
      if (round.moves.length === 1 && last.includes('U')) {
        for (let next: Path | undefined = item; next?.round?.moves.length === 1 && next.round.first.includes('U'); next = next.next) run++
      }
      push(prev, w, cost + round.cost + (run > 1 ? 15 : 0), item, round)
    }
  }
  return found
}

function onAxis(a: string, b: string) {
  return (a.includes('U') || a === 'y') && (b.includes('U') || b === 'y') ||
    /[RLx]/.test(a) && /[RLx]/.test(b)
}

type Plan = { state: string, fixed: number[], result: Bar[], cost: number, done: number[] }
export function* bars(state: string, n: Big, front: boolean, fixed: number[]): Slices<Plan | undefined> {
  const g = board(n, front).value, middle = g.home * n * n + (n * n >> 1), own = state[middle]
  let plans: Plan[] = [{ state, fixed, result: [], cost: 0, done: [] }]
  let best: Plan | undefined
  const width = 2
  while (plans.length) {
    const next: Plan[] = []
    for (const { state, fixed, result, cost, done } of plans) {
      if (g.slots[g.home].every(s => state[s] === own)) {
        if (!best || best.cost > cost) best = { state, fixed, result, cost, done }
        continue
      }
      if (best && best.cost <= cost) continue
      const ready = g.sets.map(set => set.filter(line => line.every(s => state[s] === own)).flat())
        .filter(set => done.every(s => set.includes(s))).sort((a, b) => b.length - a.length)
      let keep = ready.find(set => set.includes(middle)) ?? ready[0] ?? done
      // Distance from the middle. The four neighbors are all covered
      // exactly when both inner bars and the middle bar are in place.
      const near = !keep.includes(middle) ? 0 : [1, -1, n, -n].every(d => keep.includes(middle + d)) ? 2 : 1
      const last = result.at(-1)?.path.at(-1)?.last ?? ''
      const limit = n === 7 ? 4 : keep.length >= (n - 3) * (n - 2) ? 1 : width
      let choices = yield* search(state, n, g, keep, fixed, near, last, limit)
      // Retry with either hand and a higher search budget. If a Live
      // replan leaves no free side, also allow closing a gap in place.
      if (!choices.length) choices = yield* search(state, n, g, keep, fixed, near, last, 1, 'retry')
      if (!choices.length && (fixed.length === 4 || (!front && fixed.length > 1))) choices = yield* search(state, n, g, keep, fixed, near, last, 1, 'partial')
      if (!choices.length && !near && keep.length) {
        keep = []
        choices = yield* search(state, n, g, keep, fixed, near, last, 1, 'partial')
      }
      for (const bar of choices.sort((a, b) => a.cost - b.cost).slice(0, width)) {
        const placed = bar.path.reduce((slots, r) => slots.map(s => r.to[s]), keep)
        const protectedSides = bar.path.reduce((sides, r) => sides.map(f => Math.floor(r.to[f * n * n + (n * n >> 1)] / (n * n))), fixed)
        next.push({ fixed: protectedSides, state: turnBig(state, ...bar.path.flatMap(r => r.moves)), result: bar.path.length ? [...result, bar] : result,
          cost: cost + bar.cost, done: [...placed, ...bar.target] })
      }
    }
    plans = next.sort((a, b) => a.cost - b.cost).slice(0, width)
  }
  return best
}
