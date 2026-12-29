import { inverseOf, parse } from '../big-moves'
import type { Big } from '../size'

// A wrong turn instead of the one asked for: a likely one, or any other. Or one
// more after it.
export type Slip = { kind: 'half' | 'reverse' | 'more' | 'fewer' | 'other' | 'after'; move: string }

// Half of a half turn is on the way there, and "the wrong way" gets there, too.
export function slips(n: Big, move: string): Slip[] {
  const { face, depths, quarters } = parse(move, n)!
  const base = move.replace(/['2]$/, ''), tail = move.slice(base.length)
  const wide = (k: number) => (k === 1 ? face : k === 2 ? face + 'w' : k + face + 'w') + tail
  const inner = depths[0] > 0, k = depths.at(-1)! + 1
  const found: Slip[] = quarters === 2 ? [] : [{ kind: 'half', move: base + '2' }, { kind: 'reverse', move: inverseOf(move) }]
  // Crossing the middle moves the centers. The reader compares in a steady hold.
  if (inner) found.push({ kind: 'more', move: wide(k) })
  else if (k + 1 < n) found.push({ kind: 'more', move: wide(k + 1) })
  if (!inner && k > 1) found.push({ kind: 'fewer', move: wide(k - 1) })
  return found
}

// Only the boundary slice differs. Correcting it completes the planned move.
export function sliceFix(slip: Slip, expected: string, n: Big) {
  if (slip.kind !== 'more' && slip.kind !== 'fewer') return
  const { face, depths } = parse(expected, n)!
  if (depths[0]) return // An inner slice mistaken for a wide turn needs a full undo.
  const extra = slip.kind === 'more'
  const depth = depths.length + Number(extra)
  const slice = depth + face + (expected.match(/['2]$/)?.[0] ?? '')
  return { kind: extra ? 'extra' as const : 'missing' as const, move: extra ? inverseOf(slice) : slice }
}
