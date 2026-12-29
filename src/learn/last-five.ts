import { inverseOf } from '../big-moves'
import { faces } from '../engine'
import { goes } from './grips'
import { join } from './joins'
import { sliced, type Slices } from './slices'

// The 5×5 last pair only. The front and top trade pieces. All other
// centers have to be whole again after each round.
const n = 5, count = n * n, middle = count >> 1
const sideOf = (slot: number) => Math.floor(slot / count)
const everySide = (offsets: number[]) => [...faces].flatMap((_, f) => offsets.map(d => f * count + middle + d))
const edges = everySide([-n, 1, n, -1]) // next to the fixed middle
const corners = everySide([-n - 1, -n + 1, n + 1, n - 1])
const slots = [...edges, ...corners]

const tails = ['', "'", '2']
const costOf = (move: string) => 100 + (move[0] === 'L' ? 150 : move[0] === 'F' ? 100 : move[0] === 'R' ? 10 : 0) + (move.endsWith('2') ? 5 : 0)
function listRounds() {
  const lists = ['U', 'F'].flatMap(base => tails.map(tail => [base + tail]))
  for (const open of ['Rw', "Lw'", "Rw'", 'Lw']) for (const tail of tails) {
    lists.push([open, (/Rw$|Lw'/.test(open) ? 'U' : 'F') + tail, inverseOf(open)])
  }
  return lists.map(moves => ({
    moves, to: goes(n, ...moves), effort: moves.reduce((sum, m) => sum + costOf(m), 0),
    undo: lists.findIndex(list => list.join() === moves.slice().reverse().map(inverseOf).join()),
  }))
}
let rounds: ReturnType<typeof listRounds>, begins: string[]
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
function lightest(start: number, trail: string[], far: (id: number) => number, next: Next): Place {
  // Joining this turn with the next one may still save some.
  const guess = (id: number, trail: string[]) => {
    let best = far(id)
    if (!best || !/w/.test(trail.at(-1) ?? '')) return best
    next(id, (to, cost, k) => {
      if (cost + far(to) - SAVES < best) best = Math.min(best, cost + far(to) - join(trail, rounds[k].moves, costOf).saved)
    }, trail.at(-1)!.replace(/['2]$/, ''))
    return best
  }
  const open: Place[] = [{ id: start, cost: 0, guess: guess(start, trail), trail, path: [] }], seen = new Set<string>()
  const limit = far(start) + 1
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
      const { list, saved } = begins[k] === last ? join(place.trail, rounds[k].moves, costOf) : { list: place.trail.slice(-1).concat(rounds[k].moves).slice(-3), saved: 0 }
      const total = place.cost + cost - saved, sum = total + guess(id, list)
      if (sum <= limit) open.push({ id, cost: total, guess: sum, trail: list, path: [...place.path, k] })
    })
  }
  throw Error('No route to the last two centers')
}

// The last two centers, on top and in front. 8 of the 16 pieces belong on top,
// which makes 4,900 cases.
const both = slots.filter(s => sideOf(s) === 0 || sideOf(s) === 2)
const mask = (on: (slot: number) => boolean) => both.reduce((sum, s, i) => on(s) ? sum | 1 << i : sum, 0)
const bits = (state: string) => mask(s => state[s] === state[middle])
export const lastPlaces = sliced(function* (): Slices<{ cost: Float64Array, next: Next }> {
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
