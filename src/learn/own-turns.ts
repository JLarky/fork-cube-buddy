import { inverseOf, sizeOf, turnBig } from '../big-moves'
import type { Big } from '../size'
import { goes, regrip } from './grips'
import { centerOf, grids } from './big-visibility'

export type Candidate = { moves: string[]; state: string }
export type Reading = { at: number; colors: string | string[] }
type Pattern = { moves: string[]; map: Uint16Array }
type Catalog = { prefixes: Pattern[]; endings: Pattern[] }
const catalogs = new Map<Big, Catalog>()
const faces = 'URFDLB'

// A turn carrying the middles is a complementary turn and a regrip.
// For the prefix, absorb that regrip by renaming the following axes.
// Inside a conjugate, normalize only AFTER closing the layers.
function* build(n: Big) {
  const cached = catalogs.get(n)
  if (cached) return cached
  const labels = Array.from({ length: 6 * n * n }, (_, i) => String.fromCharCode(i)).join('')
  const index = (s: string) => Uint16Array.from(s, (c) => c.charCodeAt(0))
  const empty: Pattern = { moves: [], map: index(labels) }
  const prefixes = [empty],
    endings = [empty]
  const turns = new Map<string, Uint16Array>()
  for (let width = 1; width <= (n === 7 ? 4 : 2); width++) {
    for (const face of faces)
      for (const tail of ['', "'", '2']) {
        const m = (width > 2 ? width : '') + face + (width > 1 ? 'w' : '') + tail
        const map = index(turnBig(labels, m))
        turns.set(m, map)
        yield
        if (width < n / 2) prefixes.push({ moves: [m], map })
      }
    yield
  }
  // Parallel A and B commute. With a prefix this leaves two turns.
  endings.push(...prefixes.slice(1))
  const rotations = new Map<string, Uint16Array>()
  const top = (n * n) >> 1,
    front = 2 * n * n + top
  const seen = new Set<string>()
  for (const [a, open] of turns) {
    const close = turns.get(inverseOf(a))!
    let batch = 0
    for (const [b, middle] of turns) {
      if (++batch % 8 === 0) yield
      if (faces.indexOf(a.match(/[URFDLB]/)![0]) % 3 === faces.indexOf(b.match(/[URFDLB]/)![0]) % 3) continue
      const map = new Uint16Array(labels.length)
      for (let i = 0; i < map.length; i++) map[i] = open[middle[close[i]]]
      let normalized = map
      if (map[top] !== top || map[front] !== front) {
        const hold = String.fromCharCode(map[top], map[front])
        let rotation = rotations.get(hold)
        if (!rotation) {
          const grip = regrip(String.fromCharCode(...map), labels[top], labels[front])
          rotation = index(turnBig(labels, ...grip))
          rotations.set(hold, rotation)
        }
        normalized = new Uint16Array(map.length)
        for (let i = 0; i < map.length; i++) normalized[i] = map[rotation[i]]
      }
      const key = String.fromCharCode(...normalized)
      if (seen.has(key)) continue
      seen.add(key)
      endings.push({ moves: [a, b, inverseOf(a)], map: normalized })
    }
    yield
  }
  const result = { prefixes, endings }
  catalogs.set(n, result)
  return result
}

type Side = { offset: number; rolls: Uint8Array[] }
function errors(cube: Uint8Array, map: Uint16Array, side: Side, limit: number) {
  let best = limit
  for (let r = 0; r < 4; r++) {
    const cells = side.rolls[r]
    let wrong = 0
    for (let j = 0; j < cells.length; j++) {
      if (cells[j] && cells[j] !== cube[map[side.offset + j]] && ++wrong >= best) break
    }
    if (wrong < best) best = wrong
    if (!best) break
  }
  return best
}

// The first few stickers usually rule out a permutation. Materialize a
// state only for a contender, and compare states rather than move names.
function* search(state: string, readings: Reading[], shortlist?: Candidate[]) {
  const n = sizeOf(state) as Big,
    count = n * n
  const centers = Array.from({ length: 6 }, (_, i) => state[i * count + (count >> 1)])
  const sides: Side[] = []
  for (const { colors } of readings) {
    const face = centers.indexOf(colors[count >> 1])
    if (face < 0 || colors.length !== count) continue
    const rolls = grids([...colors]).map((g) =>
      Uint8Array.from(g, (c) => (c && faces.includes(c) ? c.charCodeAt(0) : 0)),
    )
    if (rolls[0].filter(Boolean).length >= 0.78 * count) sides.push({ offset: face * count, rolls })
  }
  if (!sides.length) return
  const { prefixes, endings } = yield* build(n)
  // A side in each axis exposes strips from every turn. Even a perfect
  // one- or two-face match is only a hypothesis for the next question.
  const covered = new Set(sides.map((s) => (s.offset / count) % 3)).size === 3
  if (!covered && !shortlist) return
  const margin = 3
  const budget = 1
  let best = Infinity,
    second = Infinity
  let found: Candidate | undefined
  for (const prefix of prefixes) {
    const cube = Uint8Array.from(prefix.map, (i) => state.charCodeAt(i))
    for (let i = 0; i < endings.length; i++) {
      if (i % 128 === 0) yield
      const ending = endings[i]
      const limit = Math.min(shortlist ? Infinity : second, Math.min(best, budget) + margin)
      let score = 0
      for (const side of sides) {
        score += errors(cube, ending.map, side, limit - score)
        if (score >= limit) break
      }
      if (score >= limit) continue
      const key = String.fromCharCode(...ending.map.map((i) => cube[i]))
      if (key === found?.state) continue
      if (shortlist && score <= budget && score <= best) {
        if (score < best) shortlist.length = 0
        if (shortlist.length < 32 && !shortlist.some((c) => c.state === key))
          shortlist.push({ moves: [...prefix.moves, ...ending.moves], state: key })
      }
      if (score < best) {
        second = found ? best : Infinity
        best = score
        found = { moves: [...prefix.moves, ...ending.moves], state: key }
      } else second = Math.min(second, score)
      if (!shortlist && second === 0) return
    }
    yield
  }
  if (!covered || best > budget || second < best + margin || !found?.moves.length) return

  // An unfinished trick can look like a finished one. Arbitrary triples
  // may veto a match but never win. All turns here keep the middles fixed.
  const scratch = new Uint8Array(state.length)
  for (const a of prefixes.slice(1)) {
    const first = Uint8Array.from(a.map, (i) => state.charCodeAt(i))
    for (let j = 1; j < prefixes.length; j++) {
      const middle = prefixes[j].map
      for (let i = 0; i < scratch.length; i++) scratch[i] = first[middle[i]]
      for (let k = 1; k < prefixes.length; k++) {
        const last = prefixes[k].map
        let score = 0
        for (const side of sides) {
          score += errors(scratch, last, side, best + margin - score)
          if (score >= best + margin) break
        }
        if (score < best + margin && String.fromCharCode(...last.map((i) => scratch[i])) !== found.state) return
      }
      if (j % 4 === 0) yield
    }
  }
  if (shortlist && sides.length < 6) {
    const rival = yield* hiddenSlice(found.state, n, sides)
    if (rival) {
      shortlist.push(rival)
      return
    }
  }
  return found
}

// After a plausible answer, try inner slices and [A,B] on that cube.
// A rival which changes only unobserved stickers directs the next question.
// Work on source-to-destination permutations, without building a catalog
// of five-turn sequences.
function* hiddenSlice(state:string,n:Big,sides:Side[]) {
  const moves = [...faces].flatMap(f => (n===7?[2,3]:[2]).flatMap(k=>['',"'",'2'].map(t=>k+f+t)))
  const visible = new Uint8Array(state.length)
  for(const side of sides) visible.fill(1,side.offset,side.offset+n*n)
  for(const a of moves) {
    const open=goes(n,a),close=goes(n,inverseOf(a))
    for(const b of ['',...moves]) {
      const middle=b && goes(n,b),back=b && goes(n,inverseOf(b))
      let different=false
      for(let i=0;i<state.length;i++) {
        const j=middle && back?back[close[middle[open[i]]]]:open[i]
        if(state[i]===state[j]) continue
        if(visible[j]) {different=false;break}
        different=true
      }
      if(different) {
        const turns=b?[a,b,inverseOf(a),inverseOf(b)]:[a]
        return {state:turnBig(state,...turns), moves:turns}
      }
    }
    yield
  }
}

// Use only stickers corroborated in two pictures of the same side.
// Align by minimum disagreement, leaving symmetric ties undecided.
// A transient bad side contributes no votes, even if its middle is wrong.
function confirmed(readings: Reading[], count: number) {
  // Pair nearby frames of each face independently.
  const recent = readings.filter((r) => r.colors.length === count).sort((a, b) => b.at - a.at)
  const result = new Map<string, Reading>()
  for (const { at, colors } of recent) {
    const center = colors[count >> 1]
    if (!center || !faces.includes(center) || result.has(center)) continue
    for (const other of recent) {
      if (at - other.at < 60 || at - other.at > 450 || other.colors[count >> 1] !== center) continue
      const choices = grids([...other.colors])
        .map((g) => g.map((c, i) => (c === colors[i] ? c : '')))
        .sort((a, b) => b.filter(Boolean).length - a.filter(Boolean).length)
      if (choices[0].filter(Boolean).length < 0.78 * count) continue
      if (
        choices[0].filter(Boolean).length === choices[1].filter(Boolean).length &&
        choices[0].join('-') !== choices[1].join('-')
      )
        continue
      result.set(center, { at, colors: choices[0] })
      break
    }
  }
  return [...result.values()]
}

function disagreements(a: Reading, b: Reading) {
  return Math.min(
    ...grids([...a.colors]).map((roll) =>
      roll.reduce((sum, c, i) => sum + Number(!!c && !!b.colors[i] && c !== b.colors[i]), 0),
    ),
  )
}

// A regrip may roll a grid but cannot change the pattern around its
// middle. Only a second picture confirms a change. A single bad grid
// delays a decision without erasing the other sides.
class Rest {
  private pending: Reading[] = []
  readonly sides = new Map<string, Reading>()
  revision = 0
  blocked = false

  constructor(private count: number) {}

  reset() {
    this.sides.clear()
    this.pending = []
    this.revision++
  }

  add(at: number, readings: Reading[]) {
    this.pending = this.pending.filter((r) => at - r.at <= 450)
    this.blocked = false
    for (const reading of readings) {
      const middle = reading.colors[this.count >> 1]
      const known = this.sides.get(middle)
      const conflict = known && disagreements(known, reading) > 1
      this.pending.push(reading)
      const stable = confirmed(
        this.pending.filter((r) => r.colors[this.count >> 1] === middle),
        this.count,
      )[0]
      if (!stable || stable.at !== at) {
        if (conflict) this.blocked = true
        continue
      }
      if (known && disagreements(known, stable) > 1) this.reset()
      else if (known && [...known.colors].filter(Boolean).length >= [...stable.colors].filter(Boolean).length) continue
      this.sides.set(middle, stable)
      this.revision++
    }
  }
}

// Drain in a worker, or pause between batches on the UI thread.
// The returned state is in the original grip (fixed middle colors).
export function* recognize(state: string, readings: Reading[]): Generator<void, Candidate | undefined> {
  const n = sizeOf(state)
  if ((n !== 5 && n !== 7) || state.length !== 6 * n * n) return
  const rest = new Rest(n * n)
  for (const at of [...new Set(readings.map((r) => r.at))].sort((a, b) => a - b))
    rest.add(
      at,
      readings.filter((r) => r.at === at && r.colors.length === n * n),
    )
  if (rest.sides.size === 6) return yield* search(state, [...rest.sides.values()])
}

// Score how many pairs a side separates, independent of camera roll.
// Completing the requested line only changes the order of questions.
function question(state: string, seen: Map<string, Reading>, choices: Candidate[], target: number[]) {
  const count = state.length / 6
  const axes = new Set([...faces].filter((f) => seen.has(centerOf(state, f))).map((f) => faces.indexOf(f) % 3))
  const n = sizeOf(state),
    top = centerOf(state, 'U')
  const weights = choices.map(({ state }) => {
    const complete = [...state.slice(0, count)].every(
      (c, i) => i < n || i >= count - n || i % n === 0 || i % n === n - 1 || c === top,
    )
    return complete || (target.length && target.every((i) => state[i] === top)) ? 1.2 : 1
  })
  let best = -Infinity,
    show: string | undefined
  for (const face of 'FRLBDU') {
    const color = centerOf(state, face)
    if (seen.has(color) || (face === 'U' && seen.size < 5)) continue
    const offset = faces.indexOf(face) * count
    const patterns = choices.map(
      (c) =>
        grids([...c.state.slice(offset, offset + count)])
          .map((g) => g.join(''))
          .sort()[0],
    )
    let value = axes.has(faces.indexOf(face) % 3) ? 0 : 0.5
    for (let i = 0; i < patterns.length; i++)
      for (let j = 0; j < i; j++) if (patterns[i] !== patterns[j]) value += weights[i] * weights[j]
    if (value > best) {
      best = value
      show = color
    }
  }
  return show
}

export type Recovery = { own?: Candidate; show?: string; unknown?: boolean; pair?: boolean }

// One instance per lesson screen. Keep the CPU budget per camera frame
// small, and discard unfinished work immediately when evidence changes.
export class OwnTurns {
  private rest: Rest
  private work?: ReturnType<typeof search>
  private choices: Candidate[] = []
  private answer?: Recovery
  private revision = -1
  constructor(
    private state: string,
    private target: number[] = [],
  ) {
    this.rest = new Rest(state.length / 6)
  }

  private last = -Infinity
  private began = -Infinity
  private pairAt = -Infinity
  private pair = ''
  private fresh = false

  // aligned contains grids rolled into the lesson axes by the shared edge
  // of two neighboring detections. A roll alone is otherwise unobservable.
  observe(at: number, colors: string[][], motion = false, aligned: string[][] = []) {
    const count = this.state.length / 6
    const torn = colors.some(c => {
      const prior = this.rest.sides.get(c[count >> 1])
      return prior && disagreements(prior, { at, colors: c }) >= 2
    })
    if (motion || torn || at - this.last > 1200 || at - this.began > 18000 || at < this.last) {
      this.began = at
      this.pair = ''
      this.fresh = false
      this.rest.reset()
      this.work = undefined
      if (motion || torn) return
    }
    if (colors.length) this.last = at
    const revision = this.rest.revision
    this.rest.add(
      at,
      colors.map((colors) => ({ at, colors })),
    )
    this.fresh = false
    if (revision !== this.rest.revision) this.pair = ''
    const first = this.rest.sides.keys().next().value
    if (!first || aligned.length < 2 || !aligned.some(g=>g[count>>1]===first)) return
    const key = aligned.map(g=>g.join('')).sort().join('/')
    if (this.pair===key && at-this.pairAt<60) return
    if (this.pair && this.pair !== key && at-this.pairAt<350) {
      this.rest.reset()
      this.work = undefined
      this.pair = ''
      return
    }
    this.fresh = this.pair===key && at-this.pairAt>=60 && at-this.pairAt<=350
    this.pair = key
    this.pairAt = at
  }

  private verified(answer?:Recovery):Recovery|undefined {
    if (!answer?.own) return answer
    const state=answer.own.state, count=state.length/6
    const seen=this.rest.sides
    // Even a four-move inner-slice commutator can change just two
    // hidden stickers. Veto every such rival by observing all positions.
    for (const face of 'FRLBDU') {
      const color=centerOf(state,face), reading=seen.get(color)
      if (!reading || [...reading.colors].some(c=>!faces.includes(c) || !c)) return {show:color}
      const start=faces.indexOf(face)*count
      if (!grids([...reading.colors]).some(g=>g.join('')===state.slice(start,start+count))) return {unknown:true}
    }
    if (!this.fresh) return {show:seen.keys().next().value,pair:true}
    for (const pattern of this.pair.split('/')) {
      const offset=[...faces].findIndex(f=>centerOf(state,f)===pattern[count>>1])*count
      if (offset<0 || pattern!==state.slice(offset,offset+count)) {
        this.rest.reset()
        this.pair=''
        return {unknown:true}
      }
    }
    return answer
  }

  get busy() {
    return !!this.work && !this.rest.blocked
  }

  ask(): Recovery | undefined {
    const { sides, revision, blocked } = this.rest
    if (blocked || !sides.size) return
    if (this.revision !== revision) {
      this.revision = revision
      this.answer = undefined
      this.choices = []
      this.work = search(this.state, [...sides.values()], this.choices)
    }
    if (!this.work) return this.verified(this.answer)
    const until = performance.now() + 4
    do {
      const step = this.work.next()
      if (!step.done) continue
      this.work = undefined
      if (step.value) return this.verified(this.answer = { own: step.value })
      if (!this.choices.length && sides.size >= 3) return (this.answer = { unknown: true })
      const show = question(this.state, sides, this.choices, this.target)
      return (this.answer = show ? { show } : { unknown: true })
    } while (performance.now() < until)
    // While the catalog warms up, ask for a missing axis immediately.
    if (sides.size < 3) return { show: question(this.state, sides, [], this.target) }
  }
}
