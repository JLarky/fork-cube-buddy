import { parse, sizeOf, traceBig, turnBig } from '../big-moves'
import { faces } from '../engine'
import type { Big } from '../size'
import { bars, board, effort, type Bar } from './bars'
import { centerOf, holdOf } from './big-visibility'
import { direct, ends } from './direct'
import { goes, grips, quarters, regrip } from './grips'
import { joinTurns } from './joins'
import { lastPlaces, lastTwo } from './last-five'
import { ahead, type Sliced } from './slices'

export { lastTwo }

type Joins = 'tricks' | 'lines' | 'close' | 'open' | 'both'
const opposite = (color: string) => faces[(faces.indexOf(color) + 3) % 6]

// One turn of the layers, or of the whole cube.
export type CenterStep = {
  center: string // the color we solve
  front?: boolean // build on top, place in front
  middle?: boolean // the line through the fixed middle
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
  target: number[] // their places on the target side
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

export type CenterPlan = {
  start: string, n: Big, hold: string, moves: string[], states: string[], result: string
  steps: CenterStep[]
  white: number // index just after white, including Find screens
}

const inner = (n: number) => Array.from({ length: n - 2 }, (_, i) => i + 1)
const tiles = (n: number, f: number) => inner(n).flatMap(r => inner(n).map(c => f * n * n + r * n + c))
export function whole(state: string) {
  const n = sizeOf(state)
  let done = ''
  sides: for (let start = 0; start < state.length; start += n * n) {
    const color = state[start + (n * n >> 1)]
    for (let r = 1; r < n - 1; r++) for (let c = 1; c < n - 1; c++) {
      if (state[start + r * n + c] !== color) continue sides
    }
    done += color
  }
  return done
}

type About = Pick<CenterStep, 'center' | 'partner' | 'part' | 'parts' | 'front' | 'middle'>
const between = (n: number, a: number, b: number) => Math.abs(a - b) === 1 || Math.abs(a - b) === n
const pairs = (n: number, pieces: number[]) => pieces.filter((s, i) => i && between(n, s, pieces[i - 1])).length

// Follow the selected pieces from the Find screen through every turn of a
// round, including the return trip. Their positions are in the current hold.
function describe(plan: CenterPlan, moves: string[], pieces: number[], target: number[], about: About, begins: boolean, ends: boolean) {
  const { n, states, steps } = plan, count = n * n
  const halfway = moves.length >> 1, before = whole(states.at(-1)!)
  const visible = (list: number[]) => list.filter(s => s < 3 * count).length
  const home = about.front ? 2 : 0
  const single = moves.length === 1
  for (const [i, move] of moves.entries()) {
    const state = states.at(-1)!, after = turnBig(state, move)
    const map = goes(n, move), next = pieces.map(s => map[s])
    const moved = pieces.filter((s, i) => next[i] !== s)
    const grip = /^[xy]/.test(move), last = i === moves.length - 1
    const joining = !about.partner && pairs(n, next) > pairs(n, pieces)
    const straight = joining && next.every((s, j) => s === next[0] + j * (next[1] - next[0]))
    const goal: CenterStep['goal'] = grip ? 'grip'
      : !single ? i < halfway ? 'over' : i > halfway ? 'back' : 'turn'
      : ends ? 'lift' : joining ? straight ? 'ready' : 'pair'
      : visible(next) > visible(pieces) ? 'show'
      : move[0] === faces[home] && !move.includes('w') && !moved.length ? 'gap' : 'align'
    let story: CenterStep['story']
    if (goal === 'over') {
      if (!moved.length) story = 'room'
      else if (moved.length === 1 && pieces.length > 1) story = 'one'
    } else if (goal === 'turn') {
      const closing = goes(n, ...moves.slice(i + 1))
      if (next.every(s => closing[s] === s)) story = 'stay'
      if (next.every(s => closing[s] !== s)) story = 'go'
    }
    const focus = single && !joining && moved.length && !ends ? moved : pieces
    const apart = goal === 'back' ? whole(state) : ''
    const repaired = goal === 'back' ? [...whole(after)].filter(c => before.includes(c) && !apart.includes(c)).join('') : ''
    steps.push({
      ...about, goal, target, first: !i, focus, story, repaired, face: moves[halfway][0],
      pieces: !i && begins ? pieces : undefined, turn: grip, finished: last && ends,
    })
    plan.moves.push(move)
    states.push(after)
    pieces = next
  }
  return pieces
}

function addBar(plan: CenterPlan, bar: Bar, center: string, front: boolean) {
  const { n } = plan, { path, part } = bar
  const middle = bar.target.includes((front ? 2 : 0) * n * n + (n * n >> 1))
  const about = { center, front, middle, part, parts: n - 2 }
  // The middle itself needs no finding. Keep it in the ordered bar for
  // recognizing joins, and remove it from the Find screen below.
  const targets = [bar.target]
  for (const r of path.slice().reverse()) {
    const move = r.moves[0]
    const spins = r.grip || (r.moves.length === 1 && (front ? move[0] === 'F' : /U/.test(move)))
    targets.unshift(spins ? targets[0].map(s => r.from[s]) : targets[0])
  }
  let at = bar.pieces
  for (const [i, r] of path.entries()) {
    const before = at
    at = describe(plan, r.moves, at, targets[i], about, !i, i === path.length - 1)
    // Two opposite top turns can move a strip while leaving the top
    // intact. Show both halves as one slide, marking just that strip.
    const first = plan.steps.at(-2), step = plan.steps.at(-1)!
    if (first?.slide === 1) {
      step.slide = 2
      step.first = false
      step.focus = first.focus.map(s => path[i - 1].to[s])
      first.goal = step.goal
      continue
    }
    const next = path[i + 1]
    if (r.moves.length !== 1 || next?.moves.length !== 1 || !r.first.includes('U') || !next.first.includes('U')) continue
    const deep = parse(r.moves[0], n)!, shallow = parse(next.moves[0], n)!
    if (deep.depths.length <= shallow.depths.length || deep.quarters + shallow.quarters !== 4) continue
    const moving = before.filter(s => next.to[r.to[s]] !== s)
    if (!moving.length) continue
    step.slide = 1
    step.focus = moving
  }
}

function hold(plan: CenterPlan, grip: string[], about: About) {
  if (!grip.length) return
  const { n, states, moves, steps } = plan
  const after = turnBig(states.at(-1)!, ...grip)
  // The first screen already shows how to hold the cube.
  if (!moves.length) { states[0] = after; return }
  const middle = n * n >> 1
  const target = [middle + (about.front ? 2 * n * n : 0)]
  moves.push(grip.join(' '))
  states.push(after)
  steps.push({ ...about, goal: 'grip', first: true, focus: target.map(s => goes(n, ...grip).indexOf(s)), target, repaired: '' })
}

// Only two neighboring sides are left. Single turns prepare the next
// exchange, so already mark the pieces that will cross in that round.
function solvePair(plan: CenterPlan, open: string[]) {
  const { n, states } = plan, state = states.at(-1)!
  const [grip] = open.map((c, i) => regrip(state, c, open[1 - i])).sort((a, b) => quarters(a) - quarters(b))
  const start = turnBig(state, ...grip)
  // Integration point for lastTwoCenters(start, n) in ./last-two.
  if (n === 7) return
  const path = lastTwo(start)
  const parts = path.filter(r => r.moves.length > 1).length
  const about = { center: centerOf(start, 'U'), partner: centerOf(start, 'F'), parts, part: 1 }
  hold(plan, grip, about)
  let first = 0
  for (const [k, round] of path.entries()) {
    if (round.moves.length === 1) continue
    const setup = path.slice(first, k).flatMap(r => r.moves)
    const then = turnBig(states.at(-1)!, ...setup)
    const crossing = tiles(n, 2).filter(s => then[s] === about.center && round.to[s] < n * n)
    const target = crossing.map(s => round.to[s])
    let at = crossing.map(s => goes(n, ...setup).indexOf(s))
    for (const [i, move] of setup.entries()) at = describe(plan, [move], at, target, about, !i, false)
    describe(plan, round.moves, at, target, about, !setup.length, k === path.length - 1)
    if (k < path.length - 1) {
      const straight = (f: number, color: string) => {
        const wrong = tiles(n, f).filter(s => states.at(-1)![s] !== color)
        return wrong.length === 3 && [1, n].some(d => wrong[1] - wrong[0] === d && wrong[2] - wrong[1] === d)
      }
      plan.steps.at(-1)!.wrong = straight(0, about.center) && straight(2, about.partner) ? 'line' : 'mixed'
    }
    first = k + 1
    about.part++
  }
}

// White and yellow each have four possible fronts. Once they are on the
// ends, choose the fullest side. Tip it down afterwards: the next neighbor
// is now in front, the completed center is underneath, and the last two
// will meet on top and in front with one more tip.
function nextCenter(plan: CenterPlan, open: string[], borrow = false): void {
  const { n } = plan, state = plan.states.at(-1)!
  const colorAt = (s: string, f: number) => s[f * n * n + (n * n >> 1)]
  const front = !open.some(c => 'UD'.includes(c))
  const filled = (color: string) => tiles(n, [...faces].findIndex((_, i) => colorAt(state, i) === color)).filter(s => state[s] === color).length
  const choices = !front ? [open.includes('U') ? 'U' : 'D'] :
    open.filter(c => open.length !== 3 || open.includes(opposite(c))).sort((a, b) => filled(b) - filled(a))
  const holds = grips.flatMap(grip => {
    const start = turnBig(state, ...grip)
    const center = colorAt(start, front ? 2 : 0)
    if (!choices.includes(center) || (front && !'UD'.includes(colorAt(start, 1)))) return []
    if (front && open.length === 3 && open.includes(colorAt(start, 3))) return []
    if (front && plan.moves.length && 'UD'.includes(colorAt(state, 1)) && grip.some(m => m[0] !== 'x')) return []
    const fixed = [...faces].flatMap((_, i) => open.includes(colorAt(start, i)) ? [] : [i])
    return [{ center, start, grip, fixed }]
  }).sort((a, b) => filled(b.center) - filled(a.center) || quarters(a.grip) - quarters(b.grip))
  let best: { center: string, grip: string[], result: Bar[], cost: number } | undefined
  for (const { center, start, grip, fixed } of holds) {
    if (best && (n === 7 || filled(center) < filled(best.center))) break
    const protect = borrow ? fixed.filter(f => front ? [1, 4, 3].includes(f) : f === 3) : fixed
    const found = bars(start, n, front, protect)
    if (!found) continue
    const cost = found.cost + (plan.moves.length ? quarters(grip) * 2 : 0)
    if (!best || cost < best.cost) best = { center, grip, result: found.result, cost }
  }
  // Replanning can leave only two opposite sides unfinished. If there
  // is no workspace, borrow the adjacent side and finish it with its
  // neighbor. White and yellow stay on the ends throughout.
  if (!best && !borrow && open.length <= 4) return nextCenter(plan, open, true)
  if (!best) throw Error('No way to solve ' + open.join('') + ' in ' + state)
  const { center, grip, result } = best
  const first = result[0]
  if (!front && first.path[0]?.grip) {
    const spin = first.path.shift()!
    first.pieces = first.pieces.map(s => spin.to[s])
    const then = turnBig(state, ...grip, ...spin.moves)
    hold(plan, regrip(state, center, centerOf(then, 'F')), { center, part: first.part, parts: n - 2 })
  } else hold(plan, grip, { center, front, part: first.part, parts: n - 2 })
  for (const bar of result) addBar(plan, bar, center, front)
}

// A nearly finished cube may need only one or two turns to put everything
// back. Count all six centers on both sizes.
function directly(start: string, n: Big): CenterPlan | undefined {
  const way = direct(start, n, grips, effort)
  if (!way?.moves.length) return
  const states = traceBig(turnBig(start, ...way.grip), way.moves)
  const steps = way.moves.map((move, i): CenterStep => {
    const state = states[i], center = centerOf(state, 'U'), net = goes(n, move)
    const own = [...faces].flatMap((_, f) => tiles(n, f)).filter(s => state[s] === center)
    const moving = own.filter(s => net[s] !== s)
    return { center, part: 1, parts: 1, goal: 'direct', first: !i, focus: moving.length ? moving : own, repaired: '',
      target: tiles(n, 0).filter(s => state[s] !== center), left: way.moves.length - i, finished: i === way.moves.length - 1 }
  })
  const result = states.at(-1)!
  const white = states.findIndex((_, i) => states.slice(i).every(s => whole(s).includes('U')))
  return { start, n, hold: holdOf(states[0]), moves: way.moves, states, steps, white, result: turnBig(result, ...regrip(result, 'U', 'F')) }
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
    if (!step.partner && step.goal !== 'grip') {
      const through = next && next.center === step.center ? next.part - 1 : step.parts
      if (through > step.part) step.through = through
    }
    // Look for them in the hold that the line begins with.
    const turnFirst = step.goal === 'grip'
    if (turnFirst) add(i)
    // A joined trick can start another line while the layers are still
    // open. Its switch instruction covers that transition without a pause.
    if (step.pieces && step.first && !(turnFirst && plan.steps[i + 1].pieces)) {
      let pieces = turnFirst ? step.pieces.map(s => goes(plan.n, plan.moves[i])[s]) : step.pieces
      if (step.middle) pieces = pieces.filter(s => s % (plan.n * plan.n) !== (plan.n * plan.n >> 1))
      const { center, partner, part, parts, front, middle } = step
      const about = { center, partner, part, parts, front, middle }
      // Trace later rounds back to this Find screen when their first
      // move was joined to the previous round's last move.
      let lastRound: number | undefined
      if (step.partner) {
        for (let j = i + 1; j < plan.steps.length; j++) {
          const later = plan.steps[j]
          if (!later.pieces) continue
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
  ahead(prepareAll(n), () => {
    prepared.set(n, 'ready')
    done()
  })
}
function* prepareAll(n: Big): Generator<Sliced> {
  yield ends(n, effort)
  yield board(n, false)
  yield board(n, true)
  if (n === 5) yield lastPlaces
}

// Step numbers in a saved lesson belong to one version of the planner.
export const PLAN = 'v5'
let latest: CenterPlan | undefined
export function centers(start: string, n: Big) {
  if (latest?.start !== start || latest.n !== n) latest = plan(start, n)
  return latest
}
function plan(start: string, n: Big): CenterPlan {
  const short = whole(start).length < 6 && directly(start, n)
  if (short) return short
  const plan: CenterPlan = { start, n, states: [start], moves: [], steps: [], white: 0, result: start, hold: '' }
  for (;;) {
    const solved = whole(plan.states.at(-1)!)
    const open = [...faces].filter(c => !solved.includes(c))
    if (!open.length) break
    if (open.length === 2 && opposite(open[0]) !== open[1] && solved.includes('U') && solved.includes('D')) {
      solvePair(plan, open)
      break
    }
    nextCenter(plan, open)
  }
  const result = plan.states.at(-1)!
  const plain = joinTurns(n, plan)
  const white = plain.steps.findIndex(s => s.center !== 'U')
  return withFinds({ ...plan, ...plain, white: white < 0 ? plain.steps.length : white,
    hold: holdOf(plain.states[0]), result: turnBig(result, ...regrip(result, 'U', 'F')) })
}
