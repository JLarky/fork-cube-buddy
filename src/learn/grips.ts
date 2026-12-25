import { inverseOf, turnBig } from '../big-moves'
import { faces } from '../engine'
import { centerOf } from './big-visibility'

// Where each sticker of an n×n cube goes.
const maps = new Map<string, Uint16Array>()
export function goes(n: number, ...moves: string[]) {
  const key = n + ' ' + moves.join(' ')
  const known = maps.get(key)
  if (known) return known
  const labels = Array.from({ length: 6 * n * n }, (_, i) => String.fromCharCode(i)).join('')
  const map = Uint16Array.from(turnBig(labels, ...moves.slice().reverse().map(inverseOf)), c => c.charCodeAt(0))
  maps.set(key, map)
  return map
}

// How to turn the whole cube, with as few quarter turns as possible.
export const quarters = (grip: string[]) => grip.reduce((sum, m) => sum + (m.endsWith('2') ? 3 : 2), 0)
const grips = [[], ['x'], ["x'"], ['x2'], ['z'], ["z'"], ['z2']]
  .flatMap(tip => [[], ['y'], ["y'"], ['y2']].map(spin => [...tip, ...spin]))
  .sort((a, b) => quarters(a) - quarters(b))
export function regrip(state: string, top: string, front: string) {
  const n = Math.sqrt(state.length / 6), count = n * n, middle = count >> 1
  const [up, forward] = [top, front].map(c => [...faces].findIndex(f => centerOf(state, f) === c) * count + middle)
  return grips.find(grip => goes(n, ...grip)[up] === middle && goes(n, ...grip)[forward] === 2 * count + middle)!
}
