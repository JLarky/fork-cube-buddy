import { inverseOf, turnBig } from '../big-moves'
import type { Big } from '../size'

export type Candidate = { moves: string[]; state: string }
type Permutation = { moves: string[]; indices: Uint16Array }
const permutations = new Map<Big, Permutation[]>()

// A private-use character uniquely labels each sticker, including on a 7x7.
function catalog(n: Big): Permutation[] {
  const cached = permutations.get(n)
  if (cached) return cached
  const count = 6 * n * n
  const labels = Array.from({ length: count }, (_, i) => String.fromCharCode(0xe000 + i)).join('')
  const bases = [...'URFL'].flatMap(face => Array.from({ length: n === 5 ? 2 : 4 }, (_, i) =>
    i === 0 ? face : i === 1 ? face + 'w' : `${i + 1}${face}w`)).concat(['D', 'B'])
  const moves = bases.flatMap(base => [base, base + "'", base + '2'])
  const turns = new Map(moves.map(move => [move, Uint16Array.from(turnBig(labels, move), c => c.charCodeAt(0) - 0xe000)]))
  const result: Permutation[] = []
  const add = (sequence: string[]) => {
    let indices = Uint16Array.from({ length: count }, (_, i) => i)
    for (const move of sequence) {
      const previous = indices, turn = turns.get(move)!
      indices = Uint16Array.from(turn, i => previous[i])
    }
    result.push({ moves: sequence, indices })
  }
  for (const a of moves) add([a])
  for (const a of moves) for (const b of moves) add([a, b, inverseOf(a)])
  for (const first of moves) for (const a of moves) for (const b of moves) add([first, a, b, inverseOf(a)])
  permutations.set(n, result)
  return result
}

// Keep the shortest description of each physical state, including equivalent
// turns arising from identical-colored stickers.
export function candidates(n: Big, state: string): Candidate[] {
  if (state.length !== 6 * n * n) throw new Error('Wrong cube size')
  const unique = new Map<string, Candidate>()
  for (const { moves, indices } of catalog(n)) {
    const after = Array.from(indices, i => state[i]).join('')
    if (!unique.has(after)) unique.set(after, { moves, state: after })
  }
  return [...unique.values()]
}

export type Reading = { at: number; colors: string | string[] }
type Score = { candidate: Candidate; support: number; times: Set<number>; errors: number[]; total: number }

// A camera side may be any face and may be rolled in any direction.
export function match(options: Candidate[], readings: Reading[]): Candidate | undefined {
  if (!options.length || !readings.length) return
  const n = Math.sqrt(options[0].state.length / 6), count = n * n
  const valid = readings.filter(r => r.colors.length === count)
  if (valid.length < 3) return
  const rotations = valid.map(({ colors }) => {
    let cells = [...colors]
    return Array.from({ length: 4 }, () => {
      const current = cells
      cells = Array.from({ length: count }, (_, i) => current[(n - 1 - i % n) * n + Math.floor(i / n)])
      return current
    })
  })
  const scores: Score[] = options.map(candidate => {
    const errors = rotations.map(grids => {
      let best = count
      for (let face = 0; face < 6; face++) for (const grid of grids) {
        let misses = 0
        for (let i = 0; i < count; i++) if (grid[i] !== candidate.state[face * count + i]) misses++
        if (misses < best) best = misses
      }
      return best
    })
    return { candidate, errors, support: 0, times: new Set<number>(), total: 0 }
  })
  const useful = valid.map((_, i) => scores.some(s => s.errors[i] <= count * .15))
  for (const score of scores) for (let i = 0; i < valid.length; i++) {
    if (!useful[i]) continue
    score.total += score.errors[i]
    if (score.errors[i] <= count * .08) { score.support++; score.times.add(valid[i].at) }
  }
  scores.sort((a, b) => b.support - a.support || a.total - b.total)
  const best = scores[0], runner = scores[1]
  if (best.support < 3 || best.times.size < 2) return
  // A single extra vote is insufficient: transient readings must not decide.
  if (runner && best.support - runner.support < 2 && runner.total - best.total < 3) return
  return best.candidate
}
