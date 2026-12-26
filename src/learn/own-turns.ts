import { inverseOf, sizeOf, turnBig } from '../big-moves'
import type { Big } from '../size'
import { regrip } from './grips'
import { grids } from './big-visibility'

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
function* search(state: string, readings: Reading[]) {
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
  const margin = sides.length > 1 ? 2 : 3
  const budget = Math.floor(count * 0.12) * sides.length
  let best = Infinity,
    second = Infinity
  let found: Candidate | undefined
  for (const prefix of prefixes) {
    const cube = Uint8Array.from(prefix.map, (i) => state.charCodeAt(i))
    for (let i = 0; i < endings.length; i++) {
      if (i % 128 === 0) yield
      const ending = endings[i]
      const limit = Math.min(second, Math.min(best, budget) + margin)
      let score = 0
      for (const side of sides) {
        score += errors(cube, ending.map, side, limit - score)
        if (score >= limit) break
      }
      if (score >= limit) continue
      const key = String.fromCharCode(...ending.map.map((i) => cube[i]))
      if (key === found?.state) continue
      if (score < best) {
        second = found ? best : Infinity
        best = score
        found = { moves: [...prefix.moves, ...ending.moves], state: key }
      } else second = score
      if (second === 0) return
    }
    yield
  }
  if (best > budget || second < best + margin || !found?.moves.length) return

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
  return found
}

// Use only stickers corroborated in two pictures of the same side.
// Align by minimum disagreement, leaving symmetric ties undecided.
// A transient bad side contributes no votes, even if its middle is wrong.
function confirmed(readings: Reading[], count: number) {
  const latest = readings.reduce((t, r) => Math.max(t, r.at), -Infinity)
  const recent = readings.filter((r) => latest - r.at <= 450 && r.colors.length === count).sort((a, b) => b.at - a.at)
  const result = new Map<string, Reading>()
  for (const { at, colors } of recent) {
    const center = colors[count >> 1]
    if (!center || !faces.includes(center) || result.has(center)) continue
    for (const other of recent) {
      if (at - other.at < 60 || other.colors[count >> 1] !== center) continue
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

// Drain in a worker, or pause between batches on the UI thread.
// The returned state is in the original grip (fixed middle colors).
export function* recognize(state: string, readings: Reading[]): Generator<void, Candidate | undefined> {
  const n = sizeOf(state)
  if ((n !== 5 && n !== 7) || state.length !== 6 * n * n) return
  return yield* search(state, confirmed(readings, n * n))
}
