import { inverseOf, traceBig, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { centerOf } from './big-visibility'
import { direct, ends } from './direct'
import { goes, grips, quarters, regrip, slides, tops } from './grips'
import { join, joinTurns } from './joins'
import { ahead, sliced, type Sliced, type Slices } from './slices'
import { prepareWhite, whiteCenter, type Joins, type WhiteCenter, type WhiteStep } from './white-center'

// The five centers after white on a 5×5, one line at a time. The side we
// solve is always on top and its pieces come from the front, so both are in
// the main picture. Slots are sticker indices, moves are in the learner's grip.
const n = 5, count = n * n, middle = count >> 1
const sideOf = (slot: number) => Math.floor(slot / count)
const everySide = (offsets: number[]) => [...faces].flatMap((_, f) => offsets.map(d => f * count + middle + d))
const edges = everySide([-n, 1, n, -1]) // next to the fixed middle
const corners = everySide([-n - 1, -n + 1, n + 1, n - 1])
const slots = [...edges, ...corners]
const visible = (slot: number) => sideOf(slot) < 3

const to = (...moves: string[]) => goes(n, ...moves)

// "Bring layers over, turn a side, put the layers back" is one round, and so is
// a slide: "turn the top one layer deeper than needed, then all others back".
// All other turns stand alone, and are only allowed if they break nothing.
type Round = { moves: string[], to: Uint16Array, effort: number, undo: number, slide?: boolean }
const back = (moves: string[]) => moves.slice().reverse().map(inverseOf)

// Few kinds of turns, and all of them easy to do: the bottom layer never turns,
// it lies in our hand. Easiest are the right hand and its index finger, on the
// right side and the top. The front is slower and the left more so: a turn there
// has to save other turns.
const extra: Record<string, number> = { U: 0, R: 10, L: 150, F: 100, y: 120 }
const costOf = (move: string) => 100 + extra[move.replace(/^\d/, '')[0]] + (!move.endsWith('2') ? 0 : /w/.test(move) ? 10 : 5) + (/^3[RL]/.test(move) ? 150 : 0)
// White and yellow never need the left hand: a top slide and a right turn build the
// same bar, upright in front on the right. White is free of other centers, so it
// can also do without most half turns and keep its pieces in sight.
const righty = (move: string) => costOf(move) + (/L/.test(move) ? 250 : 0)
const easy = (move: string) => righty(move) + (move.endsWith('2') ? 40 : 0)
const tails = ['', "'", '2']
const down = ["Rw'", 'Lw'] // the top comes to the front
function listRounds(): Round[] {
  const lists = ['U', 'R', 'L', 'Rw', 'Lw', 'F', 'y', ...tops(n)].flatMap(base => tails.map(tail => [base + tail]))
  const sliding = slides(n, n)
  lists.push(...sliding)
  for (const base of ['Rw', 'Lw', '3Rw', '3Lw']) for (const tail of tails) for (const turn of 'UF')
    for (const by of tails) lists.push([base + tail, turn + by, inverseOf(base + tail)])
  const maps = lists.map(moves => to(...moves))
  const undone = lists.map(moves => to(...back(moves)).join())
  const keys = maps.map(map => map.join()), names = lists.map(moves => moves.join())
  return lists.map((moves, i) => ({
    moves, to: maps[i], undo: names.includes(back(moves).join()) ? names.indexOf(back(moves).join()) : keys.indexOf(undone[i]), slide: sliding.includes(moves),
    effort: moves.reduce((sum, m) => sum + costOf(m), 0) + (moves.length === 1 && /Uw/.test(moves[0]) ? 5 : moves.length === 2 && moves[0].endsWith('2') ? 20 : moves.length === 3 && moves[1][0] === 'F' && !down.includes(moves[0]) ? 100 : 0),
  }))
}
let rounds: Round[], begins: string[] // and the layers each one turns first
const allRounds = () => { begins ??= (rounds = listRounds()).map(r => r.moves[0].replace(/['2]$/, '')) }

// How far everything is from the goals, looking backwards: `before` lists what one
// round could have come from.
function* shortest(size: number, goals: number[], before: (id: number, visit: (id: number, cost: number) => void) => void): Slices<Float64Array> {
  const cost = new Float64Array(size).fill(Infinity), queue = [goals]
  for (const id of goals) cost[id] = 0
  let count = 0
  for (let at = 0; at < queue.length; at++) for (const id of queue[at] ?? []) {
    if (++count % 200 === 0) yield
    if (cost[id] === at) before(id, (from, extra) => {
      const total = at + extra
      if (total >= cost[from]) return
      cost[from] = total
      ;(queue[total] ??= []).push(from)
    })
  }
  return cost
}

// The tables don't know that two turns of the same layers in a row are only one.
// So search again with that in mind, now that we know about how far it is from
// everywhere. `trail` lists the turns so far, and `next` what can follow.
// `layers`: only rounds that begin with these.
type Next = (id: number, visit: (id: number, cost: number, k: number) => void, layers?: string) => void
const SAVES = 250 // at most, when two turns cancel out
type Place = { id: number, cost: number, guess: number, trail: string[], path: number[] }
function lightest(start: number, trail: string[], far: (id: number) => number, next: Next, calm = false, price = costOf): Place {
  // Joining this turn with the next one may still save some.
  const guess = (id: number, trail: string[]) => {
    let best = far(id)
    if (!best || !/w/.test(trail.at(-1) ?? '')) return best
    next(id, (to, cost, k) => {
      if (cost + far(to) - SAVES < best) best = Math.min(best, cost + far(to) - join(trail, rounds[k].moves, price).saved)
    }, trail.at(-1)!.replace(/['2]$/, ''))
    return best
  }
  const open: Place[] = [{ id: start, cost: 0, guess: guess(start, trail), trail, path: [] }], seen = new Set<string>()
  // Leave room for a slightly longer route that keeps the same hand.
  const limit = far(start) + (calm ? 116 : 1)
  while (open.length) {
    const rank = ({ id, guess }: Place) => guess + far(id) / 1e4 // of equal ones, the nearest
    let at = 0
    for (let i = 1; i < open.length; i++) if (rank(open[i]) < rank(open[at])) at = i
    const place = open[at]
    if (!far(place.id)) return place
    open[at] = open.at(-1)!
    open.pop()
    const key = place.id + ' ' + place.trail.at(-1)
    if (seen.has(key)) continue
    seen.add(key)
    const last = place.trail.at(-1)?.replace(/['2]$/, '')
    next(place.id, (id, cost, k) => {
      // Most turns lead away from the goal.
      if (place.cost + cost + far(id) - SAVES > limit) return
      const { list, saved } = begins[k] === last ? join(place.trail, rounds[k].moves, price) : { list: place.trail.slice(-1).concat(rounds[k].moves).slice(-3), saved: 0 }
      const change = calm && switches(place.trail.at(-1), begins[k]) ? 115 : 0
      const total = place.cost + cost - saved + change, sum = total + guess(id, list)
      if (sum <= limit) open.push({ id, cost: total, guess: sum, trail: list, path: [...place.path, k] })
    })
  }
  // Multiple unavoidable changes can put every path outside the budget.
  if (!calm) throw Error('No route to the line')
  return lightest(start, trail, far, next, false, price)
}

const hand = (move?: string) => move?.match(/[LR]/)?.[0]
const switches = (a: string | undefined, b: string) => !!hand(a) && !!hand(b) && hand(a) !== hand(b)

// Finished lines may turn with their side, but every round has to bring them
// back together. A stage lists the ways they can lie and, for each, the lines
// that may come next. The middle one is first, as on white, unless others are
// there already.
type Way = { done: number[], goals: number[][] }
const turned = (line: number[], quarters: number) => line.map(s => to(...Array(quarters).fill('U'))[s])
const column = (c: number) => [1, 2, 3].map(r => r * n + c)
const stages: Way[][] = [
  [{ done: [], goals: [column(2), turned(column(2), 1)] }],
  [0, 1].map(k => ({ done: turned(column(2), k), goals: [column(1), column(3)].map(line => turned(line, k)) })),
  [0, 1, 2, 3].map(k => ({ done: turned([...column(2), ...column(3)], k), goals: [turned(column(1), k)] })),
  [0, 1, 2, 3].map(k => ({ done: turned(column(3), k), goals: [turned(column(2), k)] })),
]
const after = (done: number[]) => stages.findIndex(stage => wayOf(stage, done) >= 0)
const same = (a: number[], b: number[]) => a.length === b.length && a.every(s => b.includes(s))
const wayOf = (stage: Way[], done: number[]) => stage.findIndex(way => same(way.done, done))

// All ways to take one or two of these.
const choose = (from: number[], size: number) =>
  size === 0 ? [[]] : size === 1 ? from.map(s => [s]) : from.flatMap((a, i) => from.slice(i + 1).map(b => [a, b]))
const hidden = 10 // extra effort for a piece the learner can't see
const unseen = (pieces: number[]) => hidden * pieces.filter(s => !visible(s)).length

// An edge piece and a corner beside it are joined. With both corners beside it
// the line is ready.
const joins = new Set(edges.flatMap(e => corners.filter(c => sideOf(c) === sideOf(e) && [1, n].includes(Math.abs(c - e))).map(c => e * 6 * count + c)))
const joined = (edge: number, corner: number) => joins.has(edge * 6 * count + corner)
const front = 2, onTop = (s: number) => !sideOf(s)
const upright = (edge: number, anywhere = false) => (anywhere || sideOf(edge) === front) && (edge % n === 1 || edge % n === n - 2)

// What each round does to a line that goes beside the middle one, for every
// place of its pieces: extra effort. What we don't want costs so much that only
// a nearly finished cube needs it, where the front is already done.
const unwanted = 2000
// Pieces only join in front, also halfway through a trick: then the layers take
// them up from there. A joined pair stays together, and the loose piece comes to it.
const cornerPairs = choose(corners, 2)
const enum Pair { apart, stays, parted, front, elsewhere } // joined before, after
function handling({ moves, to: net }: Round) {
  const halfway = moves.length > 2 && moves[1][0] === 'F' ? to(...moves.slice(0, 2)) : undefined
  const views = [net, ...halfway ? [halfway] : []]
  return Float64Array.from(edges.flatMap(edge => {
    const pairs = new Map(corners.map(corner => {
      const was = joined(edge, corner), is = joined(net[edge], net[corner])
      const inFront = views.some(at => sideOf(at[edge]) === front && joined(at[edge], at[corner]))
      return [corner, was ? is ? Pair.stays : Pair.parted : !is ? Pair.apart : inFront ? Pair.front : Pair.elsewhere]
    }))
    const moved = net[edge] !== edge
    // Lift a full line only from where it stands upright: in front of us, or with
    // one turn from the bottom or the back, if it happens to be there.
    const awry = onTop(net[edge]) && !onTop(edge) && !upright(edge, moves.length === 1)
    return cornerPairs.map(([c, d]) => {
      const a = pairs.get(c)!, b = pairs.get(d)!
      if (a === Pair.elsewhere || b === Pair.elsewhere || (a === Pair.stays && b === Pair.stays && awry)) return unwanted
      const joining = (a === Pair.front && b === Pair.stays) || (b === Pair.front && a === Pair.stays)
      return (Number(a === Pair.parted) + Number(b === Pair.parted)) * 250 + (joining && moved && !halfway ? 60 : 0)
    })
  }))
}

// How the rounds move and join the pieces is the same for all lines like this.
function* pieces(near: number, far: number) {
  const kinds: { kind: number[], places: number[][], find: (p: number[]) => number, blind: number[], moved: Uint16Array[] }[] = []
  for (const { kind, size } of [{ kind: edges, size: near }, { kind: corners, size: far }]) {
    const places = choose(kind, size)
    const index = new Map(places.flatMap((p, i) => [[p.join(), i], [p.slice().reverse().join(), i]]))
    const find = (p: number[]) => index.get(p.join())!
    const moved: Uint16Array[] = []
    for (const { to } of rounds) {
      moved.push(Uint16Array.from(places, p => find(p.map(s => to[s]))))
      yield
    }
    kinds.push({ kind, places, find, blind: places.map(unseen), moved })
  }
  const handled: Float64Array[] = []
  if (far) for (const round of rounds) {
    handled.push(handling(round))
    yield
  }
  return { kinds, handled: far ? handled : undefined }
}
const sidePieces = sliced(() => pieces(1, 2)), middlePieces = sliced(() => pieces(2, 0))

// The best way to finish a line from every place its pieces can be, while the
// centers in `solved` and the lines before it stay whole.
const spins: Record<string, number> = { y: 1, y2: 2, "y'": 3 }
// The finished sides, after turning the whole cube around the top.
const spun = (solved: string) => [[], ['y'], ['y2'], ["y'"]].map(y =>
  [...solved].map(f => faces[sideOf(to(...y)[faces.indexOf(f) * count + middle])]).sort().join(''))
function* lineTable(stage: Way[], solved: string, fixed: boolean) {
  allRounds()
  const price = !solved ? easy : solved === 'D' ? righty : costOf, dim = solved ? 1 : 3
  const work = stage[0].goals[0].includes(middle) ? middlePieces : sidePieces
  while (!work.step()) yield
  const { kinds, handled: extra } = work.value
  const [near, far] = kinds
  yield
  const width = far.places.length, size = near.places.length * width
  const id = (way: number, pieces: number[]) => way * size +
    near.find(pieces.filter(s => edges.includes(s))) * width + far.find(pieces.filter(s => corners.includes(s)))
  // Holds that look the same share their places in the table.
  const held = [...new Set(spun(solved))], holds = held.length
  const breaks = (to: Uint16Array, sides: string) => slots.some(s => sides.includes(faces[sideOf(s)]) && sideOf(to[s]) !== sideOf(s))
  const usable = rounds.flatMap(({ moves, to: net, effort, undo, slide }, k) => {
    // Without anything to repair, there's no reason to put layers back.
    const spin = spins[moves[0]] ?? 0
    if (fixed && spin) return []
    return [{
      k, effort: effort + moves.reduce((sum, m) => sum + price(m) - costOf(m), 0) + (spin && solved.length >= 2 ? 90 : 0), spin, handled: extra?.[undo],
      fits: held.map(solved => !!spin || !(breaks(net, solved) || (moves.length > 1 && !slide && !breaks(to(moves[0]), solved + 'U')))),
      ways: stage.map(({ done }) => net[middle] === middle ? wayOf(stage, done.map(s => net[s])) : -1),
      moved: kinds.map(({ moved }) => moved[k]),
    }]
  })
  const each = held.map((_, h) => h)
  const allowed = each.map(h => stage.map((_, w) => usable.filter(({ fits, ways }) => fits[h] && ways[w] >= 0)))
  yield
  const cost = yield* shortest(holds * stage.length * size, each.flatMap(h => stage.flatMap(({ goals }, w) => goals.map(goal => id(h * stage.length + w, goal)))), (at, visit) => {
    const h = Math.floor(at / size / stage.length), w = Math.floor(at / size) % stage.length, a = Math.floor(at % size / width), b = at % width
    const blind = dim * (near.blind[a] + far.blind[b])
    for (const { k, effort, ways, moved, spin, handled } of allowed[h][w]) {
      const from = moved[0][a] * width + moved[1][b], more = handled ? handled[from] : 0
      if (fixed && more >= unwanted) continue
      visit(((h + spin) % holds * stage.length + ways[w]) * size + from, effort + blind + more)
    }
  })

  // Every choice of our color's pieces for the next line, with the turns that
  // place them. `hold` counts how often we have turned to the next front.
  const starting = allowed.map(list => list.map(units => new Map([...new Set(begins)].map(base => [base, units.filter(u => begins[u.k] === base)]))))
  const next: Next = (key, visit, layers) => {
    const h = Math.floor(key / size / stage.length), w = Math.floor(key / size) % stage.length, a = Math.floor(key % size / width), b = key % width
    for (const { k, effort, ways, moved, spin } of layers ? starting[h][w].get(layers)! : allowed[h][w]) {
      const x = moved[0][a], y = moved[1][b]
      if (fixed && extra && extra[k][key % size] >= unwanted) continue
      visit(((h + spin) % holds * stage.length + ways[w]) * size + x * width + y, effort + dim * (near.blind[x] + far.blind[y]) + (extra ? extra[k][key % size] : 0), k)
    }
  }
  const known = new Map<string, ReturnType<typeof lightest>>()
  return (own: number[], done: number[], hold: number) => {
    const way = wayOf(stage, done)
    const [a, b] = kinds.map(({ kind, places }) =>
      choose(own.filter(s => kind.includes(s) && !done.includes(s)), places[0].length))
    return a.flatMap(x => b.map(y => {
      const pieces = [...x, ...y], start = id(hold % holds * stage.length + way, pieces), first = dim * unseen(pieces)
      // The turns themselves, after the ones in `trail`.
      const follow = (trail: string[]) => {
        const last = trail.slice(-2), key = start + last.join()
        if (!known.has(key)) known.set(key, lightest(start, last, at => cost[at], next, solved.length >= 2, price))
        const path = known.get(key)!
        const line = { pieces, cost: first + path.cost, trail: path.trail, rounds: path.path.map(k => rounds[k]), done, hold, goal: [] as number[], stage: 0 }
        for (const { to, moves } of line.rounds) {
          line.done = line.done.map(s => to[s])
          line.hold = (line.hold + (spins[moves[0]] ?? 0)) % holds
        }
        const there = pieces.map(s => line.rounds.reduce((at, { to }) => to[at], s))
        line.goal = stage[wayOf(stage, line.done)].goals.find(goal => there.every(s => goal.includes(s)))!
        return line
      }
      return { cost: cost[start] + first, ready: !cost[start], follow }
    }))
  }
}
type LineTable = ReturnType<typeof lineTable> extends Generator<unknown, infer T> ? T : never
type Line = ReturnType<ReturnType<LineTable>[number]['follow']>
const tables = new Map<string, ReturnType<typeof sliced<LineTable>>>()
function tableOf(stage: number, solved: string, fixed = false) {
  const key = stage + solved + fixed
  return tables.get(key) ?? tables.set(key, sliced(() => lineTable(stages[stage], solved, fixed))).get(key)!
}

const play = (state: string, path: Round[]) => turnBig(state, ...path.flatMap(r => r.moves))

// Try the most promising pieces for all three lines and keep the easiest way.
function threeLines(own: number[], solved: string, fixed: boolean, done: number[] = [], hold = 0, trail: string[] = []): { cost: number, lines: Line[] } {
  if (done.length === 9) return { cost: 0, lines: [] }
  const stage = after(done)
  let best = { cost: Infinity, lines: [] as Line[] }
  const all = tableOf(stage, solved, fixed).value(own, done, hold).sort((a, b) => a.cost - b.cost)
  // A line that's ready is as good as done: nobody would take it apart.
  for (const choice of all[0]?.ready ? all.filter(line => line.ready) : all.slice(0, 6)) {
    if (choice.cost >= best.cost) break
    const line = choice.follow(trail)
    if (line.cost >= best.cost) continue
    const rest = threeLines(line.rounds.reduce((at, { to }) => at.map(s => to[s]), own), solved, fixed, [...line.done, ...line.goal], line.hold, line.trail)
    const cost = line.cost + rest.cost
    if (cost < best.cost) best = { cost, lines: [{ ...line, stage }, ...rest.lines] }
  }
  return best
}

// Start with the lines that are there. One of them may only be broken if that
// saves a few turns.
const BREAK = 300
function solveLines(own: number[], solved: string, hold: number, fixed: boolean) {
  const sets = [0, 1].map(k => [1, 2, 3].map(c => turned(column(c), k)).filter(line => line.every(s => s === middle || own.includes(s))))
  const most = Math.max(...sets.map(set => set.length))
  const kept = sets.filter(set => most && set.length === most)
    // Two without the middle one between them can't both stay.
    .flatMap(set => set.length === 2 && !set.flat().includes(middle) ? set.map(line => [line]) : [set])
    .map(set => threeLines(own, solved, fixed, set.flat(), hold))
  const [best] = kept.sort((a, b) => a.cost - b.cost)
  // The line through the middle comes first anyway.
  const fresh = threeLines(own, solved, fixed, [], hold)
  return best && best.cost < fresh.cost + BREAK ? best : fresh
}

// The last two centers, on top and in front. 8 of the 16 pieces belong on top,
// which makes 4,900 cases.
const both = slots.filter(s => sideOf(s) === 0 || sideOf(s) === 2)
const mask = (on: (slot: number) => boolean) => both.reduce((sum, s, i) => on(s) ? sum | 1 << i : sum, 0)
const bits = (state: string) => mask(s => state[s] === state[middle])
const lastPlaces = sliced(function* (): Slices<{ cost: Float64Array, next: Next }> {
  allRounds()
  const usable = rounds.flatMap(({ moves, to, effort, undo }, k) =>
    /^\d/.test(moves[0]) || slots.some(s => both.includes(s) ? !both.includes(to[s]) : sideOf(to[s]) !== sideOf(s)) ? [] :
      [{ k, undo, effort, moved: both.map(s => 1 << both.indexOf(to[s])),
        // Every round has to bring something to the top (seen backwards here).
        gains: moves.length > 1 ? mask(s => !sideOf(s) && sideOf(to[s]) > 0) : -1 }])
  const move = (id: number, moved: number[]) => {
    let to = 0
    for (let i = 0; i < 16; i++) if (id & 1 << i) to |= moved[i]
    return to
  }
  const cost = yield* shortest(1 << 16, [mask(s => !sideOf(s))], (id, visit) => {
    for (const { effort, moved, gains } of usable) if (id & gains) visit(move(id, moved), effort)
  })
  const forward = usable.map(({ k, undo, effort, moved }) => ({ k, effort, moved, gains: usable.find(u => u.k === undo)!.gains }))
  return { cost, next: (id, visit, layers) => {
    for (const { k, effort, moved, gains } of forward) {
      if (layers && begins[k] !== layers) continue
      const to = move(id, moved)
      if (to & gains) visit(to, effort, k)
    }
  } }
})
export function lastTwo(state: string) {
  const { cost, next } = lastPlaces.value
  return lightest(bits(state), [], id => cost[id], next).path.map(k => rounds[k])
}

const opposite = (color: string) => faces[(faces.indexOf(color) + 3) % 6]

// One turn of the layers, or of the whole cube.
export type CenterStep = {
  center: string // the color we solve
  partner?: string // solved together with it, at the very end
  part: number // line of this center, or round of the last two
  parts: number
  joins?: Joins // two turns that became one
  left?: number // turns to the end, on a short way that isn't line by line
  goal: 'find' | 'switch' | 'direct' | 'grip' | 'gap' | 'show' | 'pair' | 'ready' | 'align' | 'lift' | 'over' | 'turn' | 'back'
  first: boolean // starts a round
  turn?: boolean // of the whole cube, in the middle of a line
  pieces?: number[] // all pieces of the line or round, where it begins
  focus: number[] // pieces to watch, before the turn
  target: number[] // their places on top
  slide?: 1 | 2 // the two turns of a slide, both with the goal of the slide
  face?: string // the side a round turns
  // Layers coming over: a line for a line, joining pieces on top, with only one
  // of the marked pieces, or making room for them. Or they bring the top down to
  // the front, where the pieces meet. The turn between: the pieces make a line,
  // stay there or go back with the layers.
  story?: 'line' | 'join' | 'one' | 'room' | 'down' | 'meet' | 'whole' | 'stay' | 'go'
  repaired: string // finished colors this turn makes whole again
  lines?: boolean // or only the finished lines on top
  lastRound?: number // combined rounds shown on a single Find screen
  through?: number // last line completed when more than one finishes together
  finished?: boolean // the line or the last two are done
  wrong?: 'line' | 'mixed' // what a round for the last two leaves
}

// The colors of all finished centers.
export const whole = (state: string) => [...faces].filter(f => slots.every(s => faces[sideOf(s)] !== f || state[s] === centerOf(state, f)))
  .map(f => centerOf(state, f)).join('')
// Three in a row beside the middle of one side.
const straight = (pieces: number[]) => pieces.length === 3 &&
  pieces.every(s => sideOf(s) === sideOf(pieces[0])) && [1, n].some(d => {
    const [a, b, c] = pieces.slice().sort((x, y) => x - y)
    return b - a === d && c - b === d
  })

// How many of these are joined to the middle piece of their line.
const pairs = (pieces: number[]) => pieces.filter(c => corners.includes(c) && pieces.some(e => joined(e, c))).length

// Explain a round turn by turn, following the pieces it is for.
function describe(state: string, { moves, to: net, slide }: Round, pieces: number[], about: Pick<CenterStep, 'center' | 'partner' | 'part' | 'parts'>, gap: number[], target: number[], done: number[] = []) {
  const steps: CenterStep[] = [], states: string[] = []
  const before = whole(state)
  const halfway = moves.length >> 1
  let at = pieces
  if (moves[0][0] === 'y') {
    const step: CenterStep = { ...about, goal: 'grip', first: true, turn: true, focus: pieces, target, repaired: '' }
    return { steps: [step], states: [turnBig(state, ...moves)] }
  }
  const up = (list: number[]) => list.filter(onTop).length
  const reached = (at: number[], next: number[]) => straight(next) && !straight(at) ? 'ready'
    : pairs(next) > pairs(at) ? 'pair'
    : next.filter(visible).length > at.filter(visible).length ? 'show' : 'align'
  if (slide) {
    // Only some of the pieces come along. Say what it's good for both times.
    const goal = reached(at, at.map(s => net[s])), sliding = at.filter(s => net[s] !== s), first = to(moves[0])
    const step = { ...about, goal, target: gap, repaired: '' } as const
    return { states: traceBig(state, moves).slice(1), steps: [
      { ...step, slide: 1, first: true, focus: sliding }, { ...step, slide: 2, first: false, focus: sliding.map(s => first[s]) },
    ] satisfies CenterStep[] }
  }
  const lowers = moves.length > 1 && down.includes(moves[0])
  const story = (goal: CenterStep['goal'], after: string, next: number[]): CenterStep['story'] => {
    if (goal === 'over') {
      if (lowers) return moves[1][0] === 'F' && (up(at) || pairs(next) > pairs(at)) ? 'meet' : 'down'
      const coming = next.filter((s, i) => s !== at[i]).length
      if (!coming) return 'room'
      if (about.partner) {
        if (straight(at)) return 'line'
        const lines = stages[1].flatMap(way => way.goals)
        if (lines.some(line => line.some(s => next.includes(s)) && line.every(s => after[s] === about.center))) return 'join'
      }
      if (coming === 1 && at.length > 1) return 'one'
    } else if (goal === 'turn') {
      const layers = to(...moves.slice(halfway + 1))
      const turning = next
      if (straight(next) && !onTop(next[0]) && moves[1][0] === 'F') return 'whole'
      return turning.every(s => layers[s] === s) ? 'stay' : turning.every(s => layers[s] !== s) ? 'go' : undefined
    }
  }
  for (const [i, move] of moves.entries()) {
    const after = turnBig(state, move), next = at.map(s => to(move)[s])
    const single = moves.length === 1
    const goal = !single ? i < halfway ? 'over' : i > halfway ? 'back' : 'turn'
      : move[0] === 'U' && !/w/.test(move) ? 'gap'
      : up(next) > up(at) ? 'lift' : reached(at, next)
    steps.push({
      ...about, goal, first: !i, focus: at, target: single || i < halfway ? gap : target,
      face: moves[halfway][0], story: story(goal, after, next),
      repaired: [...whole(after)].filter(c => before.includes(c) && !whole(state).includes(c)).join(''),
      lines: i === moves.length - 1 && i > halfway && done.some(s => sideOf(to(...moves.slice(0, halfway))[s])),
      finished: i === moves.length - 1 && pieces.every(s => target.includes(net[s])),
    })
    at = next
    states.push(state = after)
  }
  return { steps, states }
}

export type CenterPlan = Pick<WhiteCenter, 'start' | 'n' | 'hold' | 'moves' | 'states' | 'result'> & {
  first?: WhiteCenter['first']
  steps: (WhiteStep | CenterStep)[]
  white: number // turns until white is done
}

function allCenters(plan: CenterPlan): CenterPlan {
  allRounds()
  const moves = plan.moves.slice(), states = plan.states.slice()
  const steps: CenterPlan['steps'] = plan.steps.slice()
  const now = () => states.at(-1)!
  function hold(grip: string[], about: Pick<CenterStep, 'center' | 'partner' | 'parts'>) {
    // The first screen already turns the whole cube: go straight to this hold.
    if (!moves.length) {
      states[0] = turnBig(now(), ...grip)
      return
    }
    if (!grip.length) return
    moves.push(grip.join(' '))
    states.push(turnBig(now(), ...grip))
    steps.push({ ...about, part: 1, goal: 'grip', first: true, focus: [middle, 2 * count + middle], target: [middle], repaired: '' })
  }
  function add(round: Round, story: ReturnType<typeof describe>) {
    moves.push(...round.moves)
    states.push(...story.states)
    steps.push(...story.steps)
  }

  // Two neighbors are left: solve them together.
  function solvePair(open: string[]) {
    const state = now()
    const [grip] = open.map((c, i) => regrip(state, c, open[1 - i])).sort((a, b) => quarters(a) - quarters(b))
    const start = turnBig(state, ...grip)
    const path = lastTwo(start)
    const parts = path.filter(r => r.moves.length > 1).length
    const about = { center: centerOf(start, 'U'), partner: centerOf(start, 'F'), parts }
    hold(grip, about)
    let part = 1
    for (const [k, round] of path.entries()) {
      // Single turns prepare the next round, so already watch its pieces.
      const next = path.slice(k).findIndex(r => r.moves.length > 1)
      const ahead = path.slice(k, k + next)
      const main = path[k + next]
      const then = play(now(), ahead)
      const undoing = (list: number[]) => list.map(s => ahead.reduceRight((at, r) => rounds[r.undo].to[at], s))
      const top = both.filter(s => !sideOf(s))
      const crossing = both.filter(s => sideOf(s) && then[s] === about.center && !sideOf(main.to[s]))
      const leaving = top.filter(s => sideOf(main.to[s]))
      const story = describe(now(), round, undoing(crossing), { ...about, part }, undoing(leaving), crossing.map(s => main.to[s]))
      if (!k || path[k - 1].moves.length > 1) story.steps[0].pieces = story.steps[0].focus
      if (round === main) {
        const after = story.states.at(-1)!, last = story.steps.at(-1)!
        const wrong = (f: number, c: string) => both.filter(s => sideOf(s) === f && after[s] !== c)
        last.finished = whole(after).length === 6
        if (!last.finished) last.wrong = straight(wrong(0, about.center)) && straight(wrong(2, about.partner)) ? 'line' : 'mixed'
        part++
      }
      add(round, story)
    }
  }

  function solveNext(open: string[]) {
    const state = now()
    // Yellow is next, then the side that needs the least. Never leave two
    // sides that are opposite each other.
    const leaves = (c: string) => open.filter(o => o !== c)
    let next = open.includes('U') ? ['U'] : open.includes('D') ? ['D'] : open
    next = next.filter(c => open.length !== 3 || leaves(c)[0] !== opposite(leaves(c)[1]))
    if (!next.length) next = open.filter(c => open.includes(opposite(c)))
    const ready = (c: string) => slots.filter(s => state[s] === c && centerOf(state, faces[sideOf(s)]) === c).length
    const most = Math.max(...next.map(ready))
    const plans = next.filter(c => ready(c) === most).flatMap(center => {
      const around = [...faces].filter(f => f !== center && f !== opposite(center))
      return around.flatMap(front => {
        const grip = regrip(state, center, front)
        const start = turnBig(state, ...grip)
        const fixed = [...faces].filter(f => !open.includes(centerOf(start, f))).join('')
        // The sides around the top look the same after turning the whole cube.
        const base = spun(fixed).sort()[0]
        const own = slots.filter(s => start[s] === center)
        const hold = spun(base).indexOf([...fixed].sort().join(''))
        const flexible = solveLines(own, base, hold, false)
        // Compare the joined turns learners actually make. A fixed front
        // can be impossible when a piece is trapped behind a solved side.
        const candidate = ({ lines, cost }: typeof flexible) => {
          const { list } = join([], lines.flatMap(l => l.rounds.flatMap(r => r.moves)), costOf)
          const spins = list.filter(m => m[0] === 'y').length
          const turns = list.length - spins
          const changes = list.filter((m, i) => switches(list[i - 1], m)).length
          const effort = cost + 30 * quarters(grip) + (list[0]?.startsWith('y') ? 1000 : 0)
          return { center, grip, lines, cost: effort, spins, turns, changes }
        }
        const first = candidate(flexible)
        return base.length >= 2 && first.spins ? [first, candidate(solveLines(own, base, hold, true))] : [first]
      })
    }).filter(p => Number.isFinite(p.cost)).sort((a, b) => a.cost - b.cost)
    if (!plans.length) throw Error('No way to solve the center')
    let best = plans[0]
    if (open.length <= 4) {
      // A phone makes a new front particularly awkward. Keep the front
      // for up to two extra turns, and avoid a second spin unless much shorter.
      const budget = best.turns + 2 * best.spins + 8 * Math.max(0, best.spins - 1)
      const steady = plans.filter(p => p.turns + 2 * p.spins <= budget)
        .sort((a, b) => a.spins - b.spins || a.cost - b.cost)[0]
      best = plans.find(p => p.spins === steady.spins && p.changes < steady.changes && p.turns <= steady.turns + 1 && p.cost <= steady.cost + 150) ?? steady
    }
    const { center, grip, lines } = best
    hold(grip, { center, parts: 3 })
    for (const [i, { rounds: path, pieces, done, goal, stage }] of lines.entries()) {
      // Where the open line lies before each round, working back from the end.
      const gaps = [goal]
      const ways = path.slice().reverse().reduce((list, r) => [list[0].map(s => rounds[r.undo].to[s]), ...list], [done])
      for (const [k, round] of [...path.entries()].reverse()) {
        const { goals } = stages[stage][wayOf(stages[stage], ways[k])]
        gaps.unshift(/^(\d?U|y)/.test(round.moves[0])
          ? gaps[0].map(s => rounds[round.undo].to[s])
          : goals.find(line => line.some(s => sideOf(round.to[s]))) ?? goals.find(line => same(line, gaps[0])) ?? goals[0])
      }
      let at = pieces
      for (const [k, round] of path.entries()) {
        const story = describe(now(), round, at, { center, part: 4 - lines.length + i, parts: 3 }, gaps[k], gaps[k + 1], ways[k])
        for (const step of story.steps) step.finished &&= k === path.length - 1
        if (!k) story.steps[0].pieces = pieces
        add(round, story)
        at = at.map(s => round.to[s])
      }
    }
  }

  for (;;) {
    const solved = whole(now())
    const open = [...faces].filter(c => !solved.includes(c))
    if (!open.length) break
    if (open.length === 2 && opposite(open[0]) !== open[1]) solvePair(open)
    else solveNext(open)
  }
  const result = turnBig(now(), ...regrip(now(), 'U', 'F'))
  const plain = joinTurns(n, { moves, states, steps })
  return { ...plan, hold: centerOf(states[0], 'U') + centerOf(states[0], 'F'), ...plain, white: whiteAt(plain), result }
}

// Where white is done, looking at the cube itself: it may be solved together
// with other centers, and the turns after it take it apart for a moment.
function whiteAt({ states, steps }: Pick<CenterPlan, 'states' | 'steps'>) {
  const later = steps.findIndex(s => 'center' in s && !(s.center + (s.partner ?? '')).includes('U'))
  let white = later < 0 ? steps.length : later
  while (white && whole(states[white - 1]).includes('U') && later < 0) white--
  return white
}

// Only a few turns are missing.
function directly(start: string, limit: number): CenterPlan | undefined {
  const way = direct(start, n, grips, costOf)
  if (!way || !way.moves.length || way.cost + 50 > limit) return
  const states = traceBig(turnBig(start, ...way.grip), way.moves)
  const steps = way.moves.map((move, i): CenterStep => {
    const state = states[i], center = centerOf(state, 'U'), net = to(move)
    const own = slots.filter(s => state[s] === center), moving = own.filter(s => net[s] !== s)
    return { center, part: 1, parts: 1, goal: 'direct', first: !i, focus: moving.length ? moving : own, repaired: '',
      target: slots.filter(s => onTop(s) && state[s] !== center), left: way.moves.length - i, finished: i === way.moves.length - 1 }
  })
  const result = states.at(-1)!
  const white = states.findIndex((_, i) => states.slice(i).every(s => whole(s).includes('U')))
  return { start, n, hold: centerOf(states[0], 'U') + centerOf(states[0], 'F'), moves: way.moves, states, steps, white, result: turnBig(result, ...regrip(result, 'U', 'F')) }
}

// Before each line, stop and look for its pieces: a step without a turn. A
// center with everything in place needs none.
function withFinds(plan: CenterPlan): CenterPlan {
  const moves: string[] = [], states = [plan.states[0]], steps: CenterPlan['steps'] = []
  let white = 0
  function add(i: number) {
    moves.push(plan.moves[i])
    states.push(plan.states[i + 1])
    steps.push(plan.steps[i])
  }
  for (const [i, step] of plan.steps.entries()) {
    // Empty paths are lines already complete. Credit them to the turn
    // that made them, before Find introduces the next unfinished line.
    const next = plan.steps[i + 1]
    if ('center' in step && !step.partner && step.goal !== 'grip') {
      const through = next && 'center' in next && next.center === step.center ? next.part - 1 : step.parts
      if (through > step.part) step.through = through
    }
    // Look for them in the hold that the line begins with.
    const turnFirst = step.goal === 'grip'
    if (turnFirst) add(i)
    // A joined trick can start another line while the layers are still
    // open. Its switch instruction covers that transition without a pause.
    if (step.pieces && (!('center' in step) || step.first) && !(turnFirst && plan.steps[i + 1].pieces)) {
      let pieces = turnFirst ? step.pieces.map(s => goes(plan.n, plan.moves[i])[s]) : step.pieces
      const about = 'column' in step ? { center: 'U', part: step.part, parts: plan.n - 2 }
        : { center: step.center, partner: step.partner, part: step.part, parts: step.parts }
      // Trace later rounds back to this Find screen when their first
      // move was joined to the previous round's last move.
      let lastRound: number | undefined
      if ('center' in step && step.partner) {
        for (let j = i + 1; j < plan.steps.length; j++) {
          const later = plan.steps[j]
          if (!('center' in later) || !later.pieces) continue
          if (later.first) break
          const net = goes(plan.n, ...plan.moves.slice(i, j))
          pieces = [...new Set([...pieces, ...later.pieces.map(s => net.indexOf(s))])]
          lastRound = later.part
        }
      }
      moves.push('')
      states.push(states.at(-1)!)
      steps.push({ ...about, lastRound, goal: 'find', first: true, focus: pieces, target: turnFirst ? plan.steps[i + 1].target : step.target, repaired: '' })
    }
    if (!turnFirst) add(i)
    if (i + 1 === plan.white) white = steps.length
  }
  return { ...plan, moves, states, steps, white }
}

// Build the tables that nearly every cube needs while the learner is still busy
// with the first screens. `done` tells when a plan won't take long any more.
const prepared = new Map<Big, 'soon' | 'ready'>()
export const ready = (n: Big) => prepared.get(n) === 'ready'
export function prepare(n: Big, done = () => {}) {
  if (prepared.has(n)) return
  prepared.set(n, 'soon')
  ahead(n === 7 ? prepareWhite(n) : prepareAll(), () => {
    prepared.set(n, 'ready')
    done()
  })
}
function* prepareAll(): Generator<Sliced> {
  yield ends(n, costOf)
  // The sides that are done, one after the other, however the cube is held.
  for (const solved of ['', 'D', 'BF', 'BFL']) for (const stage of [0, 1, 2]) yield tableOf(stage, solved)
  for (const solved of ['BF', 'BFL']) for (const stage of [0, 1, 2]) yield tableOf(stage, solved, true)
  yield lastPlaces
}

// Every center of a 5×5. Later centers of a 7×7 are still to come.
// Addresses of a lesson count its steps, so they only fit the plan they were made
// for. Raise this whenever the same cube gets another plan.
export const PLAN = 'v4'
let latest: CenterPlan | undefined // the page and the lesson ask for the same one
export function centers(start: string, size: Big) {
  if (latest?.start !== start || latest.n !== size) latest = plan(start, size)
  return latest
}
function plan(start: string, size: Big): CenterPlan {
  if (size === 7) {
    const plan = whiteCenter(start, size)
    return withFinds({ ...plan, white: plan.moves.length })
  }
  // Begin with white on top, held for its first line.
  const plan = allCenters({ start, n: size, hold: '', moves: [], states: [start], steps: [], white: 0, result: start })
  return directly(start, plan.moves.reduce((sum, m) => sum + (m ? costOf(m.split(' ')[0]) : 0), 0)) ?? withFinds(plan)
}
