import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { centerOf } from './big-visibility'
import { goes, quarters, regrip } from './grips'
import { whiteCenter, type WhiteCenter, type WhiteStep } from './white-center'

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

// "Bring layers over, turn the side, put the layers back" is one round. All
// other turns stand alone, and are only allowed if they break nothing.
type Round = { moves: string[], to: Uint16Array, effort: number, undo: number }
const back = (moves: string[]) => moves.slice().reverse().map(inverseOf)

// Few kinds of turns: the sides under our hands, two layers of them, and the
// top. The front is awkward, so it has to save a turn of the whole cube.
const reach: Record<string, number> = { U: 0, R: 5, L: 5, F: 60, D: 400, y: 0 }
const cost = (move: string) => 100 + reach[move[0]] + (move.endsWith('2') ? 1 : 0)
function listRounds(): Round[] {
  const tails = ['', "'", '2']
  const lists = ['U', 'R', 'L', 'Rw', 'Lw', 'F', 'D', 'y'].flatMap(base => tails.map(tail => [base + tail]))
  const add = (over: string[]) => {
    for (const tail of tails) lists.push([...over, 'U' + tail, ...back(over)])
  }
  for (const side of 'RL') for (const tail of tails) add([side + 'w' + tail])
  // Lift both sides, turn, put both back.
  add(["Lw'", 'Rw'])
  add(['Lw2', 'Rw2'])
  const keys = lists.map(moves => moves.join(' '))
  return lists.map(moves => ({
    moves, to: to(...moves), undo: keys.indexOf(back(moves).join(' ')),
    effort: moves.reduce((sum, m) => sum + cost(m), 0),
  }))
}
let rounds: Round[]

// Search backwards from the goals: `before` lists what one round could have
// come from. The result names the round to do from each position.
function shortest(size: number, goals: number[], before: (id: number, visit: (id: number, cost: number, round: number) => void) => void) {
  const cost = new Float64Array(size).fill(Infinity), round = new Uint8Array(size)
  const queue = [goals]
  for (const id of goals) cost[id] = 0
  for (let at = 0; at < queue.length; at++) for (const id of queue[at] ?? []) {
    if (cost[id] === at) before(id, (from, extra, k) => {
      const total = at + extra
      if (total >= cost[from]) return
      cost[from] = total
      round[from] = rounds[k].undo
      ;(queue[total] ??= []).push(from)
    })
  }
  return { cost, round }
}

// Finished lines may turn with their side, but every round has to bring them
// back together. A stage lists the ways they can lie and, for each, the lines
// that may come next. The middle one is first, as on white.
type Way = { done: number[], goals: number[][] }
const turned = (line: number[], quarters: number) => line.map(s => to(...Array(quarters).fill('U'))[s])
const column = (c: number) => [1, 2, 3].map(r => r * n + c)
const stages: Way[][] = [
  [{ done: [], goals: [column(2), turned(column(2), 1)] }],
  [0, 1].map(k => ({ done: turned(column(2), k), goals: [column(1), column(3)].map(line => turned(line, k)) })),
  [0, 1, 2, 3].map(k => ({ done: turned([...column(2), ...column(3)], k), goals: [turned(column(1), k)] })),
]
const same = (a: number[], b: number[]) => a.length === b.length && a.every(s => b.includes(s))
const wayOf = (stage: Way[], done: number[]) => stage.findIndex(way => same(way.done, done))

// All ways to take one or two of these.
const choose = (from: number[], size: number) =>
  size === 0 ? [[]] : size === 1 ? from.map(s => [s]) : from.flatMap((a, i) => from.slice(i + 1).map(b => [a, b]))
const hidden = 3 // extra effort for a piece the learner can't see
const unseen = (pieces: number[]) => hidden * pieces.filter(s => !visible(s)).length

// The best way to finish a line from every place its pieces can be, while the
// centers in `solved` and the lines before it stay whole.
function lineTable(stage: Way[], solved: string) {
  const kinds = [edges, corners].map(kind => {
    const places = choose(kind, stage[0].goals[0].filter(s => kind.includes(s)).length)
    const index = new Map(places.flatMap((p, i) => [[p.join(), i], [p.slice().reverse().join(), i]]))
    return { kind, places, find: (p: number[]) => index.get(p.join())! }
  })
  const [near, far] = kinds
  const width = far.places.length, size = near.places.length * width
  const id = (way: number, pieces: number[]) => way * size +
    near.find(pieces.filter(s => edges.includes(s))) * width + far.find(pieces.filter(s => corners.includes(s)))
  // The finished sides, after turning the whole cube around the top.
  const spun = [[], ['y'], ['y2'], ["y'"]].map(y => [...solved].map(f => faces[sideOf(to(...y)[faces.indexOf(f) * count + middle])]).join(''))
  const spins: Record<string, number> = { y: 1, y2: 2, "y'": 3 }
  const breaks = (to: Uint16Array, sides: string) => slots.some(s => sides.includes(faces[sideOf(s)]) && sideOf(to[s]) !== sideOf(s))
  const usable = rounds.flatMap(({ moves, to: net, effort }, k) => {
    // Without anything to repair, there's no reason to put layers back.
    const spin = spins[moves[0]] ?? 0
    return [{
      k, effort, spin,
      holds: spun.map(solved => !!spin || !(breaks(net, solved) || (moves.length > 1 && !breaks(to(moves[0]), solved + 'U')))),
      ways: stage.map(({ done }) => wayOf(stage, done.map(s => net[s]))),
      moved: kinds.map(({ places, find }) => places.map(p => find(p.map(s => net[s])))),
    }]
  })
  const { cost, round } = shortest(4 * stage.length * size, [0, 1, 2, 3].flatMap(h => stage.flatMap(({ goals }, w) => goals.map(goal => id(h * stage.length + w, goal)))), (at, visit) => {
    const h = Math.floor(at / size / stage.length), w = Math.floor(at / size) % stage.length, a = Math.floor(at % size / width), b = at % width
    const blind = unseen([...near.places[a], ...far.places[b]])
    for (const { k, effort, ways, moved, spin, holds } of usable)
      if (holds[h] && ways[w] >= 0) visit(((h + spin) % 4 * stage.length + ways[w]) * size + moved[0][a] * width + moved[1][b], effort + blind, k)
  })

  // Every choice of our color's pieces for the next line, with the turns that
  // place them.
  return (own: number[], done: number[], hold: number) => {
    const way = wayOf(stage, done)
    const [a, b] = kinds.map(({ kind, places }) =>
      choose(own.filter(s => kind.includes(s) && !done.includes(s)), places[0].length))
    return a.flatMap(x => b.map(y => {
      let pieces = [...x, ...y], at = id(hold * stage.length + way, pieces)
      const line = { pieces, cost: cost[at] + unseen(pieces), rounds: [] as Round[], done, hold, goal: [] as number[] }
      if (line.cost === Infinity) return line
      while (cost[at]) {
        const next = rounds[round[at]]
        line.rounds.push(next)
        pieces = pieces.map(s => next.to[s])
        line.done = line.done.map(s => next.to[s])
        line.hold = (line.hold + (spins[next.moves[0]] ?? 0)) % 4
        at = id(line.hold * stage.length + wayOf(stage, line.done), pieces)
      }
      line.goal = stage[wayOf(stage, line.done)].goals.find(goal => pieces.every(s => goal.includes(s)))!
      return line
    }))
  }
}
type Line = ReturnType<ReturnType<typeof lineTable>>[number]
const tables = new Map<string, ReturnType<typeof lineTable>>()

const play = (state: string, path: Round[]) => turnBig(state, ...path.flatMap(r => r.moves))

// Try all pieces for all three lines and keep the easiest way.
function threeLines(own: number[], solved: string, stage = 0, done: number[] = [], hold = 0): { cost: number, lines: Line[] } {
  if (stage === stages.length) return { cost: 0, lines: [] }
  const key = stage + solved
  if (!tables.has(key)) tables.set(key, lineTable(stages[stage], solved))
  let best = { cost: Infinity, lines: [] as Line[] }
  for (const line of tables.get(key)!(own, done, hold).sort((a, b) => a.cost - b.cost)) {
    if (line.cost >= best.cost) break
    const rest = threeLines(line.rounds.reduce((at, { to }) => at.map(s => to[s]), own), solved, stage + 1, [...line.done, ...line.goal], line.hold)
    const cost = line.cost + rest.cost
    if (cost < best.cost) best = { cost, lines: [line, ...rest.lines] }
  }
  return best
}

// The last two centers, on top and in front. 8 of the 16 pieces belong on top,
// which makes 4,900 cases.
const both = slots.filter(s => sideOf(s) === 0 || sideOf(s) === 2)
const mask = (on: (slot: number) => boolean) => both.reduce((sum, s, i) => on(s) ? sum | 1 << i : sum, 0)
const bits = (state: string) => mask(s => state[s] === state[middle])
let pairTable: ReturnType<typeof shortest> | undefined
export function lastTwo(state: string) {
  rounds ??= listRounds()
  const usable = pairTable ? [] : rounds.flatMap(({ moves, to, effort }, k) =>
    slots.some(s => both.includes(s) ? !both.includes(to[s]) : sideOf(to[s]) !== sideOf(s)) ? [] :
      [{ k, effort, moved: both.map(s => 1 << both.indexOf(to[s])),
        // Every round has to bring something to the top (seen backwards here).
        gains: moves.length > 1 ? mask(s => !sideOf(s) && sideOf(to[s]) > 0) : -1 }])
  pairTable ??= shortest(1 << 16, [mask(s => !sideOf(s))], (id, visit) => {
    for (const { k, effort, moved, gains } of usable) {
      if (!(id & gains)) continue
      let from = 0
      for (let i = 0; i < 16; i++) if (id & 1 << i) from |= moved[i]
      visit(from, effort, k)
    }
  })
  const { cost, round } = pairTable
  const path: Round[] = []
  for (; cost[bits(state)]; state = play(state, path.slice(-1))) path.push(rounds[round[bits(state)]])
  return path
}

const opposite = (color: string) => faces[(faces.indexOf(color) + 3) % 6]

// One turn of the layers, or of the whole cube.
export type CenterStep = {
  center: string // the color we solve
  partner?: string // solved together with it, at the very end
  part: number // line of this center, or round of the last two
  parts: number
  goal: 'find' | 'grip' | 'gap' | 'show' | 'ready' | 'align' | 'slide' | 'over' | 'turn' | 'back'
  first: boolean // starts a round
  turn?: boolean // of the whole cube, in the middle of a line
  pieces?: number[] // all pieces of the line or round, where it begins
  focus: number[] // pieces to watch, before the turn
  target: number[] // their places on top
  face?: string // the side a round turns
  // Layers coming over: a line for a line, joining pieces on top, with only one
  // of the marked pieces, or making room for them. The turn between: the pieces
  // stay there or go back with the layers.
  story?: 'line' | 'join' | 'one' | 'room' | 'stay' | 'go'
  repaired: string // finished colors this turn makes whole again
  lines?: boolean // or only the finished lines on top
  finished?: boolean // the line or the last two are done
  wrong?: 'line' | 'mixed' // what a round for the last two leaves
}

const whole = (state: string) => [...faces].filter(f => slots.every(s => faces[sideOf(s)] !== f || state[s] === centerOf(state, f)))
  .map(f => centerOf(state, f)).join('')
// Three in a row beside the middle of one side.
const straight = (pieces: number[]) => pieces.length === 3 &&
  pieces.every(s => sideOf(s) === sideOf(pieces[0])) && [1, n].some(d => {
    const [a, b, c] = pieces.slice().sort((x, y) => x - y)
    return b - a === d && c - b === d
  })

// Explain a round turn by turn, following the pieces it is for.
function describe(state: string, { moves, to: net }: Round, pieces: number[], about: Pick<CenterStep, 'center' | 'partner' | 'part' | 'parts'>, gap: number[], target: number[], done: number[] = []) {
  const steps: CenterStep[] = [], states: string[] = []
  const before = whole(state)
  const halfway = moves.length >> 1
  let at = pieces
  if (moves[0][0] === 'y') {
    const step: CenterStep = { ...about, goal: 'grip', first: true, turn: true, focus: pieces, target, repaired: '' }
    return { steps: [step], states: [turnBig(state, ...moves)] }
  }
  const story = (goal: CenterStep['goal'], after: string, next: number[]): CenterStep['story'] => {
    if (goal === 'over') {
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
      return turning.every(s => layers[s] === s) ? 'stay' : turning.every(s => layers[s] !== s) ? 'go' : undefined
    }
  }
  for (const [i, move] of moves.entries()) {
    const after = turnBig(state, move), next = at.map(s => to(move)[s])
    const single = moves.length === 1
    const up = (list: number[]) => list.filter(s => !sideOf(s)).length
    const goal = !single ? i < halfway ? 'over' : i > halfway ? 'back' : 'turn'
      : move[0] === 'U' && !/w/.test(move) ? 'gap'
      : up(next) > up(at) ? 'slide'
      : straight(next) && !straight(at) ? 'ready'
      : next.filter(visible).length > at.filter(visible).length ? 'show' : 'align'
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
  rounds ??= listRounds()
  const moves = plan.moves.slice(), states = plan.states.slice()
  const steps: CenterPlan['steps'] = plan.steps.slice()
  let white = 0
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
      return around.map(front => {
        const grip = regrip(state, center, front)
        const start = turnBig(state, ...grip)
        const fixed = [...faces].filter(f => !open.includes(centerOf(start, f))).join('')
        const { cost, lines } = threeLines(slots.filter(s => start[s] === center), fixed)
        return { center, grip, lines, cost: cost + 30 * quarters(grip) + (lines.find(l => l.rounds.length)?.rounds[0].moves[0][0] === 'y' ? 1000 : 0) }
      })
    }).sort((a, b) => a.cost - b.cost)
    const { center, grip, lines, cost } = plans[0]
    if (cost === Infinity) throw Error('No way to solve the center')
    hold(grip, { center, parts: lines.length })
    for (const [stage, { rounds: path, pieces, done, goal }] of lines.entries()) {
      // Where the open line lies before each round, working back from the end.
      const gaps = [goal]
      const ways = path.slice().reverse().reduce((list, r) => [list[0].map(s => rounds[r.undo].to[s]), ...list], [done])
      for (const [k, round] of [...path.entries()].reverse()) {
        const { goals } = stages[stage][wayOf(stages[stage], ways[k])]
        gaps.unshift('Uy'.includes(round.moves[0][0])
          ? gaps[0].map(s => rounds[round.undo].to[s])
          : goals.find(line => line.some(s => sideOf(round.to[s]))) ?? goals.find(line => same(line, gaps[0])) ?? goals[0])
      }
      let at = pieces
      for (const [k, round] of path.entries()) {
        const story = describe(now(), round, at, { center, part: stage + 1, parts: lines.length }, gaps[k], gaps[k + 1], ways[k])
        for (const step of story.steps) step.finished &&= k === path.length - 1
        if (!k) story.steps[0].pieces = pieces
        add(round, story)
        at = at.map(s => round.to[s])
      }
    }
    if (center === 'U') white = moves.length
  }

  for (;;) {
    const solved = whole(now())
    const open = [...faces].filter(c => !solved.includes(c))
    if (!open.length) break
    if (open.length === 2 && opposite(open[0]) !== open[1]) solvePair(open)
    else solveNext(open)
  }
  const result = turnBig(now(), ...regrip(now(), 'U', 'F'))
  return { ...plan, hold: centerOf(states[0], 'U') + centerOf(states[0], 'F'), moves, states, steps, white, result }
}

// Before each line, stop and look for its pieces: a step without a turn. A
// center with everything in place needs none.
function withFinds(plan: CenterPlan): CenterPlan {
  const moves: string[] = [], states = [plan.states[0]], steps: CenterPlan['steps'] = []
  let white = 0
  for (const [i, step] of plan.steps.entries()) {
    if (step.pieces) {
      const about = 'column' in step ? { center: 'U', part: step.part, parts: plan.n - 2 }
        : { center: step.center, partner: step.partner, part: step.part, parts: step.parts }
      moves.push('')
      states.push(states.at(-1)!)
      steps.push({ ...about, goal: 'find', first: true, focus: step.pieces, target: step.target, repaired: '' })
    }
    moves.push(plan.moves[i])
    states.push(plan.states[i + 1])
    steps.push(step)
    if (i + 1 === plan.white) white = steps.length
  }
  return { ...plan, moves, states, steps, white }
}

// Every center of a 5×5. Later centers of a 7×7 are still to come.
export function centers(start: string, size: Big): CenterPlan {
  if (size === 7) {
    const plan = whiteCenter(start, size)
    return withFinds({ ...plan, white: plan.moves.length })
  }
  // Begin with white on top, held for its first line.
  const plan = allCenters({ start, n: size, hold: '', moves: [], states: [start], steps: [], white: 0, result: start })
  return withFinds(plan)
}
