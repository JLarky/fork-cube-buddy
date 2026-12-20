import type { twistPlan, yellowCorners, yellowEdges, yellowPlan } from './last'
import { byCenter, compare, sides, turn, type Places, type Plan } from './method'

const right = (hold: string) => byCenter(hold, 'R')
export const pairs = sides.map(f => f + right('D' + f))
export const members = (s: string) => ['U' + s, s]
export const home = (at: Places, s: string) => members(s).every(piece => at[piece] === piece)
const tops = ['D', 'D2', "D'"]

// Each string lists the faces of the stickers in color order, corner first.
type Position = string[]
const go = (p: Position, turns: string[]) => turns.reduce((q, m) => q.map(x => turn(x, m)), p)
function tricks(slot: string) {
  const [f, r] = slot
  return tops.flatMap(top => [
    { slot, hold: 'D' + f, turns: [r, top, r + "'"] },
    { slot, hold: 'D' + r, turns: [f + "'", top, f] },
  ])
}
const all = pairs.flatMap(tricks)

// Open only our slot or one occupied by a piece of this pair.
// A top turn cannot change which slots are occupied.
function moves(p: Position, s: string) {
  const allowed = all.filter(({ slot }) => slot === s ||
    p.some(x => !x.includes('D') && x.includes(slot[0]) && x.includes(slot[1])))
  return ['', ...tops].flatMap(top => allowed.map(t => top ? { ...t, turns: [top, ...t.turns] } : t))
}

// Enumerate reachable positions, then count tricks backwards from home.
// The restrictions on opening a slot make the graph directed.
const tables = new Map<string, Map<string, number>>()
function distances(s: string) {
  const cached = tables.get(s)
  if (cached) return cached
  const start = members(s)
  const positions = new Map([[start.join(), start]])
  const actions = [['D'], ...all.map(t => t.turns)]
  const incoming = new Map<string, string[]>()
  for (const [key, p] of positions) {
    for (const turns of actions) {
      const q = go(p, turns)
      positions.set(q.join(), q)
    }
    for (const m of moves(p, s)) {
      const target = go(p, m.turns).join()
      if (!incoming.has(target)) incoming.set(target, [])
      incoming.get(target)!.push(key)
    }
  }
  const d = new Map([[start.join(), 0]])
  for (const [key, n] of d)
    for (const prev of incoming.get(key) ?? []) if (!d.has(prev)) d.set(prev, n + 1)
  tables.set(s, d)
  return d
}

type Choice = { slot: string; hold: string; turns: string[]; n: number; key: number[]; kind?: 'park' | 'join' }

function cost(from: string, hold: string, turns: number, rest?: Choice) {
  const [grasps, remaining, strain] = rest?.key ?? [0, 0, 0]
  const adjacent = hold[1] === right(from) || right(hold) === from[1]
  return [grasps + Number(hold !== from), turns + remaining, strain + Number(!adjacent)]
}

const parked = (p: Position, [f, r]: string) => p[0][0] === 'D' && p[1] === r + f
const quarters = (turns: string[]) => turns.reduce((n, m) => n + (m.endsWith('2') ? 2 : 1), 0)

// With white facing up, flip the edge into its slot. Bring the corner
// directly over it before taking both out with one insertion left.
function park(p: Position, s: string, hold: string) {
  const [corner, edge] = p
  const join = parked(p, s)
  if (corner[0] !== 'D' || (!join && !edge.includes('D'))) return
  const options: Choice[] = []
  for (const m of moves(p, s)) {
    if (m.slot !== s) continue
    const q = go(p, m.turns)
    if (join) {
      if (go([corner], m.turns.slice(0, -3))[0] !== 'D' + s[1] + s[0]) continue
      if (distances(s).get(q.join()) !== 1) continue
    } else if (!parked(q, s)) continue
    const rest = best(q, s, m.hold)!
    const key = cost(hold, m.hold, quarters(m.turns), rest)
    if (rest.n === 1) key[1] = quarters(m.turns) + quarters(rest.turns)
    options.push({ ...m, n: join ? 2 : 3, kind: join ? 'join' : 'park', key })
  }
  return options.sort((a, b) => compare(a.key, b.key))[0]
}

// Rank pairs by their shortest route even when the lesson adds a trick.
const memo = new Map<string, Choice>()
function best(p: Position, s: string, hold: string, short = false): Choice | undefined {
  const id = p.join() + s + hold + short
  if (memo.has(id)) return memo.get(id)
  const d = distances(s)
  const n = d.get(p.join())
  if (!n) return
  const special = !short && n > 1 && park(p, s, hold)
  if (special) {
    memo.set(id, special)
    return special
  }
  const options: Choice[] = []
  for (const m of moves(p, s)) {
    const q = go(p, m.turns)
    if (d.get(q.join()) !== n - 1) continue
    const rest = best(q, s, m.hold, short)
    options.push({ ...m, n, key: cost(hold, m.hold, m.turns.length, rest) })
  }
  const choice = options.sort((a, b) => compare(a.key, b.key))[0]
  memo.set(id, choice)
  return choice
}

// The learner can tilt to see white. Only the back and left count as far away.
export function away(hold: string, location: string) {
  const near = 'UD' + hold[1] + right(hold)
  return [...location].filter(face => !near.includes(face)).length
}

// Keep working on the same pair, then prefer nearby pieces and slots, then shorter solutions.
function choose(at: Places, hold: string, last?: string) {
  const options = pairs.filter(s => !home(at, s)).map(s => {
    const p = members(s).map(piece => at[piece])
    const short = best(p, s, hold, true)!
    const distance = [...p, s].reduce((sum, x) => sum + away(hold, x), 0)
    return { ...best(p, s, hold)!, s, key: [Number(s !== last), distance, short.n, ...short.key] }
  })
  return options.sort((a, b) => compare(a.key, b.key))[0]
}

export function plan(at: Places, hold: string, last?: string) {
  const p = choose(at, hold, last)
  if (!p) return
  const stuck = members(p.s).some(piece => !at[piece].includes('D'))
  const middle = p.turns.at(-2)
  const apart = middle !== 'D2' && p.turns.at(-1)!.endsWith("'") === (middle === 'D')
  return {
    ...p,
    kind: p.kind ?? (p.n === 1 ? 'in' : stuck ? 'out' : 'ready'),
    end: p.n === 1 ? (apart ? 'apart' : 'together') : undefined,
  } as const
}

export function pairPlan(at: Places, from: string, last?: string) {
  const p = plan(at, from, last)
  if (!p) return
  return {
    ...p, center: p.s, from, part: 'pair' as const,
    placed: pairs.filter(s => home(at, s)),
    steps: p.turns.map((move, i) => ({ move, kind: i < p.turns.length - 3 ? 'line' as const : 'trick' as const })),
  }
}
export type LessonPlan = Plan | NonNullable<ReturnType<typeof twistPlan | typeof yellowPlan | typeof yellowEdges | typeof yellowCorners>> | NonNullable<ReturnType<typeof pairPlan>>
