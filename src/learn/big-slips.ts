import { inverseOf, parse } from '../big-moves'
import type { Big } from '../size'

// A likely wrong turn instead of the one asked for.
export type Slip = { kind: 'half' | 'reverse' | 'more' | 'fewer'; move: string }

// Half of a half turn is on the way there, and "the wrong way" gets there, too.
export function slips(n: Big, move: string): Slip[] {
  const { face, depths, quarters } = parse(move, n)!
  const base = move.replace(/['2]$/, ''), tail = move.slice(base.length)
  const wide = (k: number) => (k === 1 ? face : k === 2 ? face + 'w' : k + face + 'w') + tail
  const inner = depths[0] > 0, k = depths.at(-1)! + 1
  const found: Slip[] = quarters === 2 ? [] : [{ kind: 'half', move: base + '2' }, { kind: 'reverse', move: inverseOf(move) }]
  // Never up to the middle: that looks like turning the other side.
  if (inner) found.push({ kind: 'more', move: wide(k) })
  else if (k + 1 < n / 2) found.push({ kind: 'more', move: wide(k + 1) })
  if (!inner && k > 1) found.push({ kind: 'fewer', move: wide(k - 1) })
  return found
}
