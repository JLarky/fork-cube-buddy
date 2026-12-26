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
