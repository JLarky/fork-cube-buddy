import { inverseOf } from '../big-moves'
import type { Big } from '../size'
import { lastTwo } from './last-five'
import { goes } from './grips'
import { sliced, type Slices } from './slices'

// The last two centers are solved together: one on top, the other in front, white
// and yellow on the left and right. Pieces only trade places between these two,
// and every round leaves the other four centers whole.

// What a round is for: the bars through the middle, a bigger group, or the last
// piece on each side.
export type LastKind = 'middle' | 'join' | 'last'
export type LastRound = {
  kind: LastKind
  setup: string[] // turns of the top and the front that line the pieces up
  moves: string[] // open some layers, turn a side, close them. Or the trick for the last piece
}

export function* lastTwoSlices(state: string, n: Big): Slices<LastRound[]> {
  return n === 5 ? five(state) : yield* seven(state)
}
export function lastTwoCenters(state: string, n: Big): LastRound[] {
  return sliced(() => lastTwoSlices(state, n)).value
}

// On a 5×5 all 4,900 cases are in one table.
function five(state: string) {
  const list: LastRound[] = []
  let setup: string[] = []
  for (const { moves } of lastTwo(state)) {
    if (moves.length === 1) setup.push(...moves)
    else {
      list.push({ kind: 'join', setup, moves })
      setup = []
    }
  }
  return list
}

// On a 7×7 there are 70⁶. But its 24 pieces of each color are of six kinds, 4 of
// each, which never trade places with another kind. So for each kind there are
// only 70 cases, and what a round does to it is a small table. Tables of three
// kinds together tell about how far it still is, and a search with those looks
// for the way.
const n = 7, count = n * n, middle = count >> 1
// Places from the middle: the first two kinds are those of the middle bars.
const kinds = [[0, 1], [0, 2], [1, 1], [2, 2], [1, 2], [2, 1]].map(([r, c]) => [0, 2].flatMap(side =>
  [[r, c], [c, -r], [-r, -c], [-c, r]].map(([r, c]) => side * count + middle + r * n + c)))
const ALL = 70 // ways to choose 4 of 8 places
const cases = Array.from({ length: 256 }, (_, bits) => bits).filter(bits => [0, 1, 2, 3, 4, 5, 6, 7].filter(i => bits >> i & 1).length === 4)
const caseOf = new Map(cases.map((bits, i) => [bits, i]))
const DONE = caseOf.get(0b1111)!
const home = cases.map(bits => [0, 1, 2, 3].filter(i => bits >> i & 1).length) // pieces on their own side

type Unit = { setup: string[], moves: string[], to: Uint8Array, cost: number, last?: true }

// The right hand and the top are the easiest.
const price = (move: string) => 10 + (move.endsWith('2') ? 2 : 0) + (/L/.test(move) ? 4 : 0) + (move[0] === 'F' ? 2 : 0) + (/^4/.test(move) ? 1 : 0)
const effort = (moves: string[]) => moves.reduce((sum, m) => sum + price(m), 0)

// What these turns do to each kind, or nothing if they break another center.
const everywhere = [0, 1, 2, 3, 4, 5].flatMap(side => [middle, ...kinds.flatMap(slots => slots.slice(0, 4))].map(s => side * count + s))
const sideOf = (slot: number) => Math.floor(slot / count)
const ours = (side: number) => side === 0 || side === 2
function effect(moves: string[]) {
  const to = goes(n, ...moves)
  if (everywhere.some(s => sideOf(s) !== sideOf(to[s]) && !(ours(sideOf(s)) && ours(sideOf(to[s])))) || to[middle] !== middle) return
  return Uint8Array.from(kinds.flatMap(slots => {
    const at = slots.map(s => slots.indexOf(to[s]))
    return cases.map(bits => caseOf.get(at.reduce((sum, to, i) => sum | (bits >> i & 1) << to, 0))!)
  }))
}

// Of those that do the same keep the easiest.
function easiest(units: Unit[]) {
  const best = new Map<string, Unit>()
  for (const unit of units) {
    const key = unit.to.join(), known = best.get(key)
    if (!known || known.cost > unit.cost) best.set(key, unit)
  }
  return [...best.values()]
}
function* list(all: string[][], cost = effort): Slices<Unit[]> {
  const units: Unit[] = []
  for (const moves of all) {
    const to = effect(moves)
    if (to) units.push({ setup: [], moves, to, cost: cost(moves) })
    yield
  }
  return easiest(units)
}

const tails = ['', "'", '2'], back = (moves: string[]) => moves.slice().reverse().map(inverseOf)
function openings() {
  const right = ['Rw', '3Rw', '4Rw'], left = ['Lw', '3Lw', '4Lw']
  const one = [...right, ...left].flatMap(base => [[base], [base + "'"]])
  // Both hands at once, for the pieces on both ends.
  const both = right.slice(0, 2).flatMap(r => left.slice(0, 2).flatMap(l => [[r, l + "'"], [r + "'", l]]))
  return [...one, ...both].flatMap(open => ['U', 'F'].flatMap(side => tails.map(by => [...open, side + by, ...back(open)])))
}

// The trick for a last piece: one layer over, turn, another layer over, turn back.
// Then the first layer goes back, the side turns, and the second one goes back. Only
// here a layer turns alone: by hand, its neighbors go along and come back.
const alone = [['Lw'], ['3Lw', "Lw'"], ['4Lw', "3Lw'"], ["3Rw'", 'Rw'], ["Rw'"], // the 2nd to 6th from the left
  ['3Lw'], ["3Rw'"]] // or two next to each other, for two pieces at once
function tricks() {
  const other = (moves: string[]) => moves.map(inverseOf)
  return alone.flatMap((a, i) => alone.flatMap((b, j) => i === j ? [] : ['U', 'F'].flatMap(side => [side, side + "'"].flatMap(turn =>
    [[a, b], [other(a), other(b)]].map(([a, b]) => [...a, turn, ...b, inverseOf(turn), ...other(a), turn, ...other(b)])))))
}
// The one we know best comes first, held either way.
const known = ["3Lw' Lw U' Lw' U 3Lw Lw' U' Lw", "3Rw Rw' U Rw U' 3Rw' Rw U Rw'"]
const trickEffort = (moves: string[]) => 10 * moves.length + (moves.at(-1)!.length > 2 ? 5 : 0) + (moves.some(m => m[0] === 'F') ? 8 : 0) - (known.includes(moves.join(' ')) ? 6 : 0)

// How far every case of some kinds is from the end, looking backwards. All units
// can be undone by another one, so forwards is the same.
function* distances(kinds: number[], goals: number[], units: Unit[]): Slices<Uint16Array> {
  const far = new Uint16Array(ALL ** kinds.length).fill(65535), queue = [goals]
  for (const id of goals) far[id] = 0
  const [a, b, c] = kinds.map(k => k * ALL)
  let work = 0
  for (let at = 0; at < queue.length; at++) for (const id of queue[at] ?? []) {
    if (far[id] !== at) continue
    if (++work % 500 === 0) yield
    const z = id % ALL, rest = (id - z) / ALL, y = rest % ALL, x = (rest - y) / ALL
    for (const { to, cost } of units) {
      const next = kinds.length === 2 ? to[a + y] * ALL + to[b + z] : (to[a + x] * ALL + to[b + y]) * ALL + to[c + z]
      if (at + cost >= far[next]) continue
      far[next] = at + cost
      ;(queue[at + cost] ??= []).push(next)
    }
  }
  return far
}

// A bar through the middle on both sides, along either way.
function barred(id: number) {
  const inner = cases[Math.floor(id / ALL)], outer = cases[id % ALL]
  return [0b0101, 0b1010].some(ends => (inner & outer & ends) === ends) && [0x50, 0xa0].some(ends => ((inner | outer) & ends) === 0)
}

const prepared = sliced(function* () {
  const singles = yield* list([...'UF'].flatMap(side => tails.map(tail => [side + tail])))
  const rounds = yield* list(openings())
  const last = (yield* list(tricks(), trickEffort)).map(unit => ({ ...unit, last: true as const }))
  const still: Unit = { setup: [], moves: [], cost: 0, to: Uint8Array.from({ length: 6 * ALL }, (_, i) => i % ALL) }
  const tops = singles.filter(u => u.moves[0][0] === 'U'), fronts = singles.filter(u => u.moves[0][0] === 'F')
  const both = (a: Unit, b: Unit) => a.to.map((v, i) => b.to[i - i % ALL + v])
  const setups = [still, ...tops].flatMap(a => [still, ...fronts].map(b => ({ setup: [...a.moves, ...b.moves], moves: [], to: both(a, b), cost: a.cost + b.cost })))
  function* after(units: Unit[]): Slices<Unit[]> {
    const all: Unit[] = []
    for (const a of setups) {
      all.push(...units.map(b => ({ ...b, setup: a.setup, to: both(a, b), cost: a.cost + b.cost })))
      yield
    }
    return easiest(all)
  }
  const rolled = yield* after(rounds), tricked = yield* after(last)
  const all = [...singles, ...rounds]
  const bars = yield* distances([0, 1], Array.from({ length: ALL * ALL }, (_, id) => id).filter(barred), all)
  const goal = (DONE * ALL + DONE) * ALL + DONE
  const far = []
  for (const three of [[0, 1, 2], [3, 4, 5], [0, 2, 4], [1, 3, 5]]) far.push(yield* distances(three, [goal], all))
  return { rounds: rolled, tricked, all: [...rolled, ...tricked], bars, far }
})
export const prepareLastTwo = prepared

type Place = { at: number[], cost: number, guess: number, barred: boolean, before?: Place, unit?: Unit }
// How many ways to follow at once, and what we would rather not have: the trick for
// the last piece while rounds still help, and a bar through the middle that is broken
// for a moment.
const WIDTH = 300, LONG = 38, TRICK = 10, BROKEN = 10
// A long way is worth a second look at more of them.
function* seven(state: string): Slices<LastRound[]> {
  const path = yield* search(state, WIDTH), turns = path.reduce((sum, r) => sum + r.setup.length + r.moves.length, 0)
  if (turns <= LONG) return path
  const other = yield* search(state, 4 * WIDTH), count = other.reduce((sum, r) => sum + r.setup.length + r.moves.length, 0)
  return count < turns ? other : path
}
const layers = (move?: string) => move?.replace(/['2]$/, '')
function* search(state: string, width: number, joined = false): Slices<LastRound[]> {
  const { rounds, tricked, all, bars, far: [a, b, c, d] } = prepared.value
  const color = state[middle]
  const start = kinds.map(slots => caseOf.get(slots.reduce((sum, s, i) => state[s] === color ? sum | 1 << i : sum, 0))!)
  const guess = (p: number, q: number, r: number, s: number, t: number, u: number) => {
    const w = a[(p * ALL + q) * ALL + r], x = b[(s * ALL + t) * ALL + u], y = c[(p * ALL + r) * ALL + t], z = d[(q * ALL + s) * ALL + u]
    return (w + x + y + z) / 4 + .4 * Math.max(w, x, y, z)
  }
  if (start.includes(undefined!)) throw Error('Other centers are not done yet')
  let layer: Place[] = [{ at: start, cost: 0, guess: 0, barred: !bars[start[0] * ALL + start[1]] }], best: Place | undefined
  while (layer.length) {
    const next = new Map<number, Place>()
    let limit = Infinity
    const nearest = () => [...next.entries()].sort(([, a], [, b]) => a.guess - b.guess).slice(0, width)
    for (const [i, place] of layer.entries()) {
      if (i % 20 === 19) yield
      const { at: [p, q, r, s, t, u], cost: spent, barred } = place
      if (barred && [p, q, r, s, t, u].every(v => v === DONE)) {
        if (!best || spent < best.cost) best = place
        continue
      }
      const was = home[p] + home[q] + home[r] + home[s] + home[t] + home[u], from = bars[p * ALL + q]
      const ending = !!place.unit?.last, open = joined ? undefined : layers(place.unit?.moves.at(-1))
      for (const unit of barred ? ending ? tricked : all : rounds) {
        const cost = spent + unit.cost + (unit.last ? TRICK : 0), { to } = unit
        if (best && cost >= best.cost) continue
        // Closing layers and opening the same ones again would be one turn: hard to follow.
        if (open && !unit.setup.length && layers(unit.moves[0]) === open) continue
        const p2 = to[p], q2 = to[ALL + q], left = bars[p2 * ALL + q2]
        if (!barred && left >= from) continue
        const r2 = to[2 * ALL + r], s2 = to[3 * ALL + s], t2 = to[4 * ALL + t], u2 = to[5 * ALL + u]
        // First every round gets closer to both bars. With those done, every round brings
        // more pieces home than it takes away.
        const now = home[p2] + home[q2] + home[r2] + home[s2] + home[t2] + home[u2]
        if (barred && now <= was) continue
        const sum = cost + guess(p2, q2, r2, s2, t2, u2) + (barred ? left && BROKEN : .7 * left)
        if (sum >= limit) continue
        const done = barred || !left
        const key = ((((((p2 * ALL + q2) * ALL + r2) * ALL + s2) * ALL + t2) * ALL + u2) * 3) + Number(done) + Number(!!unit.last)
        const known = next.get(key)
        if (!known || known.cost > cost) next.set(key, { at: [p2, q2, r2, s2, t2, u2], cost, guess: sum, barred: done, before: place, unit })
        if (next.size < 8 * width) continue
        const kept = nearest()
        limit = kept.at(-1)![1].guess
        next.clear()
        for (const [key, place] of kept) next.set(key, place)
      }
    }
    layer = nearest().map(([, place]) => place)
  }
  if (!best) {
    if (joined) throw Error('No way to solve the last two centers')
    return yield* search(state, width, true)
  }
  const path: LastRound[] = []
  for (let place = best; place.unit; place = place.before!) {
    const { setup, moves, last } = place.unit
    path.unshift({ kind: last ? 'last' : place.before!.barred ? 'join' : 'middle', setup, moves })
  }
  return path
}
